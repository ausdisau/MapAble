import Link from "next/link";

import { FraudGuardDemo } from "@/components/fraudguard/FraudGuardDemo";
import { MapAbleAppShell } from "@/components/marketing/MapAbleAppShell";

export const metadata = {
  title: "Payment protection demonstration | MapAble",
  description:
    "Explore an accessible payment review with fictional records. No real invoices or payments are changed.",
  robots: { index: false, follow: false },
};

export default function FraudGuardDemoPage() {
  return (
    <MapAbleAppShell variant="minimal">
      <nav
        aria-label="Demonstration navigation"
        className="mx-auto max-w-7xl px-4 pt-4 sm:px-6"
      >
        <Link
          href="/fraudguard"
          className="inline-flex min-h-12 items-center rounded-xl px-3 py-2 font-bold text-[#005B7F] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#005B7F] focus-visible:ring-offset-2"
        >
          Open your signed-in workspace
        </Link>
      </nav>
      <FraudGuardDemo />
    </MapAbleAppShell>
  );
}
