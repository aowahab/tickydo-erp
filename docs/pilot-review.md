# TickyOne local pilot review

This review records the synthetic implementation evidence for P1, independent P2 work, and P3 hiring, exams, policies, and assistant controls. [The master blueprint](../AGENTS.md) still defines the scope and phase ordering. Phase acceptance remains with the product owner.

Build new product functionality directly in the TickyOne codebase. Lunch and seat booking are native TickyOne implementations with their own fixtures and tests. Existing standalone projects and their data are outside scope.

| Area | Available in the local pilot | Remaining review |
| --- | --- | --- |
| P1 organization and access | Company and site setup, tenant administration, employee bindings and company roles, scoped expiring credentials, company module settings and branding | Platform onboarding, corporate SSO/MFA, privileged support controls |
| P1 approvals and operations | One- and two-stage approval, deadlines, in-app escalation, scoped simulated delivery queue, local recurring worker, company queue monitor, paged audit history and CSV | Hosted scheduling, live Email/SMS providers, full policy controls, production observability |
| P1 recovery | SQLite backup, integrity checks, non-overwriting restore, and upgrade rehearsal from the earlier escalation schema | PostgreSQL parity and hosted recovery, retention, approved recovery targets |
| Independent P2 workplace functions | Workplace overview and Inbox, search, directory, notices, meeting rooms, lunch rosters, claims and corrections, desk booking reports, Helpdesk workflows, visitor reception, equipment allocation, staff transport and passenger lists, company-specific linked services | Hosted lunch scheduling and external notifications, QR passes and asset tags, recurring shuttle routes, SSO and data connectors |
| P3 hiring and onboarding | Requisition approval, careers intake and private tracking, interview agenda and responses, evaluation, independently reviewed offers, exam assignment and authorized onboarding | Contact verification, attachments, calendar delivery and retention |
| P3 Exam Studio | Reviewed question bank, editable English and Bangla question drafts, timed exams with recovery, private invitation codes, separate grading and HR release, independently reviewed appeals | Hosted exam workload and rubric calibration |
| Learning Hub pilot | Company course catalogue, staff assignments, due dates, Inbox, lesson completion and private printable certificates gated by a released exam result where required | Practical assessments, mixed media and rollout review |
| P3 assistant and policies | Source citations from current published notices and approved policy versions, role-scoped search, policy acknowledgement in Inbox, optional OpenAI answers, shared daily quota and tenant AI usage | Live provider approval, retention review and broader Bangla and English answer evaluation |

## Review the demo

Use a fresh passwordless TickyOne sandbox, choose **Delta Foods**, and open **Apps**. **Notices** contains a sample safety briefing. **Ask notices** finds an excerpt and identifies its source. **Meeting rooms** contains a sample training room. **Seat booking** has three sample desks and lets you reserve or cancel a desk. **Directory** exposes the fictional company's active staff. Try **Hiring pipeline**, **Exam Studio**, **Policy Library**, or **AI usage** with fictional records. Organization and user-administration demos use isolated fictional changes.

## Verified boundaries

- The SQLite suite includes same-name companies in different tenants, controlled HR approval, role and module entitlements, company-specific scheduling, credential expiry and revocation, and a data-preserving upgrade from migration 009.
- For the PostgreSQL foundation suite, set `TICKYONE_TEST_POSTGRES_DSN` to a disposable loopback PostgreSQL database after installing package dependencies and run `node --no-warnings --test test/tickyone-foundation.test.js`. The suite creates and removes an isolated schema. This mode skips the two test cases that run the local SQLite notification simulator. Local PostgreSQL 17 checks include competing seat reservations and roster captures through separate connections.
- The [local PostgreSQL workplace load rehearsal](p2/workplace-load.md) covers four tenants, 12 companies, and 14,400 fictional workers.
- The [local PostgreSQL examination rehearsal](p3/exam-load.md) verified 1,200 fictional candidates across 12 companies with 16 independent connections.
- The recovery rehearsal opens an isolated restored copy and checks access with two separate tenant identities.
- Mobile Chromium checks used in-memory or temporary-file synthetic stores and an isolated loopback server. External service shortcuts were inspected without opening their destinations. The assistant's provider exchange was tested with a controlled mock.

The [foundation workload](p1/measure-foundation.cjs) ran for 270 seconds with four fictional tenants, 12 companies, and 4,800 staff. It checked 10,504 in-process calls and 116 fixture writes, including permission checks and rejected stale writes, with zero failed checks. Median elapsed call time was 11.8 ms and p95 was 66.1 ms. These are local SQLite observations from an in-memory fixture. Production sizing still requires representative PostgreSQL, network, queue, and concurrency measurements. The complete local regression suite also passed in six consecutive runs.

The work remains on the local `feature/tickyone` branch. The Cloud demo is a preview of fictional data. Hosted production changes and organization acceptance are separate release steps.
