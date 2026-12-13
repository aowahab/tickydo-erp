# TickyOne P1 foundation increment 01

Status is **verified in local SQLite tests** for the behavior listed below. P0 remains in progress and P1 awaits review. [AGENTS.md](../../AGENTS.md) defines the full requirements. The [P0 matrix](../p0/matrix.md) remains the backlog for all A–F requirements.

## Traceability

| Requirements | Status | Dependencies | Implementation and evidence | Open checks |
| --- | --- | --- | --- | --- |
| E01, E05 · Tenant and organization boundary | Verified locally | Existing HR model and dedicated SQLite adapter | `hr/foundation/migrations/001-organization.js` adds tenant-keyed legal entities, sites, departments, subjects, grants, workspaces and audit events. `test/tickyone-foundation.test.js` uses two tenants with identical entity IDs, names and employee codes. | PostgreSQL concurrency and policy review, migrations for legacy records, and customer-specific organization policies |
| C01, E03, E04 · Server membership | Verified locally | Local provisioning and individual access-key mappings | `hr/foundation/api.js` loads the role and entity grants server-side. Tests cover access revocation, rejected cross-tenant writes, immutable self-service employee links, and rejection of unauthorized company creation. | Corporate SSO and MFA, privileged admin onboarding, provisioning audit and shared entitlements |
| A01, A12, E03, E04 · Approval identity and audit | Verified locally | Tenant membership and existing HR payroll workflow | The maker and reviewer use stable subject IDs. A renamed maker cannot approve their own payroll. Successful mutations append audit rows in the same transaction. Evidence is in `test/tickyone-foundation.test.js`. | Independent audit storage, retention, monitoring, and external security review |
| C02, E06 · HR workspace | Verified locally | Tenant-scoped API | `public/tickyone/app.js` displays the tenant, limits site and department choices to granted legal entities, and uses company revision tokens. A mobile Chromium smoke test covered scoped sign-in, employee entry and return to the fictional sandbox. | Entitled module launcher, branding, notifications, accessibility review and wider mobile regression |
| E07 · Acceptance and rollout | In progress | Owner review, P0 source inventory, isolated recovery exercise | `npm test` covers Finance, legacy HR and the foundation path. The browser test uses a local synthetic SQLite database. | Owner approval, full browser and security acceptance, representative load, backup and restore, and release authorization |

## Local verification

Use a separate SQLite file outside version control and a synthetic organization manifest. Keep access keys in a local secret store or shell environment.

1. Set `HR_TENANT_SQLITE_FILE` to an unused local file. Run `node scripts/tickyone-provision.cjs path/to/manifest.json`. The script creates a fresh local store or applies additive organization changes. It rejects hosted or production environments.
2. Set `HR_TENANT_ACCESS` to a JSON object keyed by the SHA-256 digest of the exact string `Bearer ` plus a unique lower-case 64-character hexadecimal access key. Each value identifies an existing `tenantId`, `subjectId` and role. Use a separate operator and reviewer key. The gateway requires an active stored grant on every request.
3. Run `npm start` and open `/tickyone/index.html`. The public sandbox uses fictional records. Choose **Private workspace** and enter one local test key to see the provisioned tenant.
4. Use `npm test` for contract and regression checks. Re-run provisioning with a subject's revised grants to test revocation. Set `enabled` to false on the subject to revoke every role.

Example synthetic manifest:

```json
{
  "tenants": [
    {
      "id": "sample-group",
      "name": "Sample Group",
      "entities": [
        {
          "id": "sample-company",
          "name": "Sample Company",
          "sites": [
            { "id": "head-office", "name": "Head Office", "departments": [{"id": "people", "name": "People"}] }
          ]
        }
      ],
      "subjects": [
        {
          "id": "sample-operator",
          "name": "Synthetic HR Operator",
          "grants": [{ "entityId": "sample-company", "role": "hr" }]
        },
        {
          "id": "sample-reviewer",
          "name": "Synthetic Reviewer",
          "grants": [{ "entityId": "sample-company", "role": "reviewer" }]
        }
      ]
    }
  ]
}
```

Reapplying a manifest preserves company records and replaces grants only for listed subjects. Add an employee grant after an HR operator has created the employee record. Its `employeeId` is the ID returned by the scoped API. A label or employee code cannot be used to bind a grant.

## Compatibility and review boundaries

The first increment keeps the existing HR transition logic and separates snapshots by tenant and legal entity. Group access requires explicit grants to each entity. Each mutation compares the target company's revision, so changes in another company leave it usable. Domain-record normalization comes later.

Legacy `HR_ACCESS` continues to use the existing pilot store when `HR_TENANT_ACCESS` is absent. The new configuration uses a dedicated tenant store and starts with empty company workspaces. It performs no import from legacy data. A dedicated PostgreSQL adapter path is present and remains unverified. Release and migration planning must include backups, reconciliation against the source data, and a rollback rehearsal. For local rollback, keep the previous store and stop the tenant-scoped process before selecting legacy settings.

P0 still needs the original lunch and seat booking source, hosting and integration decisions, and owner acceptance. The [second P1 increment](workspace.md) covers the HR app launcher and approval inbox. Cross-domain apps, Super Admin controls, corporate identity verification, approval and notification services, and branding remain in scope for later increments. P2 workplace workflows have their own legacy-preservation gate.
