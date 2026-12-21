import { expect, test, type Page } from "@playwright/test";

// Fictional account, contacts and case only. The server is mocked, so no real data is read or changed.
test.use({ viewport: { width: 360, height: 740 }, serviceWorkers: "block" });

async function mockServer(page: Page, preferences: Record<string, unknown>) {
  const saved = { discreet_mode: false, quick_exit_url: "https://www.wikipedia.org/", sensitive_notifications_enabled: false, ...preferences };
  const page1 = (items: unknown[]) => ({ items, pagination: { next_cursor: null } });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/refresh")) return route.fulfill({ json: { user: { id: "fixture", display_alias: "Fictional Nili", avatar_initials: "N" }, access_token: "mock", expires_in: 3600 } });
    if (path.endsWith("/preferences")) {
      if (request.method() === "PATCH") Object.assign(saved, request.postDataJSON());
      return route.fulfill({ json: saved });
    }
    if (path.endsWith("/integrations")) return route.fulfill({ json: { external_ai: { available: true, enabled: false }, metadata_sync: { cases: [] } } });
    if (path.endsWith("/trusted-contacts")) return route.fulfill({ json: page1([{ id: "c1", alias: "Fictional Ana", contact_channel_ciphertext: "",
      share_scope: { case_summary: true }, verification_status: "pending" }]) });
    if (path.endsWith("/verification")) return route.fulfill({ json: { state: "none", verification_status: "pending" } });
    if (path.endsWith("/cases")) return route.fulfill({ json: page1([{ id: "k1", title: "Fictional private case name" }]) });
    return route.fulfill({ json: page1([]) });
  });
}

test("the privacy page shows the real protection state in plain words", async ({ page }) => {
  await mockServer(page, {});
  await page.goto("/app/privacy");
  const status = page.locator(".pc-status");
  await expect(status.locator("div").filter({ hasText: "Discreet mode" }).locator("dd")).toHaveText("Off");
  await expect(status.locator("div").filter({ hasText: "Quick Exit goes to" }).locator("dd")).toHaveText("Wikipedia");
  await expect(status.locator("div").filter({ hasText: "Vault auto-lock" }).locator("dd")).toHaveText("5 minutes");
  await expect(status.locator("div").filter({ hasText: "Second opinion" }).locator("dd")).toHaveText("Off");
  await page.getByLabel("Vault auto-lock in this browser").selectOption("1");
  await expect(status.locator("div").filter({ hasText: "Vault auto-lock" }).locator("dd")).toHaveText("1 minute");
  await page.getByRole("switch", { name: "Discreet mode" }).click();
  await expect(status.locator("div").filter({ hasText: "Discreet mode" }).locator("dd")).toHaveText("On");
  await expect(page.getByText("Browser history, downloads and other traces on this device may remain.")).toBeVisible();
  await expect(page.getByText("Sensitive notifications")).toBeHidden();
  await page.getByText("More options").click();
  await expect(page.getByRole("switch", { name: "Sensitive notifications" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test("Quick Wipe clears what is on screen, keeps saved data and leaves without asking", async ({ page }) => {
  await mockServer(page, {});
  await page.addInitScript(() => {
    if (!localStorage.getItem("medusa-emergency-contacts")) {
      localStorage.setItem("medusa-emergency-contacts", JSON.stringify([{ name: "Fictional Sister", phone: "0770000001" }]));
      localStorage.setItem("medusa-exit-calculator", "1");
    }
  });
  await page.goto("/app/privacy");
  await expect(page.getByRole("heading", { name: "Quick Wipe" })).toBeVisible();
  const databasesBefore = await page.evaluate(async () => (await indexedDB.databases()).map((item) => item.name).sort());
  // Something temporary on screen: unsaved typing, an open window and a photo preview held in memory.
  await page.evaluate(() => {
    const field = document.createElement("textarea");
    field.id = "probe-text"; field.value = "Fictional unsaved words";
    document.querySelector("main")!.append(field);
    const dialog = document.createElement("dialog");
    dialog.id = "probe-dialog"; document.body.append(dialog); dialog.show();
    const preview = URL.createObjectURL(new Blob(["fictional photo"], { type: "text/plain" }));
    window.addEventListener("pagehide", () => {
      const request = new XMLHttpRequest();
      let readable = true;
      try { request.open("GET", preview, false); request.send(); } catch { readable = false; }
      localStorage.setItem("probe", JSON.stringify({
        text: (document.getElementById("probe-text") as HTMLTextAreaElement | null)?.value ?? "",
        dialogOpen: (document.getElementById("probe-dialog") as HTMLDialogElement).open, readable,
      }));
    });
  });
  await page.getByRole("button", { name: "Quick Wipe and leave" }).click();
  await expect(page).toHaveTitle("Calculator");
  const probe = JSON.parse(await page.evaluate(() => localStorage.getItem("probe") ?? "{}"));
  expect(probe).toEqual({ text: "", dialogOpen: false, readable: false });
  // Saved things stay: emergency contacts, the calculator choice and every local database.
  expect(await page.evaluate(() => localStorage.getItem("medusa-emergency-contacts"))).toContain("0770000001");
  expect(await page.evaluate(() => localStorage.getItem("medusa-exit-calculator"))).toBe("1");
  expect(await page.evaluate(async () => (await indexedDB.databases()).map((item) => item.name).sort())).toEqual(databasesBefore);
  // Back does not bring the privacy page back.
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Your protection right now" })).toHaveCount(0);
});

test("in discreet mode the screen is covered after switching away, and the vault locks", async ({ page }) => {
  await mockServer(page, { discreet_mode: true });
  await page.goto("/app/privacy");
  await expect(page).toHaveTitle("Workspace");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });
  const cover = page.getByRole("dialog", { name: "Workspace" });
  await expect(cover).toBeVisible();
  await expect(cover.getByText("Your vault is locked.", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Privacy settings" })).toBeHidden();
  await cover.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Privacy settings" })).toBeVisible();
});

test("Trusted Circle explains sharing, hides case names in discreet mode and warns about location", async ({ page }) => {
  await mockServer(page, { discreet_mode: true });
  await page.goto("/app/module/trusted-circle");
  await page.getByRole("button", { name: "Fictional Ana" }).click();
  await expect(page.locator(".phase-list .verify-badge")).toHaveText("Not verified");
  await expect(page.getByText("Verified means you both checked the same code", { exact: false })).toBeVisible();
  await expect(page.getByText("Case names, incidents, evidence, contact details or your location.")).toBeVisible();
  const caseChoice = page.getByLabel("Optional case for limited summary");
  await expect(caseChoice.locator("option", { hasText: "Case 1" })).toHaveCount(1);
  await expect(caseChoice.locator("option", { hasText: "Fictional private case name" })).toHaveCount(0);
  await page.getByRole("button", { name: "Prepare message" }).click();
  await expect(page.getByLabel("Message preview")).not.toHaveValue(/Fictional private case name/);
  await page.getByLabel("Message preview").fill("Fictional message https://maps.google.com/?q=7.25,80.59");
  await expect(page.getByText("This message contains a link or coordinates.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Remove contact" }).click();
  await expect(page.getByRole("dialog")).toContainText("Your SOS danger alert contacts are not changed.");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
