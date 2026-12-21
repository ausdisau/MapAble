# Care shift map preview

Use /care/shift-availability in a non-production development environment with MAPABLE_SHIFT_PREVIEW=true and your authenticated test user ID in MAPABLE_SHIFT_PREVIEW_USERS (comma-separated). For the optional map also set CARE_TRANSPORT_MAP_ENABLED, MAP_INTEGRATION_ENABLED and OPENSTREETMAP_ENABLED to true. Opening Map requests the configured MapLibre style and tiles. Use an approved style host or stay in list view.

Select Tuesday morning in Demo North for the simulated booking conflict. Switch to Grid and select Sunday overnight for a missing roster and a return outside Demo South service hours. Change the stop radius between 250 and 500 metres for Demo North. Select an area pin or list button to retain the same time window across areas.

The selected window is shared across the three sites. The shift count uses only care requirements. The home and transit indicators are independent. All points, spans and home features are synthetic, even where the basemap shows real addresses. The GTFS mock supplies sample access, disruptions and delays only. No route planning, housing certification, vacancy, bookings or worker locations are provided.

The preview parses exact weekly demo windows with createAvailabilityBodySchema and excludes overlapping fictional bookings. It never reads private availability or writes shifts. Before live use, implement consented area-level publication, organisation scoping, effective dates, timezone and overnight checks, roster conflict revalidation and suppression of identifying small counts. Require verified housing evidence and current stop, path and return-trip information.

From apps/web run pnpm exec vitest run tests/care-shift-preview.test.ts tests/care-shift-overlay.test.ts and pnpm type-check. Verify keyboard selection, focus, tile failure and small-screen list use in a browser.

## Social determinants of health preview

The fourth layer (E) adds one fictional part-time role per area using the Jobs creation schema. Select a workplace or its list equivalent to keep the same care window while changing area. Sample commute times are one-way estimates unrelated to the shift transport feed. No employer receives preferences. This comparison evaluates features of places, never a person's health, employability, eligibility or funding.

The shared liveability model accepts 12 checks across six domains. Demo weights are housing 25, care 25, transport 20, employment 15, affordability 10 and community 5. They are illustrative and have no clinical validation. Community is represented by a single venue indicator. Weekly rent excludes other living costs. Employment gives equal credit for workplace entry, commute, flexibility and remote work. Change weights to suit the scenario.

1. Start with Monday 06–09, Personal care and default priorities. Demo North rounds to 86/100. Demo East lacks entry evidence and Demo South lacks shift evidence. Neither receives a score.
2. Make rent essential. At A$500, Demo North now has a conflict even with affordability weight zero. Raise the budget to A$600 to remove it.
3. Clear essentials and care filters. Give only employment a positive weight. Demo East spans 50–100 because workplace entry and commute are unknown. Switch off the employment layer to check that scores stay unchanged.
4. Set every weight to zero and check that the preview requests weights. Reset priorities. Try a required support filter and verify that shift coverage stays mandatory.
5. Repeat without WebGL and by keyboard. Verify narrow-screen controls, map focus, list parity, screen-reader announcements and no disclosure through URLs or storage.

Each domain contributes its weight times the fraction of checks met, divided by the sum of all weights and scaled to 100. The upper bound also includes unknown checks. The UI rounds a single value to the nearest integer and ranges outwards. An unmet or unverified essential blocks both bounds. Hiding a layer changes presentation only. Priorities stay in React state and reset on reload. No real FCA, jobs, homes or transport schedules are used.

From apps/web run pnpm exec vitest run tests/social-liveability.test.ts tests/care-shift-preview.test.ts tests/care-shift-overlay.test.ts, then pnpm type-check.
