import { notFound } from "next/navigation";

import { CorePageHeader } from "@/components/core/CorePageHeader";
import { LocalDiscovery } from "@/components/local/LocalDiscovery";
import { getLocalConfig } from "@/lib/config/local";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "MapAble Local — support in your town or suburb",
  description:
    "Explore local care and support services, check the information they provide, and prepare your own support request.",
};

export default function LocalPage() {
  const config = getLocalConfig();
  if (!config.enabled) notFound();

  return (
    <main id="main-content" className="mx-auto max-w-5xl space-y-8 px-4 py-10">
      <CorePageHeader
        eyebrow="MapAble Local"
        title="Find support in your town or suburb"
        description="Explore services that list your area. You choose what to ask for and review the details at your own pace."
      />
      <LocalDiscovery
        requestsEnabled={config.requestsEnabled}
        catalogueMode={
          config.catalogueMode === "persistent"
            ? "persistent"
            : "pilot_allowlist"
        }
      />
    </main>
  );
}
