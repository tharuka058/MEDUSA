import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { registerFixture } from "./registerFixture";
import { buildReminder, cleanTitle } from "../src/features/reporting/reminders";

const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const headers = { Origin: origin, "X-MEDUSA-CSRF": "1" };

test.setTimeout(180_000);

test("builds a neutral calendar reminder", () => {
  const start = new Date("2026-05-04T09:30:00Z");
  const ics = buildReminder({ title: "Call a friend", start, repeat: "weekly", now: new Date("2026-05-01T00:00:00Z"), uid: "fixed" });
  expect(ics.endsWith("\r\n")).toBe(true);
  expect(ics.split("\r\n").every((line) => !line.includes("\n"))).toBe(true);
  expect(ics).toContain("\r\nDTSTART:20260504T093000Z\r\n");
  expect(ics).toContain("\r\nRRULE:FREQ=WEEKLY\r\n");
  expect(ics).toContain("\r\nSUMMARY:Call a friend\r\n");
  expect(ics).toContain("\r\nCLASS:PRIVATE\r\n");
  expect(ics).toContain("\r\nUID:fixed@reminder.invalid\r\n");
  expect(ics).not.toMatch(/medusa|trusted|contact|case|LOCATION|URL:/i);

  const once = buildReminder({ title: "Check-in", start, repeat: "none" });
  expect(once).not.toContain("RRULE");
  expect(buildReminder({ title: "Fictional, plan; a\\b\nnext", start, repeat: "daily" }))
    .toContain("SUMMARY:Fictional\\, plan\\; a\\\\b next\r\n");
  expect(buildReminder({ title: "   ", start, repeat: "none" })).toContain("SUMMARY:Reminder\r\n");
  expect(cleanTitle("x".repeat(80))).toHaveLength(60);
  expect(() => buildReminder({ title: "Check-in", start: new Date("invalid"), repeat: "none" })).toThrow();
});

type Person = { email: string; password: string; display_alias: string; context: BrowserContext; page: Page; contact: string };

