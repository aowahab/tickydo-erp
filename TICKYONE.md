# TickyOne | Group HR implementation plan

Target a diversified Bangladesh group. ACI is a design reference. No access to its employee data, policies or endorsement is assumed.

## Delivery sequence and gates

1. Establish the group model. Group HR sees consolidated headcount, payroll and pending work. Company HR operates only on its company. Site and department belong to each assignment. Separate HR records, credentials and history from Finance. Verify isolation with two companies.
2. Hire to work. Capture applicants, written assessments and human scores. Convert once to an onboarding record. Verify documentation before activation. Track daily shifts across factories, outlets, field teams and offices. Reject duplicate attendance and conflicting approved leave.
3. Work to pay. Route leave for review. Snapshot monthly pay from base, approved inputs and recorded overtime. Require review before issuing payslips. Prevent duplicate employee-month runs. Track goals, training, exit clearance and settlement. Keep history after separation.
4. Validate with synthetic data. Test role boundaries, transitions, totals, mobile layout and Finance regression. Keep a public fictional sandbox separate from private workspaces.
5. Before a real pilot, confirm the legal entity register, reporting hierarchy, leave calendars, shift rules, overtime eligibility, tax year, benefit and separation rules with authorised HR, finance and legal owners. Reconcile two parallel pay cycles. Require SSO/MFA, backups with restore drills, independent security review, monitoring, data retention and incident procedures.
6. Pilot one office and one plant before field and retail rollout. Add employee identity and self-service, biometric and consent-based field integrations, ERP export reconciliation, Bangla assistant, human-reviewed AI assessments and aggregate retention analysis. Evaluate against reviewer benchmarks before use. Never automate selection or disciplinary decisions.

## Success criteria
Measure time to onboard, missing punches, approval turnaround, payroll discrepancies, unresolved audit items and training completion by site. Establish baseline and acceptance thresholds with each pilot owner. Stop rollout on cross-company disclosure or unexplained payroll differences.

## Running the pilot build
Open /tickyone/index.html. The sandbox has synthetic records and simulates both actors. It resets when its tab closes. Never enter real information there. The shared HTTP entry points dispatch /api/tickyone to an independent handler. It does not use Finance accounts, tables or database credentials.

Private workspace is disabled until configured. For controlled testing set HR_STORE_DSN to a dedicated PostgreSQL connection, or locally set HR_SQLITE_FILE to a private writable database path. Set HR_ACCESS to a JSON object keyed by the lowercase SHA-256 digest of the exact string "Bearer " followed by a unique random 32-byte hex access key. Each value has name (unique actor), role (hr, reviewer or employee) and company (exact entity name, or null for group HR/reviewer). Employees also require their uppercase employee code in code and a non-null company. Never commit keys. Use separate operator and reviewer accounts. Removing a digest revokes access after configuration reload. The browser holds the key in memory until reload.

This pilot uses one versioned JSON snapshot and optimistic concurrency. Replace with indexed tenant tables and external immutable audit storage before scaling. Whole BDT and whole hours only. Leave uses calendar days. Exit amounts and tax are entered manually. Release records approval only and sends no funds. Payroll corrections and reversals need an approved process before real use.
