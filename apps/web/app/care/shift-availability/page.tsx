import { Suspense } from "react";
import { EvidencePanel } from "@/components/care/EvidencePanel";
import { sampleOpportunities } from "@/lib/social/sample-opportunities";
import { isCareTransportMapEnabled } from "@/lib/config/care-transport-map";
import { MockGtfsAdapter } from "@/lib/transport/public-transit/gtfs-adapter";
import { sampleTransit } from "@/lib/care/shift-overlay";
import { notFound } from "next/navigation";

import { ShiftAvailability } from "@/components/care/ShiftAvailability";
import { assistantEnabled, previewUser } from "@/lib/social/preview-access";
import {
  mapablePublicEyebrowClass, mapablePublicLeadClass,
  mapablePublicPageContainerClass, mapablePublicTitleClass,
} from "@/lib/marketing/public-page-styles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Liveability preview | MapAble Care",
  robots: { index: false, follow: false },
};

export default async function ShiftAvailabilityPage() {
  if (!(await previewUser())) notFound();

  return (
    <div className="bg-[#F6FBFC] text-mapable-navy">
      <div className={mapablePublicPageContainerClass + " py-10 sm:py-14"}>
        <div className="mb-8 max-w-3xl">
          <p className={mapablePublicEyebrowClass}>MapAble Care · Simulation</p>
          <h1 className={mapablePublicTitleClass + " mt-3"}>Accessibility and liveability</h1>
          <p className={mapablePublicLeadClass}>Compare care, housing, transport and work around your priorities. The regional figures are public statistics. The separate search uses fictional areas, shifts, homes and jobs.</p>
        </div>
        <ShiftAvailability dashboard={process.env.MAPABLE_PUBLIC_EVIDENCE === "true" ?
          <Suspense fallback={<p role="status">Checking public sources…</p>}><EvidencePanel/></Suspense> : null}
          benchmarks={process.env.MAPABLE_PUBLIC_EVIDENCE === "true"} aiEnabled={assistantEnabled()} jobs={sampleOpportunities} transit={await sampleTransit(new MockGtfsAdapter())}
          mapEnabled={isCareTransportMapEnabled() && process.env.MAP_INTEGRATION_ENABLED === "true" && process.env.OPENSTREETMAP_ENABLED === "true"} />
      </div>
    </div>
  );
}
