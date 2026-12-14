# TickyOne seat booking

Seat booking is an optional company app. Enable it in **Module settings** for each company that needs it. Company HR adds desks at registered sites. Active employees select a date in Dhaka time and reserve one desk per company for that day. A desk can have one active reservation per day. Employees can cancel their own current or future bookings, and company HR can cancel any current or future booking in its scope. Reviewers can view availability. Availability does not identify the employee using a desk.

Company HR can select **Pause desk** to block new reservations for that desk across all dates. Current and future reservations remain active and can still be cancelled. **Resume desk** opens the desk to new bookings on dates when it is free. Both changes are recorded in the company audit history.

Open **Delta Foods → Seat booking** in the sandbox. It starts with three fictional desks, one of which is booked today. Try booking a free desk, pausing it with that booking in place, cancelling, and resuming the desk. Sandbox changes are kept in memory for the current page session.

Company HR can open **Booking report** and select a range of up to 31 Dhaka days, including upcoming reservations, and optionally a site. The report counts reserved and cancelled bookings by booking date and site. Cancellations remain counted when someone books the released desk again. The report and its CSV contain aggregate counts. Booking activity measures reservations, and does not record physical desk use.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A02, C02, E01, E03, E04, E05 | Verified locally in SQLite and PostgreSQL 17 | Migrations 020 and 021 add scoped desks, reservation constraints, and availability. Migration 024 indexes reservation reports by company and date. The foundation test covers simultaneous requests, booking limits, access boundaries, pause and resume, release and rebooking, and scoped aggregate totals. | Hosted acceptance and representative contention measurements |
| E06, E07 | Verified locally | Mobile Chromium verified HR pause and resume, employee cancellation, reviewer privacy, and filtered booking reports and their CSV. SQLite upgrade tests preserve existing desks and reservations. | Owner review, office maps, booking policies, and physical occupancy |

Disable the app for a company to remove workspace access and retain stored desks and bookings. Migrations 020 and 021 are additive. Existing desks start active after migration 021. Resume any paused desks as part of a rollback to an application version that predates availability controls. Use an approved database backup and restore procedure for schema rollback.
