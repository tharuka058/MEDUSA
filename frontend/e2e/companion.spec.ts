import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.use({ serviceWorkers: "block" });

test("navigation releases the dashboard after reselecting it or resizing", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await mockPlatform(page);
  await page.goto("/app");
  const menu = page.getByRole("button", { name: "Open navigation" });
  await menu.click();
  await page.locator("#workspace-navigation").getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(menu).toBeVisible();
  await menu.click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole("button", { name: "Sign out" })).toBeEnabled();
  await expect(page.locator("main")).not.toHaveAttribute("inert");
});

test("keeps the companion launcher clear of the top bar at tablet width", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 782 });
  await mockPlatform(page);
  await page.goto("/app");
  const launcher = page.getByRole("button", { name: "Ask MEDUSA", exact: true });
  await expect(launcher).toHaveCSS("position", "fixed");
  const launcherBox = await launcher.boundingBox();
  const topbarBox = await page.locator(".topbar").boundingBox();
  expect(launcherBox).not.toBeNull();
  expect(topbarBox).not.toBeNull();
  expect(launcherBox!.y).toBeGreaterThan(topbarBox!.y + topbarBox!.height);
});

async function mockPlatform(page: import("@playwright/test").Page, ai = false) {
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.split("/api/v1")[1];
    const body = route.request().method() === "POST" ? route.request().postDataJSON() : {};
    calls.push({ path, body });
    let data: unknown = {};
    if (path === "/auth/refresh") data = { user: { id: "fictional-user", display_alias: "Fictional Tester", avatar_initials: "FT" }, access_token: "fictional", expires_in: 900 };
    else if (path === "/users/me/preferences") data = { discreet_mode: false, quick_exit_url: "https://www.google.com/" };
    else if (path === "/companion/status") data = { ai_available: ai, provider: ai ? "OpenAI" : null, model: ai ? "fictional-model" : null };
    else if (path === "/companion/preview") data = { payload: { message: body.message, history: body.history, page: body.page, language: body.language }, preview_token: "fictional-preview", provider: "OpenAI", model: "fictional-model" };
    else if (path === "/companion/chat") data = { answer: "Select a case, upload a face crop and approve processing.", source: body.mode === "ai" ? "openai" : "platform_guide", fallback: false,
      guides: [{ id: "image", title: "Check an image", path: "/app/module/deepfake-scan", steps: ["The scan cannot prove authenticity."] }] };
    else if (path === "/dashboard") data = { cases: 0, incidents: 0, reviewed_findings: 0, evidence_metadata: 0, pending_relationships: 0, observed_concerns: 0, recovery_actions: 0, privacy_actions: 0, privacy_total: 11, academy_completed: 0, academy_total: 11 };
    else if (path === "/advanced-detection/image-model") data = { files_available: false, model_version: "fictional", processor: "CPU" };
    else if (path === "/cases") data = { items: [], pagination: { next_cursor: null } };
    await route.fulfill({ json: data });
  });
  return calls;
}

test("guide helps a new user and clears on close and Quick Exit", async ({ page }) => {
  const calls = await mockPlatform(page);
  await page.goto("/app");
  await page.getByRole("button", { name: "Ask MEDUSA", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Ask MEDUSA" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("option", { name: /AI chat/ })).toBeDisabled();
  await dialog.getByRole("button", { name: "How do I check an image?", exact: true }).click();
  await dialog.getByRole("button", { name: "Ask guide", exact: true }).click();
  await expect(dialog.getByText("The scan cannot prove authenticity.")).toBeVisible();
  expect(calls.filter((item) => item.path === "/companion/chat")[0].body.mode).toBe("guide");
  await dialog.getByRole("link", { name: "Open: Check an image" }).click();
  await expect(page).toHaveURL(/deepfake-scan$/);
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Ask MEDUSA", exact: true }).click();
  await expect(dialog.getByText("The scan cannot prove authenticity.")).toBeHidden();
  await dialog.getByLabel("Your question").fill("fictional private draft");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Ask MEDUSA", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Ask MEDUSA", exact: true }).click();
  await expect(dialog.getByLabel("Your question")).toHaveValue("");
  await page.evaluate(() => window.dispatchEvent(new Event("medusa-lock-vault")));
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain("fictional private draft");
});

test("AI requires preview and approval on each question", async ({ page }) => {
  const calls = await mockPlatform(page, true);
  await page.goto("/app");
  await page.getByRole("button", { name: "Ask MEDUSA", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Ask MEDUSA" });
  await expect(dialog.getByRole("option", { name: /AI chat/ })).toBeEnabled();
  await dialog.getByLabel("Answer mode").selectOption("ai");
  await dialog.getByLabel("Your question").fill("How do I scan an image?");
  await dialog.getByRole("button", { name: "Preview AI request" }).click();
  await expect(dialog.getByRole("region", { name: "External AI preview" })).toBeVisible();
  expect(calls.filter((item) => item.path === "/companion/chat")).toHaveLength(0);
  await dialog.getByRole("button", { name: "Approve and send to OpenAI" }).click();
  await expect(dialog.getByText("MEDUSA · AI answer", { exact: true })).toBeVisible();
  const sent = calls.filter((item) => item.path === "/companion/chat");
  expect(sent).toHaveLength(1);
  expect(sent[0].body.approved).toBe(true);
  await dialog.getByLabel("Your question").fill("What next?");
  await dialog.getByRole("button", { name: "Preview AI request" }).click();
  await expect(dialog.getByRole("region", { name: "External AI preview" })).toBeVisible();
  expect(calls.filter((item) => item.path === "/companion/chat")).toHaveLength(1);
  await dialog.getByRole("button", { name: "Cancel preview" }).click();
  await expect(dialog.getByLabel("Your question")).toBeEnabled();
});

test("companion fits a small mobile screen and keeps Quick Exit available", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await mockPlatform(page);
  await page.goto("/app");
  await page.getByRole("button", { name: "Ask MEDUSA", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Ask MEDUSA" });
  await expect(dialog.getByRole("button", { name: "Quick Exit", exact: true })).toBeVisible();
  await expect(dialog.getByLabel("Your question")).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(360);
  expect(box!.height).toBeLessThanOrEqual(740);
  const audit = await new AxeBuilder({ page }).include("#medusa-companion").analyze();
  expect(audit.violations).toEqual([]);
});
