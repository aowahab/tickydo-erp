# TickyOne Exam Studio

Enable **Exam Studio** per company in **Module settings**. HR proposes multiple-choice or written questions. A different assigned company reviewer can approve or decline each question. HR can select up to 40 approved questions and schedule a timed paper in Dhaka time. Retiring a question removes it from future papers and preserves scheduled papers.

Under **Draft written question**, HR can select English or Bangla, enter a general topic and choose the points. The template runs without a provider. A private tenant can opt into an OpenAI draft on each request. The provider receives only the topic, language and points entered for the draft. TickyOne checks that the returned rubric adds up to the requested points and falls back to the template when the provider cannot produce a valid draft. HR edits the question and rubric before submitting them to the existing independent review queue. A generated draft never changes the question bank until HR explicitly submits it.

The optional provider uses `TICKYONE_EXAM_AI_TENANT`, `TICKYONE_EXAM_AI_MODEL` and the existing `OPENAI_API_KEY` binding. It shares the tenant’s daily AI allowance with Notices and Policy Library. Migration 043 keeps existing operation records and allows tenant administrators to see Exam Studio request outcomes in **AI usage**. The log retains request metadata. The provider path was exercised with a mock, and mobile Chromium verified the sample draft through paper selection.

HR issues a unique candidate roll and a separate invitation code. The code appears at issuance or replacement. Codes are stored as digests, expire 30 days after a paper closes, and can be revoked. The candidate portal opens only the assigned paper. Each attempt uses a shuffled question and option order, autosaves with revision checks, and resumes at the same deadline. If time runs out, the last saved answers become the submission. A repeated submission preserves the original receipt.

MCQ points are computed on the server. A company reviewer other than the paper creator records written points and evidence against the question rubric. HR releases the total after the exam closes and grading is complete. The candidate receives the total and possible points. Answers, correct options, and rubrics remain private to staff review as applicable.

After release, a candidate can submit one appeal while the invitation remains valid. The appeal reviewer must be different from both the paper creator and the original grader. The reviewer may uphold the result or revise written points with evidence. HR publishes the decision before it changes the candidate’s visible result. The original grades and appeal activity remain available for review. The exam roster can show open appeals only.

In the sandbox open **Delta Foods → Exam Studio**. Its **Candidate portal** link leads to **Try sample exam**. The management fixtures and the practice exam use fictional records.

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A14, C01, E01, E03, E04, E05 | Verified locally on SQLite and PostgreSQL 17 | Migrations 032–033 and 038 cover moderation, immutable papers, scoped invitations and attempts, versioned saves, timing, grading and release. Tests cover two independent PostgreSQL connections, replay, expiry, cross-tenant access, credential replacement, answer-key exclusion, and confidential appeals through publication. | [Hosted workload acceptance](exam-load.md), rubric calibration, attachment-based exams and hosted acceptance |
| E06, E07 | Verified locally | Mobile Chromium tested private question approval, scheduling, invitation login, autosave and resume, grading, release, the candidate appeal and independent decision, and the sample portal. | Broader device trial and owner review |

Disabling the company module pauses access and preserves exams, attempts, grades and audit records. The migrations add separate tables. Existing Recruitment and Examinations screens retain their original records.


## Next increments (planned; not implemented)
See [master blueprint section I](../../AGENTS.md#i-exam-studio-security-and-ai-assessment-extension-p3) and [traceability](../p0/matrix.md).
1. AI-assisted rubric grading: inspect existing grader and schema; add tenant-opt-in draft generation, validate criterion scores, preserve independent reviewer and release authority; add mocked provider and isolation tests.
2. Browser integrity: server-enforced session policy and advisory visibility/fullscreen events; consent and accessible alternatives; reviewable incidents, not automatic cheating verdicts.
3. Managed secure client: evaluate supported OS/client combinations, signed configuration, display and screen sharing restrictions; explicitly record unsupported controls and physical-device limitations.
4. Hosted acceptance: recovery, concurrent workload, accessibility, false positives and rubric calibration. Record code paths, migration, tests and results per increment before marking verified.

### EX-AI-01 increment 1 (15 December 2026)
Added `public/tickyone/hr/foundation/exam-grade-draft.js`: pure advisory criterion-score validation, bounded integer scores, unique criterion IDs, complete coverage and server-calculated total. Added `test/tickyone-exam-grade-draft.test.js` with valid and malformed score cases. Tests authored, not executed. Existing rubrics are free text; structured approved rubric migration, provider consent/quota, reviewer authorization, persistence, API/UI and calibration remain pending. No runtime wiring or deployment.

### EX-AI-01 increment 2 (15 December 2026)
Migration 047 adds nullable `structured_rubric` to the question bank and is registered in the foundation store. Question creation accepts optional structured criteria with server-assigned IDs, bounded integer points totaling the question maximum and validated evidence text. Staff question listing exposes the criteria for review; existing approval workflow and legacy free-text rubric remain. Existing questions are not backfilled. Provider grading, reviewer UI, candidate exclusion regression, migration/rollback rehearsal and SQLite/PostgreSQL tests remain pending. Code committed, tests not executed; no deployment.

### EX-AI-01 increment 3 (15 December 2026)
Added advisory OpenAI grading provider, reviewer-only `exam-ai-grade-draft` API, structured rubric editor and staff review display. Migration 048 extends shared AI usage metadata. Configuration: `TICKYONE_EXAM_GRADING_TENANT`, `TICKYONE_EXAM_GRADING_MODEL`, `OPENAI_API_KEY`. Provider receives question, structured rubric and answer only; explicit reviewer consent and tenant allowlist required. Reviewer must not send confidential or personal information; automated redaction and institutional consent verification remain outstanding. Draft scores are displayed, not automatically recorded. Final grade remains existing manual workflow. Mock provider tests authored, not executed. Outstanding: syntax and regression checks, SQLite/PG migration rehearsal, durable draft provenance/override audit, idempotency, retention, redaction, calibration, authorization race checks, browser acceptance, hosted load. Do not enable provider in production before these gates.

### EX-AI-01 increments 4–5
Migration 049 and grading integration persist scoped draft provenance, model, requester, input fingerprint and outcome; identical requests reuse the stored outcome. Contact-data screening blocks likely email addresses and long numeric identifiers, including Bangla digits. This is not comprehensive PII detection. Commits c172e79 and 71dab7d are unverified runtime code. Outstanding: stale reservation recovery, retry policy, retention, override linkage, privacy review, authorization race checks and full SQLite/PostgreSQL regression. Keep provider disabled until acceptance. EX-SEC-01 remains planned.
