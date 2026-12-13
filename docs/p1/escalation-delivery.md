# TickyOne P1 escalation delivery queue

A local tenant-scoped job finds overdue approvals even if the escalation reviewer has not loaded their Inbox. It queues one job per eligible stage, reviewer, deadline, and selected channel. The company must enable the Email or SMS channel, and the escalation reviewer must opt in from **Notifications**. Approval permissions continue to come from the company and stage assignments.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A01, C02, E03 · Escalation delivery preferences | Verified locally | Reviewers set company-scoped preferences through the existing Notifications workflow. The same escalation rules supply the Inbox and the delivery job. The scanner runs without a browser. | Live Email/SMS and push providers, contact verification |
| E03, E04, E05 · Queue scope and revalidation | Verified locally in SQLite | `010-escalation-delivery` adds a job kind and defaults existing queue rows to decision alerts. Tests cover opt-in, duplicate scans, tenant scope, suppression after opt-out or a final decision, and preservation of ordinary decision jobs. | PostgreSQL validation, large-tenant scanning and rate limits, scheduled execution, retry and monitoring |
| C03, E06, E07 · Review experience | Verified locally | Mobile Chromium checks channel opt-in, a simulated scan, and queued and simulated statuses in both sandbox and private workspaces. | Wider accessibility review, recovery rehearsal, and phase acceptance |

## Local review

1. In a fresh sandbox choose **Delta Foods**. In **Approval routing**, assign **Leave request** to **Sample reviewer A** and set **Edit escalation** to **Sample reviewer B**.
2. In **Notifications**, select **Sample reviewer B** as the demo notification recipient and enable Email. Return to **Approval routing** and select **Scan overdue approvals**.
3. Open **Inbox** as **Demo reviewer B** to see **Email · queued**. **Simulate delivery** changes the status to **simulated**.
4. On a private synthetic SQLite fixture, use the same `HR_TENANT_SQLITE_FILE` as the app. Run `node scripts/tickyone-simulate-notifications.cjs sample-group --queue-only` to scan and insert jobs. Omit `--queue-only` to scan and simulate a batch of up to 100 queued jobs. Refresh Inbox to see status changes.

The simulator checks current reviewer access, assignment, deadline, unread state, and channel preference before processing. A queued alert can be suppressed if those conditions change. The library and CLI are tested against synthetic SQLite. The CLI can be invoked by an external scheduler. This build ships without a hosted schedule or real message delivery.
