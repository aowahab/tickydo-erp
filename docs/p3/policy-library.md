# TickyOne Policy Library

Enable **Policy Library** from a company's **Module settings**. HR proposes policy text and chooses its audience. Company-wide policies are visible to all company workspace roles after publication. The **HR and reviewers** audience limits visibility to those two roles. **HR only** documents require a second company HR operator to publish. Other policies require an assigned company reviewer. No proposer can approve their own version.

A proposed revision stays private to the document's operators until independently published. Readers continue to see the current publication in the meantime. Operators can inspect earlier versions and review notes. Archiving removes the document from reader access and source retrieval. The company audit history records workflow actions.

A reviewer can require employees to acknowledge a company-wide publication. The employee’s **Inbox** opens the exact version and clears the task after acknowledgement. A replacement copy requires a new acknowledgement if the reviewer selects that setting again. HR can see how many enabled employees with company access have acknowledged the current version.

**Ask policies** returns excerpts with company, policy title and version. Clicking a citation opens the cited policy through the same document permissions. The sandbox supports English and Bangla examples. If an employee's source version has been replaced, they can return to the library for the current published version.

Workspace **Search** also returns accessible current publications. Open a policy result to read that version directly. Search and policy answers select matching publications across the authorized collection, including older policies. Search compares case-insensitive normalized text in both Bangla and English. This retrieval does not require a model connection.

The optional provider uses the existing OpenAI Responses integration with a shared per-tenant limit of 25 calls per UTC day. A request requires explicit user selection, a configured tenant and model, and a reviewer-approved company-wide source version. Only selected excerpts for those versions reach the provider. Without a configured provider, the app returns excerpts. Configuration uses `TICKYONE_KNOWLEDGE_AI_TENANT`, `TICKYONE_KNOWLEDGE_AI_MODEL`, and the existing provider key binding.

Tenant administrators can inspect model use for both assistants in [AI usage](notice-assistant.md#ai-usage).

| Requirements | Status | Evidence | Open work |
| --- | --- | --- | --- |
| A15, B01, B07, C03, E01, E03, E04, E05 | Verified locally on SQLite and PostgreSQL 17 | Migrations 034, 041 and 042 cover separate approval, audience enforcement, old version isolation, older publications in a 520-document collection, source freshness, archival, provider consent, and concurrent acknowledgement retries. A mock verifies the provider receives only approved excerpts. | Live provider evaluation and retention, document upload, attachments, retention policy and external connectors |
| E06, E07 | Verified locally | Mobile Chromium checked publication, citation navigation, Bangla search employee acknowledgement through Inbox, and new-version visibility after approval. | Adoption review and representative indexing workload |

The migration creates separate document and version tables. Disabling the module retains records and removes workspace access.
