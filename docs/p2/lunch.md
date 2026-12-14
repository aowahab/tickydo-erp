# TickyOne lunch

**Lunch** is an optional company app. Active employees can answer Yes or No for the current Dhaka day and change their response before the company's cutoff. Company HR sees the active staff roster and distinct Yes, No, and Unanswered counts. The default cutoff is 11:00 in Dhaka. A company module administrator can change it from **Module settings → Edit lunch cutoff**.

Company HR can open **Lunch history**, choose a company and up to 31 calendar days in Dhaka, and filter submitted responses by employee name or code. **Download CSV** includes every matching response from the report, with a serial number, company name, lunch date, and print date. Each report supports up to 10,000 submitted responses. The daily roster continues to show unanswered employees for the current day.

Migration 022 stores the employee code, name, and site with new or changed responses. Older responses display details from the current company staff record when available, or the original employee ID. The results identify which source was used.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A02, C02, E01, E03, E04, E05 | Verified locally in SQLite | Tenant/company-scoped responses and history, employee binding, cutoff enforcement, response audit history, and spreadsheet-safe CSV. Tests verify both cutoff behavior and report boundaries, including access, date range, old and new employee metadata, and exclusions for unanswered employees. | Historical rosters and corrections, meal claims, larger report volumes, and PostgreSQL verification |
| E06, E07 | Verified locally | Mobile Chromium checks the sample roster, date range selection, employee filtering, empty results, and the downloaded CSV. | Adoption review and production acceptance |

Open **Lunch → Lunch history** in the sandbox to try fictional responses from today and yesterday. For a private synthetic company, enable Lunch from **Module settings** and open Lunch with a company HR account. Migration 022 is additive. A rollback of the application can keep the new column and all submitted responses. Use an approved database backup and restore procedure to reverse the schema.
