"""Start the MCP server as a real separate program, the way Claude does, and ask it questions."""
import asyncio
import json
import os
import sys
from pathlib import Path

import pytest
from mcp import Client, StdioServerParameters

import fee_db
import helpers

SERVER = Path(__file__).parents[1] / "mcp_server.py"


def ask(db, *calls):
    async def go():
        params = StdioServerParameters(command=sys.executable, args=[str(SERVER)], env={**os.environ, "FEE_DB": str(db)})
        async with Client(params) as client:
            tools = (await client.list_tools()).tools
            return tools, [await client.call_tool(name, args) for name, args in calls]
    return asyncio.run(asyncio.wait_for(go(), 60))


def answer(result):
    assert not result.is_error, result.content
    return json.loads(result.content[0].text)


@pytest.fixture
def db(tmp_path):
    fee_db.import_file(helpers.save(helpers.small(), tmp_path / "a.xlsx"), tmp_path / "t.db")
    return tmp_path / "t.db"


def test_answers(db):
    tools, results = ask(
        db, ("fee_summary", {}), ("who_owes", {}), ("find_students", {"name": "asha"}), ("find_students", {"name": "kumar RAVI"}),
        ("student_details", {"student_code": "TST1"}), ("collections_for_month", {"month": "2026-12"}),
        ("pending_for_month", {"month": "2026-11"}))
    assert len(tools) == 6 and all(t.annotations.read_only_hint for t in tools)
    summary, owes, asha, ravi, details, collected, pending = map(answer, results)
    assert (summary["students_who_owe"], summary["total_owed"]) == (1, 1500)
    assert summary["students_by_status"] == {"ACTIVE": 2, "DROPPED": 1}
    assert [s["student_code"] for s in owes["students"]] == ["TST1"]
    assert asha["count"] == 2 and ravi["students"][0]["student_code"] == "TST2"
    assert [p["remaining"] for p in details["pending"]] == [500, 1000]
    assert [p["payment_id"] for p in details["payments"]] == ["PAY-1"]
    assert (collected["total"], collected["by_method"]) == (700, {"CASH": 700})
    assert pending["total"] == 500
    assert summary["source"]["file"] == "a.xlsx" and "warning" not in summary["source"]


def test_bad_questions_get_clear_errors(db):
    before = db.read_bytes()
    _, results = ask(db, ("student_details", {"student_code": "NOPE"}), ("collections_for_month", {"month": "December"}),
                     ("pending_for_month", {"month": "2026-13"}), ("find_students", {"name": "  "}),
                     ("find_students", {"name": "x'; DROP TABLE students; --"}))
    assert [r.is_error for r in results] == [True, True, True, True, False]
    assert "find_students" in results[0].content[0].text and "2026-12" in results[1].content[0].text
    assert answer(results[4])["count"] == 0
    assert db.read_bytes() == before


def test_no_database_yet(tmp_path):
    _, [result] = ask(tmp_path / "none.db", ("fee_summary", {}))
    assert result.is_error and "Run the import command first" in result.content[0].text
