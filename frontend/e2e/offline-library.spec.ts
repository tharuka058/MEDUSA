import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { registerFixture } from "./registerFixture";
import { parsePack, shortDate } from "../src/features/offline/libraryFormat";

const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const headers = { Origin: origin, "X-MEDUSA-CSRF": "1" };
const production = !!process.env.MEDUSA_E2E_PWA;

test.setTimeout(180_000);

const sample = (overrides: Record<string, unknown> = {}) => ({
  format: "medusa-public-library/1", language: "si", version: "0123456789abcdef", content_updated: "2026-12-19",
  directory_verified: "2026-12-04", translation_status: "pending_native_review", saved_at: "2026-12-19T08:00:00Z",
  lessons: [{ slug: "harassment", title: "මාර්ගගත හිරිහැර", objective: "o", content: "c", scenario: "s", extra: "dropped",
    questions: [{ prompt: "p", options: ["a", "b", "c"], answer: 1 }] }],
  resources: [
    { slug: "cert", kind: "support", name: "ශ්‍රී ලංකා CERT", source: "Sri Lanka CERT", url: "https://cert.gov.lk/report_incident",
      jurisdiction: "ශ්‍රී ලංකාව", last_verified: "2026-12-04", status: "verified", explanation: "e", limitations: "l" },
    { slug: "bad", kind: "support", name: "n", source: "s", url: "javascript:alert(1)", jurisdiction: "j",
      last_verified: "2026-12-04", status: "verified", explanation: "e", limitations: "l" },
  ],
  ...overrides,
});

test("validates saved packs and keeps only expected fields", () => {
  const pack = parsePack(sample(), "si");
  expect(pack.resources.map((row) => row.slug)).toEqual(["cert"]);
  expect(pack.lessons[0]).not.toHaveProperty("extra");
  expect(pack.lessons[0].questions[0]).toEqual({ prompt: "p", options: ["a", "b", "c"] });
  expect(pack.saved_at).toBe("2026-12-19T08:00:00Z");
  expect(parsePack(sample(), "si", "2026-12-20T00:00:00Z").saved_at).toBe("2026-12-20T00:00:00Z");
  // A pack must match the language it is stored under, and only English may claim to be the source text.
  expect(() => parsePack(sample(), "ta")).toThrow();
  expect(() => parsePack(sample({ translation_status: "source" }), "si")).toThrow();
  expect(() => parsePack(sample({ language: "en" }), "en")).toThrow();
  expect(() => parsePack(sample({ content_updated: "soon" }), "si")).toThrow();
  expect(() => parsePack(sample({ lessons: [{ title: 5 }] }), "si")).toThrow();
  expect(() => parsePack(sample({ resources: Array.from({ length: 101 }, () => ({})) }), "si")).toThrow();
  expect(() => parsePack(sample({ saved_at: "not a date" }), "si")).toThrow();
  expect(shortDate("2026-12-19")).not.toBe("");
  expect(shortDate("garbage")).toBe("");
});

async function serviceWorkerReady(page: Page) {
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 20_000 }).toBe(true);
}

const served = (page: Page, path: string) => page.evaluate(async (url) => {
  const response = await fetch(url, { cache: "no-store" });
  return { status: response.status, body: await response.text() };
}, path);

