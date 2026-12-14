# TickyOne Hiring pipeline

Enable **Hiring pipeline** for a company in **Module settings**. Company HR proposes an opening with a registered site, department, description and headcount. A different company reviewer approves the requisition. HR then publishes the opening with a Dhaka application deadline or closes it when intake ends.

The company careers portal shows posted openings that are still accepting applications. Each application has a private tracking code. A retry with the same code creates one record. The public portal does not disclose other applications or HR reviews. HR sees submitted contact information. Company reviewers see the application statement and stage as permitted by the company grant.

Open **Delta Foods → Hiring pipeline** in the sandbox. The **Careers portal** link has a fictional opening and lets you submit and track a practice application.

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A01, C01, E01, E03, E04, E05 | Verified locally on SQLite and PostgreSQL 17 | Migration 035 adds scoped requisitions, public intake and private tracking. Tests check independent review, before-publication privacy, application deadlines, tenant isolation and retries through independent connections. | Interview and offer workflows, verified contact channels, attachments, retention and hosted acceptance |
| E06, E07 | Verified locally | Mobile Chromium verified requisition review, publication, application submission, tracking and the private HR queue. | Representative campaign workload and owner review |

Public intake has a per-opening rate limit of 120 requests per minute. Keep the tracking code private. It is stored as a digest. Disabling the company module removes public intake and application access and preserves its records.
