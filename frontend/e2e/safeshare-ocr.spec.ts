import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const cookieHeaders = { Origin: origin, "X-MEDUSA-CSRF": "1" };
const passphrase = "fictional vault credentials only";
test.setTimeout(180_000);
test.use({ actionTimeout: 15_000 });

// Fictional screenshot: each line is [visible prefix, identifier]. Boxes cover the identifier's inked core.
const lines: [string, string][] = [
  ["Name: ", "Kasun Fernando"], ["Call ", "077 123 4567"], ["", "fictional.person@example.org"],
  ["Follow ", "@fictional_handle"], ["See you at the station", ""],
];

async function screenshot(page: Page) {
  return page.evaluate((text) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1000;
    canvas.height = 80 + text.length * 80;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#111";
    context.font = "44px sans-serif";
    context.textBaseline = "top";
    const boxes = text.map(([prefix, secret], index) => {
      const top = 40 + index * 80;
      context.fillText(prefix + secret, 40, top);
      const left = 40 + context.measureText(prefix).width;
      return { left: left + 2, top: top + 10, right: left + context.measureText(secret).width - 2, bottom: top + 34 };
    });
    return { png: canvas.toDataURL("image/png").split(",")[1], boxes, width: canvas.width, height: canvas.height };
  }, lines);
}

/** Pixels that are neither grey text, black masks nor white background, such as a pink outline. */
async function colouredPixels(page: Page, image: string) {
  return page.evaluate(async (image) => {
    const bytes = Uint8Array.from(atob(image), (byte) => byte.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (Math.max(data[index], data[index + 1], data[index + 2]) - Math.min(data[index], data[index + 1], data[index + 2]) > 40) count++;
    }
    return count;
  }, image);
}

