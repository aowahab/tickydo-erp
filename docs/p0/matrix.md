# P0 traceability | 12 December 2026

[AGENTS.md](../../AGENTS.md) governs every clause, including examples and cross-cutting rules. Each row inherits the complete corresponding section. F is unnumbered and split here by paragraph. Phase numbers identify first relevant work and later dependencies in section G. No row constitutes owner acceptance.

Evidence codes point to [assessment](assessment.md). Planned means no qualifying implementation identified in tracked files and no test evidence. In progress means partial coverage only. Blocked means an external decision or source is needed for verification. The last column lists outstanding acceptance checks. Every domain also needs the shared A and E07 checks. The [local pilot review](../pilot-review.md) summarizes implementation evidence across P1–P3. P0 owner acceptance remains open.

|ID and domain|Phase|Status|Dependencies|Code and test evidence|Outstanding check|
|---|---|---|---|---|---|
|A01 People|P2–5|In progress|E01–05|H, T, [Directory](../p2/directory.md), [Two-stage approvals](../p1/two-stage-approvals.md), [Hiring pipeline](../p3/hiring-pipeline.md)|Verify hiring outcomes, effective-dated transfers, reporting lines, benefits, tax, probation, grievances, retirement and workforce planning|
|A02 Facilities|P2|In progress|E03|[Meeting rooms](../p2/meeting-rooms.md), [Lunch rosters and CSV](../p2/lunch.md), [Desk reservation reports](../p2/seat-booking.md), [Visitor reception](../p2/visitors.md), [Staff transport](../p2/transport.md)|Validate representative contention, QR visitor passes, office maps, physical occupancy, and hosted lunch scheduling.|
|A03 Workplace|P1–2|In progress|C02, E03|U, [Workspace](../p1/workspace.md), [Notices](../p2/notices.md), [Directory](../p2/directory.md), [Workplace overview and operational Inbox](../p2/workplace-overview.md)|Verify external alert delivery, tasks and workplace document access|
|A04 Procurement|P5|Planned|A05, D02|—|Reconcile requisition, supplier approval, PO, receipt and invoice|
|A05 Finance|P5–6|In progress|E01, E05|F, T|Verify AP/AR, bank matching, close, FX, tax and company separation|
|A06 Supply|P6|Planned|A04, E05|—|Reconcile lot movements, returns, warehouse balances and delivery|
|A07 Manufacturing|P6|Planned|A06|—|Trace BOM consumption to production output and quality holds|
|A08 Sales|P6|Planned|A05–06|—|Trace field order to fulfilment, invoice and collection|
|A09 Projects|P6|Planned|A01, A05|—|Reconcile time, approved costs, budget and billing|
|A10 IT|P2–6|In progress|E03|[Company Helpdesk and resolution targets](../p2/helpdesk.md), [Equipment allocation and return](../p2/assets.md)|Verify automatic ticket escalation, service calendars, and exit clearance links|
|A11 Legal|P5|Planned|A15, E04|—|Test restricted case files, signatures and expiry reminders|
|A12 GRC|P5|In progress|E04|H, U|Verify audit evidence integrity, risk ownership and corrective action closure|
|A13 Welfare|P6|Planned|A01, E04|—|Restrict medical records and verify claim approvals|
|A14 Learning and exam|P3–5|In progress|A01, B07|H, U, [Exam Studio](../p3/exam-studio.md), [Learning Hub and course certificates](../p3/learning-hub.md)|Verify live AI question drafts, rubric calibration and practical assessments|
|A15 Knowledge|P3|In progress|E03–05|[Policy Library, cited answers and employee acknowledgement](../p3/policy-library.md)|Verify attachments, connector permissions, retention and representative indexing|
|A16 Board|P5|Planned|A15, E04|—|Restrict board packs and record authorised resolutions|
|A17 ESG|P6|Planned|E05|—|Reconcile emissions factors and compliance evidence|
|A18 Innovation|P6|Planned|A07, A15|—|Track research approvals and product revisions through launch|
|A19 Shared services|P2–6|In progress|E01–03|[Company Helpdesk](../p2/helpdesk.md)|Verify service routing, cross-company grants and chargebacks|
|B01 AI|P3|In progress|B07|[Notice assistant](../p3/notice-assistant.md)|Evaluate live provider answers in Bangla and English and voice confirmation|
|B02 Orchestration|P3–7|In progress|B07, E03|[Notice assistant](../p3/notice-assistant.md)|Verify live provider routing, broader quotas and delegated tasks|
|B03 Cross-domain|P4–7|Planned|A01–04, B04|—|Require confirmation before cancelling seat or meal after approved leave|
|B04 Flow|P4|Planned|E03|—|Simulate thresholds and rollback published workflow versions|
|B05 Apps|P7|Planned|B04, E04|—|Isolate draft apps and validate publishing rights|
|B06 Analytics|P7|In progress|E05|U, F|Reconcile scoped KPIs, scheduled reports and scenario assumptions|
|B07 AI controls|P3|In progress|E04|[Notice assistant](../p3/notice-assistant.md), [Policy Library provider consent](../p3/policy-library.md), [AI operations](../p3/notice-assistant.md#ai-usage)|Verify provider retention and evaluation, broader redaction and approved data handling|
|C01 Portals|P1–8|In progress|E02–04|H, T, [Tenant organization](../p1/tenant-organization.md), [Member access](../p1/member-access.md)|Verify enterprise and external identities and privileged support controls|
|C02 Workspace|P1–2|In progress|A03, E03|U, H|Verify personal inbox, app launcher and authorised group summary|
|C03 Search and UX|P2–4|In progress|A15, E04|U, [Workspace search](../p1/workspace-search.md)|Check bilingual navigation, full keyboard and assistive-technology access, indexed search and offline conflicts|
|D01 Microsoft 365|P4|In progress|Licence, scopes|[L1 shortcuts](../p2/connected-apps.md)|Verify SSO, permitted sandbox data and revocation|
|D02 SAP|P4|In progress|System owner, API grants|[L1 shortcuts](../p2/connected-apps.md)|Map authoritative IDs and reconcile replayed events|
|D03 Optional providers|P4–8|Planned|D04, contracts|—|Validate selected devices and provider consent in sandbox|
|D04 Gateway|P4|In progress|E03–05|[L1 shortcuts](../p2/connected-apps.md)|Verify higher-level connector access, retries, dead letters and idempotency|
|E01 Hierarchy|P1|In progress|E05|H, T|Test distinct tenant IDs with identical company names and explicit consolidation|
|E02 Super Admin|P1|In progress|E01, E04|[Module admin](../p1/module-admin.md), [Tenant organization](../p1/tenant-organization.md), [Member access](../p1/member-access.md)|Verify platform-level tenant provisioning, billing and time-limited support grants|
|E03 Core|P1|In progress|E01, E04|H, F|Test SSO, server entitlements, reusable approvals, events and notifications|
|E04 Security|P1 onward|In progress|Identity, operations|H, F, T|Prove isolation across storage and APIs, MFA, retention, monitoring and restore|
|E05 Data|P1 onward|In progress|Data owners|H, F, M, [SQLite recovery](../p1/sqlite-recovery.md), [Local pilot review](../pilot-review.md)|Verify production database recovery, source migration totals and replay safety|
|E06 Architecture|P1–8|In progress|E03–05|U, H, F|Validate domain boundaries, workers, telemetry, localisation and scaling|
|E07 Done criteria|P0 onward|In progress|All rows|T, M|Add CI, security, accessibility, end-to-end and recovery evidence plus acceptance|
|F Strategy|P0–8|Planned|D01–04|—|Validate hybrid vs native fit and sector rules with pilot owners|
|F Revenue|P0–8|Planned|E02, cost model|—|Validate subscription assumptions, support cost and margins before quoting|
|F Marketplace|P8|Planned|B05, D04|—|Review partner grants, app approval and revocation|


## Exam extension traceability (15 December 2026)
| ID | Phase | Status | Dependencies | Outstanding evidence |
|---|---|---|---|---|
| EX-AI-01 | P3 | Planned | A14, B07 | Rubric draft scoring, independent review, calibration, provider failure and isolation tests |
| EX-SEC-01 | P3 | Planned | A14, E03 | Integrity modes, session limits, browser event tests |
| EX-SEC-02 | P3 | Planned | E04 | Managed client and OS capability matrix, external display and screen sharing tests |
| EX-SEC-03 | P3 | Planned | E04 | Consent, accommodations, human review, retention and appeals |
| EX-SEC-04 | P3 | Planned | E07 | Hosted load, recovery, compatibility and owner acceptance |

EX-AI-01 update: **In progress (unverified)**. Advisory score validator and unit tests authored; see [Exam Studio increment 1](../p3/exam-studio.md#ex-ai-01-increment-1-15-december-2026). No executed tests or integrated grading yet.

EX-AI-01 increment 2: **In progress (unverified)**. Migration 047 and optional structured question rubric API added; legacy rubrics retained. Provider integration, UI and migration/security tests outstanding.

EX-AI-01 increment 3: **In progress (unverified)**. Provider, reviewer API/UI, migration 048 and mock tests committed. No executed tests; privacy, provenance, idempotency and acceptance gates remain open.
