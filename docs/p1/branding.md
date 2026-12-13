# TickyOne P1 company workspace branding

The fifth P1 increment puts company workspace branding under **Module settings**. A company-scoped module administrator can set an optional display name and choose one of four color themes. Scoped group users see the selected company's name and theme in the workspace. A one-company private workspace uses its company theme immediately. The all-company view uses TickyOne's standard theme.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| C01, C02, E01, E02 · Company workspace branding | Verified locally | `005-company-branding` stores settings by tenant and legal entity. `set-branding` uses the existing module-admin scope. The browser applies the company theme and displays the alias in the company filter. API and mobile tests cover company isolation and resetting the settings. | Custom domains, approved logo assets, and wider white-label controls |
| E03, E04 · Entitlements, revision and audit | Verified locally in SQLite | Branding writes compare the company revision and record an audited `company-branding` event. Tests cover stale writes, non-admin rejection, invalid input, no-op updates, and unchanged company names in HR records and submissions. | PostgreSQL verification, centralized audit export, and retention |
| C03, E07 · Local review and migration | In progress | Mobile Chromium covers applying and clearing branding and reading it from a separate HR session. All four palettes meet 4.5:1 contrast for primary button text and navigation labels. The additive migration falls back to the standard theme for existing companies. | Full accessibility review, backup and rollback rehearsal, and phase acceptance |

## Local review

1. Open the passwordless sandbox. In **Module settings**, choose **Edit branding** on **Delta Foods**.
2. Enter a name such as **Delta People**, choose **Navy**, and confirm. The workspace selects the company so the new branding appears immediately. Choose **All companies** to return to the group theme.
3. To restore the default workspace appearance, clear the display name and choose **TickyOne teal**. Sandbox changes persist until reload. In a synthetic private workspace, changes persist in the foundation database and appear after refresh.

The display name is used only as a workspace label. The legal company name stays visible in the company filter and remains the value used by existing HR workflows. The four themes use fixed color palettes. Use a pre-change database backup for rollback rehearsal. Corporate SSO, full Super Admin functionality and live provider delivery remain open.