async function person(browser: import("@playwright/test").Browser, alias: string, contactAlias: string): Promise<Person> {
  const context = await browser.newContext({ baseURL: origin, acceptDownloads: true });
  const user = { email: `medusa-e2e-${randomUUID()}@example.org`, password: randomUUID(), display_alias: alias };
  const registered = await registerFixture(context.request, `${api}/auth/register`, { headers, data: user });
  expect(registered.status()).toBe(201);
  const token = (await registered.json()).access_token as string;
  const created = await context.request.post(`${api}/trusted-contacts`, {
    headers: { Authorization: `Bearer ${token}` }, data: { alias: contactAlias, contact_channel_ciphertext: "" },
  });
  expect(created.status()).toBe(201);
  const page = await context.newPage();
  await page.goto("/app/module/trusted-circle");
  await expect(page.getByRole("heading", { name: "Trusted Circle", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: contactAlias }).click();
  await expect(page.getByRole("heading", { name: "Verify with each other" })).toBeVisible();
  return { ...user, context, page, contact: (await created.json()).id };
}

async function freshToken(request: APIRequestContext, who: Person) {
  const login = await request.post(`${api}/auth/login`, { headers, data: { email: who.email, password: who.password } });
  expect(login.status()).toBe(200);
  return (await login.json()).access_token as string;
}

async function remove(who: Person) {
  const token = await freshToken(who.context.request, who);
  const deletion = await who.context.request.delete(`${api}/users/me`, {
    headers: { Authorization: `Bearer ${token}` }, data: { password: who.password },
  });
  expect(deletion.status()).toBe(204);
  await who.context.close();
}

async function pair(ana: Person, ben: Person) {
  await ana.page.getByRole("button", { name: "Start a check" }).click();
  const invite = ana.page.getByLabel("Invite code", { exact: true });
  await expect(invite).toHaveText(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  await expect(ana.page.getByText("Waiting for the other person to enter the code…")).toBeVisible();
  // People read codes aloud, so lower case and missing dashes are accepted.
  await ben.page.getByLabel("Invite code from this person").fill((await invite.textContent())!.toLowerCase().replace("-", " "));
  await ben.page.getByRole("button", { name: "Join their check" }).click();
  const benCode = ben.page.getByLabel("Comparison code", { exact: true });
  const anaCode = ana.page.getByLabel("Comparison code", { exact: true });
  await expect(benCode).toHaveText(/^\d{3} \d{3}$/);
  await expect(anaCode).toHaveText((await benCode.textContent())!, { timeout: 15_000 });
}

test("two people verify each other by comparing codes, and a mismatch clears it", async ({ browser }) => {
  const people: Person[] = [];
  try {
    const ana = await person(browser, "Fictional Ana", "Fictional Ben");
    people.push(ana);
    const ben = await person(browser, "Fictional Ben", "Fictional Ana");
    people.push(ben);
    for (const who of people) await expect(who.page.locator(".verify-panel .verify-badge")).toHaveText("Not verified");

    await pair(ana, ben);
    const axe = await new AxeBuilder({ page: ana.page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);

    await ana.page.getByRole("button", { name: "Codes match" }).click();
    await expect(ana.page.getByText("You confirmed. Waiting for the other person to confirm on their device…")).toBeVisible();
    await expect(ana.page.locator(".verify-panel .verify-badge")).toHaveText("Not verified");
    await ben.page.getByRole("button", { name: "Codes match" }).click();
    for (const who of people) {
      await expect(who.page.getByText("You are now verified with each other.")).toBeVisible({ timeout: 15_000 });
      await expect(who.page.locator(".verify-panel .verify-badge")).toHaveText("Verified with each other");
      await expect(who.page.locator(".phase-list .verify-badge")).toHaveText("Verified with each other");
    }

    // A wrong invite code is refused without revealing anything.
    await ben.page.getByLabel("Invite code from this person").fill("AAAAA-AAAAA");
    await ben.page.getByRole("button", { name: "Join their check" }).click();
    await expect(ben.page.getByRole("alert")).toHaveText("This code is not valid or has expired. Ask for a new one.");

    // A new check where the codes do not match leaves both people unverified.
    await pair(ana, ben);
    await ben.page.getByRole("button", { name: "Codes do not match" }).click();
    await expect(ben.page.getByText("The codes did not match, so neither of you is verified.", { exact: false })).toBeVisible();
    await expect(ana.page.getByText("The check ended. If it expired or the codes did not match, start a new check together."))
      .toBeVisible({ timeout: 15_000 });
    for (const who of people) await expect(who.page.locator(".verify-panel .verify-badge")).toHaveText("Not verified");

    // A started check can be cancelled.
    await ana.page.getByRole("button", { name: "Start a check" }).click();
    await ana.page.getByRole("button", { name: "Cancel check" }).click();
    await expect(ana.page.getByRole("status").filter({ hasText: "Check cancelled." })).toBeVisible();
    await expect(ana.page.getByRole("button", { name: "Start a check" })).toBeVisible();
  } finally {
    for (const who of people) await remove(who);
  }
});

test("downloads a neutral reminder and uses a plain title in discreet mode", async ({ browser }) => {
  const ana = await person(browser, "Fictional Ana", "Fictional Ben");
  try {
    const { page } = ana;
    await page.getByLabel("Reminder title").selectOption("Call a friend");
    await page.getByLabel("Repeat").selectOption("weekly");
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download calendar file" }).click()]);
    expect(file.suggestedFilename()).toBe("reminder.ics");
    const ics = await readFile((await file.path())!, "utf8");
    expect(ics).toContain("SUMMARY:Call a friend\r\n");
    expect(ics).toContain("RRULE:FREQ=WEEKLY\r\n");
    expect(ics).not.toMatch(/medusa|fictional ben|trusted/i);
    await expect(page.getByRole("status").filter({ hasText: "Calendar file created." })).toBeVisible();

    const token = await freshToken(ana.context.request, ana);
    const discreet = await ana.context.request.patch(`${api}/users/me/preferences`, {
      headers: { Authorization: `Bearer ${token}` }, data: { discreet_mode: true },
    });
    expect(discreet.status()).toBe(200);
    await page.reload();
    await expect(page.getByText("Discreet mode is on, so the reminder is simply called “Reminder”.")).toBeVisible();
    await expect(page.getByLabel("Reminder title")).toHaveCount(0);
    const [plain] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download calendar file" }).click()]);
    expect(await readFile((await plain.path())!, "utf8")).toContain("SUMMARY:Reminder\r\n");

    await page.getByRole("combobox", { name: "Language" }).first().selectOption("ta");
    await expect(page.getByRole("heading", { name: "நலம் விசாரிப்பு நினைவூட்டல்கள் (விருப்பத்தேர்வு)" })).toBeVisible();
  } finally {
    await remove(ana);
  }
});
