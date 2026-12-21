# Community and property filters

Use the [Observatory](./observatory.md) in the existing invitation-only preview. Select a shift in Grid. The dashboard uses the current shift and the manually entered fictional home examples. No live rentals or individual signed inspection records are searchable. Empty examples are excluded from search results.

## Try the local search

- Type Ryde or Canada Bay. Press Enter, inspect the proposed chips and apply. Remove a council chip to narrow the map.
- Enter Western Sydney median rent under $500. This compares council medians from the 2021 Census. The area comparison is historical.
- Enter a fictional home in Ryde, mark step-free entry Met and set weekly rent to 550. Search for Ryde step-free homes up to $600. Review the linked example. Unknown evidence never passes a required check.
- Use Add council, Catchment, Require feature or a weekly limit without typing a sentence. Clear search resets filters only. It leaves examples and participant priorities in place.

Council names form a union intersected with the region. Required property checks and a home limit must all match the same home. An explicit median limit applies independently to its LGA. Under means strictly below in whole Australian dollars. A search result may still have conflicts with other personal essentials. The assessment explains these separately. Map shading uses visible areas. Investment ranks retain the original ten-council reference population.

## Optional transformer

Follow the [AI controls](./liveability-conversation.md) and enable public evidence. The existing authenticated API accepts mode observatory, an explicit consent flag and the current message. The configured OpenAI model returns a constrained filter proposal with no tools. No home records, session history or participant weights are included in the model input. The typed message itself leaves the browser on explicit send, so use only fictional details. Local parsing handles a limited English vocabulary. Both modes require review and can miss details. The assistant cannot override mandatory conditions or approve a property. A rejected proposal leaves active settings intact.

From apps/web run pnpm exec vitest run tests/observatory-search.test.ts tests/observatory.test.ts and pnpm type-check. Check empty results, keyboard removal, change of council, failed AI requests and preservation of applied filters in a browser.
