import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const headers = { Origin: origin, "X-MEDUSA-CSRF": "1" };

function account() {
  return { email: `medusa-e2e-${randomUUID()}@example.org`, password: randomUUID(), display_alias: "Fictional Tester" };
}

async function signIn(page: Page, user: ReturnType<typeof account>) {
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
}

async function removeAccount(context: BrowserContext, user: ReturnType<typeof account>) {
  const response = await context.request.post(`${api}/auth/login`, {
    headers, data: { email: user.email, password: user.password },
  });
  if (response.status() === 401) return;
  expect(response.status()).toBe(200);
  const { access_token } = await response.json();
  const deletion = await context.request.delete(`${api}/users/me`, {
    headers: { Authorization: `Bearer ${access_token}` }, data: { password: user.password },
  });
  expect(deletion.status()).toBe(204);
}

test("protects dashboard and demonstration routes from signed-out visitors", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/app/vault");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  for (const path of ["/login", "/register"]) {
    if (path === "/register") await page.getByRole("link", { name: "Create an account" }).click();
    await expect(page).toHaveURL(path);
    const language = page.locator('select[name="language"]');
    await language.selectOption("si");
    await expect(page.locator("html")).toHaveAttribute("lang", "si");
    await language.selectOption("ta");
    await expect(page.locator("html")).toHaveAttribute("lang", "ta");
    await language.selectOption("en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const field = page.getByLabel("Password", { exact: true });
    await field.fill("fictional example");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(field).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    await expect(field).toHaveAttribute("type", "password");
    await expect(field).toHaveValue("fictional example");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  }
});

test("registers, signs in, restores the session, and saves cases and incidents", async ({ page, context }) => {
  const user = account();
  const title = "Fictional safety case";
  const incident = "Fictional unwanted message";
  try {
    await page.goto("/register");
    await page.getByLabel("Display name").fill(user.display_alias);
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill(user.password);
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(page).toHaveURL(/\/app$/);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill("fictional incorrect password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText("Check your email and password, then try again.");
    await signIn(page, user);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(accessibility.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
    const starter = page.getByRole("region", { name: "Record what happened" });
    await starter.getByLabel("What happened?").fill("Fictional first record");
    await starter.getByRole("button", { name: "Save what happened" }).click();
    await expect(starter.getByText("Saved. You can return to this record anytime.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Fictional first record" })).toBeVisible();
    await starter.getByRole("link", { name: "Check a message" }).click();
    await expect(page.locator(".analysis-saving")).toContainText("Fictional first record");
    await page.getByText("Change saving or language (optional)", { exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Analysis case" }).locator("option:checked")).toHaveText("Fictional first record");
    await expect(page.getByRole("combobox", { name: "Analysis incident (optional)" }).locator("option:checked")).toHaveText("Fictional first record");
    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Fictional first record" })).toBeVisible();
    await starter.getByText("Add details (optional)", { exact: true }).click();
    await starter.getByLabel("Related situation").selectOption({ label: "Fictional first record" });
    await starter.getByLabel("What happened?").fill("Fictional follow-up");
    await starter.getByLabel("What kind of incident?").selectOption("threat");
    await starter.getByRole("button", { name: "Save what happened" }).click();
    await expect(page.getByText("Fictional follow-up", { exact: true })).toBeVisible();
    await page.getByText("Create a case separately", { exact: true }).click();
    await page.getByLabel("Case title").fill(title);
    await page.getByRole("button", { name: "Create case" }).click();
    await expect(page.getByText("Case saved. You can add what happened when you are ready.")).toBeVisible();
    await page.getByLabel("Incident title").fill(incident);
    await page.getByRole("button", { name: "Add incident" }).click();
    await expect(page.getByText(incident, { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText(incident, { exact: true })).toBeVisible();
    const cookies = await context.cookies(`${api}/auth/refresh`);
    expect(cookies.find((cookie) => cookie.name.endsWith("medusa_refresh"))?.httpOnly).toBe(true);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => /token|refresh/i.test(key)))).toEqual([]);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await signIn(page, user);
    await expect(page.getByText(incident, { exact: true })).toBeVisible();
  } finally {
    await removeAccount(context, user);
  }
});
