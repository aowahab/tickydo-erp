# TickyOne workspace search

**Search** brings together authorized HR records from the enabled apps. A result shows the company, a brief operational description and an entry point into its app. Employee self-service results follow the same employee binding as the rest of the workspace. Searches can use names and Bengali text, employee codes, dates, and status terms.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A03, C02, C03, E03, E04 · Search and permission scope | Verified locally | The private endpoint searches the existing scoped workspace projection. Tests cover cross-tenant separation, employee isolation, app disablement, unreleased payroll, and exclusion of free-text personnel details. The endpoint returns up to 40 ranked results. | Indexed search at enterprise scale, Microsoft 365 and SAP content, document permissions and citations |
| C03, E06, E07 · Search experience | Verified locally | Mobile Chromium tests search results, company filtering, and opening the appropriate app. The sandbox uses the same query and ranking rules on fictional records. | Full accessibility and relevance evaluation |

Search indexes names and operational metadata in the current scoped snapshot. It excludes compensation amounts, leave reasons, examination responses, and clearance notes. A search result opens the corresponding app for the selected company. Employee directory results also populate the directory search field.
