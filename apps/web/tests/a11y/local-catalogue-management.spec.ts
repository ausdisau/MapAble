import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  expectMainLandmark,
  expectNoSeriousAxe,
  settle,
} from "./helpers/auth-a11y";

const ORG = "a11y-local-catalogue-org";
const OFFERING = "a11y-local-catalogue-offering";
const TITLE = "Synthetic Local catalogue service";
const enabled = process.env.MAPABLE_A11Y_LOCAL_CATALOGUE_FIXTURE === "true";

/**
 * Real browser/session/API/disposable Postgres acceptance, with no route mocks.
 * Run only the explicit synthetic fixture, never genuine provider publication.
 * Automated keyboard/axe/reflow evidence does not replace switch/AAC user testing.
 */
test.describe("Local catalogue publication accessibility", () => {
  test.skip(
    !enabled,
    "Requires the explicitly enabled isolated synthetic catalogue fixture.",
  );

  test("provider permission, operator review and private Care remain separate and accessible", async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    expect(process.env.MAPABLE_LOCAL_MANAGEMENT_ENABLED).toBe("true");
    expect(process.env.MAPABLE_LOCAL_CATALOGUE_MODE).toBe("persistent");
    const origin = new URL(baseURL ?? "http://127.0.0.1:3000");
    expect(["127.0.0.1", "localhost", "[::1]"]).toContain(origin.hostname);

    async function openProvider() {
      const response = await page.goto("/provider/local-catalogue", {
        waitUntil: "domcontentloaded",
      });
      expect(response?.status()).toBe(200);
      await settle(page);
      await page
        .getByLabel("Provider organisation", { exact: true })
        .selectOption(ORG);
      await page
        .getByRole("button", {
          name: `Edit catalogue details for ${TITLE}`,
          exact: true,
        })
        .click();
      await expect(
        page.getByRole("heading", { name: `Manage ${TITLE}`, exact: true }),
      ).toBeVisible();
    }
    await openProvider();
    await expectMainLandmark(page);
    await expectNoSeriousAxe(page, "catalogue provider editor");

    // Start from one controlled draft. A repeat run may retain the previous
    // synthetic revision; history is never deleted to make the test pass.
    const removeArea = page.getByRole("button", {
      name: "Remove this area from the private draft",
      exact: true,
    });
    for (let count = 0; count < 5 && (await removeArea.count()); count += 1)
      await removeArea.click();
    await expect(removeArea).toHaveCount(0);
    await page.getByLabel("Service title", { exact: true }).fill("");
    const save = page.getByRole("button", {
      name: "Save private catalogue draft",
      exact: true,
    });
    const incompleteSave = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/local-catalogue/draft") &&
        response.request().method() === "POST",
    );
    await save.focus();
    await page.keyboard.press("Enter");
    expect((await incompleteSave).ok()).toBe(true);
    await expect(
      page.getByText(
        "Private catalogue draft saved. It has not changed the public listing.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page.getByLabel("Service title", { exact: true })).toHaveValue(
      "",
    );

    await page.getByLabel("Service title", { exact: true }).fill(TITLE);
    await page
      .getByLabel("Public service description", { exact: true })
      .fill(
        "Synthetic accessibility acceptance service. No real service is provided.",
      );
    await page
      .getByLabel("Support type", { exact: true })
      .fill("community access");
    await page
      .getByRole("button", { name: "Add a service area", exact: true })
      .click();
    await page
      .getByLabel("Declared town or suburb", { exact: true })
      .fill("Parramatta");
    await page
      .getByLabel("Declared state or territory", { exact: true })
      .selectOption("NSW");
    await page
      .getByLabel("Site or service setting description", { exact: true })
      .fill("Synthetic Parramatta community setting");
    await page
      .getByLabel("Source of the service area information", { exact: true })
      .fill("Synthetic provider declaration");
    await page
      .getByLabel("Delivery setting", { exact: true })
      .selectOption("AT_PARTICIPANT");
    const dates = await page.evaluate(() => {
      const input = (date: Date) =>
        new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
          .toISOString()
          .slice(0, 16);
      return {
        checked: input(new Date(Date.now() - 5 * 60_000)),
        expires: input(new Date(Date.now() + 14 * 86_400_000)),
        permission: input(new Date(Date.now() + 30 * 86_400_000)),
      };
    });
    await page
      .getByLabel("Area information last checked (your local time)", {
        exact: true,
      })
      .fill(dates.checked);
    await page
      .getByLabel("Area declaration valid from (your local time)", {
        exact: true,
      })
      .fill(dates.checked);
    await page
      .getByLabel("Area declaration expires (your local time)", { exact: true })
      .fill(dates.expires);
    await page
      .getByRole("button", { name: "Add a feature", exact: true })
      .click();
    await page
      .getByLabel("Feature category", { exact: true })
      .selectOption("COMMUNICATION");
    await page.getByLabel("Feature search term", { exact: true }).fill("aac");
    await page
      .getByLabel("Feature description for the public", { exact: true })
      .fill("AAC communication");
    await page
      .getByLabel("What is known about this feature?", { exact: true })
      .selectOption("SUPPORTED");
    await page
      .getByLabel("Feature last checked (your local time)", { exact: true })
      .fill(dates.checked);
    await page
      .getByLabel("Feature claim valid from (your local time)", { exact: true })
      .fill(dates.checked);
    await page
      .getByLabel("Feature claim expires (your local time)", { exact: true })
      .fill(dates.expires);
    await page.setViewportSize({ width: 320, height: 800 });
    const reflow = await page.evaluate(() => ({
      viewport: window.innerWidth,
      width: document.documentElement.scrollWidth,
      overflowing: Array.from(document.querySelectorAll("main *"))
        .map((element) => ({
          tag: element.tagName,
          id: element.id,
          right: element.getBoundingClientRect().right,
          width: element.getBoundingClientRect().width,
        }))
        .filter((element) => element.right > window.innerWidth + 1)
        .slice(0, 15),
    }));
    expect(reflow.width, JSON.stringify(reflow)).toBeLessThanOrEqual(
      reflow.viewport + 1,
    );
    await expectNoSeriousAxe(page, "catalogue editor 320 CSS pixels");
    await page.setViewportSize({ width: 1280, height: 900 });
    const completeSave = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/local-catalogue/draft") &&
        response.request().method() === "POST",
    );
    await save.focus();
    await page.keyboard.press("Enter");
    expect((await completeSave).ok()).toBe(true);
    await expect(
      page.getByText(
        "Private catalogue draft saved. It has not changed the public listing.",
        { exact: true },
      ),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Review saved public preview", exact: true })
      .click();
    await expect(
      page.getByText("Not confirmed", { exact: true }).last(),
    ).toBeVisible();
    const submit = page.getByRole("button", {
      name: "Submit permission and revision for review",
      exact: true,
    });
    await expect(submit).toBeDisabled();
    await page
      .getByLabel("Permission to publish expires (your local time)", {
        exact: true,
      })
      .fill(dates.permission);
    const authorised = page.getByRole("checkbox", {
      name: /I am authorised by this provider/,
    });
    await authorised.focus();
    await page.keyboard.press("Space");
    await expect(submit).toBeEnabled();
    // Enabled commands must already be fully visible, including immediately
    // after their permission checkbox changes. Do not wait out a contrast fade.
    expect(
      await submit.evaluate((button) => getComputedStyle(button).opacity),
    ).toBe("1");
    await expectNoSeriousAxe(page, "catalogue exact publication preview");
    const submitted = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/local-catalogue/submit") &&
        response.request().method() === "POST",
    );
    await submit.focus();
    await page.keyboard.press("Enter");
    const permissionResponse = await submitted;
    expect(permissionResponse.ok()).toBe(true);
    const permissionCommand = permissionResponse.request().postDataJSON();
    expect(permissionCommand.providerAuthorised).toBe(true);
    expect(permissionCommand.reviewedPublicContentHash).toMatch(
      /^[a-f0-9]{64}$/,
    );
    expect(permissionCommand).not.toHaveProperty("actorId");
    expect(permissionCommand).not.toHaveProperty("participantId");

    const operatorContext = await browser.newContext({
      storageState: "tests/a11y/.auth/admin.json",
      baseURL: origin.origin,
      timezoneId: "Australia/Sydney",
    });
    const participantContext = await browser.newContext({
      storageState: "tests/a11y/.auth/participant.json",
      baseURL: origin.origin,
      timezoneId: "Australia/Sydney",
    });
    try {
      const operator = await operatorContext.newPage();
      await operator.goto("/admin/local-catalogue");
      await operator
        .getByLabel("Provider organisation", { exact: true })
        .selectOption(ORG);
      await operator
        .getByRole("button", {
          name: `Review catalogue details for ${TITLE}`,
          exact: true,
        })
        .click();
      await operator
        .getByLabel("Review decision", { exact: true })
        .selectOption("APPROVED");
      await operator
        .getByLabel("Reason for this review decision", { exact: true })
        .fill(
          "Synthetic accessibility acceptance review of the provider-authorised revision.",
        );
      const confirmed = operator.getByRole("checkbox", {
        name: /I have reviewed this exact revision/,
      });
      await confirmed.focus();
      await operator.keyboard.press("Space");
      await expectNoSeriousAxe(operator, "catalogue operator review");
      const decision = operator.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith(
            "/local-catalogue/decision",
          ) && response.request().method() === "POST",
      );
      await operator
        .getByRole("button", {
          name: "Record publication decision",
          exact: true,
        })
        .focus();
      await operator.keyboard.press("Enter");
      expect((await decision).ok()).toBe(true);

      const participant = await participantContext.newPage();
      await participant.goto("/local");
      await participant
        .getByLabel("Town or suburb", { exact: true })
        .fill("Parramatta");
      await participant
        .getByLabel("State or territory (optional)", { exact: true })
        .selectOption("NSW");
      await participant
        .getByRole("checkbox", { name: "AAC communication", exact: true })
        .check();
      await participant
        .getByRole("button", { name: "Find local services", exact: true })
        .click();
      await expect(
        participant.getByRole("heading", { name: TITLE, exact: true }),
      ).toBeVisible();
      await expect(
        participant.getByText("Not confirmed", { exact: true }),
      ).toBeVisible();
      await expectNoSeriousAxe(
        participant,
        "persistent catalogue participant results",
      );
      await participant
        .getByRole("button", {
          name: `Review a private draft for ${TITLE} from Synthetic Local Catalogue Provider`,
          exact: true,
        })
        .click();
      await participant
        .getByLabel("What support would you like?", { exact: true })
        .fill(`Synthetic private support story ${randomUUID()}.`);
      await participant
        .getByRole("checkbox", {
          name: /I have reviewed these details and want to save a private draft/,
        })
        .check();
      const saved = participant.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/local/requests" &&
          response.request().method() === "POST",
      );
      await participant
        .getByRole("button", { name: "Save private draft", exact: true })
        .focus();
      await participant.keyboard.press("Enter");
      const saveResponse = await saved;
      expect(saveResponse.ok()).toBe(true);
      const receipt = await saveResponse.json();
      expect(saveResponse.request().postDataJSON()).toMatchObject({
        version: 2,
        searchCriteria: { communicationCapabilities: ["aac"] },
      });
      expect(saveResponse.request().postDataJSON()).not.toHaveProperty(
        "assignedOrganisationId",
      );
      await expect(
        participant.getByRole("heading", {
          name: "Your private draft is saved",
          exact: true,
        }),
      ).toBeFocused();
      const providerRead = await page.request.get(
        `/api/care/requests/${encodeURIComponent(receipt.request.id)}`,
      );
      expect([403, 404]).toContain(providerRead.status());
      await participant
        .getByRole("link", { name: "View my saved draft", exact: true })
        .click();
      await expect(participant).toHaveURL(
        `${origin.origin}/care/requests/${encodeURIComponent(receipt.request.id)}`,
      );
      // App Router metadata can arrive during navigation. Require the actual
      // generic title before the full axe scan; never disable document-title.
      await expect(participant).toHaveTitle(
        "Your Care request | MapAble Australia",
      );
      await expectNoSeriousAxe(
        participant,
        "persistent catalogue private owner draft",
      );

      // Withdrawal and private-record ownership are separate transitions.
      await openProvider();
      await page
        .getByLabel("Reason for withdrawal", { exact: true })
        .fill("End of the synthetic browser acceptance run.");
      const withdrawn = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith(
            "/local-catalogue/withdraw",
          ) && response.request().method() === "POST",
      );
      await page
        .getByRole("button", { name: "Withdraw this listing", exact: true })
        .click();
      expect((await withdrawn).ok()).toBe(true);
      const afterWithdrawal = await participant.request.get(
        "/api/local/search?catalogueVersion=2&suburb=Parramatta&state=NSW&communicationCapabilities=aac&limit=20",
      );
      expect(afterWithdrawal.ok()).toBe(true);
      expect(
        (await afterWithdrawal.json()).results.map(
          (result: { offeringId: string }) => result.offeringId,
        ),
      ).not.toContain(OFFERING);
      const owned = await participant.request.get(
        `/api/care/requests/${encodeURIComponent(receipt.request.id)}`,
      );
      expect(owned.ok()).toBe(true);
      expect((await owned.json()).request.status).toBe("draft");
    } finally {
      await operatorContext.close();
      await participantContext.close();
    }
  });
});
