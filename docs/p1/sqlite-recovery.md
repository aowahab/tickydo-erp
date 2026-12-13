# TickyOne P1 SQLite recovery rehearsal

Use the recovery commands with a synthetic local foundation database. The SQLite online backup API copies committed data from the main file and WAL. The tool validates the staged snapshot before publishing it to a fresh file with restricted permissions.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| E04, E05, E07 · Snapshot and recovery | Verified locally in SQLite | `scripts/tickyone-backup.cjs` creates, verifies and restores standalone copies. A recovery test copies a database with a populated WAL, checks snapshot and restored row counts and logical SHA-256, and opens a separate database connection against the restored file to recheck two-tenant authorization. Tests also verify overwrite protection and rejection of unrelated SQLite files. | Hosted PostgreSQL backup and restore, off-site encryption and retention, approved RPO/RTO and release rehearsal |

## Rehearse

1. Create an isolated copy with `node scripts/tickyone-backup.cjs create /tmp/source.sqlite /tmp/backup.sqlite`.
2. Run `node scripts/tickyone-backup.cjs verify /tmp/backup.sqlite`. The report contains migration IDs, counts and a deterministic digest of the foundation table rows. It omits record contents.
3. Restore into a new file with `node scripts/tickyone-backup.cjs restore /tmp/backup.sqlite /tmp/restored.sqlite`.
4. Compare the reports and start a separate local workspace using `HR_TENANT_SQLITE_FILE=/tmp/restored.sqlite`, with the matching synthetic access configuration. Check login scope, representative employee records and audit history.

The commands never overwrite a destination. Keep the running dataset until reconciliation passes. Environment access configuration and external integrations are outside the database snapshot and must be recovered through their own approved procedures. The rehearsal covers the dedicated TickyOne foundation store. Finance and legacy HR data require their own recovery procedures.
