# TickyOne P1 notification operations

The local notification simulator can run on a fixed interval. Each cycle scans and processes its batch in one SQLite transaction. A separate, tenant-scoped run ledger records completion or a rolled-back failure. Company administrators can review aggregate queue activity in **Delivery monitor**.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| E03, E05, E06 · Recurring job and execution evidence | Verified locally | `--watch` runs the local queue worker serially, with a pause between cycles and graceful shutdown on SIGINT or SIGTERM. `--history` reads the last 20 runs for the selected tenant. SQLite tests force a failure and verify that pending jobs remain retryable. | Hosted scheduling, PostgreSQL worker validation, escalation retry and provider reconciliation |
| C01, E01, E02, E04 · Company delivery monitoring | Verified locally | The module-admin workspace shows aggregate counts by kind, channel, and status and the oldest queued timestamp. It displays no recipients, message text, or jobs for unassigned companies. SQLite API checks and mobile browser review exercise this view. | Metrics on provider callbacks, alert thresholds and long-term retention |

## Run using synthetic SQLite

Use the same `HR_TENANT_SQLITE_FILE` as the test workspace. Start the worker with `node scripts/tickyone-simulate-notifications.cjs sample-group --watch 30` for a local cycle every 30 seconds. The delay begins after a cycle finishes. Stop it with Ctrl+C. Read the tenant's ledger using `node scripts/tickyone-simulate-notifications.cjs sample-group --history`. One-shot and `--queue-only` modes still work. Each simulation cycle processes up to 100 jobs.

In the sandbox, queue an escalation using the [delivery demo](escalation-delivery.md) and open **Delivery monitor** before and after simulating it. In the private workspace, the monitor refreshes with the workspace data. Status **simulated** records a local test action. Hosted scheduling and provider delivery are outside this increment.
