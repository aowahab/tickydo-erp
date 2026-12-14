# TickyOne lunch

**Lunch** is an optional company app. Active employees can answer Yes or No for the current Dhaka day and change their response before the company's cutoff. Company HR sees the active staff roster and distinct Yes, No, and Unanswered counts. The default cutoff is 11:00 in Dhaka. A company module administrator can change it from **Module settings → Edit lunch cutoff**.

Company HR can open **Lunch history**, choose a company and up to 31 calendar days in Dhaka, and filter by employee name or code. **Download CSV** includes all matching entries, with a serial number, company name, lunch date, and print date. Each report supports up to 10,000 entries. Actual Yes and No responses appear for all dates. **Unanswered** appears only for employees on a captured roster for that date. The report shows which dates have a roster and when it was captured.

Migration 022 stores the employee code, name, and site with new or changed responses. Older responses display details from the current company staff record when available, or the original employee ID. The results identify which source was used.

Migration 023 stores a point-in-time active staff roster after cutoff for each enabled company. Run `node scripts/tickyone-capture-lunch.cjs <tenant-id>` from a trusted scheduler with the HR storage configuration. Run repeatedly, for example every five minutes, to support companies with different cutoffs. Each company and Dhaka date is captured once, and failures can be retried. The capture reflects the roster when the job runs. Missed days are left without a snapshot. Scheduling is an environment setting.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A02, C02, E01, E03, E04, E05 | Verified locally in SQLite and PostgreSQL 17 | Scoped responses and roster history, employee binding, cutoff enforcement, idempotent capture, and spreadsheet-safe CSV. Tests cover cutoff, simultaneous captures, historical roster coverage, same-name companies in separate tenants, and historical employee details. | Historical corrections, meal claims, larger report volumes, and hosted acceptance |
| E06, E07 | Verified locally | Mobile Chromium checks sample roster coverage, date range selection, employee filtering, and the downloaded CSV. | Hosted scheduling, adoption review, and production acceptance |

Open **Lunch → Lunch history** in the sandbox to try fictional responses from today and yesterday. Yesterday includes sample Unanswered rows. For a private synthetic company, enable Lunch from **Module settings** and open Lunch with a company HR account. Migrations 022 and 023 are additive. Disable the scheduled job if reverting to an older application version. Use an approved database backup and restore procedure to reverse the schema.
