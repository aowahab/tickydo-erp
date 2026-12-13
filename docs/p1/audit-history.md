# TickyOne P1 audit history

**Audit history** pages through earlier events beyond the 100 recent events in the workspace payload. HR and reviewers can browse the audit log of their granted companies while the Audit app is enabled. Company module administrators have access to the configuration events of their granted companies.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A12, C03, E03, E04 · Scoping and safe pagination | Verified locally in SQLite | The server applies role, tenant, company and module access to every page. Stable cursor ordering includes time, company and event ID. API tests span companies, same-time records and separate tenants. Module selection history is included alongside regular audit events. | PostgreSQL validation, an external auditor role, policy-wide export |
| E05, E06, E07 · Date filters and export | Verified locally | Date filters use Dhaka calendar days. The CSV copies the displayed page with UTC timestamps and neutralizes formula-like cells. Mobile Chromium exercises filtering and CSV downloads. | Tamper-evident external retention, automated export history and approved retention schedules |

## Local review

Open **Audit history**, select the companies and dates to review, then choose **Apply filters**. **Next page** retrieves up to 40 more authorized events. **Download page CSV** exports the current page. In the sandbox, changing a module setting creates a fictional configuration event that can be filtered by **Event type**. The browser downloads the file locally.
