import Link from "next/link";
import { notFound } from "next/navigation";

import { LocalCatalogueManagement } from "@/components/provider/LocalCatalogueManagement";
import { requireAuth } from "@/lib/auth/guards";
import { getLocalConfig } from "@/lib/config/local";

export const dynamic = "force-dynamic";
export const metadata = { title: "Manage Local catalogue — MapAble" };

export default async function ProviderLocalCataloguePage() {
  if (!getLocalConfig().managementEnabled) notFound();
  await requireAuth("/login?callbackUrl=%2Fprovider%2Flocal-catalogue");
  return (
    <main id="main-content" className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <h1 className="text-3xl font-semibold">Manage your Local catalogue</h1>
      <nav aria-label="Catalogue navigation" className="flex flex-wrap gap-4">
        <Link
          href="/provider"
          className="inline-flex min-h-11 items-center font-medium underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          Provider control panel
        </Link>
        <Link
          href="/dashboard"
          className="inline-flex min-h-11 items-center font-medium underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          My dashboard
        </Link>
      </nav>
      <LocalCatalogueManagement mode="provider" />
    </main>
  );
}
