# TickyOne seat booking

Seat booking is an optional company app. Enable it in **Module settings** for each company that needs it. Company HR adds desks at registered sites. Active employees select a date in Dhaka time and reserve one desk per company for that day. A desk can have one active reservation per day. Employees can cancel their own current or future bookings, and company HR can cancel any current or future booking in its scope. Reviewers can view availability. Availability does not identify the employee using a desk.

Open **Delta Foods → Seat booking** in the sandbox. It starts with three fictional desks, one of which is booked today. Change the date to see another day's availability, or book and cancel a free desk. Sandbox changes are kept in memory for the current page session.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A02, C02, E01, E03, E04 | Verified locally in SQLite | Migration 020 adds company-scoped desks and active reservation constraints. The foundation API test covers simultaneous requests, per-employee and per-desk limits, disabled modules, cross-tenant and role boundaries, cancellation, and audit records. | PostgreSQL acceptance and representative contention measurements |
| E06, E07 | Verified locally | Mobile Chromium exercised the sandbox and a private synthetic company. HR created a desk, an employee booked and cancelled it, and a reviewer saw occupancy without employee details. The upgrade test preserves legacy records and keeps the new app disabled by default. | Owner review, desk lifecycle and office maps, booking policy options, reports and exports |

Disable the app for a company to remove workspace access and retain stored desks and bookings. Migration 020 is additive. Use an approved database backup and restore procedure if a deployment needs to reverse the schema change.
