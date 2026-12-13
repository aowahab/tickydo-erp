# P0 lunch and seat parity checklist

Candidate source code is available for both workplace workflows. Source review is read-only. The authoritative deployment, policy owners, and test fixtures remain to be confirmed.

| Workflow | Evidence found | Fixture and acceptance check |
| --- | --- | --- |
| Daily employee meal response | Authenticated lunch API and persisted employee response model, with local cutoff handling and a confirmation flow | Replay yes, no and unanswered for the same date. Check exact cutoff behavior and an approved override by the responsible role. Compare per-person and company totals. |
| Lunch administration and reports | Administrative settings, employee lifecycle functions, historical reports and export paths | Verify active-only rosters, edited historical response audit, claim status, ID mapping, and the same date-range and monthly totals in both systems. |
| Seat booking | User-facing seat board, administrative seat screen, booking and cancellation flows, and browser-local persistence in the inspected prototype | Confirm which system is authoritative for live capacity, map stable seat identifiers, and test two users reserving the same seat and time from separate sessions. Verify cancellation, history and authorization independently. |
| Cutover | Candidate code only so far. A browser-local prototype does not establish a shared booking store. | Review trusted identity mapping, capture an approved export or fixture, reconcile in isolation, and require product and site-owner acceptance before migrating any workflow. |

The public TickyOne repository keeps this evidence at the behavior level. Candidate repository names, source files, credentials, and staff data remain with the authorized source owners.
