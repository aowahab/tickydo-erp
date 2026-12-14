# TickyOne transport

Enable **Transport** in a company's **Module settings**. Company HR schedules a route at a registered site with a pickup point, Dhaka departure, and capacity. Active employees can reserve one seat per trip and release it before departure. HR can review the passenger list and cancel a scheduled trip before it leaves. A cancelled trip stays visible to its passengers and preserves its passenger list for HR follow-up.

Employees can see the available capacity and their own reservation. Company HR can see the passenger names and codes captured at booking. A trip on another company's schedule and its passenger details require access to that company.

In **Delta Foods → Transport**, try reserving a seat on the sample shuttle, opening its passenger list, and releasing the seat. The sandbox combines employee and HR actions.

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A02, C02, E01, E03, E04, E05 | Verified locally on SQLite and PostgreSQL 17 | Migration 029 stores company-scoped trips and reservations. Tests cover capacity across competing connections, privacy and tenant scope, release and rebooking, departure cutoff, cancellation, and passenger list access. | Recurring route templates, waitlist, driver and vehicle management, passenger alerts, and hosted acceptance |
| E06, E07 | Verified locally | Mobile Chromium verified scheduling, reservations, release, a private passenger list, and cancellation. | Owner review and representative transport workloads |

Disable the module to remove workspace access while preserving trips and reservations. Migration 029 is additive.
