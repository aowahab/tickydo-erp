# TickyOne P1 expiring member access keys

A tenant administrator can issue a role-scoped access key for an enabled company user in **People & access**. The key uses a random bearer secret, is displayed once, and is stored as a digest. The administrator chooses a validity period of 1, 7 or 30 days. Access always follows the user's current grants. Issuing a replacement key revokes the existing issued key for that same role.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| C01, E02, E03, E04 · Credential issue and revoke | Verified locally in SQLite | `014-issued-access` stores expiring keys and tenant-scoped access metadata. The private API checks the digest and rechecks active status under the tenant access lock. Tests cover valid access, expiry, rotation, cross-tenant revocation rejection, and revoke on disable. Tenant administrators cannot issue keys for tenant administrators. | Corporate SSO/MFA, managed invitation delivery and enterprise session controls |
| E04, E05, E07 · Credential handling and evidence | Verified locally | The list endpoint and access history exclude bearer secrets. A new key is sent only in the no-store issue response. Removing the user's last grant for a role, changing an existing employee link, or disabling the user revokes applicable issued keys. Mobile Chromium checks issuance, sign-in and rejection after revocation. | PostgreSQL validation, access review, real delivery and recovery rehearsal |

Keep the locally provisioned tenant-administrator bootstrap key in its existing approved configuration. Assign the member a company role, then choose **Issue access key**. Copy the key once and share it with the authorized member through the organization's secure process. The member can paste it into **Private workspace**. **Revoke key** invalidates it immediately. This feature does not send credentials to the user. The fictional sandbox does not issue login credentials.
