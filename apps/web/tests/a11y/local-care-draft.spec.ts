import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  expectMainLandmark,
  expectNoSeriousAxe,
  settle,
} from "./helpers/auth-a11y";

const OFFERING_ID = "a11y-local-community-offering";
const OFFERING_TITLE = "Synthetic Local community support";
const DRAFT_TITLE = "Synthetic Local support draft acceptance";
const DRAFT_DESCRIPTION =
  "Synthetic test request: support attending a local community group.";
const localFixtureEnabled = process.env.MAPABLE_A11Y_LOCAL_FIXTURE === "true";

/**
 * Real browser → session-authenticated API → disposable Postgres → owner read
 * journey. No route interception, mocked command, external provider or payment.
 */
test.describe("Local private Care draft acceptance", () => {
  test.skip(
    !localFixtureEnabled && process.env.CI !== "true",
    "Requires the explicitly enabled Local fixture in disposable mapable_a11y Postgres.",
  );

  test("keyboard discovery preserves requirements and saves one private owner-readable draft", async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    expect(
      localFixtureEnabled,
      "CI must enable its disposable Local fixture",
    ).toBe(true);
    expect(process.env.MAPABLE_LOCAL_ENABLED).toBe("true");
    expect(process.env.MAPABLE_LOCAL_REQUESTS_ENABLED).toBe("true");
    expect(process.env.MAPABLE_LOCAL_PUBLIC_OFFERING_IDS).toBe(OFFERING_ID);
    const origin = new URL(baseURL ?? "http://127.0.0.1:3000");
    expect(["127.0.0.1", "localhost", "[::1]"]).toContain(origin.hostname);

    const navigation = await page.goto("/local", {
      waitUntil: "domcontentloaded",
    });
    expect(navigation?.status()).toBe(200);
    await settle(page);
    await expectMainLandmark(page);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Find support in your town or suburb",
      }),
    ).toBeVisible();

    const suburb = page.getByLabel("Town or suburb", { exact: true });
    await suburb.focus();
    await page.keyboard.type("Parramatta");
    await page.keyboard.press("Tab");
    const state = page.getByLabel("State or territory (optional)", {
      exact: true,
    });
    await expect(state).toBeFocused();
    await state.selectOption("NSW");
    await page.keyboard.press("Tab");
    await expect(
      page.getByLabel("Type of support (optional)", { exact: true }),
    ).toBeFocused();
    await page.keyboard.type("community access");
    await page.keyboard.press("Tab");
    await expect(
      page.getByLabel("Required access features", { exact: true }),
    ).toBeFocused();
    await page.keyboard.type("step free, accessible toilet");
    await page.keyboard.press("Tab");
    await expect(
      page.getByLabel("Required communication support", { exact: true }),
    ).toBeFocused();
    await page.keyboard.type("AAC");
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: "Find local services", exact: true }),
    ).toBeFocused();
    const searchResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/local/search",
    );
    await page.keyboard.press("Enter");
    const searchResponse = await searchResponsePromise;
    expect(searchResponse.status()).toBe(200);
    const searchBody = await searchResponse.json();
    expect(
      searchBody.results.map(
        (result: { offeringId: string }) => result.offeringId,
      ),
    ).toEqual([OFFERING_ID]);
    expect(searchBody.results[0].availability).toBe("unknown");
    await expect(
      page.getByRole("heading", { name: OFFERING_TITLE, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Not confirmed", { exact: true }),
    ).toBeVisible();
    await expectNoSeriousAxe(page, "/local results");

    await expect(
      page.getByRole("heading", {
        name: "Services for Parramatta",
        exact: true,
      }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    const reviewButton = page.getByRole("button", {
      name: `Review a private draft for ${OFFERING_TITLE} from Synthetic Local Care Provider`,
      exact: true,
    });
    await expect(reviewButton).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", {
        name: "Review your private support draft",
        exact: true,
      }),
    ).toBeFocused();
    const requirements = page.getByRole("region", {
      name: "Your search requirements",
      exact: true,
    });
    await expect(
      requirements.getByText("community access", { exact: true }),
    ).toBeVisible();
    await expect(
      requirements.getByText("accessible toilet, step free", { exact: true }),
    ).toBeVisible();
    await expect(requirements.getByText("aac", { exact: true })).toBeVisible();
    const saveButton = page.getByRole("button", {
      name: "Save private draft",
      exact: true,
    });
    await expect(saveButton).toBeDisabled();
    await page
      .getByLabel("A short title for your request", { exact: true })
      .fill(DRAFT_TITLE);
    await page
      .getByLabel("What support would you like?", { exact: true })
      .fill(DRAFT_DESCRIPTION);
    await expectNoSeriousAxe(page, "/local draft review");
    const reviewed = page.getByRole("checkbox", {
      name: "I have reviewed these details and want to save a private draft.",
      exact: true,
    });
    await reviewed.focus();
    await page.keyboard.press("Space");
    await expect(reviewed).toBeChecked();
    await page.keyboard.press("Tab");
    await expect(saveButton).toBeFocused();
    const saveResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/local/requests" &&
        response.request().method() === "POST",
    );
    await page.keyboard.press("Enter");
    const saveResponse = await saveResponsePromise;
    const receipt = await saveResponse.json();
    expect(
      saveResponse.status(),
      `Local save response code: ${receipt.code ?? "created"}`,
    ).toBe(201);
    expect(saveResponse.headers()["cache-control"]).toContain(
      "private, no-store",
    );
    const command = saveResponse.request().postDataJSON();
    expect(command.searchCriteria).toEqual({
      serviceType: "community access",
      accessFeatures: ["accessible toilet", "step free"],
      communicationCapabilities: ["aac"],
    });
    expect(command).not.toHaveProperty("participantId");
    expect(command).not.toHaveProperty("assignedOrganisationId");
    expect(receipt).toMatchObject({
      created: true,
      request: { id: expect.any(String), status: "draft" },
    });
    await expect(
      page.getByRole("heading", {
        name: "Your private draft is saved",
        exact: true,
      }),
    ).toBeFocused();
    await expect(
      page.getByText(
        "No provider has received this draft, and no support has been booked.",
        { exact: true },
      ),
    ).toBeVisible();

    // Replay the real command with the same cookie session and idempotency key.
    // A lost browser response must not create a second database request.
    const replay = await page.request.post("/api/local/requests", {
      headers: { Origin: origin.origin },
      data: command,
    });
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toEqual({
      created: false,
      request: receipt.request,
    });

    // Exercise the first-write race with a fresh synthetic command identity,
    // retaining the material payload actually reviewed through the browser.
    const competingCommand = { ...command, idempotencyKey: randomUUID() };
    const competingResponses = await Promise.all(
      [0, 1].map(() =>
        page.request.post("/api/local/requests", {
          headers: { Origin: origin.origin },
          data: competingCommand,
        }),
      ),
    );
    expect(
      competingResponses.map((response) => response.status()).sort(),
    ).toEqual([200, 201]);
    const competingReceipts = await Promise.all(
      competingResponses.map((response) => response.json()),
    );
    expect(
      competingReceipts.filter((result) => result.created === true),
    ).toHaveLength(1);
    expect(
      competingReceipts.filter((result) => result.created === false),
    ).toHaveLength(1);
    expect(competingReceipts[0].request).toEqual(competingReceipts[1].request);
    expect(competingReceipts[0].request.status).toBe("draft");
    const conflictingResponse = await page.request.post("/api/local/requests", {
      headers: { Origin: origin.origin },
      data: {
        ...competingCommand,
        description: "A materially different synthetic support request.",
      },
    });
    expect(conflictingResponse.status()).toBe(409);
    expect(await conflictingResponse.json()).toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });

    await page
      .getByRole("link", { name: "View my saved draft", exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/care/requests/${receipt.request.id}$`),
    );
    await settle(page);
    await expectMainLandmark(page);
    await expect(
      page.getByRole("heading", { level: 1, name: DRAFT_TITLE, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Saved privately in your Care account. This draft has not been sent to a provider or booked.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByText("Access: accessible toilet, step free", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Communication: aac", { exact: true }),
    ).toBeVisible();
    await expectNoSeriousAxe(page, "/care/requests/[synthetic draft]");

    const otherContext = await browser.newContext({
      baseURL: origin.origin,
      storageState: "tests/a11y/.auth/provider.json",
    });
    try {
      const deniedState = await otherContext.request.get(
        `/api/orchestration/care-transport/${receipt.request.id}`,
      );
      expect(
        deniedState.status(),
        "an unrelated provider must not read private Care orchestration state",
      ).toBe(404);
      expect(await deniedState.json()).toEqual({ error: "Not found" });

      const deniedGraph = await otherContext.request.post(
        "/api/booking-graph/validate",
        { data: { careRequestId: receipt.request.id, buildGraph: true } },
      );
      expect(deniedGraph.status()).toBe(404);
      expect(await deniedGraph.json()).toEqual({ error: "Not found" });

      for (const action of ["accept", "decline"]) {
        const deniedAction = await otherContext.request.post(
          `/api/care/requests/${receipt.request.id}/${action}`,
        );
        expect(
          deniedAction.status(),
          `an unrelated provider must not ${action} a private draft`,
        ).toBe(404);
        expect(await deniedAction.json()).toEqual({ error: "Not found" });
      }

      const otherPage = await otherContext.newPage();
      for (const route of [
        `/care/requests/${receipt.request.id}`,
        `/provider/care/${receipt.request.id}`,
      ]) {
        const denied = await otherPage.goto(route, {
          waitUntil: "domcontentloaded",
        });
        // Next can stream the not-found UI after sending HTTP 200 headers.
        // Verify the denial and response body; the API checks above require 404.
        expect([200, 404]).toContain(denied?.status());
        await expect(
          otherPage.getByRole("heading", {
            name: "We could not find that MapAble page.",
            exact: true,
          }),
        ).toBeVisible();
        const deniedBody = await denied?.text();
        expect(deniedBody).toBeDefined();
        expect(deniedBody).not.toContain(DRAFT_TITLE);
        expect(deniedBody).not.toContain(DRAFT_DESCRIPTION);
        await expect(
          otherPage.getByRole("heading", { name: DRAFT_TITLE, exact: true }),
        ).toHaveCount(0);
        await expect(
          otherPage.getByText(DRAFT_DESCRIPTION, { exact: true }),
        ).toHaveCount(0);
      }
    } finally {
      await otherContext.close();
    }

    const coordinatorContext = await browser.newContext({
      baseURL: origin.origin,
      storageState: "tests/a11y/.auth/coordinator.json",
    });
    try {
      const deniedReview = await coordinatorContext.request.get(
        `/api/matching/care/${receipt.request.id}/review`,
      );
      expect(
        deniedReview.status(),
        "an unrelated coordinator must not read private Care matching data",
      ).toBe(404);
      expect(await deniedReview.json()).toEqual({ error: "Not found" });
    } finally {
      await coordinatorContext.close();
    }

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      page.getByText(
        "Saved privately in your Care account. This draft has not been sent to a provider or booked.",
        { exact: true },
      ),
    ).toBeVisible();
  });
});
