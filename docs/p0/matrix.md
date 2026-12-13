# P0 traceability | 12 December 2026

[AGENTS.md](../../AGENTS.md) governs every clause, including examples and cross-cutting rules. Each row inherits the complete corresponding section. F is unnumbered and split here by paragraph. Phase numbers identify first relevant work and later dependencies in section G. No row constitutes owner acceptance.

Evidence codes point to [assessment](assessment.md). Planned means no qualifying implementation identified in tracked files and no test evidence. In progress means partial coverage only. Blocked means an external decision or source is needed for verification. The last column lists outstanding acceptance checks, all unverified. Every domain also needs the shared A and E07 checks. Local P1 implementation evidence for E01, E03, E04 and E05 is recorded in [P1 foundation](../p1/foundation.md). P0 owner acceptance remains open.

|ID and domain|Phase|Status|Dependencies|Code and test evidence|Outstanding check|
|---|---|---|---|---|---|
|A01 People|P2–5|In progress|E01–05|H, T|Verify effective-dated transfers, reporting lines, benefits, tax, approved hiring, probation, grievances, retirement and workforce planning|
|A02 Facilities|P2|Blocked|Legacy source, E03|L|Replay lunch yes/no/unanswered, cutoffs and seat conflicts before migration|
|A03 Workplace|P1–2|In progress|C02, E03|U|Launch only entitled apps, deliver notices and track tasks|
|A04 Procurement|P5|Planned|A05, D02|—|Reconcile requisition, supplier approval, PO, receipt and invoice|
|A05 Finance|P5–6|In progress|E01, E05|F, T|Verify AP/AR, bank matching, close, FX, tax and company separation|
|A06 Supply|P6|Planned|A04, E05|—|Reconcile lot movements, returns, warehouse balances and delivery|
|A07 Manufacturing|P6|Planned|A06|—|Trace BOM consumption to production output and quality holds|
|A08 Sales|P6|Planned|A05–06|—|Trace field order to fulfilment, invoice and collection|
|A09 Projects|P6|Planned|A01, A05|—|Reconcile time, approved costs, budget and billing|
|A10 IT|P2–6|Planned|E03|—|Verify ticket escalation, SLA and controlled asset return|
|A11 Legal|P5|Planned|A15, E04|—|Test restricted case files, signatures and expiry reminders|
|A12 GRC|P5|In progress|E04|H, U|Verify audit evidence integrity, risk ownership and corrective action closure|
|A13 Welfare|P6|Planned|A01, E04|—|Restrict medical records and verify claim approvals|
|A14 Learning and exam|P3–5|In progress|A01, B07|H, U|Test approved question versions, MCQ, moderated grading and course completion|
|A15 Knowledge|P3|Planned|E03–05|—|Check document version access and citation freshness|
|A16 Board|P5|Planned|A15, E04|—|Restrict board packs and record authorised resolutions|
|A17 ESG|P6|Planned|E05|—|Reconcile emissions factors and compliance evidence|
|A18 Innovation|P6|Planned|A07, A15|—|Track research approvals and product revisions through launch|
|A19 Shared services|P6|Planned|E01–03|—|Verify service routing, cross-company grants and chargebacks|
|B01 AI|P3|Planned|B07|—|Evaluate Bangla and English answers and voice confirmation|
|B02 Orchestration|P3–7|Planned|B07, E03|—|Verify provider routing, budget limits, fallback and delegated tasks|
|B03 Cross-domain|P4–7|Planned|A01–04, B04|—|Require confirmation before cancelling seat or meal after approved leave|
|B04 Flow|P4|Planned|E03|—|Simulate thresholds and rollback published workflow versions|
|B05 Apps|P7|Planned|B04, E04|—|Isolate draft apps and validate publishing rights|
|B06 Analytics|P7|In progress|E05|U, F|Reconcile scoped KPIs, scheduled reports and scenario assumptions|
|B07 AI controls|P3|Planned|E04|—|Verify retrieval permissions, redaction, independent approval and logs|
|C01 Portals|P1–8|In progress|E02–04|H, T|Separate workforce, external and privileged identities|
|C02 Workspace|P1–2|In progress|A03, E03|U, H|Verify personal inbox, app launcher and authorised group summary|
|C03 Search and UX|P2–4|In progress|A15, E04|U|Check bilingual navigation, keyboard access, scoped search and offline conflicts|
|D01 Microsoft 365|P4|Blocked|Licence, scopes|—|Verify permitted sandbox data and revocation|
|D02 SAP|P4|Blocked|System owner, API grants|—|Map authoritative IDs and reconcile replayed events|
|D03 Optional providers|P4–8|Planned|D04, contracts|—|Validate selected devices and provider consent in sandbox|
|D04 Gateway|P4|Planned|E03–05|—|Verify per-level access, retries, dead letters and idempotency|
|E01 Hierarchy|P1|In progress|E05|H, T|Test distinct tenant IDs with identical company names and explicit consolidation|
|E02 Super Admin|P1|Planned|E01, E04|—|Verify tenant provisioning, entitlements and time-limited support grants|
|E03 Core|P1|In progress|E01, E04|H, F|Test SSO, server entitlements, reusable approvals, events and notifications|
|E04 Security|P1 onward|In progress|Identity, operations|H, F, T|Prove isolation across storage and APIs, MFA, retention, monitoring and restore|
|E05 Data|P1 onward|In progress|Data owners|H, F, M|Verify versioned contracts, tenant keys, migration totals and replay safety|
|E06 Architecture|P1–8|In progress|E03–05|U, H, F|Validate domain boundaries, workers, telemetry, localisation and scaling|
|E07 Done criteria|P0 onward|In progress|All rows|T, M|Add CI, security, accessibility, end-to-end and recovery evidence plus acceptance|
|F Strategy|P0–8|Planned|D01–04|—|Validate hybrid vs native fit and sector rules with pilot owners|
|F Revenue|P0–8|Planned|E02, cost model|—|Validate subscription assumptions, support cost and margins before quoting|
|F Marketplace|P8|Planned|B05, D04|—|Review partner grants, app approval and revocation|
