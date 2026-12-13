# TickyOne P1 app launcher and approval inbox

The second P1 increment makes the existing HR apps and review queues available through **Apps** and **Inbox**. It is verified with local synthetic fixtures. P0 source discovery and P1 acceptance remain open.

| Requirements | Status | Implementation and evidence | Open checks |
| --- | --- | --- | --- |
| A03, C02, E01, E03, E06 · App launcher and module entitlements | Verified locally for HR | `public/tickyone/workspace.js`, `public/tickyone/app.js`, and `hr/foundation/api.js` apply role, company, and module scope. Request tests cover disabled apps, direct writes, and same-named entities across tenants. A mobile Chromium smoke test covers private sign-in, launcher, company filter, and return to Apps. | Cross-domain modules, individual entitlement exceptions, Super Admin controls, and accessibility review |
| A01, A03, A12, E03, E04 · Approval inbox and notices | Verified locally for HR | Assigned reviewers see pending leave, payroll, and exit work for their companies. A stable subject ID identifies the submitter. The existing maker-checker transition writes the domain record and audit entry. The submitting user receives the decision, and employees receive decisions on their own leave. Local tests cover payroll release, leave approval, and per-user read state. A mobile smoke test covers approval and marking a notice read in the sandbox. | Exit-clearance browser coverage, configurable routing and delegation, email/push/SMS delivery, retention, and representative load testing |
| E05, E07 · Storage and release checks | In progress | `002-workspace` adds company module selection and subject-scoped notice read state in the dedicated foundation store. `npm test` exercises SQLite and regression coverage for the existing HR and finance paths. | PostgreSQL validation, backup and restore rehearsal, and phase acceptance |

## Configure and review locally

Use the same [synthetic provisioning](foundation.md#local-verification) process and add an optional `modules` array per legal entity. Valid values are `people`, `recruitment`, `attendance`, `leave`, `payroll`, `development`, `exits`, and `audit`. An existing company without module configuration keeps all eight apps. Omit the field to preserve a saved selection. Supply an empty array to disable all apps for that company. Disabling an app hides its data and rejects its direct actions, while preserving historical records and audit writes. Employee master fields required by enabled HR modules remain available to authorized users.

Review decisions use the target company's existing revision token. Notice read receipts are scoped to the viewer and company and can be saved repeatedly without advancing the company's revision. The fictional sandbox and legacy pilot keep notice read state within the current page session. To test the passwordless sandbox, open `/tickyone/index.html`, choose **Inbox**, and approve one of the sample leave requests. Mark the decision read, then choose **Back to Apps**.

The migration is additive. Test rollback with a separate pre-change database backup. Disabling or re-enabling an app does not run a data migration.

The [third P1 increment](module-admin.md) adds the browser controls and their company-scoped administrator grants.
