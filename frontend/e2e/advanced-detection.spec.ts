import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const cookie = { Origin: origin, "X-MEDUSA-CSRF": "1" };

test("reviews fictional profile and conversation cues and runs approved face-image screening", async ({ page }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  const password = randomUUID();
  const registration = await registerFixture(page.request, `${api}/auth/register`, {
    headers: cookie, data: { email: `advanced-${randomUUID()}@example.org`, password, display_alias: "Fictional Tester" },
  });
  expect(registration.status()).toBe(201);
  const headers = { Authorization: `Bearer ${(await registration.json()).access_token}` };
  const created = await page.request.post(`${api}/cases`, { headers, data: { title: "Fictional advanced detection" } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const incident = await page.request.post(`${api}/cases/${id}/incidents`, {
    headers, data: { title: "Fictional observation", incident_type: "other" },
  });
  expect(incident.status()).toBe(201);
  const incidentId = (await incident.json()).id;
  try {
    await page.goto("/app/module/impersonation-watch");
    const buffer = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 96;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#aa6381";
      context.fillRect(0, 0, 96, 96);
      context.fillStyle = "#995533";
      context.fillRect(15, 20, 25, 50);
      return canvas.toDataURL("image/png").split(",")[1];
    }), "base64");
    const file = { name: "fictional-geometry.png", mimeType: "image/png", buffer };
    await expect(page.getByRole("heading", { name: "What made you worried?" })).toBeVisible();
    await page.getByRole("checkbox", { name: /pretending to be me/ }).check();
    await page.getByLabel("Did they ask you for something? (optional)").fill("Send me money");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByText("Compare usernames", { exact: true }).click();
    await page.getByLabel("Account username of the account that worries you").fill("fictional-handle");
    await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
    await page.getByLabel("Account username of an account you trust").fill("fictional-handl3");
    await page.getByText("Compare two photos", { exact: true }).click();
    await page.getByLabel("Photo from the account that worries you").setInputFiles(file);
    await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
    await page.getByLabel("Photo from an account you trust").setInputFiles(file);
    const profileWrites: string[] = [];
    page.on("request", (req) => { if (req.method() === "POST" && (req.url().endsWith("/advanced-detection/profile") || req.url().endsWith("/consent"))) profileWrites.push(req.url()); });
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("combobox", { name: "Your situation" }).selectOption(id);
    await expect(page.getByRole("button", { name: "Check profile", exact: true })).toBeDisabled();
    expect(profileWrites).toHaveLength(0);
    await page.getByRole("checkbox", { name: /I give MEDUSA permission to check these details/ }).check();
    const [request] = await Promise.all([page.waitForRequest((req) => req.url().endsWith("/advanced-detection/profile")),
      page.getByRole("button", { name: "Check profile", exact: true }).click()]);
    expect(request.postDataJSON().similar_image).toBe(true);
    expect(request.postData()).not.toContain(buffer.toString("base64"));
    const profileResult = page.getByRole("region", { name: "Profile check result" });
    await expect(profileResult.getByRole("heading", { name: "The photos look alike" })).toBeVisible();
    await expect(profileResult.getByRole("heading", { name: "Similar usernames" })).toBeVisible();
    await expect(profileResult.getByRole("heading", { name: "Possible fake identity" })).toBeVisible();
    await expect(profileResult.getByRole("heading", { name: "Request for money or private details" })).toBeVisible();
    await expect(profileResult.getByText(/advanced-rules-v1|model_version|image layouts/)).toHaveCount(0);
    await page.getByRole("button", { name: "Keep a record" }).click();
    await page.getByRole("group", { name: "The photos look alike", exact: true }).getByRole("checkbox", { name: "Keep this note" }).check();
    await page.getByRole("combobox", { name: "Which event does this belong to?" }).selectOption(incidentId);
    await page.getByRole("checkbox", { name: /I want to save my choices/ }).check();
    await page.getByRole("button", { name: "Save my choices" }).click();
    await expect(page.getByText("Saved to your situation.")).toBeVisible();
    await page.getByRole("link", { name: "See related incidents" }).click();
    await page.getByRole("list", { name: "Incident timeline" }).getByRole("button", { name: "Fictional observation" }).click();
    await expect(page.getByText("Reviewed findings: similar image")).toBeVisible();

    await page.goto("/app/module/conversation-patterns");
    await page.getByRole("combobox", { name: "Analysis case" }).selectOption(id);
    await page.getByLabel("Conversation messages").fill("A: No, stop.\nB: Send me a private photo.");
    await page.getByRole("checkbox", { name: /I approve processing/ }).check();
    await page.getByRole("button", { name: "Analyze", exact: true }).click();
    await expect(page.getByText(/A later request occurred after a refusal/)).toBeVisible();
    await page.getByRole("link", { name: "Photo", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Check a photo", exact: true })).toBeVisible();
    const transfers: string[] = [];
    page.on("request", (req) => { if (req.method() === "POST" && req.url().includes("/advanced-detection/image?")) transfers.push(req.url()); });
    await expect(page.getByRole("combobox", { name: "Your situation" })).toHaveCount(0);
    await page.getByLabel("Choose a photo from your device").setInputFiles({ name: "fictional-invalid.png", mimeType: "image/png", buffer: Buffer.from("Fictional invalid file") });
    await expect(page.getByRole("alert")).toContainText("Choose a JPG or PNG");
    const next = page.getByRole("button", { name: "Next" });
    await expect(next).toBeDisabled();
    await page.getByLabel("Choose a photo from your device").setInputFiles(file);
    await expect(page.getByAltText("Selected photo preview")).toBeVisible();
    const availability = page.getByText(/Ready to check a photo|Photo check is unavailable right now/);
    await expect(availability).toBeVisible();
    if ((await availability.textContent())?.includes("Ready to check a photo")) {
      await next.click();
      await page.getByRole("combobox", { name: "Your situation" }).selectOption(id);
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("MEDUSA will receive your photo and any details saved inside it, such as when or where it was taken. Your photo is deleted from MEDUSA after the check.")).toBeVisible();
      await expect(page.getByText("The check may be wrong. You can stop here if you prefer.")).toBeVisible();
      const button = page.getByRole("button", { name: "Check photo", exact: true });
      await expect(button).toBeDisabled();
      expect(transfers).toHaveLength(0);
      await page.getByRole("checkbox", { name: /I give MEDUSA permission/ }).check();
      await button.click();
      await expect(page.getByRole("heading", { name: "Your result" })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("status", { name: "Image assessment result" })).toBeVisible();
      expect(transfers).toHaveLength(1);
      await expect(page.getByAltText("Selected photo preview")).toHaveCount(0);
      const findings = page.getByRole("region", { name: "Analysis findings" });
      await expect(findings.getByText(/hybrid-2a766f25def3/)).toHaveCount(0);
      await expect(findings.getByText("Technical details", { exact: true })).toHaveCount(0);
      await page.getByText("What does this result mean?", { exact: true }).click();
      await expect(page.getByText(/Some changes are hard to spot/)).toBeVisible();
      await expect(findings.getByText(/reference class|mirrored views/)).toHaveCount(0);
      await page.getByRole("button", { name: "Keep a record" }).click();
      await expect(page.getByRole("combobox", { name: "What would you like to keep?" })).toHaveValue("");
      await expect(page.getByRole("button", { name: "Save my choices" })).toBeDisabled();
      await page.getByRole("combobox", { name: "What would you like to keep?" }).selectOption("accepted");
      await page.getByRole("combobox", { name: "Which event does this belong to?" }).selectOption(incidentId);
      await page.getByRole("checkbox", { name: /I want to save my choices/ }).check();
      await page.getByRole("button", { name: "Save my choices" }).click();
      await expect(page.getByText("Saved to your situation.")).toBeVisible();
      await page.getByRole("button", { name: "Check another photo" }).click();
      await expect(page.getByLabel("Choose a photo from your device")).toBeVisible();
      await expect(page.getByAltText("Selected photo preview")).toHaveCount(0);
    } else await expect(next).toBeDisabled();

    await page.goto("/app/vault");
    const vaultPassword = randomUUID();
    await page.getByLabel("Vault passphrase", { exact: true }).fill(vaultPassword);
    await page.getByLabel("Confirm vault passphrase").fill(vaultPassword);
    await page.getByRole("button", { name: "Create vault", exact: true }).click();
    await page.getByRole("button", { name: "Add evidence", exact: true }).click();
    await page.getByLabel("Evidence file").setInputFiles(file);
    await page.getByLabel("Evidence title").fill("Fictional saved photo");
    await page.getByRole("button", { name: "Save evidence", exact: true }).click();
    await page.getByRole("button", { name: "Fictional saved photo", exact: true }).click();
    await expect(page.getByText("No case linked", { exact: true })).toBeVisible();
    const count = transfers.length;
    await page.getByRole("button", { name: "Check this photo", exact: true }).click();
    const photoCheck = page.locator(".vault-photo-check");
    await expect(photoCheck.getByAltText("Selected photo preview")).toBeVisible();
    expect(transfers).toHaveLength(count);
    const vaultAvailability = photoCheck.getByText(/Ready to check a photo|Photo check is unavailable right now/);
    await expect(vaultAvailability).toBeVisible();
    if ((await vaultAvailability.textContent())?.includes("Ready to check a photo")) {
      await photoCheck.getByRole("button", { name: "Next", exact: true }).click();
      await expect(photoCheck.getByRole("combobox", { name: "Your situation" })).toHaveValue(id);
      await photoCheck.getByRole("button", { name: "Next", exact: true }).click();
      expect(transfers).toHaveLength(count);
      await photoCheck.getByRole("checkbox", { name: /I give MEDUSA permission/ }).check();
      await photoCheck.getByRole("button", { name: "Check photo", exact: true }).click();
      await expect(photoCheck.getByRole("heading", { name: "Your result" })).toBeVisible({ timeout: 30_000 });
      await expect(photoCheck.getByText(/reference class|mirrored views|hybrid-2a766f25def3/)).toHaveCount(0);
      expect(transfers).toHaveLength(count + 1);
    }
    await page.getByRole("button", { name: "Lock vault", exact: true }).click();
    await expect(photoCheck).toHaveCount(0);
    await page.getByLabel("Vault passphrase", { exact: true }).fill(vaultPassword);
    await page.getByRole("button", { name: "Unlock vault", exact: true }).click();
    await expect(page.getByRole("button", { name: "Fictional saved photo", exact: true })).toBeVisible();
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


test("guides a new user through photo selection and creates a situation only when requested", async ({ page }) => {
  const password = randomUUID();
  const registration = await registerFixture(page.request, `${api}/auth/register`, {
    headers: cookie, data: { email: `photo-guided-${randomUUID()}@example.org`, password, display_alias: "Fictional Tester" },
  });
  expect(registration.status()).toBe(201);
  try {
    const modelRoute = "**/advanced-detection/image-model";
    await page.route(modelRoute, (route) => route.fulfill({ json: { files_available: false, model_version: "fictional-unavailable", processor: "CPU" } }));
    await page.goto("/app/module/deepfake-scan");
    await expect(page.getByText("Photo check is unavailable right now")).toBeVisible();
    const language = page.locator(".topbar .language select");
    await language.selectOption("si");
    await expect(page.locator("html")).toHaveAttribute("lang", "si");
    await expect(page.getByRole("heading", { name: "ඡායාරූපයක් තෝරන්න", exact: true })).toBeVisible();
    await language.selectOption("ta");
    await expect(page.locator("html")).toHaveAttribute("lang", "ta");
    await expect(page.getByRole("heading", { name: "படம் ஒன்றைத் தேர்வு செய்யுங்கள்", exact: true })).toBeVisible();
    await language.selectOption("en");
    await expect(page.getByRole("heading", { name: "Choose a photo", exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const buffer = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 96;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#b78a9d";
      ctx.fillRect(0, 0, 96, 96);
      return canvas.toDataURL("image/png").split(",")[1];
    }), "base64");
    await page.getByLabel("Choose a photo from your device").setInputFiles({ name: "fictional-check.png", mimeType: "image/png", buffer });
    await expect(page.getByAltText("Selected photo preview")).toBeVisible();
    await page.getByRole("button", { name: "Remove selected photo" }).click();
    await expect(page.getByAltText("Selected photo preview")).toHaveCount(0);
    await page.getByLabel("Choose a photo from your device").setInputFiles({ name: "fictional-check.png", mimeType: "image/png", buffer });
    await expect(page.getByAltText("Selected photo preview")).toBeVisible();
    await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
    await page.unroute(modelRoute);
    await page.getByRole("button", { name: "Try again" }).click();
    const availability = page.getByText(/Ready to check a photo|Photo check is unavailable right now/);
    await expect(availability).toBeVisible();
    if (!(await availability.textContent())?.includes("Ready to check a photo")) return;
    await expect(page.getByRole("button", { name: "Next" })).toBeEnabled();
    const writes: string[] = [];
    page.on("request", (req) => { if (req.method() === "POST" && (req.url().includes("/consent") || req.url().includes("/advanced-detection/image?"))) writes.push(req.url()); });
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
    await expect(page.getByRole("combobox", { name: "Your situation" }).locator("option")).toHaveCount(1);
    await page.getByRole("button", { name: "Create a new situation" }).click();
    await page.getByLabel("Situation name").fill("Fictional photo review");
    await page.getByRole("button", { name: "Create situation" }).click();
    await expect(page.getByRole("combobox", { name: "Your situation" }).locator("option:checked")).toHaveText("Fictional photo review");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("checkbox", { name: /I give MEDUSA permission/ }).check();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("checkbox", { name: /I give MEDUSA permission/ })).not.toBeChecked();
    await expect(page.getByRole("button", { name: "Check photo", exact: true })).toBeDisabled();
    expect(writes).toEqual([]);
  } finally {
    const refreshed = await page.request.post(`${api}/auth/refresh`, { headers: cookie });
    expect(refreshed.status()).toBe(200);
    const token = (await refreshed.json()).access_token;
    const deleted = await page.request.delete(`${api}/users/me`, { headers: { Authorization: `Bearer ${token}` }, data: { password } });
    expect(deleted.status()).toBe(204);
  }
});


test("checks a fictional suspicious account without requiring a profile comparison", async ({ page }) => {
  const password = randomUUID();
  const registration = await registerFixture(page.request, `${api}/auth/register`, {
    headers: cookie, data: { email: `profile-guided-${randomUUID()}@example.org`, password, display_alias: "Fictional Tester" },
  });
  expect(registration.status()).toBe(201);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app/module/impersonation-watch");
    await expect(page.getByRole("heading", { name: "What made you worried?" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("checkbox", { name: /keep contacting me/ }).check();
    await page.getByLabel("Did they ask you for something? (optional)").fill("Please send your password.");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Continue without comparing" }).click();
    await expect(page.getByRole("combobox", { name: "Your situation" }).locator("option")).toHaveCount(1);
    await page.getByRole("button", { name: "Create a new situation" }).click();
    await page.getByLabel("Situation name").fill("Fictional suspicious account");
    await page.getByRole("button", { name: "Create situation" }).click();
    await expect(page.getByRole("combobox", { name: "Your situation" }).locator("option:checked")).toHaveText("Fictional suspicious account");
    await expect(page.getByRole("button", { name: "Check profile" })).toBeDisabled();
    await page.getByRole("checkbox", { name: /I give MEDUSA permission to check these details/ }).check();
    await page.getByRole("button", { name: "Check profile" }).click();
    const result = page.getByRole("region", { name: "Profile check result" });
    await expect(result.getByRole("heading", { name: "Repeated unwanted contact" })).toBeVisible();
    await expect(result.getByRole("heading", { name: "Request for money or private details" })).toBeVisible();
    await page.getByRole("button", { name: "Keep a record" }).click();
    await page.getByRole("group", { name: "Repeated unwanted contact", exact: true }).getByRole("checkbox", { name: "Keep this note" }).check();
    await page.getByRole("button", { name: "Record a new event" }).click();
    await page.getByLabel("What happened?", { exact: true }).fill("Fictional account sent an unwanted message");
    await page.getByRole("button", { name: "Save event" }).click();
    await expect(page.getByRole("combobox", { name: "Which event does this belong to?" }).locator("option:checked")).toHaveText("Fictional account sent an unwanted message");
    await page.getByRole("checkbox", { name: /I want to save my choices/ }).check();
    await page.getByRole("button", { name: "Save my choices" }).click();
    await expect(page.getByText("Saved to your situation.")).toBeVisible();
  } finally {
    const refreshed = await page.request.post(`${api}/auth/refresh`, { headers: cookie });
    expect(refreshed.status()).toBe(200);
    const token = (await refreshed.json()).access_token;
    const deleted = await page.request.delete(`${api}/users/me`, { headers: { Authorization: `Bearer ${token}` }, data: { password } });
    expect(deleted.status()).toBe(204);
  }
});
