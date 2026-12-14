# TickyOne visitors

Enable **Visitors** in company **Module settings**. Active employees schedule a visit for a registered site on the current or a future Dhaka date. They see their own visits and can cancel a planned visit. Company HR can view and filter the site schedule, find a visit by reference, check in a guest on the scheduled day, and record checkout. An open check-in can be closed after midnight by looking up the reference.

The guest reference helps staff find a visit in the private workspace. Staff still record arrival through their authenticated company HR account. The form captures the visitor's name and purpose. The general audit log stores action and record ID.

In **Delta Foods → Visitors**, try checking the sample guest in and out, or schedule a visit and find it by reference.

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A02, C02, E01, E03, E04, E05 | Verified locally on SQLite and PostgreSQL 17 | Migration 027 stores scoped visit records. Tests cover active hosts, independent tenants with the same company name, bad dates, private reference lookup, concurrent check-in, cancellation and overnight checkout. | Reception-specific roles, QR passes, guest notifications, data retention and hosted acceptance |
| E06, E07 | Verified locally | Mobile Chromium verified sample visits and the private employee and HR workflows, including reference lookup and reviewer exclusion. | Site trial and representative reception workloads |

Disabling the module preserves visit records. Migration 027 adds storage for visits and the scoped schedule index.
