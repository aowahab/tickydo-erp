# TickyOne Helpdesk

Enable **Helpdesk** in a company's **Module settings**. Active employees can submit a ticket under IT and access, Workplace, HR, or Other. Employees can see their own tickets and reply while a ticket is open. Company HR sees a queue filtered by company, status, or category. HR can start work, reply, or resolve a ticket with a note. The requester or company HR can reopen a resolved ticket with a reason.

Open **Delta Foods → Helpdesk** in the sandbox. Open the sample training room ticket to try the HR workflow or choose **New ticket** to try submission. The sandbox combines the HR and employee actions so both can be tried in one session.

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A10, A19, C02, E01, E03, E04, E05 | Verified locally on SQLite and PostgreSQL 17 | Migration 025 stores company-scoped tickets and their event history. Integration tests cover active employees, private reads, company and tenant isolation, audit records, workflow, and stale concurrent writes. | Dedicated service queues, assignment and SLA, notifications, assets, and hosted acceptance |
| E06, E07 | Verified locally | Mobile Chromium tested sandbox filters, private employee submission, HR resolution, employee reopening, and reviewer exclusion. | Adoption review and representative queue workloads |

Disabling the module removes workspace access while preserving records. Migration 025 adds tables and indexes. A rollback of the application can retain the schema and records.
