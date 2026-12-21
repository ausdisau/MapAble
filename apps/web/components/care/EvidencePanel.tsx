import { configuredAssessments } from "@/lib/social/verified-assessments";
import { districts } from "@/lib/social/districts";
import { evidenceSnapshot } from "@/lib/social/evidence-snapshot";
import { DistrictComparison } from "./DistrictComparison";

export async function EvidencePanel() {
  const {totals,demo,checked}=await evidenceSnapshot(districts);
  return <section className="mb-8 space-y-4 rounded-2xl border border-slate-300 bg-white p-5">
    <h2 className="text-2xl font-bold">Sydney · Compare ten council areas</h2>
    <p>Regional indicators are separate from the fictional search and scores. Counts describe different populations. Do not subtract them to estimate unmet demand.</p>
    <DistrictComparison totals={totals} verified={configuredAssessments()} />
    <p className="text-sm">NDIS check attempted {new Date(checked).toLocaleString("en-AU",{timeZone:"Australia/Sydney"})} Sydney time. Missing or suppressed counts stay unknown.</p>
    <p className="border-t pt-3">Neon simulation only · {demo?
      demo.samples+" examples, "+demo.stepfree+" marked step-free, "+demo.coverage+" with a coverage estimate":"sandbox unavailable"}. No geographic attribution.</p>
  </section>;
}
