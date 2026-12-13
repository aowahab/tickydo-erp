# TickyOne P1 approval deadlines

**Approval routing → Edit deadlines** sets a time limit for a company's leave, payroll, or exit clearance reviews. Each limit takes a whole number of elapsed hours from 1 to 720. Enter zero to turn off the deadline for that workflow. A private company starts with deadlines off.

The [next increment](approval-escalation.md) provides an in-app alert for a company's designated escalation reviewer.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A01, C02, E01, E02, E03 · Company policy and deadlines | Verified locally | The company-scoped administrator saves per-workflow hours using its current revision. Ordinary HR or reviewer accounts cannot change the policy. SQLite tests exercise validation, all three workflows, turning off a deadline, and the audit event. | Business-hour calendars, escalation and delegation |
| E03, E04, E07 · Deadline calculation and scope | Verified locally in SQLite | Submission time anchors the first deadline. The final stage starts at the timestamp of the recorded first review. Requests created before the timestamp field use their scoped creation audit entry. Tests cover older records, fresh stage deadlines, and the absence of deadlines on final decision notices. | PostgreSQL execution and performance testing, recovery rehearsal, and formal acceptance |
| C03, E06 · Inbox experience | Verified locally | Mobile Chromium covers the sample overdue item, the **Overdue only** filter, a policy edit, and a new deadline after handoff. The oldest due tasks appear first among overdue tasks. | Wider accessibility and device checks |

## Try the sandbox

Open a fresh sandbox and choose **Inbox → Overdue only**. The Delta Foods leave request was created 30 hours earlier and has a 24-hour deadline. Other sample companies have newer requests. To change the result, select **Delta Foods**, open **Approval routing → Edit deadlines**, and set **Leave request hours** to 48. Open **Inbox** again to see the revised due date.

Deadlines are recalculated from recorded timestamps using the current company policy. When neither the creation timestamp nor a scoped creation audit entry is available, the Inbox leaves the due date blank. Private Inbox dates and status are refreshed when the workspace data reloads. Times shown in the Inbox use Asia/Dhaka. A missed deadline changes the display and sort order. Review authority, request state, and notification delivery follow their existing workflows.
