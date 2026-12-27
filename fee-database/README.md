# Fee database

A fast, read-only copy of the fee tracker Google Sheet (`fees.db`) and an MCP server that lets Claude read it.
The Google Sheet stays the master. Record payments only in the web app or Telegram bot.

**Refresh the copy:** in Google Sheets choose File > Download > Microsoft Excel (.xlsx), then in this folder run

    .venv\Scripts\python fee_db.py import "C:\path\to\downloaded.xlsx"

**Run the tests** (fake data only):

    .venv\Scripts\python -m pytest

**Rebuild the virtual environment** if `.venv` is ever deleted:

    python -m venv .venv
    .venv\Scripts\python -m pip install -r requirements.txt

`fees.db` holds children's names and birth dates. Do not share or upload it.
