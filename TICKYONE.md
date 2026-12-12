# TickyOne
Run npm start and follow the Finance footer link. The standalone client in public/tickyone can also be served by any static host. It shares the host origin but uses no Finance API, session checks, database or UI code. The demo is publicly accessible. Use fictional data only. Changes live in sessionStorage.

## Delivery plan
1. Current demo — add candidates and questions, record written responses, review manually and flag payroll anomalies. The 40-hour monthly threshold is illustrative. Matching employee, month and amount warrants investigation.
2. Pilot foundation — deploy separately with dedicated origin, authentication, tenant-scoped database and reviewer permissions. Test cross-company isolation, retention and audit logs before storing personal information.
3. Assessment pilot — introduce candidate invitations, rubric versions and optional AI suggestions. Measure agreement with independent human reviewers in Bangla and English. Require human sign-off.
4. Workforce rollout — add onboarding, attendance and leave before payroll. Reconcile against approved pay runs and validate local rules. Then add learning, performance and exit workflows.

## Smoke test
Open TickyHire, add a candidate and question. In TickyExam submit an answer and score zero. Reload and verify 0/100. In TickyAudit repeat EMP-01 for January 2026 at 35000 BDT with 40 hours. Both rows should flag possible duplicates and only the original should flag overtime.
