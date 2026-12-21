import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { registerFixture } from "./registerFixture";
import { inspectText } from "../src/features/prevention/inspection";

const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const cookie = { Origin: origin, "X-MEDUSA-CSRF": "1" };

function addFictionalMetadata(png: Buffer) {
  const chunk = Buffer.from("tEXtComment\0Fictional private note");
  let crc = 0xffffffff;
  for (const byte of chunk) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  const bytes = Buffer.alloc(chunk.length + 8);
  bytes.writeUInt32BE(chunk.length - 4);
  chunk.copy(bytes, 4);
  bytes.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunk.length + 4);
  return Buffer.concat([png.subarray(0, 33), bytes, png.subarray(33)]);
}

test("local patterns find candidate identifiers without counting the email as a handle", () => {
  const text = "Example 42 Fictional Road\nEmail: fictional@example.org\nCall +94 77 000 0012\nNIC: 000000000V\n@fictional_profile\nLocation: Fictional Park";
  const findings = inspectText(text);
  expect(findings.map((row) => row.kind).sort()).toEqual(["address", "email", "handle", "identification", "location", "phone"]);
  expect(inspectText("The ordinary garden has 23 fictional plants.")).toEqual([]);
});

test("keeps content local, saves audit and lessons, and prepares a manual takedown draft", async ({ page }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  const password = randomUUID();
  const auth = await registerFixture(page.request, `${api}/auth/register`, {
    headers: cookie, data: { email: `prevention-${randomUUID()}@example.org`, password, display_alias: "Fictional Learner" },
  });
  expect(auth.status()).toBe(201);
  const headers = { Authorization: `Bearer ${(await auth.json()).access_token}` };
  try {
    const created = await page.request.post(`${api}/cases`, { headers, data: { title: "Fictional prevention case" } });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    const incident = await page.request.post(`${api}/cases/${id}/incidents`, {
      headers, data: { title: "Fictional post observation", incident_type: "other" },
    });
    expect(incident.status()).toBe(201);
    await page.goto("/app/module/identity-shield");
    const body: string[] = [];
    page.on("request", (request) => { if (request.postData()) body.push(request.postData()!); });
    await page.getByRole("button", { name: "Check text", exact: true }).click();
    await page.getByLabel("Paste what you plan to share").fill("fictional@example.org and @fictional_profile");
    await page.getByRole("button", { name: "Check text", exact: true }).click();
    await expect(page.locator("mark")).toHaveCount(2);
    await page.getByRole("listitem").filter({ hasText: "Account username or link" }).getByRole("checkbox").uncheck();
    await expect(page.locator("mark")).toHaveCount(1);
    await page.getByRole("button", { name: "Make a text copy" }).click();
    await expect(page.getByLabel("Your text copy")).toHaveValue("[hidden] and @fictional_profile");
    const [textDownload] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download text copy" }).click()]);
    expect(await readFile(await textDownload.path(), "utf8")).toBe("[hidden] and @fictional_profile");
    await page.getByRole("button", { name: "Check a photo too" }).click();
    await expect(page.getByLabel("Your text copy")).toHaveCount(0);
    const original = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 16; canvas.height = 16;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#884466";
      context.fillRect(0, 0, 16, 16);
      return canvas.toDataURL("image/png").split(",")[1];
    });
    const tagged = addFictionalMetadata(Buffer.from(original, "base64"));
    await page.getByLabel("Choose a photo from your device").setInputFiles({ name: "fictional.png", mimeType: "image/png", buffer: tagged });
    await expect(page.getByAltText("Selected photo preview")).toBeVisible();
    await page.getByRole("button", { name: "Check photo", exact: true }).click();
    await expect(page.getByText(/hidden notes that may include private details/)).toBeVisible();
    await page.getByRole("button", { name: "Make a photo copy" }).click();
    const photoCopy = page.getByLabel("Photo copy to cover details");
    await photoCopy.scrollIntoViewIfNeeded();
    const bounds = await photoCopy.boundingBox();
    expect(bounds).not.toBeNull();
    await page.mouse.move(bounds!.x + bounds!.width * 0.05, bounds!.y + bounds!.height * 0.05);
    await page.mouse.down();
    await page.mouse.move(bounds!.x + bounds!.width * 0.35, bounds!.y + bounds!.height * 0.35);
    await page.mouse.up();
    await expect(page.getByRole("button", { name: "Undo last cover" })).toBeEnabled();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download photo copy" }).click()]);
    const copy = await readFile(await download.path());
    expect(copy.subarray(1, 4).toString()).toBe("PNG");
    expect(copy.includes("Fictional private note")).toBe(false);
    await page.getByText("Save a check summary (optional)", { exact: true }).click();
    await page.getByRole("checkbox", { name: "I want to save this summary to my account." }).check();
    const [summary] = await Promise.all([
      page.waitForRequest((request) => request.url().endsWith("/prevention/assessment") && request.method() === "PATCH"),
      page.getByRole("button", { name: "Save summary" }).click(),
    ]);
    expect(summary.postDataJSON()).toEqual({ counts: { email: 1, metadata: 1 }, approved: true });
    await expect(page.getByText("Your check summary is saved.")).toBeVisible();
    expect(body.join(" ")).not.toContain("fictional@example.org");
    expect(body.join(" ")).not.toContain(tagged.toString("base64"));
    await page.evaluate(() => window.dispatchEvent(new Event("medusa-lock-vault")));
    await expect(page.getByRole("heading", { name: "What are you sharing?" })).toBeVisible();
    await expect(page.getByLabel("Your text copy")).toHaveCount(0);
    await expect(page.getByAltText("Selected photo preview")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "SafeShare" })).toHaveCount(0);

    await page.locator(".module-nav").getByRole("button", { name: "Stay safer", exact: true }).click();
    await page.getByRole("link", { name: "Privacy checklist", exact: true }).click();
    const audit = page.getByRole("combobox", { name: /Check live location/ });
    await audit.selectOption("done");
    await page.getByRole("button", { name: "Save privacy audit" }).click();
    await expect(page.getByText("Privacy audit saved.")).toBeVisible();
    await page.getByRole("link", { name: "Learning Hub", exact: true }).click();
    await page.getByRole("combobox", { name: "Lesson language" }).selectOption("ta");
    await expect(page.getByText("Pending native-speaker review", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "இணையத் தொல்லை", exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "Lesson language" }).selectOption("en");
    await page.getByRole("button", { name: "Online harassment", exact: true }).click();
    await page.getByRole("radio", { name: /Mute the messages/ }).check();
    await page.getByRole("radio", { name: /Which details the intended recipient/ }).check();
    await page.getByRole("button", { name: "Check answers" }).click();
    await expect(page.getByText("2 of 2 correct.")).toBeVisible();
    await page.getByRole("link", { name: "If your details leak", exact: true }).click();
    await page.getByRole("combobox", { name: "Exposure case" }).selectOption(id);
    await page.getByLabel("Known content URL").fill("https://example.org/fictional-exposure");
    await page.getByLabel("Location label").fill("Fictional location");
    await page.getByRole("combobox", { name: "Manual reporting status" }).selectOption("request_sent");
    await page.getByRole("checkbox", { name: /Save this URL/ }).check();
    await page.getByRole("button", { name: "Save exposure record" }).click();
    await expect(page.getByText("Exposure record saved.")).toBeVisible();
    await page.getByRole("link", { name: "Prepare a takedown draft" }).click();
    await expect(page.getByRole("combobox", { name: "Report template" })).toHaveValue("private_disclosure");
    await page.getByRole("button", { name: "Continue to incidents" }).click();
    await page.getByRole("checkbox", { name: /Fictional post observation/ }).check();
    await page.getByRole("button", { name: "Continue to extra details" }).click();
    await page.getByRole("button", { name: "Continue to personal statement" }).click();
    await page.getByRole("button", { name: "Generate report preview" }).click();
    await expect(page.getByRole("heading", { name: "Sharing private information without consent" })).toBeVisible();

    await page.getByRole("link", { name: "Dashboard", exact: true }).click();
    const totals = page.getByRole("region", { name: "Account activity" });
    await expect(totals.locator("div").filter({ hasText: "Recorded cases" }).locator("dd").first()).toHaveText("1");
    await expect(totals.getByText("1 of 11", { exact: true })).toHaveCount(2);
  } finally {
    const refreshed = await page.request.post(`${api}/auth/refresh`, { headers: cookie });
    expect(refreshed.status()).toBe(200);
    const token = (await refreshed.json()).access_token;
    const deleted = await page.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${token}` }, data: { password },
    });
    expect(deleted.status()).toBe(204);
  }
});


test("checks text privately in the offline tools and creates an editable copy", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/offline");
  await page.getByRole("button", { name: "Check before sharing", exact: true }).click();
  await page.getByRole("button", { name: "Check text", exact: true }).click();
  const requests: string[] = [];
  page.on("request", (request) => { if (request.method() !== "GET") requests.push(request.url()); });
  await context.setOffline(true);
  try {
    await page.getByLabel("Paste what you plan to share").fill("My email is test@example.org");
    await page.getByRole("button", { name: "Check text", exact: true }).click();
    await expect(page.locator("mark")).toHaveText("test@example.org");
    await page.getByRole("button", { name: "Make a text copy" }).click();
    await expect(page.getByLabel("Your text copy")).toHaveValue("My email is [hidden]");
    await page.getByLabel("Your text copy").fill("Contact me privately.");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download text copy" }).click()]);
    expect(await readFile(await download.path(), "utf8")).toBe("Contact me privately.");
    await expect(page.getByText("Save a check summary (optional)")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(requests).toEqual([]);
    await page.getByRole("button", { name: "Finish and clear" }).click();
    await expect(page.getByRole("heading", { name: "What are you sharing?" })).toBeVisible();
    await expect(page.getByLabel("Your text copy")).toHaveCount(0);
  } finally { await context.setOffline(false); }
});
