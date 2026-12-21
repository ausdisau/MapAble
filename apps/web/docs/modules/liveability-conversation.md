# Liveability conversation preview

Use the existing [invitation-only shift preview](./shift-overlay-preview.md) at /care/shift-availability. Leave production disabled. The preview compares fictional places using the same local grid, job fixtures, GTFS mock and liveability assessment as the map.

## Try without a key

1. Choose “Monday morning personal care, step-free home, rent 600, radius 500, minutes 45”. Choose Preview locally. Check the proposed limits and the three areas before applying.
2. Apply to comparison. Select “Also require remote work” and preview again. Demo North now has a remote work conflict. Existing essentials remain in force. Discard to keep the previous search.
3. Preview another message and change a filter manually. The stale proposal cannot be applied while settings differ.
4. Use the manual controls to remove requirements or set weights. Clear conversation erases messages and summaries in the panel. Reset filters and Reset priorities are separate. Reload to reset the whole page.

Local mode supports keywords and the example numeric syntax. It may recognise only part of a sentence. Always review the proposed search. Each comparison concerns a single selected time window. Neither a commute estimate nor an accessible route flag establishes that a particular worker can arrive on time.

## Optional OpenAI Agents SDK mode

Use an isolated development environment. Retain the preview invitation and map controls. The existing apps/web dependency @openai/agents supplies Agent and Runner. Set OPENAI_API_KEY in the server secret store and MAPABLE_SOCIAL_MODEL to an approved structured-output model. The existing intelligence gates MAPABLE_AI_ENABLED, MAPABLE_AI_MODEL_REASONING_ENABLED, MAPABLE_AI_CORE_ENABLED, MAPABLE_AI_CARE_ENABLED, MAPABLE_AI_TRANSPORT_ENABLED, MAPABLE_AI_JOBS_ENABLED and MAPABLE_AI_ACCESS_ENABLED must all be enabled along with MAPABLE_SOCIAL_AGENT. These shared flags can enable other modules. Keep write actions and memory off. No preview needs a public key or browser SDK.

Try “I need morning personal care on Saturday with AAC, step-free home entry, rent up to $600 a week, a stop within 500 metres and a commute of at most 45 minutes.” Use Send to OpenAI for preview only with synthetic messages. This is a billable external request. Inspect the proposed terms, then apply or discard. An additional message is interpreted independently and combined locally with applied choices. Repeat details if referring to a previous message. The model cannot access chat history, map results, account profiles or the current comparison. It cannot answer open-ended questions about real places.

POST /api/care/liveability-search requires same-origin JSON with a content length, an invited session, explicit consent and at most 400 characters. The Node handler allows six calls per user per minute per process. These limits do not span replicas. One structured model turn has a 20-second abort signal, no tools and no session. SDK tracing is disabled and model storage is requested off. This does not guarantee zero retention by infrastructure or providers. Raw entered text goes to OpenAI on explicit send. No automatic redaction is promised. Cancel cannot retract a transmitted message. This route adds no transcript storage and returns no model-generated prose. Never include identifying details, FCA documents or health information.

## Review

From apps/web run pnpm type-check and pnpm exec vitest run tests/social-conversation.test.ts tests/social-conversation-route.test.ts tests/social-liveability.test.ts tests/care-shift-preview.test.ts tests/care-shift-overlay.test.ts. The route tests mock the model and session. Check both modes by keyboard and screen reader, mobile layout, blocked cookies, unsupported limits, denied access and provider timeout. Check that only explicit AI sends reach the agent route. Confirm the environment supports AbortSignal.any and supplies the correct origin and Content-Length. Review monitoring and external data handling before any real use.
