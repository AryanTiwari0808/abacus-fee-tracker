"""Fake fee workbooks. Nothing here uses real students."""
import datetime as dt
import random

import openpyxl

import fee_db


def empty():
    return {tab: [] for tab in fee_db.TABS}


def student(code, name, status="ACTIVE"):
    return [code, name, "2016-01-02", "Batch 1", "Teacher", "2026-01-05", "Jr1", "Jr2", status, "", ""]


def small():
    """Small enough to check by hand. Asha owes 1500, Ravi Asha Kumar 0, Left Kid 0 (written off)."""
    d = empty()
    d["Students"] = [student("TST1", "Asha Patil"), student("TST2", "Ravi Asha Kumar"), student("TST3", "Left Kid", "DROPPED")]
    d["Charges"] = [
        ["CHG-1", "TST1", "TUITION", "2026-11", 1000, "2026-11-05", "X"],
        ["CHG-2", "TST1", "TUITION", "2026-12", 1000, "2026-12-05", "X"],
        ["CHG-3", "TST2", "BOOK", "Jr2", 775, "2026-11-10", "X"],
        ["CHG-4", "TST3", "OPENING", "2026-10", 400, "2026-10-05", "X"],
    ]
    d["Payments"] = [
        ["PAY-1", "TST1", "2026-11-06", 500, "UPI", 4012345678, 0, "o", ""],
        ["PAY-2", "TST2", "2026-12-01", 700, "CASH", "", 0, "o", ""],
        ["VOID_PAY-3", "TST1", "2026-12-02", 1000, "VOID", "", 0, "o", "VOID: mistake"],
    ]
    d["Allocations"] = [["ALC-1", "PAY-1", "CHG-1", 500], ["ALC-2", "PAY-2", "CHG-3", 700], ["VOID_ALC-3", "VOID", "CHG-2", 0]]
    d["Adjustments"] = [
        ["ADJ-1", "TST2", "CHG-3", "CANCELLED", 75, "discount", "o", "2026-12-01"],
        ["ADJ-2", "TST3", "", "LOST", 400, "gone", "o", "2026-12-01"],
        ["VOID_ADJ-3", "TST1", "CHG-2", "VOID", 0, "undone", "o", "2026-12-01"],
    ]
    return d


def random_data(seed):
    rnd, d = random.Random(seed), empty()
    month = lambda: f"2026-{rnd.randint(1, 12):02}"
    d["Students"] = [student(f"TST{i:03}", f"Kid {i}", rnd.choice(["ACTIVE", "ON_HOLD", "DROPPED"])) for i in range(40)]
    d["Charges"] = [[f"CHG-{i}", f"TST{rnd.randrange(40):03}", rnd.choice(["TUITION", "BOOK", "OPENING", "EVENT"]), month(),
                     rnd.choice([775, 1000, 2750]), month() + "-05", "X"] for i in range(250)]
    for i in range(150):
        charge, void = rnd.choice(d["Charges"]), rnd.random() < 0.15
        amount = rnd.randint(1, charge[4])
        d["Payments"].append([f"{'VOID_' * void}PAY-{i}", charge[1], month() + f"-{rnd.randint(1, 28):02}", amount,
                              "VOID" if void else "UPI", "", 0, "o", ""])
        d["Allocations"].append([f"{'VOID_' * void}ALC-{i}", "VOID" if void else f"PAY-{i}", charge[0], 0 if void else amount])
    for i in range(50):
        charge, kind = rnd.choice(d["Charges"]), rnd.choice(["LOST", "CANCELLED", "VOID"])
        void = kind == "VOID" or rnd.random() < 0.1
        d["Adjustments"].append([f"{'VOID_' * void}ADJ-{i}", charge[1], "" if kind == "LOST" else charge[0], kind,
                                 rnd.randint(1, 500), "r", "o", "2026-05-05"])
    return d


def save(data, path, skip=(), real_dates=False):
    """Write the workbook. real_dates: store dates as real date cells, as Google sometimes does."""
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for tab, rows in data.items():
        if tab in skip:
            continue
        ws, columns = wb.create_sheet(tab), fee_db.parse_columns(fee_db.TABS[tab])
        ws.append([c[0] for c in columns])
        for row in rows:
            row = list(row)
            for i, (_, kind, _) in enumerate(columns):
                if real_dates and kind in ("@", "%") and row[i]:
                    try:
                        row[i] = dt.datetime.strptime(row[i], "%Y-%m-%d" if kind == "@" else "%Y-%m")
                    except ValueError:
                        pass            # a book's period is a level name, not a month
            ws.append(row)
    wb.save(path)
    return path
