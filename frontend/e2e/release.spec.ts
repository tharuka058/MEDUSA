import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("serves the local PWA with browser protections and same-origin API readiness", async ({ request }) => {
  const shell = await request.get("/offline");
  expect(shell.status()).toBe(200);
  expect(shell.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(shell.headers()["content-security-policy"]).toContain("script-src 'self'");
  // WebAssembly compilation (SafeShare OCR) is allowed; JavaScript eval is not.
  expect(shell.headers()["content-security-policy"]).not.toMatch(/'unsafe-eval'/);
  expect(shell.headers()["referrer-policy"]).toBe("no-referrer");
  const health = await request.get("/api/v1/health");
  expect(await health.json()).toEqual({ status: "ok", database: "connected" });
  expect(health.headers()["cache-control"]).toBe("no-store");
});

test("offline and sign-in screens meet automated WCAG checks in both themes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [route, title] of [["/offline", "Offline workspace"], ["/login", "Sign in"]]) {
    await page.goto(route);
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    for (const theme of ["light", "dark"]) {
      // Wait for colour transitions to settle so contrast is measured on final colours, not mid-transition.
      await page.evaluate(async (value) => {
        document.documentElement.dataset.theme = value;
        await new Promise(requestAnimationFrame);
        await Promise.all(document.getAnimations()
          .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
          .map((animation) => animation.finished.catch(() => undefined)));
      }, theme);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(results.violations.map((finding) => ({ rule: finding.id, nodes: finding.nodes.map((node) => node.target) })),
        `${route} in ${theme} mode`).toEqual([]);
    }
  }
});
