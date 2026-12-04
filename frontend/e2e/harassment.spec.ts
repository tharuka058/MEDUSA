import { randomUUID } from "node:crypto";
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
  const { access_token } = await registration.json();
  try {
    const created = await page.request.post(`${api}/cases`, {
      headers: { Authorization: `Bearer ${access_token}` }, data: { title: "Fictional analysis case" },
    });
    expect(created.status()).toBe(201);
    await page.goto("/app/detection");
    await page.getByRole("combobox", { name: "Analysis case" }).selectOption({ label: "Fictional analysis case" });
    await page.getByRole("textbox", { name: "Text excerpt" }).fill("I will hurt you.");
    await page.getByRole("button", { name: "Analyze with local rules" }).click();
    await expect(page.locator("mark")).toHaveText("I will hurt you", { timeout: 30_000 });
    await page.getByRole("combobox", { name: "Review Threats" }).selectOption("edited");
    await page.getByRole("combobox", { name: "Corrected category" }).selectOption("coercion");
    await page.getByRole("button", { name: "Save review to case" }).click();
    await expect(page.getByText("Review saved to the case.")).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: /completed · reviewed/ }).click();
    await expect(page.getByRole("combobox", { name: "Corrected category" })).toHaveValue("coercion");
    await expect(page.getByText("The excerpt was not stored with the case.")).toBeVisible();

    const analysisRequests: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/ai-runs")) analysisRequests.push(request.url());
    });
    await page.goto("/app/vault");
    const vaultPassphrase = "fictional local vault passphrase";
    await page.getByLabel("Vault passphrase", { exact: true }).fill(vaultPassphrase);
    await page.getByLabel("Confirm vault passphrase").fill(vaultPassphrase);
    await page.getByRole("button", { name: "Create vault", exact: true }).click();
    await page.getByRole("button", { name: "Add evidence", exact: true }).click();
    await page.getByRole("combobox", { name: "Source", exact: true }).selectOption("text");
    await page.getByLabel("Evidence text", { exact: true }).fill("Fictional vault text for selection.");
    await page.getByLabel("Evidence title", { exact: true }).fill("Fictional selection");
    await page.getByRole("button", { name: "Save evidence", exact: true }).click();
    await page.getByRole("button", { name: "Preview text" }).click();
    await page.getByRole("button", { name: "Use text in analysis" }).click();
    await expect(page.getByRole("textbox", { name: "Text excerpt" })).toHaveValue("Fictional vault text for selection.");
    expect(analysisRequests).toEqual([]);
    await page.getByRole("button", { name: "Lock vault", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Text excerpt" })).toHaveCount(0);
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
