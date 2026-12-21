# Community benchmarks

In the non-production, invitation-only public evidence preview, expand **Community benchmarks · Australia and Sydney** in DistrictComparison. The comparison has its own scope and does not inherit search chips or personal preferences. It reads public aggregates only. It does not call an LLM, Neon, a housing feed or a participant profile.

## Data

- [ABS Census 2021 G18](https://data.api.abs.gov.au/rest/data/ABS,C21_G18_LGA,1.0.0/3._T.1+_T+_N..LGA2021.?startPeriod=2021&endPeriod=2021&detail=full&format=csvfilewithlabels), version 1.0.0, LGA2021, persons, all ages. Saved ABS response retrieved 28 November 2026 UTC. Reorganised into 547 geographic areas including unincorporated areas. Do not join to a different boundary vintage without a documented correspondence.
- [QuickStats and local sources](community-benchmarks.md) supply six metrics for ten pilot areas. The [Ryde QuickStats](https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA16700) general community tables supply the NSW and Australia columns, checked 22 December 2026. Use the same population and denominator for every comparison. There is no national local-area coverage for those six indicators in this build.
- © Commonwealth of Australia, Australian Bureau of Statistics, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changes include filtering, pivoting, calculating shares and differences, grouping and formatting.

For reproduction select SEXP 3, AGEP _T, ASSNP 1, _T and _N. Keep five-digit REGION codes as text. The 1,695 observations represent 565 codes. Remove the 18 codes ending in 9499 or 9799 for no usual address or migratory/offshore/shipping. Require one nonempty valid observation per category per retained area. Check source attributes and investigate missing data before refreshing. Preserve zero. Use total persons including unstated responses as the denominator for both derived rates. Counts are subject to perturbation. The area label and five-digit identifier are from 2021.

## Interpretation

The default benchmark is the median of the LGA percentages. Peer sets include the focus area, with one vote per area and a minimum of three areas for quartiles and median. Quantiles interpolate at (n − 1) × p in the sorted zero-based array. The similar population band is inclusive from half to twice the focus population. It does not adjust for remoteness, age or other factors. Cautions at fewer than 1,000 residents or 20% unstated are interface choices, not ABS publication cutoffs.

Published QuickStats references use the actual jurisdiction-wide measure. The distribution in this mode continues to show the ten local areas. Rent is in nominal weekly Australian dollars. Gaps for percentages are percentage points. Export includes all areas in the chosen group regardless of the table search, with the underlying indicator, source and difference. The separate two-area comparison uses the first area minus the second. Missing values remain unavailable.

These aggregates cannot establish individual suitability, regulatory compliance, vacancies, shift supply, accessible transport or unmet service demand. Never interpret the order as a liveability ranking.

## Checks

From apps/web run pnpm exec vitest run tests/area-benchmarks.test.ts. Check the ACT state-only insufficient cohort, a non-pilot focus, a two-area comparison, national CSV export, keyboard navigation and narrow-screen layout. No additional service credentials or database changes are needed.
