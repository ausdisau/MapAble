import { notFound } from "next/navigation";

import { LocalCatalogueManagement } from "@/components/provider/LocalCatalogueManagement";
import { requireAdmin } from "@/lib/auth/guards";
import { getLocalConfig } from "@/lib/config/local";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review Local catalogue — MapAble" };

export default async function AdminLocalCataloguePage() {
  if (!getLocalConfig().managementEnabled) notFound();
  await requireAdmin();
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <h1 className="text-3xl font-semibold">
        Review Local catalogue publication
      </h1>
      <LocalCatalogueManagement mode="reviewer" />
    </div>
  );
}
