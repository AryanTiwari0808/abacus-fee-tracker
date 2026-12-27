import json
import shutil
import sqlite3
import subprocess
from pathlib import Path

import openpyxl
import pytest

import fee_db
import helpers

APP = Path(__file__).parents[2] / "abacus-fee-system"


def rows(db, sql):
    con = fee_db.open_readonly(db)
    try:
        return [tuple(r) for r in con.execute(sql)]
    finally:
        con.close()


BALANCES = "SELECT student_code, outstanding FROM student_balances ORDER BY 1"


@pytest.mark.parametrize("real_dates", [False, True])
def test_small_workbook_by_hand(tmp_path, real_dates):
    db = tmp_path / "t.db"
    fee_db.import_file(helpers.save(helpers.small(), tmp_path / "a.xlsx", real_dates=real_dates), db)
    assert rows(db, BALANCES) == [("TST1", 1500), ("TST2", 0), ("TST3", 0)]
    assert rows(db, "SELECT month, SUM(amount) FROM collections GROUP BY 1 ORDER BY 1") == [("2026-11", 500), ("2026-12", 700)]
    assert rows(db, "SELECT reference FROM payments WHERE payment_id = 'PAY-1'") == [("4012345678",)]
    assert rows(db, "SELECT period, due_date FROM charges WHERE charge_id = 'CHG-1'") == [("2026-11", "2026-11-05")]


JS = r"""
const fs = require('fs'), vm = require('vm');
const D = JSON.parse(fs.readFileSync(0));
const src = ['Config', 'Students', 'Charges', 'Reports'].map(n => fs.readFileSync(process.argv[1] + '/' + n + '.js', 'utf8')).join('\n');
const c = vm.createContext({ D });
vm.runInContext(src + `
;getAllRows_ = n => D[n]; assertOwner_ = () => 'test';
out = JSON.stringify({
  balances: D.Students.map(r => [r[0], getOutstanding_(r[0])]),
  pending: getPending().map(p => [p.charge_id, p.outstanding]),
  collected: getCollections().map(p => [p.payment_id, p.amount])
});`, c);
console.log(c.out);
"""


@pytest.mark.skipif(not shutil.which("node") or not APP.exists(), reason="needs node and the app code")
@pytest.mark.parametrize("seed", range(10))
def test_same_answers_as_the_real_app_code(tmp_path, seed):
    data, db = helpers.random_data(seed), tmp_path / "t.db"
    fee_db.import_file(helpers.save(data, tmp_path / "a.xlsx", real_dates=bool(seed % 2)), db)
    run = subprocess.run(["node", "-e", JS, str(APP)], input=json.dumps(data), capture_output=True, text=True)
    assert run.returncode == 0, run.stderr
    app = {k: sorted(map(tuple, v)) for k, v in json.loads(run.stdout).items()}
    assert rows(db, BALANCES) == app["balances"]
    assert sorted(rows(db, "SELECT charge_id, remaining FROM pending_charges")) == app["pending"]
    assert sorted(rows(db, "SELECT payment_id, amount FROM collections")) == app["collected"]


def set_cell(tab, row, col, value):
    return lambda d: d[tab][row].__setitem__(col, value)


@pytest.mark.parametrize("damage, message", [
    (lambda d: d["Payments"].append(d["Payments"][0]), "PAY-1 appears twice"),
    (set_cell("Charges", 0, 4, "abc"), "is not a number"),
    (set_cell("Charges", 0, 4, 10.5), "not a whole number"),
    (set_cell("Charges", 0, 4, None), "has no Amount"),
    (set_cell("Charges", 0, 1, "NOPE"), "unknown student"),
    (set_cell("Allocations", 0, 1, "PAY-9"), "unknown payment"),
    (set_cell("Allocations", 0, 2, "CHG-9"), "unknown charge"),
    (set_cell("Payments", 0, 2, "6/11/2026"), "must be YYYY-MM-DD"),
])
def test_bad_file_is_refused_and_old_copy_kept(tmp_path, damage, message):
    db = tmp_path / "t.db"
    fee_db.import_file(helpers.save(helpers.small(), tmp_path / "good.xlsx"), db)
    data = helpers.small()
    damage(data)
    with pytest.raises(fee_db.ImportProblem, match=message):
        fee_db.import_file(helpers.save(data, tmp_path / "bad.xlsx"), db)
    assert rows(db, "SELECT source_file FROM import_info") == [("good.xlsx",)]
    assert rows(db, BALANCES)[0] == ("TST1", 1500)


def test_crash_while_writing_keeps_old_copy(tmp_path, monkeypatch):
    db, file = tmp_path / "t.db", helpers.save(helpers.small(), tmp_path / "a.xlsx")
    fee_db.import_file(file, db)
    monkeypatch.setattr(fee_db, "VIEWS", "CREATE VIEW broken AS SELEKT")
    with pytest.raises(sqlite3.OperationalError):
        fee_db.import_file(file, db)
    assert rows(db, BALANCES)[0] == ("TST1", 1500)


def test_tabs(tmp_path):
    db = tmp_path / "t.db"
    fee_db.import_file(helpers.save(helpers.small(), tmp_path / "a.xlsx", skip=["Prospects", "Event_Entries"]), db)
    assert rows(db, "SELECT COUNT(*) FROM prospects") == [(0,)]
    with pytest.raises(fee_db.ImportProblem, match="Payments"):
        fee_db.import_file(helpers.save(helpers.small(), tmp_path / "b.xlsx", skip=["Payments"]), db)


def test_starter_file(tmp_path):
    wb = openpyxl.Workbook()
    wb.active.title = "New_Data"
    wb.active.append("Student_Code Full_Name DOB Batch Instructor Admission_Date Start_Level Current_Level Status Drop_Date Owes".split())
    wb.active.append(["TST1", "Asha", None, None, "T", "2026-01-05", "Jr1", "Jr1", "ACTIVE", None, 1200])
    wb.active.append(["TST2", "Left", None, None, "T", "2026-01-05", "Jr1", "Jr1", "DROPPED", "2026-08-09", 300])
    wb.save(tmp_path / "start.xlsx")
    db = tmp_path / "t.db"
    fee_db.import_file(tmp_path / "start.xlsx", db)
    assert rows(db, BALANCES) == [("TST1", 1200), ("TST2", 300)]
    assert rows(db, "SELECT period FROM charges WHERE student_code = 'TST2'") == [("2026-08",)]
    fee_db.import_file(helpers.save(helpers.small(), tmp_path / "full.xlsx"), db)
    with pytest.raises(fee_db.ImportProblem, match="would remove payments"):
        fee_db.import_file(tmp_path / "start.xlsx", db)


def test_database_opens_read_only(tmp_path):
    db = tmp_path / "t.db"
    fee_db.import_file(helpers.save(helpers.small(), tmp_path / "a.xlsx"), db)
    con = fee_db.open_readonly(db)
    with pytest.raises(sqlite3.OperationalError, match="readonly"):
        con.execute("DELETE FROM payments")
    con.close()
