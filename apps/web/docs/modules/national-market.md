# Stage 7 • National disability market intelligence

The invited public-evidence preview in DistrictComparison now includes **National disability markets**. It is read-only and operates on a dated public aggregate snapshot reviewed on 22 December 2026. The default comparison is Ryde and Canada Bay. The standalone national view works offline except for external source links. No account, private listing, participant detail, geolocation, billable model or live database is required to read this snapshot.

## What the numbers support

The ABS ASGS Edition 4 register supplies 548 geographic entries including unincorporated areas. Of 567 rows, exclude 18 non-spatial codes ending 9499 or 9799 and ZZZZZ. The map simplifies 2026 area outlines, represents very small areas with dots, and shows a representative point for the focus area. The colours are four bands of log(1 + value) relative to the national maximum. Missing or suppressed values are grey. Use the directory for precise figures. No colour implies quality or investment priority.

Source periods and geographies remain attached to their measures. Code or name matching is for navigation and does not convert old boundaries into 2026 estimates. Use 2025 population to identify comparison areas between half and twice the focus population. Alternatives include the same state or territory and Australia. Each numeric observation counts once, including the focus if available. Fewer than three numeric values suppress the median. Population sizes, service catchments, rurality, age structure and coverage can differ. Do not infer unmet need, individual eligibility or accessibility from a comparison.

| Domain | Evidence and use | Limits |
| --- | --- | --- |
| Care | NDIA 30 September 2026 participants by residence on LGA 2020 names. 531 uniquely matched, including 33 suppressed. 528 geographic entries link to 79 service districts. ABS Division Q employer footprint provides additional context. | District provider counts cover active registered providers with agency-managed payments by participant residence. Do not sum them across LGAs or interpret as capacity. |
| Transport | Scheduled ordinary pickups on Tuesday 22 December 2026 in selected feeds, in the jurisdiction of publication. 109,991 stop records across 423 areas. Census G62 indicates historical commuting. | 125 unmatched areas are unknown. Stops can include platforms. Calendar exceptions, holiday patterns and network scope matter. A stop flag is not a step-free journey. |
| Employment | ABS June 2026 employing businesses and state-level JSA online advertisements in November 2026, plus 2021 resident labour force context. | Employers are potential opportunity locations. Neither business presence nor the state series counts local vacancies or accessible workplaces. |
| Housing | ABS July–October 2026 approvals, 547 numeric areas on 2025 boundaries, divided by the June 2025 population for the optional per-1,000 measure. Census rental tenure indicates observed use. | Approvals are a pipeline measure. Enrolled SDA stock cannot establish vacancies. |
| Infrastructure | AIHW MyHospitals version 2026120902, 693 public hospital reporting units not flagged closed. 434 Changing Places map entries reduced to 431 distinct coordinate pairs. Both use strict containment in original ABS geometry. | A directory zero means no mapped record in this extract. Check opening, equipment and maintenance. Assistance needs are only demand context. |

The distinct SDA view preserves 330 published state and SA3 combinations on 2016 geography. At 30 September 2026 the published cells sum to 16,896 participants using SDA, 8,688 eligible participants not using SDA and 14,537 enrolled dwellings. Omitted cells stay unavailable. People and dwellings have different units. This is not a waiting list. Do not aggregate overlapping geographic levels.

## Source and attribution register

- [ABS Census 2021 General Community Profile](https://www.abs.gov.au/census/find-census-data/datapacks). G18, G25, G34, G37, G46B and G62. The extraction script documents the exact categories. G62 uses identifiable single and multimodal trips and may miss journeys. The separate historical QuickStats page uses its own published definitions. Pandemic travel patterns, nonresponse and Census perturbation apply. Retain 544 references, linking Moreland to Merri-bek and withholding the East Arnhem split, Palmerston and Unincorporated NT. For NDIA, also check state, duplicate names and authority suffixes. Never split or reconstruct suppressed counts.
- [ABS business counts](https://www.abs.gov.au/statistics/economy/business-indicators/counts-australian-businesses-including-entries-and-exits/jul2022-jun2026), cube 10 table 1, sum the four positive employment bands. Blanks stay missing. Non-market activity is excluded. [Building approvals](https://www.abs.gov.au/statistics/industry/building-and-construction/building-approvals-australia/oct-2026), table 1, July–October FYTD. The jurisdiction subtotals reconcile to 72,468 units. [ABS regional population](https://www.abs.gov.au/statistics/people/population/regional-population-age-and-sex/2025), 30 June 2025. Transport and medical land are the summed area in hectares of ABS mesh blocks with the respective dominant-use classifications. They are not measures of capacity.
- Based on Australian Bureau of Statistics data. ABS data used with permission from the Australian Bureau of Statistics. © Commonwealth of Australia. National Disability Insurance Agency, © National Disability Insurance Scheme Agency 2013. [NDIA data](https://dataresearch.ndis.gov.au/datasets) and [SDA datasets](https://dataresearch.ndis.gov.au/reports-and-analyses/specialist-disability-accommodation-sda-data). Filtered, matched, simplified, calculated and aggregated under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). No endorsement is implied.
- [Jobs and Skills Australia Internet Vacancy Index](https://www.jobsandskills.gov.au/sites/default/files/2026-12/vacancy_report_-_november_2026_-_jobs_and_skills_australia.pdf), page 4. Rounded, separately seasonally adjusted state series. [Australian Institute of Health and Welfare MyHospitals](https://www.aihw.gov.au/hospitals/other-resources/myhospitals-api) reporting units, grouped by coordinates. [Changing Places](https://changingplaces.org.au/find) directory, matched counts only.
- See transport-sources.json for feed coverage, attribution, licences and original archive checksums. WA data is available free of charge from www.transperth.wa.gov.au. Adelaide Metro – Department for Infrastructure and Transport, South Australia. The December snapshot includes ACT light rail only. Excludes pickups requiring advance arrangements, cross-border stops, unassigned coordinates and ambiguous points. Exact stop ID and coordinate duplicates in a jurisdiction collapse. Values 1 and 2 on wheelchair_boarding distinguish explicit yes and no. Blank or 0 remains unknown without inferring parent station access.

## Rebuilding the snapshot

Use a private scratch directory outside the repository. The repository contains public aggregates, build instructions and reproducibility checks. Do not commit upstream raw files. Use Python 3 with openpyxl, python-calamine, Shapely 2.2 and curl. Run without Python optimisation so assertions are enabled.

1. Set S to the absolute path of apps/web/scripts/market. Stage the named local inputs from inputs.json in scratch. Confirm all file checksums. Web pages and database metadata can change, so a changed file needs a fresh review. Do not substitute a newer release under the same date. For GTFS, stage the archives named in transport-sources.json under feeds in scratch. Observe each publisher’s terms.
2. From scratch run the commands below. For an exact historical rebuild use the original source archives. The employment, Census and housing scripts can fetch missing workbooks. Compare housing-manifest.json against the committed version.

```sh
set -eu
for job in census care sda employment housing land sites outline
do
  python "$S/build-$job.py"
done
python "$S/rebuild-transport.py" feeds geo-full.json
STAGE="$PWD"
cd "$S/../.."
python "$S/assemble.py" "$STAGE"
```

Review changes and run pnpm exec vitest run tests/national-market.test.ts and pnpm type-check from apps/web. Update release dates, documentation, the manual JSA source series, checksums, coverage assertions and attributions together for a new release. No worker, schema change or deployment is activated.
