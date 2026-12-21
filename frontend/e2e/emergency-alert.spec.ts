import { expect, test, type Page } from "@playwright/test";

// Fictional people, numbers and coordinates only. No message is ever sent and no call is made.
const people = [{ name: "Fictional Sister", phone: "0770000001" }, { name: "Fictional Friend", phone: "+94770000002" }];
const SOS = "SOS: send a danger alert to your contacts";

// These checks run signed out, so the session check on each page load is answered here instead of using the
// server's per-minute sign-in quota that the tests after this file need.
test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/auth/refresh", (route) => route.fulfill({ status: 401, contentType: "application/json",
    body: JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Sign in again." } }) }));
});

/** Saved contacts, a controllable fake GPS and a vibration recorder, installed before the page loads. */
async function setUp(page: Page, options: { contacts?: typeof people; fakeGps?: boolean; language?: string } = {}) {
  await page.addInitScript(({ contacts, fakeGps, language }) => {
    if (contacts.length) localStorage.setItem("medusa-emergency-contacts", JSON.stringify(contacts));
    if (language) localStorage.setItem("medusa-language", language);
    const w = window as unknown as Record<string, unknown>;
    const vibrations: unknown[] = [];
    w.vibrations = vibrations;
    Navigator.prototype.vibrate = ((pattern: unknown) => { vibrations.push(pattern); return true; }) as Navigator["vibrate"];
    if (!fakeGps) return;
    const waiting: { ok: PositionCallback; fail?: PositionErrorCallback | null }[] = [];
    w.gpsCalls = 0;
    Geolocation.prototype.getCurrentPosition = (ok, fail) => { w.gpsCalls = (w.gpsCalls as number) + 1; waiting.push({ ok, fail }); };
    w.gpsAnswer = (latitude: number, longitude: number, accuracy: number) => waiting.splice(0).forEach((item) =>
      item.ok({ coords: { latitude, longitude, accuracy }, timestamp: Date.now() } as GeolocationPosition));
    w.gpsFail = (code: number) => waiting.splice(0).forEach((item) =>
      item.fail?.({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "" } as GeolocationPositionError));
  }, { contacts: options.contacts ?? [], fakeGps: options.fakeGps ?? false, language: options.language ?? "" });
  await page.goto("/offline");
}

async function openPrepared(page: Page) {
  await page.getByRole("button", { name: SOS }).click();
  const dialog = page.getByRole("dialog", { name: "Send a danger alert" });
  await dialog.getByRole("button", { name: "Prepare now" }).click();
  return dialog;
}

const smsHref = async (page: Page) => decodeURIComponent(await page.getByRole("link", { name: "Open SMS with the alert" }).getAttribute("href") ?? "");
const gps = (page: Page, call: string, ...args: number[]) => page.evaluate(([name, values]) =>
  ((window as unknown as Record<string, (...items: number[]) => void>)[name as string])(...(values as number[])), [call, args] as const);

test("a 5-second countdown with vibration can be cancelled, and cancelling discards a late location", async ({ page }) => {
  await page.clock.install();
  await setUp(page, { contacts: people, fakeGps: true });
  await page.getByRole("button", { name: SOS }).click();
  const dialog = page.getByRole("dialog", { name: "Send a danger alert" });
  await expect(dialog.getByRole("timer")).toHaveAccessibleName("5 seconds");
  await expect(dialog.getByText("MEDUSA is a digital safety aid. It cannot replace police or emergency services.")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Call Police 119" })).toHaveAttribute("href", "tel:119");
  await expect(dialog.getByRole("link", { name: "Call Women and Children Bureau 109" })).toHaveAttribute("href", "tel:109");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.clock.runFor(2000);
  await expect(dialog.getByRole("timer")).toHaveAccessibleName("3 seconds");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  const vibrations = await page.evaluate(() => (window as unknown as { vibrations: unknown[] }).vibrations);
  expect(vibrations.filter((item) => item === 150).length).toBeGreaterThanOrEqual(3);
  expect(vibrations.at(-1)).toBe(0);
  // A location that arrives after Cancel is thrown away, and the next alert starts fresh.
  await gps(page, "gpsAnswer", 7.25445, 80.59732, 12);
  await page.clock.runFor(10_000);
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: SOS }).click();
  await expect(dialog.getByRole("timer")).toHaveAccessibleName("5 seconds");
  await page.clock.runFor(5000);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeHidden();
  await expect(dialog.getByRole("group", { name: "Who gets the alert" })).toBeVisible();
  await expect(dialog.locator("[data-location]")).toHaveAttribute("data-location", "finding");
  expect(await smsHref(page)).not.toContain("maps.google.com");
});

