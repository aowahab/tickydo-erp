# TickyOne P1 approval notifications

The fourth P1 increment queues optional Email and SMS jobs when a reviewer decides a leave request, payroll release, or exit clearance. The job goes to the original submitter's stable subject ID. Existing in-app decision notices remain available, including employees' notices about their own leave.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A03, C02, E01, E03 · Company notification settings and preferences | Verified locally | **Module settings** controls company channels. **Notifications** lets an HR user or employee opt in using their company grant. Company and user settings default to off in the private workspace. SQLite tests cover access and defaults. | Corporate contact verification, user identity integration, push |
| E03, E04, E05 · Durable queue and eligibility | Verified locally in SQLite | `004-notifications` stores queue status without contact addresses or message text. The decision, audit entry, and jobs commit together. Tests cover rollback on a queue error, retry without duplication, tenant scope, opt-out suppression, and preservation of in-app notices. | Live provider integration, PostgreSQL testing, retention and monitoring |
| E06, E07 · Local review and delivery simulation | Verified locally | Mobile Chromium covers settings, opt-in, decision, and visible simulated status. `tickyone-simulate-notifications.cjs` processes a batch of up to 100 jobs for a specified synthetic tenant; repeat until no jobs remain. It checks the current company settings, module, subject, grant, and preference before marking each job simulated or suppressed. | Provider acceptance and delivery receipts, retry policies for provider errors, and rollout authorization |

## Local review

1. Open the sandbox and choose **Notifications**. Under **Delta Foods**, choose **Edit preferences** and enable **Email**. The sandbox starts with company channels available so this step only needs a personal opt-in.
2. Set the company filter to **Delta Foods**, open **Inbox**, and approve the sample leave request. The decision shows **Email · queued**.
3. Choose **Simulate delivery**. The status changes to **Email · simulated**. The sandbox stores settings and queue state in memory until the page reloads.
4. For a private synthetic SQLite environment, enable company channels through a scoped module-admin account, enable the same channels from the submitting account, then approve with a separate reviewer. Run `node scripts/tickyone-simulate-notifications.cjs sample-group` with the same `HR_TENANT_SQLITE_FILE`. Refresh the submitter's Inbox to see the status.

The simulator performs database updates only. No provider credentials, contact addresses, or real email/SMS delivery are configured. Migration `004-notifications` is additive. Use a separate pre-change database backup for rollback rehearsal.
