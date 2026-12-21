# Progressive property index · Observatory preview

In the invited [Observatory search](./observatory-search.md), select a shift in Grid. Open Property index and follow Go to example importer. Alternatively enter a weekly rent or an evidence check in the benchmark editor. Use fictional inputs only.

1. Download the [sample JSON](../../public/examples/mapable-demo-homes.json) or use the download link in the importer.
2. Select the file. Review its three entries and add each with the corresponding Index button. Only selected homes enter the comparison.
3. Search locally for “step-free homes up to $600”. Apply the proposed chips. Demo 1 matches. Demo 2 lacks entry evidence and demo 3 has no rent.
4. Edit the first home and change step-free entry to Unmet. That home drops out immediately. It remains available in the unfiltered Property index for further review.
5. Remove individual homes or clear all examples. Reloading ends the session. Clear search only resets search filters.

The editor holds up to 12 homes including blank drafts. Files up to 32 KiB use format mapable-demo-v1. Each example requires a distinct demo key (demo- and one to five digits), a supported five-digit LGA code and at least one known check or whole-dollar weeklyRent. Allowed checks are entry, bath, doors, circulation and toilet. Values are Met, Unmet or Unknown. Other fields, including addresses and verification claims, fail validation. Files with duplicate keys are rejected. Keys already added to this session are skipped on import. Edit the existing entry to correct it.

The in-memory index reconciles the full small session snapshot on edits. It compares the current council, rent and evaluated feature states, reuses unchanged documents and updates only affected feature sets. Deletion removes postings. Search applies council and budget limits and intersects required features by home ID. Current assessments remain authoritative for personal scores. Changing shift or travel limits can invalidate previous evidence. Blank drafts are excluded from property search. Progress is the share of the 12 liveability fields and three additional physical checks with known answers. An unmet check is known but does not pass a filter.

There is no crawler, persistent storage or feed of individual signed inspections. The importer uses local File.text and never forwards file contents to the model or server. Signed inspection summaries remain separate. The housing sandbox and production are unchanged.

Run pnpm exec vitest run tests/property-index.test.ts tests/observatory-search.test.ts tests/observatory.test.ts and pnpm type-check from apps/web.
