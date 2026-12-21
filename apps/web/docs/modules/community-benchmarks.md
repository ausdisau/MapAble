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

## MapAble Accessibility and Liveability Index · pilot 1

The existing dashboard now shows all three measures for each LGA with examples. Use Add example or Review example on a council card to open the editor. Choose the grid if the gaps view contains no selected shift. The comparison group selector controls the peer benchmark. The separate dashboard catchment and sort controls change which cards are visible.

- Community accessibility measures five conditions for the chosen shift and home location. These are care coverage, stop radius, service hours at both ends of the shift, route access and a nearby accessible community venue.
- Property accessibility measures step-free entry, roll-in shower, suitable doorway clearances, circulation space and toilet transfer access.
- Personal liveability uses the existing six participant weights and twelve criteria. Extra physical checks can be mandatory for all example homes without changing preference weights. A conflict or missing essential blocks scoring. This is a participant preference comparison, with no clinical or regulatory validation.

For each accessibility measure, count each check once per example. Lower bound = 100 × met / total. Upper bound = 100 × (met + unknown) / total. Display unknown when all evidence is missing. Group results pool checks across example homes. Do not infer community-wide conditions. A blank example contributes unknown observations. For personal scores show the individual result if only one is scored, otherwise show medians of the lower and upper bounds. Show the number scored and retain excluded examples for review. The three measures are never summed. Population statistics, station listings and NDIS counts are excluded from scoring.

Reference station listings checked on 22 December 2026. TfNSW lists lifts, wheelchair accessible toilets, hearing loops, tactile surfaces and wheelchair boarding assistance. Some toilets require an MLAK. Check actual service and operating status separately.

- [West Ryde Station](https://transportnsw.info/stop?q=10101201)
- [Gordon Station](https://transportnsw.info/stop?q=10101121)
- [Hornsby Station](https://transportnsw.info/stop?q=207720)
- [Chatswood Station](https://transportnsw.info/stop?q=206710)
- [Rhodes Station](https://transportnsw.info/stop?q=10101203)
- [Ashfield Station](https://transportnsw.info/stop?q=213110)
- [Central Station](https://transportnsw.info/stop?q=200060)
- [Blacktown Station](https://transportnsw.info/stop?q=214810)
- [Parramatta Station](https://transportnsw.info/stop?q=215020)
- [Bankstown Station](https://transportnsw.info/stop?q=220010)

Changing a shift, required support filters, stop radius or commute limit invalidates context-dependent observations. Clearing examples clears the extra physical requirements. No home inputs are added to network payloads by this index.

Run pnpm exec vitest run tests/access-index.test.ts tests/community-benchmarks.test.ts tests/social-liveability.test.ts and pnpm type-check from apps/web. Verify all ten council buttons by keyboard, review mandatory unknowns and compare two examples in one LGA. Check the server-rendered evidence slot with the public evidence flag on and off.
