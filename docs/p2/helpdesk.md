# TickyOne Helpdesk

Enable **Helpdesk** in a company's **Module settings**. Active employees can submit a ticket under IT and access, Workplace, HR, or Other. Employees can see their own tickets and reply while a ticket is open. Company HR sees a queue filtered by company, status, or category. HR can start work, reply, or resolve a ticket with a note. The requester or company HR can reopen a resolved ticket with a reason.

Company HR can assign active tickets to an enabled HR operator in that company. The queue can show tickets assigned to the current operator, unassigned tickets, or overdue tickets. Revoking an operator's HR access removes the assignment from the active queue view and preserves its history. **Module settings → Edit Helpdesk targets** sets optional resolution targets per category in elapsed hours. New and reopened tickets receive the current target. Active tickets keep their recorded deadline when settings change.

Open **Delta Foods → Helpdesk** in the sandbox. Open the sample training room ticket to try the HR workflow or choose **New ticket** to try submission. The sandbox combines the HR and employee actions so both can be tried in one session.

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A10, A19, C02, E01, E03, E04, E05 | Verified locally on SQLite and PostgreSQL 17 | Migration 025 stores scoped tickets and update history. Migration 026 adds assignment and resolution deadlines. Tests cover active employees, private reads, tenant isolation, workflow, assignment and revocation, overdue filtering, target changes, and stale writes. | Dedicated service queues, automatic escalation and notifications, service calendars, assets, and hosted acceptance |
| E06, E07 | Verified locally | Mobile Chromium tested sandbox filters and targets, private employee submission, HR assignment and resolution, reopening, and reviewer exclusion. | Adoption review and representative queue workloads |

Disabling the module removes workspace access while preserving records. Migrations 025 and 026 are additive. Existing resolved tickets recover a resolution timestamp from their recorded updates and keep any historical deadline unset. A rollback of the application can retain the schema and records.
