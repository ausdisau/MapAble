# Community and property benchmarks

In the invitation-only review preview turn on MAPABLE_PUBLIC_EVIDENCE. Choose a shift and care filters, then choose the council for each anonymous fictional home. Select all ten LGAs or the current planning catchment. Add up to twelve homes, review access evidence, and open Group your homes by council. Adjust priorities in the liveability panel. These entries are held only in the component and are never attached to chat requests, map markers or Neon queries. Clearing chat is separate from clearing homes.

## Reference populations

The LGA key links the selected home to public context. A user selection does not verify an address. The local figures and median of council figures use the 2021 Census geography. Each selected council has equal weight, including the subject. This is not a pooled household or population rate. Median weekly rent is the median of the published council medians. The current rent threshold is personalised and independent of historical rent.

Source: Australian Bureau of Statistics, Census 2021 All persons QuickStats, © Commonwealth of Australia, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Extracted and reformatted 22 December 2026. Rates in benchmarks.ts are the first local percent column for unpaid assistance, public transport to work, no registered motor vehicles, unemployment and rent above 30% of income. Matched against published counts in districts.ts. Each has a different denominator. Pandemic travel patterns, unpublished responses and Census perturbation limit comparisons. No direction of benefit is assumed. Refresh counts and rates for the same vintage together.

- [Ryde](https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA16700)
- [Ku-ring-gai](https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA14500)
- [Hornsby](https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA14000)
- [Willoughby](https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA18250)
- [Canada Bay](https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA11520)
- [Inner West](https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA14170)
- [Sydney](https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA17200)
- [Blacktown](https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA10750)
- [Parramatta](https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA16260)
- [Canterbury-Bankstown](https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA11570)

## Sample interpretation

Each home contributes five access checks covering entry, shower, stop radius, route and workplace entry. Report met, unmet and unknown counts together. These measures include the surrounding journey and workplace. They cannot establish SDA compliance or actual service availability. Liveability uses the existing six participant weights and twelve criteria. Any failed or unknown essential blocks a score. A mandatory care filter forces shift evidence. Optional unknowns produce a lower and upper match. Aggregate each endpoint separately, with at least two scored homes before showing the median. Unscored examples remain in access totals. An empty example contributes unknown checks until completed or removed. No market inference or ranking of residents is supported.

Changes to shift, care filters or travel limits make prior time-sensitive evidence inapplicable. Review it again. Changing council clears the selected example after confirmation if populated. Updating weights or budget recalculates scores without altering observations.

From apps/web run pnpm exec vitest run tests/community-benchmarks.test.ts tests/social-districts.test.ts tests/social-liveability.test.ts and pnpm type-check. Check keyboard navigation, mobile layout, cancellation of resets, the grouped view and unchanged chat request payloads in a browser.
