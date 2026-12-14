# TickyOne Learning Hub

Enable **Learning Hub** in an individual company's **Module settings**. HR can create or edit a draft course with a title, description and one to three text lessons. Publishing fixes the lesson content so every participant completes the same material. HR can assign a published course to an active staff member using their employee ID and a Dhaka due date. Archiving ends new assignments and preserves existing learning access and completion records.

An employee opens the course from **Inbox** or **My courses**, reads each lesson and marks it complete in order. The final lesson records the course completion time and clears the Inbox item. An employee with an unfinished course after its due date can still finish it. The HR course page shows paginated assignment progress and completion totals. The learning record confirms the employee marked all course lessons complete. Exam results and professional qualifications are outside this certificate’s scope.

A certificate is issued once when the final lesson is completed. Employees can open it from the course or **Learning record** and print it or save it as a PDF. A certificate snapshots the learner name, course title, issuing company, and completion and issue dates. HR can look up the reference inside the issuing company and revoke it with a reason. A revoked certificate remains in the learning record with its status. HR can also open certificates from the course roster. The workspace shows current validity, including for certificates that have previously been printed.

Migration 045 issues certificates for valid existing completions and keeps the original completion dates. Their issue date is the date the migration runs. Drafts and incomplete assignments are ineligible.

HR actions follow the existing company revision check. Lesson completion uses the signed-in employee's company staff binding and locks each assignment on PostgreSQL. Retrying a completed lesson returns the original progress without creating a second audit event. Module entitlements and company identity apply to every course operation. Migration 044 adds dedicated course and assignment records.

For the sandbox, choose **Delta Foods → Learning Hub → Try employee view** and open **Inventory handover**. The same sample is available from **Inbox**. Use **Manage courses** to try the catalogue.

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A14, C02, E01, E03–E05 | Verified locally on SQLite and PostgreSQL 17 | Integration tests cover draft visibility, publishing, active staff, isolation across tenants and employees, duplicate assignments, ordered and concurrent marking, deadlines, archival, certificate access, revocation, audit history and legacy completions. | Exams tied to courses, skills, assessments, CPD, multimedia and group assignments |
| E06–E07 | Verified locally on mobile Chromium | Demo and private workspace exercise course creation, publication, assignment, Inbox entry, learner completion, an A4 PDF, HR lookup, and revocation. | Hosted acceptance and broader device trial |