test("an edited message is kept, and the location is only claimed and added once GPS has answered", async ({ page }) => {
  await setUp(page, { contacts: people, fakeGps: true });
  const dialog = await openPrepared(page);
  await expect(dialog.locator("[data-location]")).toContainText("Finding your location");
  await dialog.getByLabel("Your message (you can change it)").fill("Fictional edited alert");
  expect(await smsHref(page)).toMatch(/\?body=Fictional edited alert$/);
  await expect(dialog.getByText("Your location will be added to the message.")).toHaveCount(0);

  await gps(page, "gpsAnswer", 7.25445, 80.59732, 12);
  await expect(dialog.getByText("Your location will be added to the message.")).toBeVisible();
  await expect(dialog.getByLabel("Your message (you can change it)")).toHaveValue("Fictional edited alert");
  expect(await smsHref(page)).toMatch(/\?body=Fictional edited alert\nMy location: https:\/\/maps\.google\.com\/\?q=7\.25445,80\.59732\n/);

  // The user can take the location out before sharing.
  await dialog.getByLabel("Include my location").uncheck();
  await expect(dialog.getByText("Your location is not included.")).toBeVisible();
  expect(await smsHref(page)).toMatch(/\?body=Fictional edited alert$/);
  // Turning it back on asks once more; it never tracks continuously.
  await dialog.getByLabel("Include my location").check();
  expect(await page.evaluate(() => (window as unknown as { gpsCalls: number }).gpsCalls)).toBe(2);
});

test("timeout and unavailable locations are explained and the alert can still be prepared", async ({ page }) => {
  await setUp(page, { contacts: people, fakeGps: true });
  const dialog = await openPrepared(page);
  await gps(page, "gpsFail", 3);
  await expect(dialog.getByText("Finding your location took too long.", { exact: false })).toBeVisible();
  expect(await smsHref(page)).toMatch(/\?body=EMERGENCY: I am in danger and need help now\. Please call me or come to me\.$/);
  await dialog.getByRole("button", { name: "Try location again" }).click();
  await gps(page, "gpsFail", 2);
  await expect(dialog.getByText("Your location is not available right now.", { exact: false })).toBeVisible();
});

test("when location permission is denied the alert goes without it", async ({ page }) => {
  await setUp(page, { contacts: people });
  const dialog = await openPrepared(page);
  await expect(dialog.getByText("Location permission is off.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Try location again" })).toBeVisible();
  expect(await smsHref(page)).not.toContain("maps.google.com");
});

test("with no contacts the location is never requested and the user is guided to add someone", async ({ page }) => {
  await setUp(page, { fakeGps: true });
  const dialog = await openPrepared(page);
  await expect(dialog.getByText("No danger alert contacts are saved on this device yet.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Call Police 119" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { gpsCalls: number }).gpsCalls)).toBe(0);
  await dialog.getByLabel("Name").fill("Fictional Sister");
  await dialog.getByLabel("Mobile number").fill("0770000001");
  await dialog.getByRole("button", { name: "Add contact" }).click();
  await expect(dialog.getByRole("group", { name: "Who gets the alert" })).toBeVisible();
  expect(await smsHref(page)).toMatch(/^sms:0770000001\?body=/);
  expect(await page.evaluate(() => (window as unknown as { gpsCalls: number }).gpsCalls)).toBe(1);
});

