# TickyOne notice assistant

**Notices → Ask notices** searches the newest 500 current, published notices the viewer can access. It returns up to three matched excerpts with company and notice titles. The sandbox uses fictional excerpts and needs no model connection. A private tenant can optionally generate an answer using only matched excerpts approved by HR.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A03, A15, B01, B02, B07, C03 · Grounded answers and source access | Verified locally | SQLite tests cover company isolation, exclusion of unpublished notices, and source citations. The browser shows published excerpts independently of the provider. HR approves excerpts on a draft before publication. | Wider content retrieval, relevance and multilingual answer evaluation |
| B02, B07, E03, E04 · Optional model processing | Verified with a mocked provider response | The backend sends only approved source excerpts after the person explicitly opts in to send the question. It uses a single configured tenant, an 8-second timeout, no model tools, and a 25-call daily limit. It checks that returned citations match supplied source IDs and falls back to excerpts when the model is unavailable or the citations are invalid. | Live provider acceptance, tenant policy administration, privacy review, broader abuse and quality testing |

The live model path requires an approved server configuration with `TICKYONE_NOTICE_AI_TENANT`, `TICKYONE_NOTICE_AI_MODEL`, and `OPENAI_API_KEY`. Runtime secrets belong in the deployment's approved secret store. No key is included or required for local excerpt search. The tested integration uses a mocked Responses endpoint result. The request sets `store: false`; provider-side retention and licensing still depend on the approved account terms.

For the passwordless demo, select **Delta Foods → Notices → Ask notices** and ask about the safety briefing. The returned excerpt is attributed to the published sample notice.

## AI usage

Tenant administrators can open **AI usage** to see the shared UTC-day request count and outcomes for Notices, Policy Library and Exam Studio question drafts. Each eligible provider request reserves one allowance and records its feature, time, and approved excerpt count in the same transaction. The completed record shows whether the provider answered, timed out, was unavailable, or returned an invalid result. A reservation left pending has an unconfirmed outcome. The log stores neither the question nor the excerpts, response, user identity, or provider credentials. The daily count can include activity from before operations logging was introduced.

Migration 039 adds these operation records. Synthetic tests verify role and tenant isolation, UTC day selection, pagination, quota accounting, and provider fallbacks. The sandbox has fictional examples.
