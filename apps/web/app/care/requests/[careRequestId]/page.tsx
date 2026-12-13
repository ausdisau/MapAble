import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CorePageHeader } from "@/components/core/CorePageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth/current-user";
import { hasPermission } from "@/lib/auth/permissions";
import { localSearchCriteriaSchema } from "@/lib/local/contracts";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// A useful tab/screen-reader title without putting private request text in
// browser history or page metadata.
export const metadata: Metadata = { title: "Your Care request" };

/** Existing drafts remain readable even when Local discovery/saving is disabled. */
export default async function CareRequestReviewPage({
  params,
}: {
  params: Promise<{ careRequestId: string }>;
}) {
  const { careRequestId } = await params;
  const actor = await getCurrentUser();
  if (!actor) {
    redirect(
      `/login?callbackUrl=${encodeURIComponent(`/care/requests/${careRequestId}`)}`,
    );
  }
  if (
    ![actor.primaryRole, ...actor.roles].some((role) =>
      hasPermission(role, "care:read:self"),
    )
  ) {
    notFound();
  }
  const request = await prisma.careRequest.findFirst({
    where: { id: careRequestId, participantId: actor.id },
    select: {
      id: true,
      title: true,
      description: true,
      requestType: true,
      status: true,
      suburb: true,
      state: true,
      intakeMetadata: true,
      assignedOrganisationId: true,
      bookingId: true,
      careBooking: { select: { id: true } },
    },
  });
  if (!request) notFound();
  const metadata = request.intakeMetadata;
  const source =
    metadata &&
    typeof metadata === "object" &&
    !Array.isArray(metadata) &&
    metadata.source === "mapable_local" &&
    (metadata.version === 1 || metadata.version === 2) &&
    metadata.offering &&
    typeof metadata.offering === "object" &&
    !Array.isArray(metadata.offering)
      ? metadata.offering
      : null;
  const organisationName =
    typeof source?.organisationName === "string"
      ? source.organisationName
      : null;
  const offeringTitle = typeof source?.title === "string" ? source.title : null;
  const isDraft = request.status === "draft";
  const isPrivateLocalDraft =
    isDraft &&
    source !== null &&
    request.assignedOrganisationId === null &&
    request.bookingId === null &&
    request.careBooking === null;
  const criteriaResult =
    source &&
    metadata &&
    typeof metadata === "object" &&
    !Array.isArray(metadata)
      ? localSearchCriteriaSchema.safeParse(metadata.searchCriteria)
      : null;
  const criteria = criteriaResult?.success ? criteriaResult.data : null;

  return (
    <div className="space-y-6">
      <CorePageHeader
        eyebrow={isDraft ? "Saved Care draft" : "Care request"}
        title={request.title}
        description={
          isPrivateLocalDraft
            ? "Saved privately in your Care account. This draft has not been sent to a provider or booked."
            : "Your saved request details. Check Care for its current progress."
        }
      />
      <Card>
        <CardContent className="space-y-5 p-6">
          <div>
            <h2 className="text-lg font-semibold">
              What you would like support with
            </h2>
            <p className="mt-2 whitespace-pre-wrap break-words">
              {request.description}
            </p>
          </div>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="font-medium">Area</dt>
              <dd>
                {[request.suburb, request.state].filter(Boolean).join(", ") ||
                  "Not specified"}
              </dd>
            </div>
            <div>
              <dt className="font-medium">Status</dt>
              <dd>{request.status.replace(/_/g, " ")}</dd>
            </div>
            {organisationName ? (
              <div>
                <dt className="font-medium">Provider you considered</dt>
                <dd>{organisationName}</dd>
              </div>
            ) : null}
            {offeringTitle ? (
              <div>
                <dt className="font-medium">Service you considered</dt>
                <dd>{offeringTitle}</dd>
              </div>
            ) : null}
          </dl>
          {source ? (
            <p className="text-sm text-muted-foreground">
              The service details were saved when you reviewed them.
              Availability is unconfirmed and may change.
            </p>
          ) : null}
          {criteria ? (
            <div className="space-y-2">
              <h2 className="text-lg font-semibold">
                Your search requirements
              </h2>
              <p>Service: {criteria.serviceType || "Any service"}</p>
              <p>
                Access:{" "}
                {criteria.accessFeatures.join(", ") ||
                  "No access filters selected"}
              </p>
              <p>
                Communication:{" "}
                {criteria.communicationCapabilities.join(", ") ||
                  "No communication filters selected"}
              </p>
              <p className="text-sm text-muted-foreground">
                These preferences were saved with your draft. Matching provider
                declarations do not guarantee that your needs can be met.
              </p>
            </div>
          ) : null}
          <p className="text-sm text-muted-foreground">
            Your Care records may also be accessed by authorised MapAble staff.
            Provider access is governed by the authorised handoff for that
            request.
          </p>
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-3">
        <Button asChild variant="outline">
          <Link href="/care/bookings">My Care requests and bookings</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/core">MapAble Core</Link>
        </Button>
      </div>
    </div>
  );
}
