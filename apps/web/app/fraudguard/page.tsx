import Link from "next/link";

import { FraudGuardLiveClient } from "@/components/fraudguard/FraudGuardLiveClient";
import { AuthenticatedRoleAppShell } from "@/components/layout/AuthenticatedRoleAppShell";
import { requireAuth } from "@/lib/auth/guards";
import { fraudGuardMode } from "@/lib/fraudguard/config";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Payments and support protection | MapAble",
  robots: { index: false, follow: false },
};

const linkClass =
  "inline-flex min-h-12 items-center rounded-xl px-4 py-3 font-bold text-[#005B7F] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#005B7F] focus-visible:ring-offset-2";

export default async function FraudGuardPage() {
  const user = await requireAuth();
  const mode = fraudGuardMode();
  return (
    <AuthenticatedRoleAppShell
      user={user}
      headerTitle="Payment protection"
      secondaryNav={
        <nav
          aria-label="Payment protection shortcuts"
          className="flex flex-wrap gap-3 border-b border-slate-300 bg-white px-4"
        >
          <Link href="/billing/invoices" className={linkClass}>
            Billing Centre
          </Link>
          <Link href="/fraudguard/demo" className={linkClass}>
            Explore fictional examples
          </Link>
        </nav>
      }
    >
      {mode === "advisory" ? (
        <FraudGuardLiveClient />
      ) : (
        <section className="space-y-4 rounded-2xl border border-slate-300 bg-white p-6">
          <h1 className="text-3xl font-bold">
            Payment protection is not enabled here
          </h1>
          <p className="max-w-3xl leading-relaxed text-slate-700">
            New invoice checks are not available in this environment. You can
            explore the review process using clearly labelled fictional
            examples.
          </p>
          <Link href="/fraudguard/demo" className={linkClass}>
            Open the synthetic demonstration
          </Link>
        </section>
      )}
    </AuthenticatedRoleAppShell>
  );
}
