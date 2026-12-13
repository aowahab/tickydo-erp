# TickyOne P1 two-stage approvals

**Approval routing** supports a first and final reviewer for leave, payroll, and exit clearance. Single-review workflows continue to work with their existing settings. The final reviewer requires an explicit first reviewer, and their subject IDs must differ. Both reviewers still require the company grant and cannot decide their own submissions.

The [next increment](approval-deadlines.md) adds configurable time limits per review stage and an overdue Inbox filter.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A01, C02, E01, E02, E03 · Sequential decisions | Verified locally | `007-final-approval` adds an optional company-scoped final reviewer. SQLite API tests cover leave, payroll, and exit clearance. A first positive review advances the Inbox task while preserving pending status. | Additional stages, escalation and delegation, conditional routing |
| E03, E04 · Separation of duties and transaction effects | Verified locally in SQLite | The server derives the active stage from the stored record and rule. Tests reject out-of-order approvals, duplicate reviewers, stale revision tokens, and repeat decisions by the first reviewer. The first review is audited and does not trigger a decision notification. | PostgreSQL verification, configuration history and formal acceptance |
| C03, E06, E07 · Demo and migration | Verified locally for the tested flows | Mobile Chromium covers the handoff in the sandbox and between separate private reviewer sessions. The migration is additive and retains existing one-stage routes. | Wider device testing and recovery rehearsal |

## Review in the sandbox

1. Select **Delta Foods** and open **Approval routing → Edit routing**.
2. Set **Leave request** to **Sample reviewer A** and **Final reviewer for Leave request** to **Sample reviewer B**.
3. Open **Inbox** as **Sample reviewer A** and choose **Complete first review**. The request stays pending.
4. Switch **Demo reviewer** to **Sample reviewer B**. The same request appears at **Final review**. Choose **Approve** to complete it.

Either assigned leave reviewer can reject when the request reaches their stage. Routing changes apply to pending records using the current rule. Changing only the final reviewer preserves a completed first review if the first-assignment identity still matches. Changing the first reviewer requires a first review by that reviewer. Selecting **One review** explicitly restores single-review behavior. Company setting changes and each completed stage are audited.
