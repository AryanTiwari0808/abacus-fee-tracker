"""Fast local copy of the fee tracker Google Sheet, in one SQLite file (fees.db).

The Google Sheet stays the master. This copy is for reading only: to refresh it,
download the sheet as .xlsx and run "import" again. Never enter data here.

    python fee_db.py import "C:\\path\\to\\sheet.xlsx"
    python fee_db.py summary
    python fee_db.py owed
    python fee_db.py student riya
"""
import argparse
import sqlite3
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

DB_PATH = Path(__file__).with_name("fees.db")

# tab -> columns. Suffix: # = whole number, @ = date, % = month (yyyy-MM), ? = may be missing.
TABS = {
    "Students": "Student_Code Full_Name DOB@ Batch Instructor Admission_Date@ Start_Level Current_Level Status Drop_Date@ Dues_State",
    "Levels": "Level_No# Name Company_Name Months# Book_Price# Next_Level_No#",
    "Charges": "Charge_ID Student_Code Type Period% Amount# Due_Date@ Source",
    "Payments": "Payment_ID Student_Code Date@ Amount# Method Reference Unallocated_Amount# Recorded_By Notes",
    "Allocations": "Allocation_ID Payment_ID Charge_ID Amount#",
    "Adjustments": "Adjustment_ID Student_Code Charge_ID Type Amount# Reason Approved_By Date@",
    "Audit_Log": "Change_ID Timestamp User Action Record_ID Previous_Value New_Value Reason",
    "Events": "Event_ID Name Date@ Amount# Created_At Created_By Type? Participation_Fee#? Paper_Fee#?",
    "Event_Attendance": "Attendance_ID Event_ID Student_Code Charge_ID Status Updated_At Updated_By",
    "Event_Entries": "Entry_ID Event_ID Student_Code Category Participation_Fee# Paper_Fee# Total# Charge_ID Status Created_At Created_By",
    "Prospects": "Prospect_ID Event_ID Parent_Name Child_Name Mobile Status Notes Created_At Updated_At Student_Code",
    "Prospect_Payments": "Adv_ID Prospect_ID Date@ Amount# Method Reference State Student_Payment_ID Note Recorded_By",
    "Payer_Aliases": "Alias_ID Type Value Student_Code Relation Created_At Created_By",
}
REQUIRED = {"Students", "Charges", "Payments", "Allocations", "Adjustments"}
STARTER_TAB = "New_Data"

# Same rules as getOutstanding_, getPending and getCollections in the Apps Script code.
VIEWS = """
CREATE VIEW charge_status AS
SELECT c.*, COALESCE(p.paid, 0) AS paid, COALESCE(x.cancelled, 0) AS cancelled,
       c.amount - COALESCE(p.paid, 0) - COALESCE(x.cancelled, 0) AS remaining
FROM charges c
LEFT JOIN (SELECT charge_id, SUM(amount) AS paid FROM allocations
           WHERE allocation_id NOT LIKE 'VOID%' AND payment_id NOT LIKE 'VOID%' GROUP BY charge_id) p
       ON p.charge_id = c.charge_id
LEFT JOIN (SELECT charge_id, SUM(amount) AS cancelled FROM adjustments
           WHERE adjustment_id NOT LIKE 'VOID%' AND type = 'CANCELLED' GROUP BY charge_id) x
       ON x.charge_id = c.charge_id;

CREATE VIEW pending_charges AS
SELECT s.full_name, cs.* FROM charge_status cs LEFT JOIN students s USING (student_code)
WHERE cs.remaining > 0;

CREATE VIEW collections AS
SELECT p.*, substr(p.date, 1, 7) AS month, s.full_name
FROM payments p LEFT JOIN students s USING (student_code)
WHERE p.payment_id NOT LIKE 'VOID%' AND p.method <> 'VOID';

CREATE VIEW student_balances AS
SELECT s.student_code, s.full_name, s.batch, s.instructor, s.current_level, s.status, s.dues_state,
       COALESCE(c.charged, 0) AS charged, COALESCE(c.paid, 0) AS paid, COALESCE(a.waived, 0) AS waived,
       COALESCE(c.charged, 0) - COALESCE(c.paid, 0) - COALESCE(a.waived, 0) AS outstanding
FROM students s
LEFT JOIN (SELECT student_code, SUM(amount) AS charged, SUM(paid) AS paid
           FROM charge_status GROUP BY student_code) c USING (student_code)
LEFT JOIN (SELECT student_code, SUM(amount) AS waived FROM adjustments
           WHERE adjustment_id NOT LIKE 'VOID%' AND type IN ('LOST', 'CANCELLED')
           GROUP BY student_code) a USING (student_code);
"""


