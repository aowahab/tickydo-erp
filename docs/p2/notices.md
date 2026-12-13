# TickyOne workplace notices

**Notices** is a company board for employee communications. Company HR can draft, edit, publish, and archive notices. Once published, a notice is visible to people with access to that company's Notices app. A notice can have an optional last display date in Dhaka time. Publishing displays the notice in the workspace.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A03, C02, E01, E03, E04 · Notice board and authorization | Verified locally in SQLite | The optional Notices app has its own versioned table and company access checks. Tests cover drafts, expiration, editing, company isolation, unauthorized publishing, archival, and audit events. | Production delivery channels, reader acknowledgements, attachments, and wider policy controls |
| E06, E07 · Local pilot UX | Verified locally | Mobile Chromium covers drafting and publishing to a separate read-only viewer session. The passwordless sandbox includes fictional notices. | PostgreSQL validation and owner acceptance |

Enable **Notices** in **Module settings** for a synthetic company, then sign in as its HR operator. Open **Notices → Draft notice**. Enter a title and message and publish it when ready. A separate company reviewer or employee can open the published board. People who browse the board cannot edit or publish notices.

This increment is independent of the legacy lunch and seat-booking source reconciliation. Those P0 dependencies remain open.
