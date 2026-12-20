import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const cookieHeaders = { Origin: origin, "X-MEDUSA-CSRF": "1" };
test.setTimeout(120_000);

test("runs local harassment analysis and saves an editable case review", async ({ page }) => {
  const password = randomUUID();
  const registration = await registerFixture(page.request, `${api}/auth/register`, {
    headers: cookieHeaders, data: { email: `analysis-${randomUUID()}@example.org`, password, display_alias: "Fictional Analyst" },
  });
  expect(registration.status()).toBe(201);
  try {
    await page.goto("/app/detection");
    await expect(page.getByText("Check without saving. Only your permission to run the check is recorded.")).toBeVisible();
    await page.getByRole("textbox", { name: "Message to check" }).fill("I will hurt you.");
    await page.getByRole("button", { name: "Check message" }).click();
    await expect(page.locator("mark")).toHaveText("I will hurt you", { timeout: 30_000 });
    await expect(page.getByText("Nothing from this check was saved to a case.", { exact: false })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(accessibility.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
    const followup = page.getByRole("region", { name: "Would you like help choosing your next step?" });
    const contextWrites: string[] = [];
    const recordWrite = (request: import("@playwright/test").Request) => {
      if (["POST", "PATCH", "PUT", "DELETE"].includes(request.method())) contextWrites.push(request.url());
    };
    page.on("request", recordWrite);
    await followup.getByRole("button", { name: "Answer a few questions" }).click();
    await expect(followup.getByText("Do you feel safe right now?")).toBeVisible();
    await followup.getByRole("button", { name: "No", exact: true }).click();
    await expect(followup.getByRole("link", { name: "Find support resources" })).toBeVisible();
    await followup.getByRole("button", { name: "Yes", exact: true }).click();
    await followup.getByRole("button", { name: "Not sure", exact: true }).click();
    await expect(followup.getByRole("link", { name: "Review your incident log" })).toBeVisible();
    const contextAccessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(contextAccessibility.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
    expect(contextWrites).toEqual([]);
    page.off("request", recordWrite);
    await followup.getByRole("button", { name: "Clear answers" }).click();
    await expect(followup.getByRole("link", { name: "Find support resources" })).toHaveCount(0);
    await page.getByRole("button", { name: "Clear message and results" }).click();
    await expect(page.locator("mark")).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Message to check" })).toHaveValue("");
    await page.getByRole("textbox", { name: "Message to check" }).fill("I will hurt you.");
    await page.getByText("Change saving or language (optional)", { exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Analysis incident (optional)" })).toHaveCount(0);
    await page.getByRole("combobox", { name: "Analysis case" }).selectOption("new");
    await page.getByLabel("New case title").fill("Fictional analysis case");
    await page.getByRole("button", { name: "Create case", exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Analysis case" }).locator("option:checked")).toHaveText("Fictional analysis case");
    await page.getByRole("combobox", { name: "Analysis incident (optional)" }).selectOption("new");
    await page.getByLabel("New incident title").fill("Fictional threatening message");
    await page.getByRole("button", { name: "Create incident", exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Analysis incident (optional)" }).locator("option:checked")).toHaveText("Fictional threatening message");
    await expect(page.getByRole("textbox", { name: "Message to check" })).toHaveValue("I will hurt you.");
    await page.getByRole("button", { name: "Check message" }).click();
    await expect(page.locator("mark")).toHaveText("I will hurt you", { timeout: 30_000 });
    await page.getByRole("combobox", { name: "Review Threats" }).selectOption("edited");
    await page.getByRole("combobox", { name: "Corrected category" }).selectOption("coercion");
    await page.getByRole("button", { name: "Save review to case" }).click();
    await expect(page.getByText("Review saved to the case.")).toBeVisible();
    await page.reload();
    await page.getByText("Change saving or language (optional)", { exact: true }).click();
    await page.getByRole("combobox", { name: "Analysis case" }).selectOption({ label: "Fictional analysis case" });
    await expect(page.getByRole("combobox", { name: "Analysis incident (optional)" }).locator("option")).toHaveText(["No incident", "Fictional threatening message", "Create a new incident"]);
    await page.getByRole("button", { name: /Reviewed check/ }).click();
    await expect(page.getByRole("combobox", { name: "Corrected category" })).toHaveValue("coercion");
    await expect(page.getByText("The excerpt was not stored with the case.")).toBeVisible();

    const analysisRequests: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/ai-runs")) analysisRequests.push(request.url());
    });
    await page.getByRole("link", { name: "Save evidence privately", exact: true }).click();
    const vaultPassphrase = "fictional local vault passphrase";
    await page.getByLabel("Vault passphrase", { exact: true }).fill(vaultPassphrase);
    await page.getByLabel("Confirm vault passphrase").fill(vaultPassphrase);
    await page.getByRole("button", { name: "Create vault", exact: true }).click();
    await page.getByRole("button", { name: "Add evidence", exact: true }).click();
    await page.getByRole("combobox", { name: "Source", exact: true }).selectOption("text");
    await page.getByLabel("Evidence text", { exact: true }).fill("Fictional vault text for selection.");
    await page.getByLabel("Evidence title", { exact: true }).fill("Fictional selection");
    await page.getByText("Add details or link a situation (optional)", { exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Save with a case" }).locator("option:checked")).toHaveText("Fictional analysis case");
    await expect(page.getByRole("combobox", { name: "Save with an incident" }).locator("option:checked")).toHaveText("Fictional threatening message");
    await page.getByRole("button", { name: "Save evidence", exact: true }).click();
    await page.getByRole("button", { name: "Preview text" }).click();
    await page.getByRole("button", { name: "Use text in analysis" }).click();
    await expect(page.getByRole("textbox", { name: "Message to check" })).toHaveValue("Fictional vault text for selection.");
    expect(analysisRequests).toEqual([]);
    await page.getByRole("button", { name: "Lock vault", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Message to check" })).toHaveCount(0);
  } finally {
    const refreshed = await page.request.post(`${api}/auth/refresh`, { headers: cookieHeaders });
    expect(refreshed.status()).toBe(200);
    const { access_token: token } = await refreshed.json();
    const deleted = await page.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${token}` }, data: { password },
    });
    expect(deleted.status()).toBe(204);
  }
});