test("recipients are masked, can be chosen one by one, and an empty list cannot open SMS", async ({ page }) => {
  await setUp(page, { contacts: people, fakeGps: true });
  const dialog = await openPrepared(page);
  const group = dialog.getByRole("group", { name: "Who gets the alert" });
  await expect(group.getByText("077 ••• •001")).toBeVisible();
  await expect(group.getByText("0770000001")).toHaveCount(0);
  await group.getByRole("button", { name: "Show numbers" }).click();
  await expect(group.getByText("0770000001")).toBeVisible();
  expect(await smsHref(page)).toMatch(/^sms:0770000001,\+94770000002\?body=/);

  await group.getByLabel("Fictional Sister").uncheck();
  expect(await smsHref(page)).toMatch(/^sms:\+94770000002\?body=/);
  await group.getByLabel("Fictional Friend").uncheck();
  await expect(dialog.getByText("Choose at least one person to send the alert to.")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Open SMS with the alert" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Open SMS with the alert" })).toBeDisabled();
  await group.getByRole("button", { name: "Select all" }).click();
  expect(await smsHref(page)).toMatch(/^sms:0770000001,\+94770000002\?body=/);
});

test("the alert is prepared with the network off", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 7.25445, longitude: 80.59732, accuracy: 18 });
  await setUp(page, { contacts: people });
  await expect(page.getByRole("button", { name: SOS })).toBeVisible();
  await context.setOffline(true);
  const dialog = await openPrepared(page);
  await expect(dialog.getByText("Your location will be added to the message.")).toBeVisible();
  const href = await smsHref(page);
  expect(href).toMatch(/^sms:0770000001,\+94770000002\?body=EMERGENCY/);
  expect(href).toContain("maps.google.com/?q=7.25445,80.59732");
  await context.setOffline(false);
});

test("Quick Exit inside the alert closes it and leaves the site", async ({ page }) => {
  await page.route("https://www.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Fictional neutral page</title>" }));
  await setUp(page, { contacts: people, fakeGps: true });
  const dialog = await openPrepared(page);
  await dialog.getByLabel("Your message (you can change it)").fill("Fictional private words");
  await dialog.getByRole("button", { name: "Quick Exit" }).click();
  await expect(page).toHaveURL(/google\.com|offline-exit|calculator/);
  await expect(page.getByText("Fictional private words")).toHaveCount(0);
});

test("on a computer the copy button leads and a rough location is flagged", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 6.95, longitude: 79.93, accuracy: 50000 });
  await setUp(page, { contacts: people });
  const dialog = await openPrepared(page);
  await expect(dialog.getByText("only approximate", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Copy message" })).toBeFocused();
});

test("the disclaimer and alert are shown in Sinhala", async ({ page }) => {
  await setUp(page, { contacts: people, fakeGps: true, language: "si" });
  await page.locator(".sos-button").click();
  await expect(page.getByText("MEDUSA යනු ඩිජිටල් ආරක්ෂණ සහායකයකි. එයට පොලිසිය හෝ හදිසි සේවා වෙනුවට ක්‍රියා කළ නොහැක.")).toBeVisible();
  await expect(page.getByRole("button", { name: "අවලංගු කරන්න" })).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Fictional Phone) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36",
    viewport: { width: 320, height: 700 }, hasTouch: true });
  test("controls are large, nothing overflows, and the SMS button leads", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 7.25445, longitude: 80.59732, accuracy: 12 });
    await setUp(page, { contacts: people });
    const sos = page.getByRole("button", { name: SOS });
    await expect(sos).toBeInViewport();
    await sos.click();
    const dialog = page.getByRole("dialog", { name: "Send a danger alert" });
    for (const name of ["Cancel", "Prepare now"]) {
      const box = await dialog.getByRole("button", { name }).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(48);
    }
    await dialog.getByRole("button", { name: "Prepare now" }).click();
    await expect(dialog.getByText("Your location will be added to the message.")).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Open SMS with the alert" })).toBeFocused();
    expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
