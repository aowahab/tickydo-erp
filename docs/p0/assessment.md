# TickyOne P0 assessment | 12 December 2026

**Decision: retain the sandbox and Finance baseline. Defer real workforce data and multi-client rollout.** The current application separates companies in application logic. It has no tenant boundary in HR storage. A company filter test cannot establish independent customer isolation.

[AGENTS.md](../../AGENTS.md) is the sole master plan. This report records evidence against [the matrix](matrix.md). P0 remains in progress pending source reconciliation, external decisions and owner acceptance. No release or migration is authorised by this assessment.

## Evidence and reusable components

Compared GitHub main a7a5400 with docs/tickyone-master-blueprint 7eae000. Only the latter adds the root blueprint. No nested AGENTS.md, tracked CI workflow, versioned migration directory or dependency lockfile was found at those revisions.

- **U · Experience.** public/app.js links Finance to public/tickyone/index.html. The HR client in public/tickyone/app.js exposes company filters, headcount, base cost by department, employee search, written assessments, approvals, training, appraisal, payslip printing and overtime alerts. Sandbox fixtures use sessionStorage. Reuse the workflow prototypes and text-node rendering. The English client loads as one script. No bilingual catalogue, accessibility conformance or full browser regression result is established here.
- **H · People and access.** server.js and api/index.js dispatch POST /api/tickyone to hr/service.js independently of Finance sessions. The handler resolves configured key digests to HR, reviewer or employee and returns scoped data. public/tickyone/model.js implements visibility, application transitions, duplicate checks and maker/reviewer checks. Keep these rules as regression fixtures. Names and employee codes are inadequate permanent identities. The group role spans the store, permissions are coarse and events live in mutable workspace data. No SSO, MFA or independently retained audit history was established. [Pilot notes](pilot.md) document configuration without secrets.
- **F · Finance.** package.json declares Node 22+, pg, start, test and seed:demo. lib/router.js and lib/auth.js use shared password sessions, with open local development and deployed lockout when unconfigured. lib/db.js initialises SQLite or PostgreSQL and seeds the chart. lib/schema.js defines accounts, journal_entries, journal_lines, period_locks and number_ranges. Preserve transactional journal posting, minor-unit money handling, reversal and lock rules in lib/finance.js and lib/money.js. HR uses whole BDT with manual tax and deductions. No payroll posting or transfer to Finance was verified.
- **L · Legacy reconciliation.** NEXT_STEPS.md describes earlier Express and per-user authentication. These descriptions differ from the assessed Node HTTP implementation. No lunch or seat booking implementation was located in tracked main code. Obtain the original repository or export and before/after fixtures from the workplace owner before declaring parity. Preserve unanswered meal choices as distinct from explicit refusals.
- **T · Tests.** On Node v24.22.3, npm test passed four files. Running each directly with node --no-warnings confirmed 19 passing cases, zero failures. test/auth.test.js covers three credential/session checks, test/db.test.js three database URL selection checks, test/finance.test.js ten accounting cases and test/hr.test.js three synthetic cases covering restricted access, stale writes, employee lifecycle, separate approval and self-service. No live credentials, customer data or production writes were used. PostgreSQL parity, concurrent load, external APIs, disaster recovery, browser E2E, penetration testing, accessibility and policy correctness remain unverified in this assessment.
- **M · Storage and performance.** hr/service.js creates one hr_workspace row with revision and JSON content. Every mutation parses and rewrites the snapshot. Revision checks prevent stale commits but unrelated companies can contend. Run node docs/p0/measure.cjs from the root. Five warmups followed by twenty samples measured parse, one-company projection and full serialisation on synthetic minimal staff records across ten companies. Each projection returned exactly one tenth of the rows.

|Staff|JSON bytes|Lower median ms|
|---:|---:|---:|
|100|6,390|0.145|
|1,000|64,890|0.737|
|10,000|667,890|9.119|

The measurement excludes storage, network, concurrent updates and activity history. It demonstrates growth in snapshot size and processing work only. Do not use it as an SLA or capacity estimate.

## First reviewable P1 increment under section G

Start with E01/E03/E04/E05. Define immutable tenant, entity, site, department, subject and membership IDs within the existing modular application. Enforce tenant membership on the server and in storage. Route group totals through explicit grants. Keep Finance independent. Defer the launcher until permissions are enforceable. The first acceptance fixture should contain two tenants with identical company labels and staff codes, one group reviewer and one restricted employee.

|Regression gate|Required observation|Current evidence|
|---|---|---|
|Tenant separation|Only assigned rows appear in reads, writes, totals, files, jobs and exports|Company-level tests only|
|Maker/checker|An actor cannot release own pay, including after display-name changes|Role and name checks only|
|Concurrent writes|No lost records, duplicate payroll or unintended cross-company conflicts|Stale revision and duplicate pay covered separately|
|Legacy preservation|Equal headcounts, leave balances, net pay, journal balances, lunch choices and seat assignments|Finance unit tests only for journal totals, workplace source missing|
|Recovery|Restore isolated copy and reconcile every control total before cutover|Untested|

## Migration and rollback criteria

1. Data owners must inventory sources, retention, authoritative identifiers and legal constraints. Use synthetic fixtures for development. Never import sandbox records as real employees.
2. Design additive, versioned migrations and an explicit legacy-ID mapping. Preserve source IDs, UTC event chronology, payroll snapshots and historical company assignments. Quarantine ambiguous mappings for review.
3. Rehearse backup and restore in isolation. Compare source and destination counts, exact sums by company and month, and permission results. Require zero unexplained deltas and a signed recovery record.
4. Before any approved cutover, define the write freeze, change capture and rollback window. Retain the previous store. On discrepancy stop writes, reconcile intervening operations, switch back only after validation and retest the original workflows. No database change was made here.

## Decisions outstanding under section H

|Owner|Evidence needed before closure|
|---|---|
|Product and workplace|Confirm legacy sources, MVP boundary, pilot sites and acceptance criteria|
|IT and security|Verify hosting region, access policy, recovery targets, key custody and release controls. Vercel history shows main production and docs/tickyone-master-blueprint preview builds. Treat branch pushes as deployment-capable. vercel.json routes static public files and API requests. Exact provider settings remain unconfirmed.|
|HR, finance and legal|Approve calendars, overtime, proration, compensation, tax, statutory retention, privacy, data migration and reconciliation rules|
|Integration owners|Confirm SAP and Microsoft licences, sandbox API scopes, system of record and connector contracts|
|Commercial owner|Validate pricing, support costs, target dates and acceptance. Financial illustrations in F are hypothetical.|

No requirement is closed by this report. Record reviewed test evidence and the owner's decision before marking a phase complete.

## Follow-up source discovery | 13 December 2026

A read-only review identified two candidate implementations outside the TickyOne checkout. The staff-meal application contains an authenticated lunch API, a versioned database schema, settings, reports and an audit path. A second workplace prototype contains a seat board with booking and cancellation behavior and a browser-local store. The second prototype is evidence of the interface and workflow rules, while shared deployment and concurrency behavior remain unverified.

Keep lunch and seat migration separate from the new Notices, Directory, and Meeting rooms apps. Confirm the authoritative version for each workflow and obtain a synthetic fixture or approved redacted export before reconciliation. The [legacy parity checklist](legacy-parity.md) records the source questions and the tests needed. No source or user data was moved into TickyOne.
