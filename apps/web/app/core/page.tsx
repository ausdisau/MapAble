import Link from "next/link";

import { CoreHubCard } from "@/components/core/CoreHubCard";
import { CorePageHeader } from "@/components/core/CorePageHeader";
import { getLocalConfig } from "@/lib/config/local";
import { getCoreHubSections } from "@/lib/platform/core-ui/navigation";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "MapAble Core",
  description:
    "Disability support, transport and public accountability in one platform.",
};

export default function CoreHubPage() {
  const sections = getCoreHubSections({
    localEnabled: getLocalConfig().enabled,
  });
  return (
    <div className="mx-auto max-w-6xl space-y-12 px-4 py-10">
      <CorePageHeader
        eyebrow="MapAble Core"
        centered
        title={
          <>
            Care, transport &{" "}
            <span className="text-primary">accountability</span>
          </>
        }
        description="Your control panel for care and scheduled transport trips, plus public transparency and accountability tools. Plain language, accessible design, and consent-aware by default."
      >
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            href="/login"
            className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring"
          >
            Sign in
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex min-h-10 items-center rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
          >
            Go to control panel
          </Link>
        </div>
      </CorePageHeader>

      {sections.map((section) => (
        <section
          key={section.title}
          id={section.title === "Public accountability" ? "civic" : undefined}
        >
          <h2 className="font-heading text-xl font-semibold">
            {section.title}
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {section.links.map((link) => (
              <CoreHubCard
                key={link.href}
                href={link.href}
                title={link.label}
                description={link.description}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
