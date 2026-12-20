import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const headers = { Origin: origin, "X-MEDUSA-CSRF": "1" };
test.setTimeout(120_000);

test("flags indirect and code-switched threats but not a quoted film line", async ({ page }) => {
  const password = randomUUID();
  const registration = await registerFixture(page.request, `${api}/auth/register`, {
    headers, data: { email: `rules-${randomUUID()}@example.org`, password, display_alias: "Fictional Analyst" },
  });
  expect(registration.status()).toBe(201);
  const { access_token } = await registration.json();
  try {
    const created = await page.request.post(`${api}/cases`, {
      headers: { Authorization: `Bearer ${access_token}` }, data: { title: "Fictional rules case" },
    });
    expect(created.status()).toBe(201);
    await page.goto("/app/detection");
    await page.getByText("Change saving or language (optional)", { exact: true }).click();
    await page.getByRole("combobox", { name: "Analysis case" }).selectOption({ label: "Fictional rules case" });
    const excerpt = page.getByRole("textbox", { name: "Message to check" });
    const analyze = page.getByRole("button", { name: "Check message" });

    await excerpt.fill("Better watch your back after school.");
    await analyze.click();
    await expect(page.locator("mark")).toHaveText("watch your back", { timeout: 30_000 });
    await expect(page.getByRole("combobox", { name: "Review Threats" })).toBeVisible();

    await excerpt.fill("In the teledrama the villain says 'I will kill you' to the hero.");
    await analyze.click();
    await expect(page.getByText("No pattern matched, or there is insufficient context to draw a conclusion.")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("mark")).toHaveCount(0);

    await excerpt.fill("salli dunne nathnam oyage video eka public karanawa.");
    await analyze.click();
    await expect(page.getByRole("combobox", { name: "Review Blackmail" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("combobox", { name: "Review Coercion" })).toBeVisible();
  } finally {
    const refreshed = await page.request.post(`${api}/auth/refresh`, { headers });
    expect(refreshed.status()).toBe(200);
    const { access_token: token } = await refreshed.json();
    const deleted = await page.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${token}` }, data: { password },
    });
    expect(deleted.status()).toBe(204);
  }
});
