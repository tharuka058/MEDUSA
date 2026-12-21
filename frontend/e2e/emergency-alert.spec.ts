import { expect, test } from "@playwright/test";

// Fictional people and numbers only.
// These checks run signed out, so the session check on each page load is answered here instead of using the
// server's per-minute sign-in quota that the tests after this file need.
test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/auth/refresh", (route) => route.fulfill({ status: 401, contentType: "application/json",
    body: JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Sign in again." } }) }));
});

const people = [{ name: "Fictional Sister", phone: "077 000 0001" }, { name: "Fictional Friend", phone: "+94 77 000 0002" }];

test("the SOS button prepares an SMS with the user's location for saved contacts, also offline", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 7.25445, longitude: 80.59732, accuracy: 18 });
  await page.goto("/offline");

  // With no contacts yet, the alert explains that and still offers the police numbers.
  await page.getByRole("button", { name: "SOS: send a danger alert to your contacts" }).click();
  const dialog = page.getByRole("dialog", { name: "Send a danger alert" });
  await expect(dialog.getByText("No danger alert contacts are saved on this device yet.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Call Police 119" })).toHaveAttribute("href", "tel:119");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  const setup = page.locator("#emergency-contacts");
  await setup.getByLabel("Mobile number").fill("12");
  await setup.getByLabel("Name").fill("Too short");
  await setup.getByRole("button", { name: "Add contact" }).click();
  await expect(setup.getByRole("alert")).toContainText("7 to 15 digits");
  for (const person of people) {
    await setup.getByLabel("Name").fill(person.name);
    await setup.getByLabel("Mobile number").fill(person.phone);
    await setup.getByRole("button", { name: "Add contact" }).click();
    await expect(setup.getByText(person.name)).toBeVisible();
  }
  expect(await page.evaluate(() => localStorage.getItem("medusa-emergency-contacts"))).toContain("0770000001");

  // The alert works with the network off: the numbers live on this device and SMS needs no internet.
  await context.setOffline(true);
  await page.getByRole("button", { name: "SOS: send a danger alert to your contacts" }).click();
  await expect(dialog.getByText("Your location is in the message.")).toBeVisible();
  const message = dialog.getByLabel("Message");
  await expect(message).toHaveValue(/I am in danger and need help now/);
  await expect(message).toHaveValue(/https:\/\/maps\.google\.com\/\?q=7\.25445,80\.59732/);
  const sms = dialog.getByRole("link", { name: "Open SMS with the alert" });
  const href = decodeURIComponent(await sms.getAttribute("href") ?? "");
  expect(href).toMatch(/^sms:0770000001,\+94770000002\?body=EMERGENCY/);
  expect(href).toContain("maps.google.com/?q=7.25445,80.59732");

  // Edits the user makes are kept in the SMS.
  await message.fill("Fictional edited alert");
  await expect(sms).toHaveAttribute("href", /body=Fictional%20edited%20alert$/);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Removing a contact takes it out of the alert.
  await setup.getByRole("button", { name: "Remove Fictional Sister" }).click();
  await page.getByRole("button", { name: "SOS: send a danger alert to your contacts" }).click();
  expect(decodeURIComponent(await sms.getAttribute("href") ?? "")).toMatch(/^sms:\+94770000002\?body=/);
  await context.setOffline(false);
});

test("without location permission the alert still goes out, saying the location was not found", async ({ page }) => {
  await page.addInitScript((list) => localStorage.setItem("medusa-emergency-contacts",
    JSON.stringify(list.map((item) => ({ name: item.name, phone: item.phone.replace(/[^\d+]/g, "") })))), people);
  await page.goto("/offline");
  await page.getByRole("button", { name: "SOS: send a danger alert to your contacts" }).click();
  const dialog = page.getByRole("dialog", { name: "Send a danger alert" });
  await expect(dialog.getByText("Location is turned off for this site.", { exact: false })).toBeVisible();
  await expect(dialog.getByLabel("Message")).toHaveValue(/My location could not be found/);
  await expect(dialog.getByRole("button", { name: "Try location again" })).toBeVisible();
});

test("the SOS button stays on screen without covering the page on small phones", async ({ page }) => {
  // One page load: the session check on every load shares a per-minute limit with the rest of the suite.
  await page.goto("/offline");
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const sos = page.getByRole("button", { name: "SOS: send a danger alert to your contacts" });
    await expect(sos).toBeInViewport();
    const box = await sos.boundingBox();
    expect(box && box.width >= 44 && box.height >= 44).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("on a computer the alert offers to copy the message and warns that the location is approximate", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 6.95, longitude: 79.93, accuracy: 50000 });
  await page.addInitScript(() => localStorage.setItem("medusa-emergency-contacts", JSON.stringify([{ name: "Fictional Sister", phone: "0770000001" }])));
  await page.goto("/offline");
  await page.getByRole("button", { name: "SOS: send a danger alert to your contacts" }).click();
  const dialog = page.getByRole("dialog", { name: "Send a danger alert" });
  await expect(dialog.getByText("This device cannot send SMS", { exact: false })).toHaveCount(0);
  await expect(dialog.getByText("Your location is only approximate.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Copy message" })).toBeFocused();
});

test.describe("on a phone", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Fictional Phone) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36",
    viewport: { width: 390, height: 844 }, hasTouch: true });
  test("the SMS button is the main action and no computer warning is shown", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 7.25445, longitude: 80.59732, accuracy: 12 });
    await page.addInitScript(() => localStorage.setItem("medusa-emergency-contacts", JSON.stringify([{ name: "Fictional Sister", phone: "0770000001" }])));
    await page.goto("/offline");
    await page.getByRole("button", { name: "SOS: send a danger alert to your contacts" }).click();
    const dialog = page.getByRole("dialog", { name: "Send a danger alert" });
    await expect(dialog.getByText("Your location is in the message.")).toBeVisible();
    await expect(dialog.getByText("This device cannot send SMS", { exact: false })).toHaveCount(0);
    await expect(dialog.getByText("Your location is only approximate.", { exact: false })).toHaveCount(0);
    await expect(dialog.getByRole("link", { name: "Open SMS with the alert" })).toBeFocused();
  });
});
