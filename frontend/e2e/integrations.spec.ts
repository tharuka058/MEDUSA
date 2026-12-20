import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const headers = { Origin: origin, "X-MEDUSA-CSRF": "1" };

test.setTimeout(120_000);

test("shows each integration's consent state and turns them off after confirmation", async ({ page, context }) => {
  const user = { email: `medusa-e2e-${randomUUID()}@example.org`, password: randomUUID(), display_alias: "Fictional Tester" };
  const registered = await registerFixture(context.request, `${api}/auth/register`, { headers, data: user });
  expect(registered.status()).toBe(201);
  const token = (await registered.json()).access_token as string;
  const auth = { Authorization: `Bearer ${token}` };
  try {
    const synced = await context.request.post(`${api}/cases`, { headers: auth, data: { title: "Fictional synced case", storage_mode: "metadata_sync" } });
    const syncedId = (await synced.json()).id as string;
    expect((await context.request.post(`${api}/consent`, { headers: auth, data: {
      case_id: syncedId, scope: "metadata_sync", purpose: "Fictional metadata sync", provider_disclosed: "medusa_postgres",
      granted: true, policy_version: "vault-v1",
    } })).status()).toBe(201);
    expect((await context.request.post(`${api}/cases`, { headers: auth, data: { title: "Fictional local case" } })).status()).toBe(201);

    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Welcome, Fictional Tester" })).toBeVisible();
    await page.getByRole("link", { name: "Optional features" }).click();
    await expect(page.getByRole("heading", { name: "Optional features", level: 1 })).toBeVisible();
    await expect(page.getByText("MEDUSA has no integrations that contact platforms, police or emergency services.", { exact: false })).toBeVisible();

    const external = page.locator("section", { has: page.getByRole("heading", { name: "External text analysis" }) });
    await expect(external.locator(".integration-state")).toHaveText("Off");
    await expect(external.getByText("Not configured on this server")).toBeVisible();
    await expect(external.getByRole("button", { name: /Turn on external/ })).toHaveCount(0);

    const sync = page.locator("section", { has: page.getByRole("heading", { name: "Evidence metadata sync" }) });
    await expect(sync.locator(".integration-state")).toHaveText("On");
    const syncedRow = sync.locator("li", { hasText: "Fictional synced case" });
    const localRow = sync.locator("li", { hasText: "Fictional local case" });
    await syncedRow.getByRole("button", { name: "Turn off for this case" }).click();
    await expect(syncedRow.getByText("References already synced stay", { exact: false })).toBeVisible();
    await syncedRow.getByRole("button", { name: "Cancel" }).click();
    await expect(sync.locator(".integration-state")).toHaveText("On");
    await syncedRow.getByRole("button", { name: "Turn off for this case" }).click();
    await syncedRow.getByRole("button", { name: "Turn off", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Metadata sync is off for this case." })).toBeVisible();
    await expect(sync.locator(".integration-state")).toHaveText("Off");
    // The page's session restore rotated the registration session, so check the server with a fresh one.
    const fresh = await context.request.post(`${api}/auth/login`, { headers, data: { email: user.email, password: user.password } });
    auth.Authorization = `Bearer ${(await fresh.json()).access_token}`;
    const caseState = await context.request.get(`${api}/cases/${syncedId}`, { headers: auth });
    expect((await caseState.json()).storage_mode).toBe("device_only");

    await localRow.getByRole("button", { name: "Turn on for this case" }).click();
    await localRow.getByRole("button", { name: "Turn on", exact: true }).click();
    await expect(localRow.getByRole("button", { name: "Turn off for this case" })).toBeVisible();

    const history = page.locator("section", { has: page.getByRole("heading", { name: "Consent history" }) });
    await expect(history.locator("li", { hasText: "Fictional synced case" }).getByText("Withdrawn")).toBeVisible();
    await expect(history.locator("li", { hasText: "Fictional local case" }).getByRole("button", { name: "Withdraw consent" })).toBeVisible();

    const library = page.locator("section", { has: page.getByRole("heading", { name: "Offline public library" }) });
    await expect(library.locator(".integration-state")).toHaveText("Not saved");
    const pack = await (await context.request.get(`${api}/public-library?language=si`)).json();
    await page.evaluate(async (saved) => {
      const cache = await caches.open("medusa-public-library-v2");
      await cache.put("/public-library/si.json", new Response(JSON.stringify({ ...saved, saved_at: "2026-12-01T00:00:00Z" }),
        { headers: { "Content-Type": "application/json" } }));
      // A pack in the retired format is removed rather than shown.
      await (await caches.open("medusa-public-reference-v1")).put("/public-reference/si.json", new Response("{}"));
    }, pack);
    await page.reload();
    await expect(library.locator(".integration-state")).toHaveText("Saved");
    const sinhala = library.locator("li", { hasText: "Sinhala" });
    await expect(sinhala.getByText("Content last updated")).toBeVisible();
    expect(await page.evaluate(() => caches.has("medusa-public-reference-v1"))).toBe(false);
    await sinhala.getByRole("button", { name: "Remove from this device" }).click();
    await sinhala.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(library.locator(".integration-state")).toHaveText("Not saved");
    expect(await page.evaluate(async () => Boolean(await (await caches.open("medusa-public-library-v2")).match("/public-library/si.json")))).toBe(false);

    await page.getByRole("link", { name: "Check messages" }).click();
    await page.getByText("Change saving or language (optional)", { exact: true }).click();
    await expect(page.getByText("External analysis is unavailable.", { exact: false })).toBeVisible();
  } finally {
    const fresh = await context.request.post(`${api}/auth/login`, { headers, data: { email: user.email, password: user.password } });
    expect(fresh.status()).toBe(200);
    const deletion = await context.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${(await fresh.json()).access_token}` }, data: { password: user.password },
    });
    expect(deletion.status()).toBe(204);
  }
});
