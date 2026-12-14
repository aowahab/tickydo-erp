# TickyOne Exam Studio

Enable **Exam Studio** per company in **Module settings**. HR proposes multiple-choice or written questions. A different assigned company reviewer can approve or decline each question. HR can select up to 40 approved questions and schedule a timed paper in Dhaka time. Retiring a question removes it from future papers and preserves scheduled papers.

HR issues a unique candidate roll and a separate invitation code. The code appears at issuance or replacement. Codes are stored as digests, expire 30 days after a paper closes, and can be revoked. The candidate portal opens only the assigned paper. Each attempt uses a shuffled question and option order, autosaves with revision checks, and resumes at the same deadline. If time runs out, the last saved answers become the submission. A repeated submission preserves the original receipt.

MCQ points are computed on the server. A company reviewer other than the paper creator records written points and evidence against the question rubric. HR releases the total after the exam closes and grading is complete. The candidate receives the total and possible points. Answers, correct options, and rubrics remain private to staff review as applicable.

After release, a candidate can submit one appeal while the invitation remains valid. The appeal reviewer must be different from both the paper creator and the original grader. The reviewer may uphold the result or revise written points with evidence. HR publishes the decision before it changes the candidate’s visible result. The original grades and appeal activity remain available for review. The exam roster can show open appeals only.

In the sandbox open **Delta Foods → Exam Studio**. Its **Candidate portal** link leads to **Try sample exam**. The management fixtures and the practice exam use fictional records.

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A14, C01, E01, E03, E04, E05 | Verified locally on SQLite and PostgreSQL 17 | Migrations 032–033 and 038 cover moderation, immutable papers, scoped invitations and attempts, versioned saves, timing, grading and release. Tests cover two independent PostgreSQL connections, replay, expiry, cross-tenant access, credential replacement, answer-key exclusion, and confidential appeals through publication. | Representative concurrent candidate workload, rubric calibration, attachment-based exams and hosted acceptance |
| E06, E07 | Verified locally | Mobile Chromium tested private question approval, scheduling, invitation login, autosave and resume, grading, release, the candidate appeal and independent decision, and the sample portal. | Broader device trial and owner review |

Disabling the company module pauses access and preserves exams, attempts, grades and audit records. The migrations add separate tables. Existing Recruitment and Examinations screens retain their original records.
