# TickyOne lunch

**Lunch** is an optional company app. Active employees can answer Yes or No for the current Dhaka day and change their response before the company's cutoff. Company HR sees the active staff roster and distinct Yes, No, and Unanswered counts. The default cutoff is 11:00 in Dhaka. A company module administrator can change it from **Module settings → Edit lunch cutoff**.

Company HR can open **Lunch history**, choose a company and up to 31 calendar days in Dhaka, and filter by employee name or code. **Download CSV** includes all matching entries, with a serial number, company name, lunch date, and print date. Each report supports up to 10,000 entries. Enter a current company employee code to retrieve only that person's history for large reports. Actual Yes and No responses appear for all dates. **Unanswered** appears only for employees on a captured roster for that date. The report shows which dates have a roster and when it was captured.

**Missing meals** allows an active employee to report one missing meal per day when their answer was Yes at the time of filing. A same-day claim can be made after the company cutoff. HR reviews pending claims in its company and records a confirmation or decline with a note. Employees see their own claims and decisions. Decisions are stored as service records.

**Module settings → Lunch corrections policy** lets a company module administrator explicitly allow corrections. It starts off. Only company HR can then correct a submitted Yes or No after that date's response window closes. Each correction requires a reason and records the old and new values, operator, and time. HR history and CSV include the most recent correction reason.

Migration 022 stores the employee code, name, and site with new or changed responses. Older responses display details from the current company staff record when available, or the original employee ID. The results identify which source was used.

Migration 023 stores a point-in-time active staff roster after cutoff for each enabled company. Run `node scripts/tickyone-capture-lunch.cjs <tenant-id>` from a trusted scheduler with the HR storage configuration. Run repeatedly, for example every five minutes, to support companies with different cutoffs. Each company and Dhaka date is captured once, and failures can be retried. The capture reflects the roster when the job runs. Missed days are left without a snapshot. Scheduling is an environment setting.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A02, C02, E01, E03, E04, E05 | Verified locally in SQLite and PostgreSQL 17 | Scoped responses and rosters, cutoff enforcement, spreadsheet-safe CSV, missing meal claims, and policy-gated corrections. Tests cover eligibility, duplicate claims, competing HR decisions, before/after correction evidence, and company scope. | Larger report volumes, QR meal verification, and hosted acceptance |
| E06, E07 | Verified locally | Mobile Chromium checks history, CSV, the HR correction policy and correction, and the private employee and HR claims workflow. | Hosted scheduling, adoption review, and production acceptance |

Open **Lunch → Lunch history** in the sandbox for fictional responses from today and yesterday. Open **Missing meals** to try a sample claim. For a private synthetic company, enable Lunch from **Module settings**. Migrations 022, 023, 030, and 031 are additive. Disable the scheduled job if reverting to an older application version. Use an approved database backup and restore procedure to reverse the schema.
