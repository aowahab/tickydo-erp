# TickyOne P1 overdue approval escalation

**Approval routing → Edit escalation** lets the company administrator choose one active reviewer to monitor overdue assigned approvals. The Inbox shows an escalation alert when the applicable leave, payroll, or exit clearance deadline expires. Requests routed to a named reviewer are eligible. Requests open to the company reviewer pool already appear as tasks for those reviewers. Escalation starts off for each company.

The [next increment](escalation-delivery.md) also queues opted-in Email and SMS jobs for those alerts.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A01, C02, E01, E02, E03 · Escalation settings | Verified locally | `009-approval-escalation` stores the company-scoped recipient. Settings require a current revision and an active company reviewer grant. SQLite tests cover unauthorized accounts and companies, stale edits, switching off, and the audit event. | Department-specific or multi-tier escalation policies and PostgreSQL validation |
| E03, E04, E07 · Inbox scope and dismissal | Verified locally in SQLite | The Inbox projects an alert only after the current stage is overdue. The alert exposes no decision actions and shares the existing subject-scoped read receipts. Tests cover separate reviewers, revoked access, a newly overdue final stage, and removal after a final decision. | Background alert delivery, monitoring and recovery rehearsal |
| C03, E06 · Sandbox review | Verified locally | Mobile Chromium covers role switching, overdue alert visibility, marking read, and approvals remaining with the assigned reviewer. | Wider accessibility and device coverage |

## Try the sandbox

1. In a fresh sandbox, select **Delta Foods**. Open **Approval routing → Edit routing** and set **Leave request** to **Sample reviewer A**.
2. Open **Edit escalation** and choose **Sample reviewer B**. The sample leave request is already past its default 24-hour deadline.
3. Open **Inbox** and switch **Demo reviewer** to **Sample reviewer B**. The card is labeled **Escalated** and can be marked read. Switch back to reviewer A to approve the request.

Alerts are calculated when the Inbox data loads or refreshes. They follow company grants, module availability, the current reviewer assignment, and the current stage deadline. A fresh stage deadline or a changed assignment can generate a new alert. Authorizing a reviewer to monitor overdue approvals leaves decision authority with the assigned stage reviewer. Email, SMS, and push escalation delivery remain outside this increment.
