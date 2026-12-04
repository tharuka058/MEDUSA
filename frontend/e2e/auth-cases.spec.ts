import { randomUUID } from "node:crypto";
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
  await page.goto("/app/vault");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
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
    await signIn(page, user);
    await page.getByLabel("Case title").fill(title);
    await page.getByRole("button", { name: "Create case" }).click();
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
