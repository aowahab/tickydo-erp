# LossGuard AI

LossGuard AI helps Finance and Internal Audit teams at multi-company groups find financial leakage, investigate evidence, and verify cash or credit recoveries. Keep customer-facing navigation and branding specific to LossGuard AI.

## Current implementation and first commercial release

The `loss-guard-ai` branch serves a standalone dashboard at `https://lossguard-ai.vercel.app`. It supports CSV and XLSX uploads, six deterministic detection rules, source evidence, case editing, recovery tracking, a private PostgreSQL workspace, and a fictional demo. Demo edits stay in the browser tab. The Group workspace at `/lossguard/enterprise` includes configurable API and file pulls, signed webhook ingestion, supplier payment reconciliation, company-scoped OIDC access, separate approval, original-currency reporting, and approved-rate consolidation. The workspace also includes private encrypted evidence archiving and bilingual AI review support. Its public sample is fictional. Corporate sign-in and actual source connections require customer setup. See [LOSSGUARD_ENTERPRISE.md](LOSSGUARD_ENTERPRISE.md) for setup and source contracts.

Build the first commercial release around supplier payments in one group company. Reconcile purchase orders, goods receipts, supplier invoices, payments, bank statements, and credit notes. Deliver automated ingestion, evidence-backed case review, approval, and verified recovery reporting before expanding to other companies or loss categories.

## Target architecture

```mermaid
flowchart LR
    A["Banks, procurement, accounting, sales, inventory"] --> B["Read-only connectors"]
    B --> C["Ingestion queue and validation"]
    C --> D["Encrypted raw evidence storage"]
    C --> E["Canonical transactions in PostgreSQL"]
    E --> F["Reconciliation and versioned detection rules"]
    F --> G["Findings, cases and approvals"]
    D --> G
    G --> H["Company dashboards and group reporting"]
    I["Corporate SSO, scoped access and audit events"] -.-> G
    I -.-> H
```

Start with one backend API, PostgreSQL, private object storage, and a durable job queue. Run connector syncs, reconciliation, scans, and large exports in background workers. The Node.js implementation uses PostgreSQL for durable jobs, revision references, normalized records and case history. When configured, private object storage holds encrypted raw evidence. The database read path preserves access to older revisions. Keep connector, detection, case, and reporting logic separate so each can evolve without a service split.

Start enterprise deployment with a dedicated application environment and database for each customer group. Isolate companies within a group at the API, query, and job layers. Separate development, staging, production, and demo credentials and data. Keep the demo available with fictional data and isolate demo sessions from workspace authorization.

## Automated ingestion

| Method | Responsibilities |
| --- | --- |
| Read-only API | Perform an initial historical backfill, then incrementally fetch new and changed records. Track cursors, rate limits, and the last successful sync. |
| Webhook | Verify signatures, durably queue accepted events, and reconcile against a periodic pull to catch missed events. |
| Scheduled file feed | Read approved SFTP or storage exports automatically. Validate content and schema, compare control totals, and retain the original file as evidence. |
| On-premises connector | Use a customer-approved outbound connection where source data lives on a private network. Scope its access to authorized records and sources. |
| Manual upload | Keep CSV and XLSX as a fallback for initial onboarding, exceptions, and sources without automated feeds. |

During onboarding, confirm the source owner, supported feed, credential scope, company mapping, available history, and expected delivery schedule. Configure source field mappings once and version them when the upstream schema changes. Confirm bank feed availability with the customer and bank before promising direct integration.

Scope external IDs to the customer group, company, source connection, and record type. Preserve source revision, raw checksum, ingestion time, and mapping version. Checkpoint a batch after durable acceptance. Handle retries, duplicate deliveries, late records, corrections, and reversals without duplicating findings or discarding evidence. Quarantine invalid records with a visible reason. Show last success, data freshness, rejected records, and record counts and amounts by company, currency, and accounting period.

## Data model, matching, and evidence

- Model group, company, business unit, location, user membership, source connection, and sync run as separate entities. Store raw evidence references alongside normalized transactions.
- Normalize purchase orders, receipts, invoices, payments, bank entries, and credit notes first. Extend the model to discounts, refunds, and stock movements after the payment pilot.
- Store transactional money in integer minor units with the original currency. Preserve exchange rate, rate date, and reporting currency for consolidated totals. Apply tolerances and rounding consistently.
- Record match allocations between transactions. Handle partial and split payments, one-to-many settlements, bank fees, reversals, credit notes, and invoice references reused by different suppliers. Scope supplier and invoice matches by company and supplier identity.
- Start with duplicate payments, three-way purchase order–receipt–invoice matching, payment ledger–bank reconciliation, and unapplied supplier credit. Give rules a version, effective date, and configurable tolerance. Re-evaluate relevant records when evidence changes.
- Attach source records, calculation inputs, rule version, exposure, and match confidence to each finding. Use a stable finding ID and link overlapping findings so reporting counts a loss once.
- Use AI for candidate ranking and evidence summaries where it improves reviewer productivity. Keep financial calculations reproducible and require human approval for financial case decisions. Limit AI inputs to the evidence needed for the task and follow the customer's data-handling agreement.