test("saves all three languages through the service worker and reads them offline", async ({ page, context }) => {
  test.skip(!production, "Requires the production PWA build");
  await page.goto("/offline");
  await serviceWorkerReady(page);
  // Before saving, the service worker answers with a 404 instead of the network or the app shell.
  const missing = await served(page, "/public-library/si.json");
  expect(missing.status).toBe(404);
  expect(missing.body).toContain("NOT_SAVED");

  // Located by id, because the heading text is translated when the interface language changes.
  const library = page.locator("section[aria-labelledby='library-title']");
  await expect(library.getByText("No public library downloaded for this language.")).toBeVisible();
  await library.getByRole("button", { name: "Save library for offline use" }).click();
  await expect(library.getByRole("status")).toHaveText("The library was saved in English, Sinhala and Tamil.");
  await expect(library.getByText("Content last updated")).toBeVisible();
  await expect(library.getByText("Saved on this device")).toBeVisible();
  await library.getByRole("button", { name: "Check for updates" }).click();
  await expect(library.getByRole("status")).toHaveText("The saved library is already up to date.");

  const keys = await page.evaluate(async () => (await (await caches.open("medusa-public-library-v2")).keys())
    .map((request) => new URL(request.url).pathname).sort());
  expect(keys).toEqual(["/public-library/en.json", "/public-library/si.json", "/public-library/ta.json"]);
  const sinhala = await served(page, "/public-library/si.json");
  expect(sinhala.status).toBe(200);
  expect(JSON.parse(sinhala.body)).toMatchObject({ language: "si", translation_status: "pending_native_review" });

  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole("heading", { name: "Offline workspace" })).toBeVisible();
    await expect(library.getByText("Online harassment", { exact: true })).toBeVisible();
    await expect(library.locator(".review-badge")).toHaveCount(0);
    await expect(library.getByRole("button", { name: "Check for updates" })).toBeDisabled();

    await page.getByRole("combobox", { name: "Language" }).selectOption("si");
    await expect(library.getByText("මාර්ගගත හිරිහැර", { exact: true })).toBeVisible();
    await expect(library.getByText("පොලිස් හදිසි සේවාව", { exact: true })).toBeVisible();
    await expect(library.locator(".review-badge")).toBeVisible();
    const scan = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(scan.violations).toEqual([]);

    await page.getByRole("combobox").first().selectOption("ta");
    await expect(library.getByText("இணையத் தொல்லை", { exact: true })).toBeVisible();
    await expect(library.getByText("காவல்துறை அவசர சேவை", { exact: true })).toBeVisible();
    await expect(library.locator(".review-badge")).toBeVisible();
    await page.getByRole("combobox").first().selectOption("en");
  } finally {
    await context.setOffline(false);
  }
  await page.evaluate(() => caches.delete("medusa-public-library-v2"));
});

test("Learning Hub and Legal Resources fall back to the saved copy when the server is unreachable", async ({ page, context }) => {
  test.skip(!production, "Requires the production PWA build");
  const user = { email: `medusa-e2e-${randomUUID()}@example.org`, password: randomUUID(), display_alias: "Fictional Tester" };
  const registered = await registerFixture(context.request, `${api}/auth/register`, { headers, data: user });
  expect(registered.status()).toBe(201);
  try {
    await page.goto("/app/module/legal-resources");
    await serviceWorkerReady(page);
    await expect(page.getByRole("heading", { name: "Police emergency service" })).toBeVisible();
    await expect(page.locator(".review-badge")).toHaveCount(0);
    // The directory follows the interface language and is marked as a draft in Sinhala and Tamil.
    await page.getByRole("combobox", { name: "Language" }).first().selectOption("ta");
    await expect(page.getByRole("heading", { name: "காவல்துறை அவசர சேவை" })).toBeVisible();
    await expect(page.locator(".review-badge")).toBeVisible();
    await page.getByRole("combobox").first().selectOption("en");

    await page.goto("/offline");
    await page.getByRole("button", { name: "Save library for offline use" }).click();
    await expect(page.getByText("The library was saved in English, Sinhala and Tamil.")).toBeVisible();
    await page.getByRole("link", { name: "Manage saved copies" }).click();
    await expect(page.getByRole("heading", { name: "Optional features", level: 1 })).toBeVisible();

    await context.setOffline(true);
    await page.locator(".module-nav").getByRole("button", { name: "Get support", exact: true }).click();
    await page.getByRole("link", { name: "Legal help" }).click();
    await expect(page.getByText("The server cannot be reached, so this is the copy saved on this device.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Police emergency service" })).toBeVisible();

    await page.locator(".module-nav").getByRole("button", { name: "Stay safer", exact: true }).click();
    await page.getByRole("link", { name: "Learning Hub" }).click();
    await expect(page.getByText("The server cannot be reached, so this is the copy saved on this device.")).toBeVisible();
    await page.getByRole("button", { name: "Online harassment", exact: true }).click();
    await expect(page.getByRole("button", { name: "Check answers" })).toBeDisabled();
    await page.getByRole("combobox", { name: "Lesson language" }).selectOption("si");
    await expect(page.getByRole("button", { name: "මාර්ගගත හිරිහැර", exact: true })).toBeVisible();
    await expect(page.locator(".review-badge")).toBeVisible();
  } finally {
    await context.setOffline(false);
    await page.evaluate(() => caches.delete("medusa-public-library-v2")).catch(() => undefined);
    const fresh = await context.request.post(`${api}/auth/login`, { headers, data: { email: user.email, password: user.password } });
    expect(fresh.status()).toBe(200);
    const deletion = await context.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${(await fresh.json()).access_token}` }, data: { password: user.password },
    });
    expect(deletion.status()).toBe(204);
  }
});
