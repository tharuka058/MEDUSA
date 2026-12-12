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
    await page.getByRole("combobox", { name: "Analysis case" }).selectOption(id);
    await page.getByLabel("Reported username").fill("fictional-handle");
    await page.getByLabel("Reference username").fill("fictional-handl3");
    await page.getByLabel("Profile screenshot").setInputFiles(file);
    await page.getByLabel("Reference image", { exact: true }).setInputFiles(file);
    await page.getByRole("checkbox", { name: /I approve processing/ }).check();
    const [request] = await Promise.all([page.waitForRequest((req) => req.url().endsWith("/advanced-detection/profile")),
      page.getByRole("button", { name: "Analyze", exact: true }).click()]);
    expect(request.postDataJSON().similar_image).toBe(true);
    expect(request.postData()).not.toContain(buffer.toString("base64"));
    await expect(page.getByText("The two selected files are identical or have similar image layouts.")).toBeVisible();
    await page.getByRole("combobox", { name: "Review similar image", exact: true }).selectOption("accepted");
    await page.getByRole("combobox", { name: "Link incident" }).selectOption(incidentId);
    await page.getByRole("checkbox", { name: /Save these review decisions/ }).check();
    await page.getByRole("button", { name: "Save reviewed findings" }).click();
    await expect(page.getByText("Review saved to the case graph.")).toBeVisible();
    await page.getByRole("link", { name: "Open case graph" }).click();
    await page.getByRole("region", { name: "Interactive incident graph" }).getByLabel("Inspect incident: Fictional observation").click();
    await expect(page.getByText("Reviewed findings: similar image")).toBeVisible();

    await page.goto("/app/module/conversation-patterns");
    await page.getByRole("combobox", { name: "Analysis case" }).selectOption(id);
    await page.getByLabel("Conversation messages").fill("A: No, stop.\nB: Send me a private photo.");
    await page.getByRole("checkbox", { name: /I approve processing/ }).check();
    await page.getByRole("button", { name: "Analyze", exact: true }).click();
    await expect(page.getByText(/A later request occurred after a refusal/)).toBeVisible();
    await page.getByRole("link", { name: "Face-image screening", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Deepfake Scan", exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "Analysis case" }).selectOption(id);
    await page.getByLabel("Image file").setInputFiles(file);
    const button = page.getByRole("button", { name: "Analyze", exact: true });
    const availability = page.getByText(/Model files configured|Model unavailable/);
    await expect(availability).toBeVisible();
    const available = (await availability.textContent())?.includes("Model files configured");
    if (available) {
      await button.click();
      await expect(page.getByRole("heading", { name: "Review findings" })).toBeHidden();
      await page.getByRole("checkbox", { name: /I approve transferring/ }).check();
      await button.click();
      await expect(page.getByRole("heading", { name: "Review findings" })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole("article", { name: "Image assessment result" })).toBeVisible();
      await expect(page.getByText(/Agreement between two views is not independent verification/)).toBeVisible();
      await expect(page.getByRole("region", { name: "Analysis findings" }).getByText(/hybrid-2a766f25def3/)).toBeVisible();
    } else {
      await expect(page.getByText(/Model unavailable/)).toBeVisible();
      await expect(button).toBeDisabled();
    }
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
