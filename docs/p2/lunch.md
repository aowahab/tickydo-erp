# TickyOne lunch

**Lunch** is an optional company app. Active employees can answer Yes or No for the current Dhaka day and change their response before the company's cutoff. Company HR sees the active staff roster and distinct Yes, No, and Unanswered counts. The default cutoff is 11:00 in Dhaka. A company module administrator can change it from **Module settings → Edit lunch cutoff**.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A02, C02, E01, E03, E04 | Verified locally in SQLite | Tenant/company-scoped daily response storage, employee binding, active roster, revision checks, and audit events for responses and cutoff changes. Automated tests cover explicit No versus no response, the cutoff boundary, rollover, and unauthorized access. | Historical roster and corrections, reports and exports, meal claims, and PostgreSQL verification |
| E06, E07 | Verified locally | The sandbox shows an employee response alongside the fictional HR roster. Mobile Chromium checks both response choices and their effect on the counts. The sample response remains available regardless of the current time. | Adoption review and production acceptance |

Open **Lunch** from the sandbox or enable it for a private synthetic company from **Module settings**. Employees can respond through their existing company-linked accounts. HR can read the roster. Responses apply to the current server date and affect only that day's counts. Changing the cutoff takes effect immediately.
