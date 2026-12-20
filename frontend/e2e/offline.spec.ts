import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const frontend = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const cookie = { Origin: frontend, "X-MEDUSA-CSRF": "1" };
const production = !!process.env.MEDUSA_E2E_PWA;

test("keeps a private vault in its signed-in tab and stores only an allowlisted offline shell", async ({ page, context }) => {
  test.skip(!production, "Requires the production PWA build");
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  const password = randomUUID();
  const registered = await registerFixture(page.request, `${api}/auth/register`, {
    headers: cookie, data: { email: `offline-${randomUUID()}@example.org`, password, display_alias: "Fictional Offline User" },
  });
  expect(registered.status()).toBe(201);
  const token = (await registered.json()).access_token;
  const initial = { Authorization: `Bearer ${token}` };
  try {
    const caseRecord = await page.request.post(`${api}/cases`, { headers: initial, data: { title: "Fictional recovery case" } });
    expect(caseRecord.status()).toBe(201);
    const { id } = await caseRecord.json();
    await page.goto("/offline");
    const manifest = await (await page.request.get("/manifest.webmanifest")).json();
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.map((item: { sizes: string }) => item.sizes)).toEqual(["192x192", "512x512"]);
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 20_000 }).toBe(true);
    await page.getByRole("button", { name: "Save library for offline use" }).click();
    await expect(page.getByText("The library was saved in English, Sinhala and Tamil.")).toBeVisible();
    await page.getByRole("link", { name: "Evidence Vault", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Evidence Vault", exact: true })).toBeVisible();
    for (const width of [320, 360, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const menu = page.getByRole("button", { name: "Open navigation" });
    await menu.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Close navigation" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await page.setViewportSize({ width: 1440, height: 900 });
    const vaultPassword = randomUUID();
    await page.getByLabel("Vault passphrase", { exact: true }).fill(vaultPassword);
    await page.getByLabel("Confirm vault passphrase").fill(vaultPassword);
    await page.getByRole("button", { name: "Create vault" }).click();
    await page.getByText("More vault tools", { exact: true }).click();
    await page.getByRole("button", { name: "Open recovery draft" }).click();
    await page.getByRole("combobox", { name: "Draft case" }).selectOption(id);
    await expect(page.getByText("Current case plan loaded for drafting.")).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByText(/You are offline/)).toBeVisible();
    await page.getByLabel("Draft next step").fill("Fictional private offline recovery");
    await page.getByRole("button", { name: "Save encrypted draft" }).click();
    await expect(page.getByText("Draft pending synchronization.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Synchronize recovery draft" })).toBeDisabled();
    await page.getByRole("button", { name: "Add evidence", exact: true }).click();
    await page.getByRole("combobox", { name: "Source", exact: true }).selectOption("text");
    await page.getByLabel("Evidence text", { exact: true }).fill("Fictional encrypted offline evidence");
    await page.getByLabel("Evidence title", { exact: true }).fill("Fictional offline item");
    await page.getByRole("button", { name: "Save evidence", exact: true }).click();
    await page.getByRole("button", { name: "Lock vault" }).click();
    await page.getByLabel("Vault passphrase", { exact: true }).fill(vaultPassword);
    await page.getByRole("button", { name: "Unlock vault" }).click();
    await page.getByRole("button", { name: "Fictional offline item" }).click();
    await page.getByRole("button", { name: "Verify integrity" }).click();
    await expect(page.getByText("Local SHA-256 verified.")).toBeVisible();
    await page.getByText("More vault tools", { exact: true }).click();
    await page.getByRole("button", { name: "Open recovery draft" }).click();
    await expect(page.getByLabel("Draft next step")).toHaveValue("Fictional private offline recovery");
    const audit = await page.evaluate(async () => {
      const urls: string[] = [];
      let sensitive = false;
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          urls.push(request.url);
          const response = await cache.match(request);
          const body = await response?.text();
          if (body?.includes("Fictional private offline recovery") || body?.includes("Fictional encrypted offline evidence")) sensitive = true;
        }
      }
      return { urls, sensitive };
    });
    expect(audit.sensitive).toBe(false);
    expect(audit.urls.some((url) => url.includes("/api/v1"))).toBe(false);
    expect(audit.urls.some((url) => url.endsWith("/public-library/en.json"))).toBe(true);
    await context.setOffline(false);
    const sync = page.getByRole("button", { name: "Synchronize recovery draft" });
    const draftPath = `**/cases/${id}/recovery-draft`;
    await page.route(draftPath, (route) => route.request().method() === "PATCH" ? route.fulfill({
      status: 503, headers: { "Access-Control-Allow-Origin": frontend, "Access-Control-Allow-Credentials": "true" },
      json: { error: { message: "Fictional transient sync error" } },
    }) : route.continue());
    await expect(sync).toBeEnabled();
    await sync.click();
    await expect(page.getByRole("alert")).toHaveText("Fictional transient sync error");
    await expect(page.getByText("Draft pending synchronization.")).toBeVisible();
    await page.unroute(draftPath);
    await sync.click();
    await expect(page.getByText("Recovery draft synchronized.")).toBeVisible();

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Offline workspace" })).toBeVisible();
    await expect(page.getByText("Online harassment", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Unlock vault" })).toHaveCount(0);
    await page.getByRole("button", { name: "Quick Exit" }).click();
    await expect(page).toHaveURL(/offline-exit\.html/);
  } finally {
    await context.setOffline(false);
    const refresh = await page.request.post(`${api}/auth/refresh`, { headers: cookie });
    expect(refresh.status()).toBe(200);
    const { access_token } = await refresh.json();
    const removed = await page.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${access_token}` }, data: { password },
    });
    expect(removed.status()).toBe(204);
  }
});

test("renders Sinhala and Tamil and exposes keyboard access at representative widths", async ({ page }) => {
  await page.goto("/offline");
  for (const width of [320, 360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"]) {
      await page.evaluate((mode) => { document.documentElement.dataset.theme = mode; }, theme);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
  await page.getByRole("combobox", { name: "Language" }).selectOption("si");
  await expect(page.getByRole("heading", { name: "නොබැඳි වැඩබිම" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "si");
  await page.getByRole("combobox").selectOption("ta");
  await expect(page.getByRole("heading", { name: "இணைப்பில்லா பணியிடம்" })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ta");
  await expect(page.getByRole("heading", { name: "இணைப்பில்லா பணியிடம்" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus-visible")).toBeVisible();
});

test("a production update waits for user approval before reloading", async ({ page }) => {
  test.skip(!production, "Requires the production PWA build");
  const scriptPath = new URL("../dist/sw.js", import.meta.url);
  const original = await readFile(scriptPath, "utf8");
  const replacement = original.replace(/const build = "[a-f0-9]{24}";/, 'const build = "e2e-update";');
  expect(replacement).not.toBe(original);
  try {
    await page.goto("/offline");
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 }).toBe(true);
    await page.evaluate(() => { (window as Window & { beforeUpdate?: boolean }).beforeUpdate = true; });
    await writeFile(scriptPath, replacement);
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
    await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state),
      { timeout: 15_000 }).toBe("installed");
    const apply = page.getByRole("button", { name: "Apply update" });
    await expect(apply).toBeVisible();
    expect(await page.evaluate(() => (window as Window & { beforeUpdate?: boolean }).beforeUpdate)).toBe(true);
    await Promise.all([page.waitForEvent("framenavigated", {
      predicate: (frame) => frame === page.mainFrame(), timeout: 20_000,
    }), apply.click()]);
    await expect(page.getByRole("heading", { name: "Offline workspace" })).toBeVisible();
    expect(await page.evaluate(() => (window as Window & { beforeUpdate?: boolean }).beforeUpdate)).toBeUndefined();
  } finally {
    await writeFile(scriptPath, original);
  }
});

test("offline sign-out blocks silent restoration and another account cannot open the local vault", async ({ page, context }) => {
  test.skip(!production, "Requires the production PWA build");
  test.setTimeout(180_000);
  const first = { email: `first-${randomUUID()}@example.org`, password: randomUUID(), display_alias: "Fictional First" };
  const second = { email: `second-${randomUUID()}@example.org`, password: randomUUID(), display_alias: "Fictional Second" };
  const firstRegistration = await registerFixture(page.request, `${api}/auth/register`, { headers: cookie, data: first });
  expect(firstRegistration.status()).toBe(201);
  const vaultPassword = randomUUID();
  try {
    await page.goto("/app/vault");
    await page.getByLabel("Vault passphrase", { exact: true }).fill(vaultPassword);
    await page.getByLabel("Confirm vault passphrase").fill(vaultPassword);
    await page.getByRole("button", { name: "Create vault" }).click();
    await expect(page.getByRole("button", { name: "Lock vault" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 20_000 }).toBe(true);
    await context.setOffline(true);
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Offline workspace" })).toBeVisible();
    await context.setOffline(false);
    await page.goto("/app/vault");
    await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();

    const secondRegistration = await registerFixture(page.request, `${api}/auth/register`, { headers: cookie, data: second });
    expect(secondRegistration.status()).toBe(201);
    await page.getByLabel("Email", { exact: true }).fill(second.email);
    await page.getByLabel("Password", { exact: true }).fill(second.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Create a vault" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Unlock vault" })).toHaveCount(0);
  } finally {
    await context.setOffline(false);
    for (const account of [first, second]) {
      const login = await page.request.post(`${api}/auth/login`, { headers: cookie, data: {
        email: account.email, password: account.password,
      } });
      if (login.status() === 401) continue;
      expect(login.status()).toBe(200);
      const { access_token } = await login.json();
      const deleted = await page.request.delete(`${api}/users/me`, {
        headers: { Authorization: `Bearer ${access_token}` }, data: { password: account.password },
      });
      expect(deleted.status()).toBe(204);
    }
  }
});
