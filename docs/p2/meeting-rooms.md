# TickyOne meeting rooms

**Meeting rooms** is an optional company app. Company HR adds rooms at configured sites and sets capacities. HR and active employees with company access can book future time slots. A schedule shows other members a reserved time without showing the meeting title or organizer. Company HR and the organizer can see booking details and cancel open bookings.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A02, A03, C02, E01, E03, E04 · Meeting room schedule | Verified locally in SQLite | `016-meeting-rooms` adds room and booking records scoped by tenant and company. The API checks the company revision before testing overlap in the same transaction. Tests cover concurrent submissions, overlap, adjacent slots, organizer privacy, cancellation and cross-tenant access. | PostgreSQL concurrency validation, recurring meetings, calendar integration and utilization reporting |
| E05, E06, E07 · Time and local experience | Verified locally | Scheduling uses Dhaka time in the UI and UTC timestamps in storage. Cancellation frees the slot and keeps the booking and audit evidence. Mobile Chromium tests the schedule and booking with fictional rooms. | Accessibility review and owner acceptance |

Enable **Meeting rooms** for the company in **Module settings**. Add a room from the HR workspace, then choose a date from the room schedule and book it. In the sandbox, **Delta Foods → Meeting rooms** includes a sample training room. This feature covers meeting rooms. The legacy desk or seat reservation workflow remains subject to the P0 source reconciliation.
