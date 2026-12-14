# TickyOne assets

Enable **Assets** in a company's **Module settings**. Company HR registers equipment with a unique company asset tag at a registered site and assigns it to an active employee using their staff code. The employee can confirm receipt and request a return. Company HR records the actual return and its condition. Equipment returned damaged or in need of service stays in **Maintenance** until an HR operator marks it available. HR can retire equipment once it has been returned.

HR sees the company inventory and each asset's allocation history. Employees see their own current and returned items and only their own allocation details. The company audit history tracks handover, receipt, return request, return, repair clearance, and retirement.

Open **Delta Foods → Assets** in the sandbox. Assign the sample laptop, request its return, and mark it damaged when recording the return. The sandbox combines employee and HR actions.

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A02, A10, C02, E01, E03, E04, E05 | Verified locally on SQLite and PostgreSQL 17 | Migration 028 stores inventory and allocations with one active holder per asset. Foundation tests cover competing allocations, company boundaries, private allocation history, receipt, return, maintenance, and reallocation. | QR tags, stocktake, approved exit clearance and procurement links, retention and hosted acceptance |
| E06, E07 | Verified locally | Mobile Chromium used the sandbox and an isolated private company to verify the handover and return flow. | Owner review and representative inventory workloads |

Disabling Assets hides it and retains the associated inventory and allocation history. Migration 028 is additive.
