# TickyOne P1 organization administration

The **Organization** page lets a tenant administrator create legal companies, their sites, and departments. A tenant administrator account can start from an empty tenant, without first receiving an HR or company module grant.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| E01, E02, E03, E04 · Tenant organization setup | Verified locally in SQLite | `012-tenant-organization` adds a tenant administrator grant and organization revision. The API creates stable company, site and department identities, logs each creation, and keeps HR records out of the tenant-admin response. Tests cover isolated tenants, stale revisions, duplicates, grant revocation, and HR staff assignment using the new hierarchy. | Platform-wide tenant onboarding, organization edits and archive controls, PostgreSQL validation |
| C01, C03, E06, E07 · Organization workspace | Verified locally | Mobile Chromium exercises company, site and department creation in fictional private and sandbox workspaces. | Full accessibility review and release acceptance |

## Local review

1. Bootstrap a synthetic tenant with an empty `entities` array and a subject granted `{"role":"tenant-admin"}`. The grant applies to the whole tenant and takes no entity ID.
2. Map a dedicated local access key digest to the tenant administrator, as described in [foundation verification](foundation.md#local-verification).
3. Open **Private workspace → Organization**. Use **Add company**, **Add site**, and **Add department**. The sandbox offers the same sequence using fictional data.
4. To make the company available to workers or module administrators, provision the appropriate subjects and company grants. Creating a company alone does not grant its workforce data to the organization administrator.
