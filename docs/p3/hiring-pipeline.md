# TickyOne Hiring pipeline

Enable **Hiring pipeline** for a company in **Module settings**. Company HR proposes an opening with a registered site, department, description and headcount. A different company reviewer approves the requisition. HR then publishes the opening with a Dhaka application deadline or closes it when intake ends.

The company careers portal shows posted openings that are still accepting applications. Each application has a private tracking code. A retry with the same code creates one record. The public portal does not disclose other applications or HR reviews. HR sees submitted contact information. Company reviewers see the application statement and stage as permitted by the company grant.

HR shortlists, schedules a Dhaka interview, and records a human recommendation with evidence after the interview time. An offer requires a recommendation to advance and approval from a different company reviewer. HR releases the approved offer. Outstanding and accepted offers count against approved headcount. Applicants use their private tracker to see interview details, accept or decline an offer before its reply deadline, or withdraw an active application. Staff notes remain in the private timeline.

Use **Interview agenda** to see scheduled interviews for the selected company and Dhaka date range. Applicants can confirm or request a new time through their private tracker. HR rescheduling clears the previous response, and a reply from an older appointment version is rejected. Each response appears in the private application history.

With **Exam Studio** enabled, HR can assign a scheduled paper to a shortlisted applicant. The private application tracker shows its schedule and released result. The candidate's invitation code stays separate. With **People** enabled, HR can create one pending onboarding profile after offer acceptance. The applicant name, approved position and accepted start date carry through from the offer. HR supplies the employee code, site, department and employment settings.

Open **Delta Foods → Hiring pipeline** in the sandbox. The **Careers portal** link has a fictional opening and lets you submit and track a practice application.

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A01, A14, C01, E01, E03, E04, E05 | Verified locally on SQLite and PostgreSQL 17 | Migrations 035–037 and 040 add scoped hiring, interview responses, and controlled exam and onboarding handoffs. Tests cover review, tenant scope, deadlines, retry protection, headcount, exam credential privacy, and duplicate onboarding prevention. | Verified contact channels, attachments, retention and hosted acceptance |
| E06, E07 | Verified locally | Mobile Chromium verified requisition review, applicant tracking, interview agenda, rescheduling, candidate confirmation, evaluation, offer acceptance, exam linking and the People onboarding handoff. | Representative campaign workload and owner review |

Public intake has a per-opening rate limit of 120 requests per minute. Keep the tracking code private. It is stored as a digest. Disabling the company module removes public intake and application access and preserves its records.
