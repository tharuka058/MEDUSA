import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

// Runs only against the HTTPS production stack (deploy/compose.production.yml), for example with
// MEDUSA_E2E_PRODUCTION_URL=https://localhost and a test certificate (MEDUSA_TLS=internal).
const production = process.env.MEDUSA_E2E_PRODUCTION_URL;
test.skip(!production, "Set MEDUSA_E2E_PRODUCTION_URL to test the production proxy");
// A test certificate is not trusted by the browser, and Chromium refuses service workers on an
// untrusted origin unless certificate errors are ignored at launch. A real deployment has a
// publicly trusted certificate and needs neither option.
test.use({
  baseURL: production, ignoreHTTPSErrors: true,
  launchOptions: { args: process.env.MEDUSA_E2E_PRODUCTION_TEST_CERT ? ["--ignore-certificate-errors"] : [] },
});
test.setTimeout(120_000);

test("the HTTPS edge sends strict headers, caches correctly and never serves HTML for missing files", async ({ request }) => {
  const shell = await request.get("/app/module/incident-log");
  expect(shell.status()).toBe(200);
  expect(shell.headers()["content-type"]).toContain("text/html");
  const headers = shell.headers();
  expect(headers["strict-transport-security"]).toContain("max-age=31536000");
  expect(headers["content-security-policy"]).toContain("connect-src 'self';");
  expect(headers["content-security-policy"]).not.toMatch(/'unsafe-eval'|localhost|http:/);
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["server"]).toBeUndefined();
  expect((await request.get("/sw.js")).headers()["cache-control"]).toBe("no-cache");
  for (const missing of ["/assets/missing.js", "/ocr/missing.wasm", "/missing.png"]) {
    expect((await request.get(missing)).status(), missing).toBe(404);
  }
  const health = await request.get("/api/v1/health");
  expect(await health.json()).toEqual({ status: "ok", database: "connected" });
  expect(health.headers()["cache-control"]).toBe("no-store");
});

test("the PWA signs in, installs its service worker and opens offline under the production CSP", async ({ page, context }) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text())) violations.push(message.text());
  });
  const user = { email: `prod-e2e-${randomUUID()}@example.org`, password: randomUUID(), display_alias: "Fictional Tester" };
  const origin = new URL(production!).origin;
  const csrf = { Origin: origin, "X-MEDUSA-CSRF": "1" };
  expect((await context.request.post("/api/v1/auth/register", { headers: csrf, data: user })).status()).toBe(201);
  await context.clearCookies();
  try {
    await page.goto("/login");
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill(user.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/app$/);
    const cookies = await context.cookies();
    const refresh = cookies.find((cookie) => cookie.name === "__Secure-medusa_refresh");
    expect(refresh?.secure && refresh.httpOnly).toBe(true);

    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 30_000 }).toBe(true);
    await context.setOffline(true);
    await page.goto("/offline");
    await expect(page.getByRole("heading", { name: "Offline workspace", exact: true })).toBeVisible();
    await context.setOffline(false);
    expect(violations).toEqual([]);
  } finally {
    await context.setOffline(false);
    const login = await context.request.post("/api/v1/auth/login", { headers: csrf, data: { email: user.email, password: user.password } });
    if (login.status() === 200) {
      const { access_token } = await login.json();
      const deleted = await context.request.delete("/api/v1/users/me", {
        headers: { Authorization: `Bearer ${access_token}` }, data: { password: user.password },
      });
      expect(deleted.status()).toBe(204);
    }
  }
});
