# TickyOne P1 company approval routing

A company-scoped module administrator can assign one eligible reviewer per company and workflow for leave, payroll, and exit clearance. The default permits any active reviewer with the company's reviewer grant. A rule applies immediately to pending and future records, and reviewers still need the underlying company and app permissions.

The [next increment](two-stage-approvals.md) adds an optional final reviewer.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A01, C02, E01, E02, E03 · Company approval routing | Verified locally | **Approval routing** lists the company's active reviewers. `006-approval-routing` stores a rule by tenant, company, and workflow. SQLite API tests exercise leave approval, payroll release, exit settlement, and separate company and tenant scopes. | Multi-stage approvals, backups and delegation, department and threshold routing |
| E04, E07 · Permission enforcement and audit | Verified locally in SQLite | Both Inbox actions and the write API enforce assignment. Existing maker-checker checks remain in force. Changes use the company revision and write an audit event. Tests cover stale edits, no-op saves, revoked access, and assignment to the person who submitted the request. | PostgreSQL validation, rule-history views and export, recovery rehearsal, and phase acceptance |
| C03, E06 · Mobile workspace | Verified locally | Mobile Chromium covers editing the rule, switching demo reviewers, and verifying separate private reviewer sessions. | Wider accessibility and device review |

## Try the sandbox

1. Select **Delta Foods** in the company filter and open **Approval routing**.
2. Choose **Edit routing** and set **Leave request** to **Sample reviewer B**.
3. Open **Inbox**. With **Sample reviewer A** selected, the pending leave task is absent. Switch **Demo reviewer** to **Sample reviewer B** to see and approve it.

The routing controls assign approval authority. The existing role rules determine who can read the corresponding HR records. If a selected reviewer is disabled, loses their grant, or is the request's submitter, a company administrator can assign another reviewer or restore the company reviewer pool. Routing never falls back automatically. Existing Inbox decisions and opted-in decision notifications continue through their usual paths. Sandbox routing resets on reload. The database migration is additive. Restoring the default rule removes the assignment.
