# Tickydo ERP - Finance (FI)

A working, SAP S/4HANA-style Finance module: chart of accounts, double-entry journal with
document numbers and reversals, period locking, and the core financial reports.

## What it does

| Area | Features |
|---|---|
| Chart of Accounts | G/L accounts by type (Asset, Liability, Equity, Revenue, Expense) and reporting category; create, edit, deactivate |
| Journal | Balanced double-entry postings, 10-digit document numbers (from 1000000000), posting vs document date |
| Corrections | Documents are never edited or deleted. A **reversal** posts a mirror document and marks the original *Reversed* |
| Period control | Lock any month to block posting and reversal dated inside it |
| Reports | Trial Balance (opening / movement / closing), General Ledger (running balance), Income Statement, Balance Sheet; CSV export and print |
| Dashboard | Cash balance, month and fiscal-year results, six-month trend, recent postings |

Every report is built from the same journal lines, and the Trial Balance and Balance Sheet
show a **Balanced** check so any inconsistency is visible immediately.

## Run locally

Requires Node 22+. No install step is needed locally (SQLite is built into Node 22).

```bash
npm run seed:demo   # optional: loads ~30 sample postings
npm start           # http://localhost:3000
npm test            # backend logic tests
```

Local mode stores data in `data/erp.db` and has no login. Set `APP_PASSWORD` to require one.

## LossGuard AI

Open `/lossguard` to explore the fictional demo or sign in to the ERP workspace. Download the
CSV template or sample from **Import data**. Upload a UTF-8 CSV or the first sheet of an Excel
`.xlsx` file. Use BDT, the column names shown in the import dialog, and a stable record ID
within each row type. Exact reimports are skipped. An existing record ID with changed data
cancels the import so earlier evidence remains intact.

The scan flags repeated supplier payments, payments above approval, prices above a supplied
benchmark, discounts above approval, stock discrepancies, and overdue supplier credit balances.
Each case includes the source rows, the calculation behind the exposure, and an activity trail.
Review the evidence before counting a potential exposure as recovered. Assign an owner,
record recovery amounts and notes, and close or dismiss the case from the queue. Run another
scan when supplier credits become overdue after an import.

Set `LOSSGUARD_STORE_DSN` to a pooled Postgres URL to give LossGuard its own database.
The tables initialize on first use. `GET /api/lossguard/health` checks connectivity without
returning workspace data.

## Deploy on Vercel

1. Push this project to the GitHub repo connected to the Vercel project.
2. In Vercel, add a Postgres database (Storage / Marketplace, e.g. Neon) and connect it to the
   project. This sets `DATABASE_URL` / `POSTGRES_URL` automatically (a custom prefix such as `MY_TICKYDO_` is also recognised).
   `GET /api/health` confirms the database connection. Tables and the chart of
   accounts are created on first request.
3. In Project Settings > Environment Variables, set:
   - `APP_PASSWORD` - the sign-in password (**required**: without it the deployed app refuses all data requests)
   - `APP_USERNAME` - optional; when set, sign-in asks for this username as well
   - `SESSION_SECRET` - a long random string
   - optional: `COMPANY_NAME` (default `Tickydo`), `FISCAL_YEAR_START_MONTH` (default `7`, i.e. July), `APP_TIMEZONE` (default `Asia/Dhaka`)
4. Redeploy.

Do **not** run `seed:demo` against production; it refuses to run on Postgres unless forced.

## Design notes

- **Money is stored as integer paisa**, never floats, so totals always reconcile exactly.
- **Balance is enforced twice**: in the posting logic (debits must equal credits, accounts must
  exist, be active and postable, period must be open) and by database CHECK constraints on each line.
- **Same SQL on both databases**: SQLite locally, Postgres on Vercel, through one small adapter (`lib/db.js`).
- **Fail-closed auth**: on Vercel with no `APP_PASSWORD`, the API returns 401/503 instead of exposing data.
  Sessions use an HMAC-signed, HttpOnly, SameSite=Strict cookie; write requests must be JSON.
- **No year-end close yet**: the Balance Sheet shows cumulative profit/loss as a separate equity line.

## API

All routes are under `/api`, JSON in and out.

| Method | Path | Purpose |
|---|---|---|
| GET | `/dashboard`, `/settings` | Overview data, company and fiscal settings |
| GET / POST | `/accounts` | List / create G/L accounts |
| PATCH | `/accounts/:code` | Edit, activate or deactivate |
| GET / POST | `/journal` | List / post a document |
| GET | `/journal/:docNo` | One document with lines |
| POST | `/journal/:docNo/reverse` | Reverse a document |
| GET | `/periods` | Periods with document counts and lock status |
| POST | `/periods/:YYYY-MM/lock` or `/unlock` | Lock or unlock a month |
| GET | `/reports/trial-balance`, `/reports/ledger`, `/reports/income-statement`, `/reports/balance-sheet` | Reports (`from`, `to`, `asOf`, `account` query params) |

Example posting:

```json
POST /api/journal
{ "postingDate": "2026-11-05", "headerText": "Office rent",
  "lines": [ { "account": "510200", "debit": "85000" },
             { "account": "100200", "credit": "85000" } ] }
```

## Not built yet

Accounts payable / receivable sub-ledgers (vendors, customers, invoices), year-end closing,
multi-currency, user roles and an audit log, bank reconciliation, and Controlling (cost centres).
The journal and period foundations here are what those modules post into.
