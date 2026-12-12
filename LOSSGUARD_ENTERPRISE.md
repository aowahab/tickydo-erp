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
| `LOSSGUARD_ARCHIVE_KEYS` | Secret JSON keyring mapping key IDs to 32-byte keys encoded as 64 hex characters |
| `LOSSGUARD_ARCHIVE_ACTIVE_KEY` | Optional key ID for new encryption. The first configured key is the default. |
| `BLOB_READ_WRITE_TOKEN` | Production-only Vercel private Blob connection |
| `LOSSGUARD_AI_MODEL` | Optional Vercel AI Gateway model identifier. The default is `openai/gpt-4.1-mini`. |
| `AI_GATEWAY_API_KEY` | Optional gateway credential for external runtimes. Vercel deployments can use their OIDC token. |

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
- Each revision needs a stable external `id`, date, currency, and reference. Use decimal major units for amounts, ISO currency codes, and `YYYY-MM-DD` dates. Increment `version` to correct a row. Send a complete newer revision with `void=true` for a reversal. Pipe separators or JSON arrays express multiple bank `payment_refs`. Use the same supplier IDs, invoice references, order references and item IDs across connected feeds. The group report preserves original-currency totals. Treasury feeds can also provide reporting rates using the contract below.

Manual CSV or XLSX upload remains available to authorized users. Users with the admin role can upload FX rates. Configure the private archive before connecting customer data.

## Private evidence archive

On successful ingestion, LossGuard archives the source batch and available original bytes in one compressed object. The application encrypts the object with AES-256-GCM before upload. PostgreSQL retains normalized records, immutable revision references, the archive checksum, and row positions. Evidence endpoints authorize the requester against the case's company and validate the archive before returning the selected row. The UI never receives a Blob URL or an encryption key.

Keep the Blob credential and archive keyring scoped to the production environment. Retain older keys with their original IDs to read historical evidence after rotation. Legacy evidence retains its database read path. Queue payloads retain original content until successful processing so retries can complete. Retain the database, encrypted object versions and keyring together for recovery. Apply the customer-approved retention and backup policies to both storage systems.

## Treasury FX and reporting currency

Use records with `kind=fx`, original `currency`, `quote_currency`, `date`, a positive `rate` with up to eight decimals, and a treasury `reference`. A rate is quote currency per unit of original currency. For example, `USD,BDT,121.50` means 121.50 BDT per USD. Load approved direct rates through the configured treasury feed or an admin spreadsheet.

The report uses the latest accepted rate on or before the basis date, with a seven-day freshness window. Exposure and confirmed loss use the case detection date. Verified recovery uses the settlement date. Historical allocations without a stored settlement date use their approval date. Calculations use integer minor units and round at the company, source currency, date, and measure subtotal. Missing, stale, or conflicting rates produce a clearly labeled partial total with the excluded subtotals listed. The CSV keeps original and converted company rows separate.

## AI case review

The review panel shows a saved bilingual AI example on fictional cases and a rule-based checklist for private cases when live AI is disabled. To enable live AI, verify the Vercel AI Gateway billing setup, add `aiEnabled: true` to the approved company configuration, and set `aiDailyLimit` if the default of twelve generations per company is unsuitable.

Company-scoped Finance, Reviewer, and Approver roles can generate a review. The request sends rule categories and evidence types. It omits names, identifiers, documents, account numbers, amounts and notes. The gateway request requires zero-data-retention routing. LossGuard validates the structured English and Bangla response, caches it for the same case facts and model, and records the request in case activity. Reconciliation, amounts and approvals continue through the existing workflow.

## Jobs, cases and operating checks

The deployed daily cron at 04:00 Asia/Dhaka schedules pull feeds and company scans, then drains part of the durable job queue. Use `GET /api/lossguard/enterprise/worker` with the worker bearer secret to drain queued webhook deliveries, continuation pages and retries more frequently when the customer's freshness SLA requires it. A scheduled worker can run independently of the dashboard. Admins can also queue a feed or process a job from **Data feeds**.

Validate source control totals and resolve rejected rows before relying on a feed in reports. The cases show candidate matching, potential exposure and original records. Supplier invoices aggregate overlapping rules into a single case and use the largest overlap estimate. A posted settlement must match the case and the company currency. Approved recovery allocations consume the available settlement so a second case cannot count the same money. Later changes to settlement evidence put the affected recovery on hold in consolidated totals.

Before onboarding real financial data, verify the identity provider with the customer's IT team, replay a representative backfill, compare source and system control totals by company and currency, test failure alerts, verify the backup and restore procedure, and measure worker runtime and sync latency under the customer's expected transaction volume. The public demo and integration tests use fictional companies. A local benchmark imported four thousand synthetic transactions and reconciled two thousand allocations. A PostgreSQL logical restore rehearsal reproduced the eighteen original sample cases with matching checksums. The deployment alone does not certify a particular bank, customer system, point-in-time recovery policy, or production throughput.

See [AGENTS.md](AGENTS.md) for the architecture, rollout gates and working agreements.
