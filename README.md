# Abacus fee tracker

A fee management system for an abacus coaching class, built on Google Apps Script with a Google Sheet as its database.
It tracks students, monthly fees, payments, discounts, levels and competition events. It is used through a web dashboard and a Telegram bot.

**[Try the live demo](https://aryantiwari0808.github.io/abacus-fee-tracker/demo/)**: the real app code running in your browser, with made-up students.

![Phone dashboard with demo data](new-design-screenshots/1-phone-old-vs-new.png)

| Folder | What it is |
|---|---|
| `abacus-fee-system/` | The app: Apps Script backend, web dashboard, Telegram bot and tests |
| `fee-database/` | A read-only SQLite copy of the Sheet, with an MCP server so Claude can answer questions about fees |
| `demo/` | The live demo page |
| `ui-preview/` | Runs the dashboard on your own computer with made-up students: `node ui-preview/server.js` |

All names in the tests and screenshots are made up. Student records, keys and one-time data scripts are not in this repo.
Keys are stored in Apps Script's Script Properties (`GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`), never in the code.
`Tests.js` must not be uploaded to the live Apps Script project; `.claspignore` keeps it out.