## Case workflow, permissions, and reporting

Case states should cover New, Investigating, Confirmed, Awaiting approval, Partially recovered, Recovered, and Dismissed. Record the owner, priority, due date, notes, evidence, and reason for each closure. Require separate reviewer and approver roles for dismissal and recovery when the customer policy calls for it. Preserve case history and enforce valid transitions and concurrent-update checks at the API.

| Role | Access |
| --- | --- |
| Group CFO | Consolidated reporting and drill-down for authorized companies |
| Company Finance | Investigate assigned cases, reconcile transactions, and submit recovery evidence within its company scope |
| Procurement and Warehouse | Review assigned evidence and add responses within their authorized company, business unit, or location |
| Internal Audit | Examine evidence and activity, review cases, and approve decisions within assigned scope |
| Platform administrator | Manage connectors, group memberships, and rule settings. Case approval requires an explicitly assigned business role. |

Use corporate SSO through the customer's identity provider and honor its MFA policy. Resolve company membership server-side on every request, export, attachment, and job. Keep access scoped when an object reference is guessed or forwarded. Add audit events for sign-in, permission and connector changes, evidence access, rule edits, case transitions, approvals, and exports.

Distinguish **potential exposure**, **confirmed loss**, and **verified recovery**. A user-entered amount remains pending until an authorized reviewer links it to a bank credit, credited supplier balance, or approved ledger adjustment and approves it. Count only the settled amount and preserve any remaining balance. Reports should reconcile to case-level allocations, show their currency basis, and include company, period, category, status, and aging filters.

## Deployment and operations

- Store service credentials in a managed secret store. Use encrypted connections and private evidence storage. Issue scoped, time-limited attachment access after authorization.
- Agree with each customer on data location, retention, export, deletion, and evidence preservation before production onboarding. Verify backup restoration and agree on recovery time, allowable data loss, sync freshness, and incident escalation targets.
- Monitor sync lag, connector errors, rejected or stale batches, queue age, scan duration, and report failures. Alert through customer-approved channels with references that lead back to the authorized workspace.
- Use versioned schema migrations and validate them on representative staging data. Preserve existing case history, verify backfills and control totals, and plan for retry or rollback. Keep production financial records and customer credentials out of tests, logs, demo data, and repository documents.

## Delivery plan and acceptance gates

| Phase | Deliverable | Acceptance evidence |
| --- | --- | --- |
| Days 1–15 · Define pilot | One company, one payment process, authorized feeds, sample data, and business owners | Finance, Audit, and IT agree on source ownership, file or API availability, data handling, and pilot success measures |
| Days 16–45 · Connect and reconcile | Historical backfill, incremental sync, and the first payment and credit rules | Source record counts and amounts reconcile, replay does not create duplicates, and reviewers can trace findings to original records |
| Days 46–75 · Review and recover | Scheduled scans, owner assignment, approval, evidence, and CFO reporting | Finance can trace a finding through a verified recovery, and access tests cover company boundaries, attachments, and exports |
| Days 76–90 · Prove repeatability | Onboard a second company using reusable connector configuration | Group totals reconcile to scoped company reports, an operator can restore data, and support and escalation owners are identified |

Agree on measurable pilot targets with the customer before launch. Track feed coverage against eligible transactions, alert precision against reviewed findings, time from finding to decision, verified loss, and settled recovery. Compare review effort to the customer's baseline. Use verified results in the commercial proposal. Offer a paid pilot followed by an annual group license based on active companies, connector scope, and transaction volume.

## Repository guidance

- The current LossGuard frontend lives in `public/lossguard/`. The API routes are in `lib/router.js`, with the Vercel entry point at `api/index.js` and the local server in `server.js`.
- Extend the existing LossGuard importer, rules, and case service in `lib/lossguard-*.js` and `lib/lossguard.js`. Use `LOSSGUARD_STORE_DSN` for the dedicated production database. Use fictional records for demonstration and regression checks.
- Run `npm test` for code changes. For connectors and workflows, verify replay, partial failures, late and corrected records, and role boundaries through the normal API entry points. For deployment, check the branded dashboard, database health, and private route authorization with the target environment and commit.
- Record architecture changes in this file when they affect data ownership, access boundaries, ingestion contracts, detection evidence, recovery semantics, or release acceptance.
