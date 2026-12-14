# TickyOne Learning Hub

Enable **Learning Hub** in an individual company's **Module settings**. HR can create or edit a draft course with a title, description and one to three text lessons. Publishing fixes the lesson content and any required exam pass mark. HR can assign a published course to an active staff member using their employee ID and a Dhaka due date. Archiving ends new assignments and preserves existing learning access and completion records.

An employee opens the course from **Inbox** or **My courses**, reads each lesson and marks it complete in order. The final lesson records the time the learner finished the coursework. A lesson-only course then clears the Inbox item and issues its certificate. An employee with an unfinished course after its due date can still finish it. The HR course page shows paginated assignment progress and completion totals. The learning record lists completed courses and their certificates.

Employees can open it from the course or **Learning record** and print it or save it as a PDF. A certificate snapshots the learner name, course title, issuing company, and completion and issue dates. HR can look up the reference inside the issuing company and revoke it with a reason. A revoked certificate remains in the learning record with its status. HR can also open certificates from the course roster. The workspace shows current validity, including for certificates that have previously been printed.

## Required course exams

Enter an **Exam pass mark (%)** in a draft to require an Exam Studio assessment. With both modules enabled, HR opens the published course roster, selects **Assign assessment** for an employee and chooses an open or upcoming paper. The invitation is bound to that company and employee's course assignment. Share the invitation code privately. The employee sees the paper, schedule and released result in the course screen. HR can use a different paper for a retake.

The employee can claim a certificate after finishing the lessons and receiving a released passing result. The Inbox keeps the item until the claim succeeds. TickyOne records the claim date as the assessed completion date and links the certificate to the qualifying invitation. If revocation or a correction makes that result ineligible, the certificate displays **On hold** in the workspace and its print option disappears. The existing reference stays in the record. An already printed copy can be checked by HR using its reference.

Migration 046 adds the pass-mark and invitation link. Existing lesson-only courses retain automatic certificates.

Migration 045 issues certificates for valid existing completions and keeps the original completion dates. Their issue date is the date the migration runs. Drafts and incomplete assignments are ineligible.

HR actions follow the existing company revision check. Lesson completion uses the signed-in employee's company staff binding and locks each assignment on PostgreSQL. Retrying a completed lesson returns the original progress without creating a second audit event. Module entitlements and company identity apply to every course operation. Migration 044 adds dedicated course and assignment records.

For the sandbox, choose **Delta Foods → Learning Hub → Try employee view** and open **Inventory handover**. Open **Audit evidence practice** to try the optional exam workflow with a fictional passing result. The assigned samples are also available from **Inbox**. Use **Manage courses** to try the catalogue.

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A14, C02, E01, E03–E05 | Verified locally on SQLite and PostgreSQL 17 | Integration tests cover draft visibility, publishing, active staff, isolation across tenants and employees, duplicate assignments, ordered and concurrent marking, deadlines, archival, certificate access, revocation, audit history, legacy completions, released exam results, duplicate claims and invalidated evidence. | Skills, practical assessments, CPD, multimedia, group assignments and reissuing a held assessed certificate against a different exam |
| E06–E07 | Verified locally on mobile Chromium | Demo and private workspace exercise course creation, publication, assignment, Inbox entry, learner completion, an A4 PDF, HR lookup, and revocation. The assessed flow includes candidate submission, HR release and certificate claim. | Hosted acceptance and broader device trial |