/** Darkest and lightest luminance inside a rectangle of the exported image. */
async function range(page: Page, image: string, box: { left: number; top: number; right: number; bottom: number }) {
  return page.evaluate(async ({ image, box }) => {
    const bytes = Uint8Array.from(atob(image), (byte) => byte.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(Math.floor(box.left), Math.floor(box.top),
      Math.ceil(box.right - box.left), Math.ceil(box.bottom - box.top));
    let min = 255, max = 0;
    for (let index = 0; index < data.length; index += 4) {
      const value = Math.max(data[index], data[index + 1], data[index + 2]);
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    return { min, max };
  }, { image, box });
}

async function withVaultImage(page: Page, png: string, run: () => Promise<void>) {
  const password = randomUUID();
  const registered = await registerFixture(page.request, `${api}/auth/register`, {
    headers: cookieHeaders, data: { email: `ocr-${randomUUID()}@example.org`, password, display_alias: "Fictional OCR Tester" },
  });
  expect(registered.status()).toBe(201);
  try {
    await page.goto("/app/vault");
    await page.getByLabel("Vault passphrase", { exact: true }).fill(passphrase);
    await page.getByLabel("Confirm vault passphrase").fill(passphrase);
    await page.getByRole("button", { name: "Create vault", exact: true }).click();
    await page.getByRole("button", { name: "Add evidence", exact: true }).click();
    await page.getByLabel("Evidence title", { exact: true }).fill("Fictional chat screenshot");
    await page.getByLabel("Evidence file").setInputFiles({ name: "fictional-chat.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await page.getByRole("button", { name: "Save evidence" }).click();
    await page.getByRole("button", { name: "Open SafeShare" }).click();
    await run();
  } finally {
    const refreshed = await page.request.post(`${api}/auth/refresh`, { headers: cookieHeaders });
    expect(refreshed.status()).toBe(200);
    const deleted = await page.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${(await refreshed.json()).access_token}` }, data: { password },
    });
    expect(deleted.status()).toBe(204);
  }
}

test("reads Sinhala and Tamil text with the self-hosted language data", async ({ page }) => {
  await page.goto("/offline");
  const png = await page.evaluate(async () => {
    await Promise.all([document.fonts.load("48px 'Noto Sans Sinhala'", "නම"), document.fonts.load("48px 'Noto Sans Tamil'", "பெயர்")]);
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 260;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#111";
    context.textBaseline = "top";
    context.font = "48px 'Noto Sans Sinhala'";
    context.fillText("නම: නිමාලි", 40, 40);
    context.font = "48px 'Noto Sans Tamil'";
    context.fillText("பெயர்: கவிதா", 40, 150);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await withVaultImage(page, png, async () => {
    await page.getByText("Help me find private details (optional)", { exact: true }).click();
    const panel = page.locator("section.safeshare-suggest");
    await panel.getByRole("checkbox", { name: "English" }).uncheck();
    await panel.getByRole("checkbox", { name: "Sinhala" }).check();
    await panel.getByRole("checkbox", { name: "Tamil" }).check();
    await panel.getByLabel("Names to look for (optional)").fill("නිමාලි, கவிதா");
    await panel.getByRole("button", { name: "Find private details" }).click();
    await expect(panel.getByText("Suggestions found:")).toBeVisible({ timeout: 120_000 });
    const names = panel.locator(".safeshare-suggestions li").filter({ hasText: "Name" });
    await expect(names.filter({ hasText: "නිමාලි" })).toHaveCount(1);
    await expect(names.filter({ hasText: "கவிதா" })).toHaveCount(1);
  });
});

test("suggests redactions on the device and applies only the ones the user confirms", async ({ page }) => {
  await page.goto("/offline");
  const image = await screenshot(page);
  await withVaultImage(page, image.png, async () => {

    const requests: { url: string; method: string }[] = [];
    page.on("request", (request) => requests.push({ url: request.url(), method: request.method() }));
    await page.getByText("Help me find private details (optional)", { exact: true }).click();
    const panel = page.locator("section.safeshare-suggest");
    await expect(panel.getByRole("checkbox", { name: "English" })).toBeChecked();
    await panel.getByLabel("Names to look for (optional)").fill("Nimali Perera");
    await panel.getByRole("button", { name: "Find private details" }).click();
    await expect(panel.getByText("Suggestions found:")).toBeVisible({ timeout: 120_000 });

    // Recognition ran in the browser: only MEDUSA's own OCR files were fetched and nothing was posted.
    expect(requests.filter((request) => !request.url.startsWith(origin))).toEqual([]);
    expect(requests.filter((request) => request.method !== "GET")).toEqual([]);
    expect(requests.some((request) => request.url.includes("/ocr/lang/eng.traineddata.gz"))).toBe(true);
    expect(await page.evaluate(async () => (await indexedDB.databases()).map((db) => db.name))).not.toContain("keyval-store");

    const items = panel.locator(".safeshare-suggestions li");
    const item = (kind: string, text: RegExp) => items.filter({ hasText: kind }).filter({ hasText: text });
    await expect(item("Phone number", /077 123 4567/)).toHaveCount(1);
    await expect(item("Email address", /fictional\.person@example\.org/)).toHaveCount(1);
    // OCR may drop the underscore; the suggestion must still cover the whole handle (checked after export).
    await expect(item("Account username", /@fictional/)).toHaveCount(1);
    await expect(item("Name", /Kasun Fernando/)).toHaveCount(1);

    for (const theme of ["light", "dark"]) {
      await page.evaluate(async (value) => {
        document.documentElement.dataset.theme = value;
        await new Promise(requestAnimationFrame);
        await Promise.all(document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
          .map((animation) => animation.finished.catch(() => undefined)));
      }, theme);
      const audit = await new AxeBuilder({ page }).include("section.safeshare-suggest")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(audit.violations.map((finding) => ({ rule: finding.id, nodes: finding.nodes.map((node) => node.target) })), theme).toEqual([]);
    }

    // Nothing is applied until the user selects suggestions and confirms.
    await expect(page.getByRole("button", { name: "Undo last cover" })).toBeDisabled();
    await expect(panel.getByRole("button", { name: /Cover selected details/ })).toBeDisabled();
    await item("Phone number", /077/).getByRole("checkbox").check();
    await item("Email address", /example/).getByRole("checkbox").check();
    await item("Account username", /@fictional/).getByRole("checkbox").check();
    await panel.getByRole("button", { name: "Cover selected details (3)" }).click();
    await expect(item("Phone number", /077/)).toHaveCount(0);
    await expect(item("Name", /Kasun/)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Undo last cover" })).toBeEnabled();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download photo copy" }).click();
    const exported = (await readFile(await (await download).path())).toString("base64");
    const [name, phone, email, handle] = image.boxes;
    // Confirmed suggestions are solid black over the identifier.
    expect(await range(page, exported, phone)).toEqual({ min: 0, max: 0 });
    expect(await range(page, exported, email)).toEqual({ min: 0, max: 0 });
    expect(await range(page, exported, handle)).toEqual({ min: 0, max: 0 });
    // The unconfirmed name suggestion is not applied, and no suggestion outline is exported.
    expect((await range(page, exported, name)).max).toBe(255);
    expect(await colouredPixels(page, exported)).toBe(0);
    // The on-screen preview does show the pending outlines.
    expect(await page.getByLabel("Photo copy to cover details").evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      for (let index = 0; index < data.length; index += 4) if (data[index] - data[index + 1] > 80) return true;
      return false;
    })).toBe(true);

    await panel.getByRole("button", { name: "Clear suggestions" }).click();
    await expect(items).toHaveCount(0);
  });
});
