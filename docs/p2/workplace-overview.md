# TickyOne workplace overview and Inbox

The sandbox starts in **Apps**, grouped into **Workplace** and **HR apps**. **Back to Apps** returns from a module. Company HR can open **Workplace overview** to see enabled app totals for the selected company or each authorized company when **All companies** is selected.

The overview shows today's Dhaka lunch responses, desk availability, visitor schedule, and shuttle bookings. It also shows active and overdue Helpdesk tickets, requested equipment returns, and equipment in maintenance. Individual records remain in their corresponding apps.

The **Inbox** includes Helpdesk updates and due alerts for the responsible company HR operator, missing meal decisions and reviews, equipment receipts and return requests, and shuttle cancellations that affect the signed-in employee. Recipients can open the corresponding app or ticket or mark the item read. In-app alerts follow current company, module, and role access.

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A03, A10, A19, C02, E01, E03, E04, E06, E07 | Verified locally on SQLite and PostgreSQL 17 | Foundation tests cover cross-tenant summaries, disabled modules, private employee updates, HR assignment-based overdue alerts, and mark read. Mobile Chromium checked grouped apps, direct Inbox navigation, company filtering, and desk totals after booking. Keyboard checks covered the workspace skip link, current page state, and focus when opening an app. | Representative deployment measurements, external alert delivery, and owner acceptance |

No new schema is needed for the overview or Inbox. The overview reads existing module data. The Inbox uses the existing scoped read state.
