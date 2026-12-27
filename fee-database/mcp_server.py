"""MCP server: lets Claude answer fee questions from fees.db. Reading only, it cannot change anything."""
import os
import re
from datetime import date

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations

import fee_db

server = MCPServer(
    "abacus-fees",
    instructions=(
        "Read-only fee records of an abacus class, copied from its Google Sheet. Amounts are whole Indian rupees. "
        "Every answer has a 'source': tell the user how old the copy is, and pass on its 'warning' if there is one. "
        "Payments cannot be recorded here; that is done in the web app or Telegram bot."
    ),
)
read_only = server.tool(annotations=ToolAnnotations(read_only_hint=True, open_world_hint=False))


def query(work):
    """Open the copy, run work(fetch), and attach where the numbers came from."""
    try:
        con = fee_db.open_readonly(os.environ.get("FEE_DB") or fee_db.DB_PATH)
    except fee_db.ImportProblem as e:
        raise ToolError(str(e)) from None
    try:
        con.execute("BEGIN")        # one consistent picture, even if an import happens meanwhile
        fetch = lambda sql, *args: [dict(r) for r in con.execute(sql, args)]
        info = fetch("SELECT kind, source_file, imported_at FROM import_info")[0]
        source = {"file": info["source_file"], "imported_at": info["imported_at"]}
        if info["kind"] == "starter":
            source["warning"] = "Starter data only: students and opening dues. Payments and newer fees are NOT included."
        return {**work(fetch), "source": source}
    finally:
        con.close()


def check_month(month):
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
        raise ToolError(f'Month "{month}" must look like 2026-12.')


@read_only
def fee_summary() -> dict:
    """Overall picture: student counts by status, how many owe, total owed, and collections per month (latest 12)."""
    return query(lambda fetch: {
        "students_by_status": {r["status"]: r["n"] for r in fetch("SELECT status, COUNT(*) AS n FROM students GROUP BY status")},
        **fetch("SELECT COUNT(*) AS students_who_owe, COALESCE(SUM(outstanding), 0) AS total_owed "
                "FROM student_balances WHERE outstanding > 0")[0],
        "collected_by_month": fetch("SELECT month, COUNT(*) AS payments, SUM(amount) AS total FROM collections "
                                    "GROUP BY month ORDER BY month DESC LIMIT 12"),
    })


@read_only
def who_owes(minimum: int = 1) -> dict:
    """Every student who owes at least `minimum` rupees in total, biggest first. Includes students who left."""
    def work(fetch):
        rows = fetch("SELECT student_code, full_name, batch, current_level, status, outstanding FROM student_balances "
                     "WHERE outstanding >= ? ORDER BY outstanding DESC, full_name", max(minimum, 1))
        return {"count": len(rows), "total_owed": sum(r["outstanding"] for r in rows), "students": rows}
    return query(work)


@read_only
def find_students(name: str) -> dict:
    """Find students by any part of the name, words in any order, or by exact student code. Use this to get a student_code."""
    words = name.lower().split()
    if not words:
        raise ToolError("Give a name or a student code.")
    def work(fetch):
        match = " AND ".join(["instr(lower(full_name), ?) > 0"] * len(words))
        rows = fetch("SELECT student_code, full_name, batch, instructor, current_level, status, outstanding "
                     f"FROM student_balances WHERE ({match}) OR lower(student_code) = ? ORDER BY full_name",
                     *words, name.strip().lower())
        return {"count": len(rows), "students": rows}
    return query(work)


@read_only
def student_details(student_code: str) -> dict:
    """One student's balance, unpaid items and payments. Needs the exact student_code from find_students."""
    def work(fetch):
        found = fetch("SELECT * FROM student_balances WHERE student_code = ?", student_code)
        if not found:
            raise ToolError(f'No student with code "{student_code}". Use find_students first.')
        return {
            "student": found[0],
            "pending": fetch("SELECT type, period, due_date, amount, paid, cancelled, remaining FROM pending_charges "
                             "WHERE student_code = ? ORDER BY due_date", student_code),
            "payments": fetch("SELECT payment_id, date, amount, method, reference FROM collections "
                              "WHERE student_code = ? ORDER BY date DESC, payment_id DESC", student_code),
        }
    return query(work)


@read_only
def collections_for_month(month: str) -> dict:
    """Payments received in one month (format 2026-12), with the total and the total per method. Cancelled payments are left out."""
    check_month(month)
    def work(fetch):
        rows = fetch("SELECT payment_id, date, student_code, full_name, amount, method FROM collections "
                     "WHERE month = ? ORDER BY date, payment_id", month)
        by_method = {}
        for r in rows:
            by_method[r["method"]] = by_method.get(r["method"], 0) + r["amount"]
        return {"month": month, "total": sum(r["amount"] for r in rows), "by_method": by_method, "payments": rows}
    return query(work)


@read_only
def pending_for_month(month: str) -> dict:
    """Unpaid or part-paid fees belonging to one month (format 2026-12). Books and events have no month, so are left out."""
    check_month(month)
    def work(fetch):
        rows = fetch("SELECT student_code, full_name, type, amount, paid, cancelled, remaining FROM pending_charges "
                     "WHERE period = ? ORDER BY full_name", month)
        return {"month": month, "total": sum(r["remaining"] for r in rows), "pending": rows}
    return query(work)


if __name__ == "__main__":
    server.run()
