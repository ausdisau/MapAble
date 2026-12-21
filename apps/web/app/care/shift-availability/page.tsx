import { sampleOpportunities } from "@/lib/social/sample-opportunities";
import { isCareTransportMapEnabled } from "@/lib/config/care-transport-map";
import { MockGtfsAdapter } from "@/lib/transport/public-transit/gtfs-adapter";
import { sampleTransit } from "@/lib/care/shift-overlay";
import { notFound } from "next/navigation";

import { ShiftAvailability } from "@/components/care/ShiftAvailability";
import { getCurrentUser } from "@/lib/auth/current-user";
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
  if (process.env.MAPABLE_SHIFT_PREVIEW !== "true" || process.env.VERCEL_ENV === "production") notFound();
  const user = await getCurrentUser();
  const invited = process.env.MAPABLE_SHIFT_PREVIEW_USERS?.split(",").map(id => id.trim()).filter(Boolean);
  if (!user || !invited?.includes(user.id)) notFound();

  return (
    <div className="bg-[#F6FBFC] text-mapable-navy">
      <div className={mapablePublicPageContainerClass + " py-10 sm:py-14"}>
        <div className="mb-8 max-w-3xl">
          <p className={mapablePublicEyebrowClass}>MapAble Care · Simulation</p>
          <h1 className={mapablePublicTitleClass + " mt-3"}>Liveability and shift availability</h1>
          <p className={mapablePublicLeadClass}>Compare care, housing, transport and work around your priorities. All areas, shifts, homes and jobs are fictional.</p>
        </div>
        <ShiftAvailability jobs={sampleOpportunities} transit={await sampleTransit(new MockGtfsAdapter())}
          mapEnabled={isCareTransportMapEnabled() && process.env.MAP_INTEGRATION_ENABLED === "true" && process.env.OPENSTREETMAP_ENABLED === "true"} />
      </div>
    </div>
  );
}
