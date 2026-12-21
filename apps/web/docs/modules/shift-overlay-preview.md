# Care shift map preview

Use /care/shift-availability in a non-production development environment with MAPABLE_SHIFT_PREVIEW=true and your authenticated test user ID in MAPABLE_SHIFT_PREVIEW_USERS (comma-separated). For the optional map also set CARE_TRANSPORT_MAP_ENABLED, MAP_INTEGRATION_ENABLED and OPENSTREETMAP_ENABLED to true. Opening Map requests the configured MapLibre style and tiles. Use an approved style host or stay in list view.

Select Tuesday morning in Demo North for the simulated booking conflict. Switch to Grid and select Sunday overnight for a missing roster and a return outside Demo South service hours. Change the stop radius between 250 and 500 metres for Demo North. Select an area pin or list button to retain the same time window across areas.

The selected window is shared across the three sites. The shift count uses only care requirements. The home and transit indicators are independent. All points, spans and home features are synthetic, even where the basemap shows real addresses. The GTFS mock supplies sample access, disruptions and delays only. No route planning, housing certification, vacancy, bookings or worker locations are provided.

The preview parses exact weekly demo windows with createAvailabilityBodySchema and excludes overlapping fictional bookings. It never reads private availability or writes shifts. Before live use, implement consented area-level publication, organisation scoping, effective dates, timezone and overnight checks, roster conflict revalidation and suppression of identifying small counts. Require verified housing evidence and current stop, path and return-trip information.

From apps/web run pnpm exec vitest run tests/care-shift-preview.test.ts tests/care-shift-overlay.test.ts and pnpm type-check. Verify keyboard selection, focus, tile failure and small-screen list use in a browser.
