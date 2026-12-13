# TickyOne connected app shortcuts

**Connected apps** gives a company a shared directory of HTTPS links to Microsoft 365, SAP, and tools it already uses. Its module administrator can add, edit, retire, and choose the company role audience for each shortcut. Members use the connected service's own sign-in.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A03, C02, D01, D02, D03, D04 · Authorized L1 shortcuts | Verified locally | `017-connected-apps` stores company shortcuts. Module enablement and role audience are checked on every listing. API tests cover cross-tenant isolation, unauthorized changes, URL validation, editing, and retirement. | L2 SSO, L3 data connectors, service licensing and real-tenant validation |
| E03, E04, E07 · Navigation and change evidence | Verified locally | The application opens validated HTTPS links in a separate tab, and the app does not fetch target URLs. Creation, edits, and retirement appear in configuration audit. Mobile Chromium verifies the visible link and its role scope without opening the external service. | External service health, revocation of remote permissions, and acceptance review |

In the private workspace, enable **Connected apps** in **Module settings**. Use **Connected apps → Add connected app** to set a name, an HTTPS link, a provider, and an audience. Share service links intended for members who sign in with their own accounts. The sample Microsoft 365 link in the fictional sandbox is a shortcut. No tenant credentials or external records are included.