class ImportProblem(Exception):
    pass


def parse_columns(spec):
    """[(header, kind, optional)] where kind is '', '#', '@' or '%'."""
    out = []
    for word in spec.split():
        optional = word.endswith("?")
        word = word.rstrip("?")
        kind = word[-1] if word[-1] in "#@%" else ""
        out.append((word.rstrip("#@%"), kind, optional))
    return out


def clean(value, kind, where):
    """Turn one spreadsheet cell into the exact text or whole number the app expects."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return None if kind == "#" else ""
    if kind == "#":
        try:
            number = float(value)
        except (TypeError, ValueError):
            raise ImportProblem(f'{where}: "{value}" is not a number.') from None
        if not number.is_integer():
            raise ImportProblem(f'{where}: "{value}" is not a whole number.')
        return int(number)
    if isinstance(value, datetime):
        if kind == "%":
            return value.strftime("%Y-%m")
        return value.strftime("%Y-%m-%d") if kind == "@" else value.isoformat()
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    text = str(value).strip()
    if kind == "@":
        try:
            datetime.strptime(text, "%Y-%m-%d")
        except ValueError:
            raise ImportProblem(f'{where}: date "{text}" must be YYYY-MM-DD.') from None
    return text


def read_tab(ws, columns):
    rows = ws.iter_rows(values_only=True)
    header = [str(h).strip() if h is not None else "" for h in next(rows, ())]
    missing = [name for name, _, optional in columns if name not in header and not optional]
    if missing:
        raise ImportProblem(f'Tab "{ws.title}" is missing column(s): {", ".join(missing)}.')
    places = [(header.index(n) if n in header else None, n, k) for n, k, _ in columns]
    out = []
    for number, row in enumerate(rows, start=2):
        if all(v is None or str(v).strip() == "" for v in row):
            continue
        out.append([clean(row[i] if i is not None else None, k, f"{ws.title} row {number}, {n}")
                    for i, n, k in places])
    return out


def starter_data(ws):
    """New_Data tab: students plus what each owes. Same result as applyNewData() in FreshStart."""
    columns = [c for c in parse_columns(TABS["Students"]) if c[0] != "Dues_State"] + [("Owes", "#", False)]
    last_month = (date.today().replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
    students, charges = [], []
    for row in read_tab(ws, columns):
        *student, owes = row
        owes = owes or 0
        left = student[8] == "DROPPED"
        students.append(student + [("OPEN" if owes else "CLEARED") if left else ""])
        if owes:
            period = student[9][:7] if left else last_month
            charges.append([f"CHG-{len(charges) + 1:04d}", student[0], "OPENING", period, owes, f"{period}-05", "IMPORT"])
    return {"Students": students, "Charges": charges}


def check(data):
    """Stop on anything that would make the money wrong."""
    problems = []
    for tab, rows in data.items():
        seen = set()
        for row in rows:
            if row[0] in (None, ""):
                problems.append(f"{tab}: a row has no {parse_columns(TABS[tab])[0][0]}.")
            elif row[0] in seen:
                problems.append(f"{tab}: {row[0]} appears twice.")
            seen.add(row[0])
    for tab in ("Charges", "Payments", "Allocations", "Adjustments"):
        at = [c[0] for c in parse_columns(TABS[tab])].index("Amount")
        problems += [f"{tab}: {r[0]} has no Amount." for r in data.get(tab, []) if r[at] is None]
    codes = {r[0] for r in data["Students"]}
    for tab in ("Charges", "Payments", "Adjustments"):
        problems += [f"{tab}: {r[0]} is for unknown student {r[1]}." for r in data.get(tab, []) if r[1] not in codes]
    charge_ids = {r[0] for r in data.get("Charges", [])}
    payment_ids = {r[0] for r in data.get("Payments", [])}
    for a in data.get("Allocations", []):
        if str(a[0]).startswith("VOID") or str(a[1]).startswith("VOID"):
            continue
        if a[1] not in payment_ids:
            problems.append(f"Allocations: {a[0]} is for unknown payment {a[1]}.")
        if a[2] not in charge_ids:
            problems.append(f"Allocations: {a[0]} is for unknown charge {a[2]}.")
    if not codes:
        problems.append("There are no students in this file.")
    if problems:
        more = f"\n  ...and {len(problems) - 15} more" if len(problems) > 15 else ""
        raise ImportProblem("Problems found:\n  " + "\n  ".join(problems[:15]) + more)


def load_workbook_data(path):
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True)
    tabs = set(wb.sheetnames)
    if REQUIRED <= tabs:
        data = {t: read_tab(wb[t], parse_columns(TABS[t])) for t in TABS if t in tabs}
        return "full", data, sorted(tabs - set(TABS))
    if STARTER_TAB in tabs and not tabs & REQUIRED:
        return "starter", starter_data(wb[STARTER_TAB]), []
    raise ImportProblem(f"This does not look like the fee tracker. Missing tab(s): {', '.join(sorted(REQUIRED - tabs))}.")


def import_file(path, db_path=DB_PATH):
    kind, data, ignored = load_workbook_data(path)
    check(data)
    con = sqlite3.connect(db_path, isolation_level=None)
    try:
        con.execute("BEGIN IMMEDIATE")      # all or nothing: a failed import leaves the old copy intact
        try:
            old = con.execute("SELECT 1 FROM sqlite_master WHERE name = 'import_info'").fetchone()
            if old and kind == "starter" and con.execute("SELECT kind FROM import_info").fetchone()[0] == "full":
                raise ImportProblem("The database already holds the full sheet. The starter file would remove payments, so nothing was changed.")
            for type_, name in con.execute(
                    "SELECT type, name FROM sqlite_master WHERE type IN ('view', 'table') ORDER BY type DESC").fetchall():
                con.execute(f'DROP {type_} "{name}"')
            for tab, spec in TABS.items():
                cols = parse_columns(spec)
                body = ", ".join(f'"{n.lower()}" {"INTEGER" if k == "#" else "TEXT"}{" PRIMARY KEY" if i == 0 else ""}'
                                 for i, (n, k, _) in enumerate(cols))
                con.execute(f"CREATE TABLE {tab.lower()} ({body})")
                con.executemany(f"INSERT INTO {tab.lower()} VALUES ({','.join('?' * len(cols))})", data.get(tab, []))
            for table, col in (("charges", "student_code"), ("payments", "student_code"), ("payments", "date"),
                               ("allocations", "charge_id"), ("allocations", "payment_id"),
                               ("adjustments", "student_code"), ("adjustments", "charge_id")):
                con.execute(f"CREATE INDEX idx_{table}_{col} ON {table} ({col})")
            for statement in VIEWS.split(";"):
                if statement.strip():
                    con.execute(statement)
            con.execute("CREATE TABLE import_info (kind TEXT, source_file TEXT, imported_at TEXT)")
            con.execute("INSERT INTO import_info VALUES (?, ?, ?)",
                        (kind, Path(path).name, datetime.now().isoformat(" ", "seconds")))
            con.execute("COMMIT")
        except BaseException:
            con.execute("ROLLBACK")
            raise
    finally:
        con.close()
    return ignored


def open_readonly(db_path=DB_PATH):
    if not Path(db_path).exists():
        raise ImportProblem("No database yet. Run the import command first.")
    con = sqlite3.connect(f"{Path(db_path).resolve().as_uri()}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    return con


def show(rows, columns):
    rows = [[f"{v:,}" if isinstance(v, int) else str(v or "") for v in (r[c] for c in columns)] for r in rows]
    if not rows:
        print("  (none)")
        return
    widths = [max(len(x) for x in col) for col in zip(columns, *rows)]
    for line in [columns, *rows]:
        print("  " + "  ".join(x.ljust(w) for x, w in zip(line, widths)).rstrip())


def print_source(con):
    info = con.execute("SELECT * FROM import_info").fetchone()
    print(f"Copy of {info['source_file']}, imported {info['imported_at']}")
    if info["kind"] == "starter":
        print("NOTE: starter data only (students and opening dues). No payments are in this copy.")


def cmd_summary(con, _):
    one = lambda sql: con.execute(sql).fetchone()[0]
    for status, count in con.execute("SELECT status, COUNT(*) FROM students GROUP BY status"):
        print(f"  {status} students: {count}")
    print(f"  Students who owe: {one('SELECT COUNT(*) FROM student_balances WHERE outstanding > 0')}")
    print(f"  Total owed: Rs {one('SELECT COALESCE(SUM(outstanding), 0) FROM student_balances'):,}")
    print("Collected by month:")
    show(con.execute("SELECT month, COUNT(*) AS payments, SUM(amount) AS total FROM collections GROUP BY month ORDER BY month DESC LIMIT 12").fetchall(),
         ["month", "payments", "total"])
    wrong = con.execute("SELECT full_name, outstanding FROM student_balances WHERE outstanding < 0").fetchall()
    if wrong:
        print("CHECK THESE, balance is below zero:")
        show(wrong, ["full_name", "outstanding"])


def cmd_owed(con, _):
    rows = con.execute("SELECT * FROM student_balances WHERE outstanding > 0 ORDER BY outstanding DESC, full_name").fetchall()
    show(rows, ["student_code", "full_name", "current_level", "status", "outstanding"])


def cmd_student(con, args):
    rows = con.execute("SELECT * FROM student_balances WHERE instr(lower(full_name), lower(?)) OR student_code = ? ORDER BY full_name",
                       (args.name, args.name)).fetchall()
    show(rows, ["student_code", "full_name", "current_level", "status", "outstanding"])
    if len(rows) == 1:
        code = (rows[0]["student_code"],)
        print("Pending:")
        show(con.execute("SELECT * FROM pending_charges WHERE student_code = ? ORDER BY due_date", code).fetchall(),
             ["type", "period", "amount", "paid", "remaining"])
        print("Payments:")
        show(con.execute("SELECT * FROM collections WHERE student_code = ? ORDER BY date DESC", code).fetchall(),
             ["date", "amount", "method", "reference"])


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Fast local copy of the fee tracker sheet.")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("import", help="refresh the copy from a downloaded .xlsx").add_argument("file")
    sub.add_parser("summary", help="totals")
    sub.add_parser("owed", help="who owes how much")
    sub.add_parser("student", help="one student").add_argument("name")
    args = parser.parse_args()
    try:
        if args.command == "import":
            ignored = import_file(args.file)
            if ignored:
                print("Tabs not copied:", ", ".join(ignored))
        con = open_readonly()
        try:
            print_source(con)
            {"import": cmd_summary, "summary": cmd_summary, "owed": cmd_owed, "student": cmd_student}[args.command](con, args)
        finally:
            con.close()
    except (ImportProblem, OSError) as e:
        sys.exit(f"STOPPED: {e}")


if __name__ == "__main__":
    main()
