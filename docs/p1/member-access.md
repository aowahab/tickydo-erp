# TickyOne P1 people and company access

**People & access** lets a tenant administrator create a stable user identity, grant company roles, and enable or disable the user. An employee self-service grant is linked to an employee by a company-scoped code lookup. The role screen displays access assignments and audit activity. It does not return employee-profile or salary data.

The [next increment](issued-access.md) adds expiring credentials for members whose company roles have already been granted.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| C01, E01, E02, E03, E04 · Delegated access management | Verified locally in SQLite | Tenant administrators can administer company grants for HR, reviewer, module administrator, and employee roles. They cannot modify tenant administrators or grant the tenant-admin role. Tests cover company separation, protected users, disabled accounts, employee self-service mapping, and no-op saves. | Enterprise SSO, governed access requests, centralized lifecycle tooling |
| E04, E05, E07 · Access audit | Verified locally | `013-tenant-member-access` records user creation, activation or disablement, and role changes. User edits check the organization revision. Tests verify that audit history is isolated between tenants. | PostgreSQL and external audit storage validation, policy and recovery rehearsal |
| C03, E06 · Admin workspace | Verified locally | Mobile Chromium covers user creation, role assignment, and disabling a user in a synthetic tenant. | Wider accessibility review and formal acceptance |

## Local review

Sign in with a scoped tenant administrator, open **People & access**, and choose **Add user**. Find the user by name and select **Edit company access**. If enabling Employee self-service, enter the employee's code from that company. Leave it blank to preserve an existing link. Use **Disable user** to revoke normal workspace access immediately. Membership is separate from sign-in credentials, which still use the provisioned local access mapping in this increment.
