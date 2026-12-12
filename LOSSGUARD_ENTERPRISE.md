# LossGuard AI enterprise pilot setup

The Group workspace is available at `/lossguard/enterprise`. The public sample covers two fictional companies. An organization signs in through its own OpenID Connect provider and supplies approved source connections. Use a separate environment and PostgreSQL database for each customer group.

## Corporate access

Set these values in the deployment environment. Keep credentials in the deployment secret store.

| Setting | Value |
| --- | --- |
| `LOSSGUARD_STORE_DSN` | Pooled PostgreSQL connection for the customer group |
| `LOSSGUARD_ENTERPRISE_ORIGIN` | Customer workspace's HTTPS origin, including any custom domain |
| `LOSSGUARD_ENTERPRISE_KEY` | Random session signing secret of at least 32 characters |
| `LOSSGUARD_OIDC_ISSUER` | Corporate identity provider's HTTPS OIDC issuer |
| `LOSSGUARD_OIDC_CLIENT_ID` | Client registration ID |
| `LOSSGUARD_OIDC_CLIENT_SECRET` | Client secret for a confidential client. The provider can also register a public PKCE client. |
| `LOSSGUARD_ENTERPRISE_ACCESS` | JSON company configuration and memberships keyed by verified OIDC subject |
| `LOSSGUARD_ENTERPRISE_FEEDS` | JSON source configuration and references to feed secrets |
| `CRON_SECRET` | Random worker bearer secret of at least 24 characters |

Register `/api/lossguard/enterprise/callback` on the workspace origin as the authorized callback URL. This integration uses authorization code with PKCE, signed ID tokens, state, and nonce. Configure your corporate MFA and session policies at the identity provider. Scope access with company membership. Production users receive a four-hour application session.

Example access configuration using fictional identifiers:

```json
{
  "companies": [
    {"id":"north","name":"North Company","toleranceMinor":{"BDT":100},"bankGraceDays":3},
    {"id":"south","name":"South Company"}
  ],
  "members": [
    {"subject":"subject-a","name":"North Finance","scopes":{"north":["finance"]}},
    {"subject":"subject-b","name":"Internal Audit","scopes":{"north":["reviewer","approver"],"south":["reviewer"]}},
    {"subject":"subject-c","name":"Group CFO","scopes":{"north":["cfo"],"south":["cfo"]}},
    {"subject":"subject-d","name":"Platform Operations","scopes":{"north":["admin"],"south":["admin"]}}
  ]
}
```

The finance and reviewer roles can request recovery. The reviewer confirms losses, and a separate subject with the approver role decides the request. The admin role manages jobs. Changing the scoped membership configuration takes effect on the new deployment.

## Source contracts

Use one source ID per company and logical feed. Keep the same ID and record references across retries. These illustrative source definitions show three ways to connect a source:

```json
[
  {"id":"supplier-api","company":"north","kind":"invoice","format":"json","url":"https://feeds.example.invalid/invoices","tokenEnv":"LOSSGUARD_FEED_INVOICES_TOKEN","cursorParam":"cursor","staleHours":48,"map":{"id":"invoice_line_id","invoice_ref":"invoice_number"}},
  {"id":"bank-file","company":"north","kind":"bank","format":"csv","url":"https://feeds.example.invalid/daily-bank.csv","tokenEnv":"LOSSGUARD_FEED_BANK_TOKEN","staleHours":30},
  {"id":"purchase-push","company":"north","kind":"order","format":"webhook","secretEnv":"LOSSGUARD_FEED_PURCHASE_SECRET"}
]
```

- JSON feeds return an array or `{"records":[...],"nextCursor":"opaque","hasMore":true}`. Send `hasMore: false` after the final page. Use a stable `nextCursor` to save the incremental checkpoint. Webhook jobs and file jobs do not overwrite this checkpoint.
- CSV feeds return a UTF-8 file with the canonical header or fields mapped by `map`. Download the canonical template in **Data feeds**. Scheduled exports can be placed behind an approved HTTPS file endpoint or forwarded from an existing SFTP receiver with the push script.
- For an on-premises export, schedule `node scripts/lossguard-feed-push.js /approved/export.csv purchase-push` where the file lands. Supply `LOSSGUARD_ENTERPRISE_ORIGIN` and `LOSSGUARD_FEED_SECRET` through the runner's secret store. The script accepts canonical JSON, CSV, or XLSX and uploads over HTTPS. Replaying an identical file reuses its event ID.
- For direct webhook delivery, send `{ "payload": "<serialized JSON event>" }` to `/api/lossguard/enterprise/hooks/<source-id>`. The serialized event contains `id` and `records`. Send `X-LossGuard-Timestamp` as epoch seconds and `X-LossGuard-Signature` as `sha256=<hex HMAC>` over `timestamp + "." + payload`.
- Each revision needs a stable external `id`, date, currency, and reference. Use decimal major units for amounts, ISO currency codes, and `YYYY-MM-DD` dates. Increment `version` to correct a row. Send a complete newer revision with `void=true` for a reversal. Pipe separators or JSON arrays express multiple bank `payment_refs`. Use the same supplier IDs, invoice references, order references and item IDs across connected feeds. The group workspace reports supported currencies individually. It has no FX conversion configuration.

Manual CSV or XLSX upload remains available to authorized users. The current implementation keeps raw source revisions in the dedicated database. The target architecture calls for a private object store when source artifacts or retention volumes warrant it.

## Jobs, cases and operating checks

The deployed daily cron at 04:00 Asia/Dhaka schedules pull feeds and company scans, then drains part of the durable job queue. Use `GET /api/lossguard/enterprise/worker` with the worker bearer secret to drain queued webhook deliveries, continuation pages and retries more frequently when the customer's freshness SLA requires it. A scheduled worker can run independently of the dashboard. Admins can also queue a feed or process a job from **Data feeds**.

Validate source control totals and resolve rejected rows before relying on a feed in reports. The cases show candidate matching, potential exposure and original records. Supplier invoices aggregate overlapping rules into a single case and use the largest overlap estimate. A posted settlement must match the case and the company currency. Approved recovery allocations consume the available settlement so a second case cannot count the same money. Later changes to settlement evidence put the affected recovery on hold in consolidated totals.

Before onboarding real financial data, verify the identity provider with the customer's IT team, replay a representative backfill, compare source and system control totals by company and currency, test failure alerts, verify the backup and restore procedure, and measure worker runtime and sync latency under the customer's expected transaction volume. The public demo and integration tests use fictional companies. The deployment alone does not certify a particular bank or customer system.

See [AGENTS.md](AGENTS.md) for the architecture, rollout gates and working agreements.
