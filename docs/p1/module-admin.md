# TickyOne P1 company app administration

The third P1 increment adds the module activation slice of Super Admin. A module administrator can manage the HR apps for explicitly assigned companies. The workspace shows company app settings and the last admin change. Its API returns company configuration without loading HR records. P0 source discovery and P1 acceptance remain open.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| C01, E01, E02, E03 · Company module administration | Verified locally | `hr/foundation/api.js` and `hr/foundation/provision.js` give the `module-admin` role its own scoped grant. `public/tickyone/app.js` exposes **Module settings**. Tests cover restricted companies, grant removal, and HR/app separation. Mobile Chromium covers private and sandbox settings. | Tenant onboarding UI, subscription and billing controls, support access workflows |
| E03, E04 · Change history and concurrency | Verified locally in SQLite | `003-module-admin` stores actor ID, prior selection, new selection, company revision, and UTC timestamp. The setting and history commit together. Domain writes share the company revision. Tests cover concurrent submissions, rejected stale writes, and company/tenant isolation. | PostgreSQL verification and administrative audit retention and export |
| E05, E07 · Migration and recovery | In progress | The additive migration keeps existing company, employee, and entitlement records. Tests cover turning all apps off and restoring access to an existing employee record. | Backup and rollback rehearsal, formal accessibility and release acceptance |

## Local review

1. To try the passwordless sandbox, open **Module settings**, choose **Edit apps** on a sample company, and clear an app. Select that company in the company filter and return to **Apps**. Reopen **Module settings** to enable the app again. Sandbox configuration resets on reload.
2. For a private synthetic test, provision a subject with a grant such as `{"role":"module-admin","entityId":"sample-company"}`. Put that role and subject in a dedicated `HR_TENANT_ACCESS` entry as described in [foundation verification](foundation.md#local-verification). Enter the test key through **Private workspace**.
3. To revoke module administration, provision the same subject with its revised grants. To undo a module configuration change, restore the prior app selection. Configuration changes made through **Module settings** create an audit entry. Direct manifest changes are provisioning operations and advance the same revision when the selection changes.

This increment covers existing HR apps. The [fourth P1 increment](notifications.md) adds company notification settings, user preferences, and the delivery simulator. Corporate SSO and multi-level approval routing remain pending.
