import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { registerFixture } from "./registerFixture";
import type { SealedItem } from "../src/features/vault/storage";

const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const cookieHeaders = { Origin: origin, "X-MEDUSA-CSRF": "1" };
const passphrase = "fictional vault credentials only";
const title = "Fictional evidence title";
const content = "FICTIONAL_ORIGINAL_CONTENT_DO_NOT_SEND";
test.setTimeout(120_000);
test.use({ actionTimeout: 10_000 });

async function account(page: Page) {
  const password = randomUUID();
  const response = await registerFixture(page.request, `${api}/auth/register`, {
    headers: cookieHeaders, data: { email: `vault-${randomUUID()}@example.org`, password, display_alias: "Fictional Vault Tester" },
  });
  expect(response.status()).toBe(201);
  const { access_token } = await response.json();
  const headers = { Authorization: `Bearer ${access_token}` };
  return {
    headers,
    async cleanup() {
      const refreshed = await page.request.post(`${api}/auth/refresh`, { headers: cookieHeaders });
      expect(refreshed.status()).toBe(200);
      const { access_token: token } = await refreshed.json();
      const deleted = await page.request.delete(`${api}/users/me`, {
        headers: { Authorization: `Bearer ${token}` }, data: { password },
      });
      expect(deleted.status()).toBe(204);
    },
  };
}

async function openNewVault(page: Page) {
  await page.goto("/app/vault");
  await page.getByLabel("Vault passphrase", { exact: true }).fill(passphrase);
  await page.getByLabel("Confirm vault passphrase").fill(passphrase);
  await page.getByRole("button", { name: "Show passphrase" }).click();
  await expect(page.getByLabel("Vault passphrase", { exact: true })).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide passphrase" }).click();
  await expect(page.getByLabel("Vault passphrase", { exact: true })).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Create vault", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Saved on this device" })).toBeVisible();
}

async function unlock(page: Page, password = passphrase) {
  await page.getByLabel("Vault passphrase", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Unlock vault", exact: true }).click();
}

async function addText(page: Page, label = title) {
  await page.getByRole("button", { name: "Add evidence", exact: true }).click();
  await page.getByRole("combobox", { name: "Source", exact: true }).selectOption("text");
  await page.getByLabel("Evidence text", { exact: true }).fill(content);
  await page.getByLabel("Evidence title", { exact: true }).fill(label);
  await page.getByText("Add details or link a situation (optional)", { exact: true }).click();
  await page.getByRole("combobox", { name: "Evidence category", exact: true }).selectOption("Message");
  await page.getByRole("button", { name: "Save evidence", exact: true }).click();
  await expect(page.getByRole("heading", { name: label || "Saved message", exact: true })).toBeVisible();
}

async function confirm(page: Page) {
  await page.getByRole("dialog").getByRole("button", { name: "Confirm", exact: true }).click();
}

test("encrypts originals, survives reload, rejects a wrong passphrase and locks after inactivity", async ({ page }) => {
  const user = await account(page);
  try {
    await openNewVault(page);
    await addText(page);
    await addText(page, "");
    const storage = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("medusa-evidence");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        function records(name: string) {
          return new Promise<SealedItem[]>((resolve, reject) => {
            const request = db.transaction(name).objectStore(name).getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
        }
        const rows = [...await records("catalog"), ...await records("payloads")];
        return {
          ivs: rows.map((row) => Array.from(row.iv).join(",")),
          ciphertext: rows.map((row) => new TextDecoder().decode(row.ciphertext)),
          localStorage: JSON.stringify(localStorage),
        };
      } finally { db.close(); }
    });
    expect(storage.ivs).toHaveLength(4);
    expect(new Set(storage.ivs).size).toBe(4);
    expect(storage.ciphertext.join("")).not.toContain(content);
    expect(storage.ciphertext.join("")).not.toContain(title);
    expect(storage.localStorage).not.toContain(passphrase);

    await page.reload();
    await expect(page.getByRole("heading", { name: "Vault locked" })).toBeVisible();
    await expect(page.getByText(title, { exact: true })).toHaveCount(0);
    await unlock(page, "incorrect passphrase");
    await expect(page.getByRole("alert")).toContainText("Unable to unlock");
    await page.clock.install();
    await unlock(page);
    await page.getByRole("button", { name: title, exact: true }).click();
    await page.getByRole("button", { name: "Preview text" }).click();
    await expect(page.getByText(content, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Verify integrity" }).click();
    await expect(page.getByText("Local SHA-256 verified.")).toBeVisible();
    await page.clock.fastForward(5 * 60 * 1000 + 10);
    await expect(page.getByRole("heading", { name: "Vault locked" })).toBeVisible();
    await expect(page.getByText(content, { exact: true })).toHaveCount(0);
    await expect(page.getByText(title, { exact: true })).toHaveCount(0);
  } finally { await user.cleanup(); }
});

test("vault countdown warns, resets on activity and locks without a click", async ({page})=>{
  const user=await account(page);
  try {
    await page.setViewportSize({width:360,height:740});
    await page.goto("/app/privacy");
    await page.getByLabel("Vault auto-lock").selectOption("1");
    await page.clock.install();
    await openNewVault(page);
    const timer=page.getByRole("timer");
    await expect(timer).toHaveText(/01:00|00:59/);
    await page.clock.fastForward(51_000);
    await expect(page.getByText(/Locking soon/)).toBeVisible();
    await page.keyboard.press("Shift");
    await expect(page.getByText(/Locking soon/)).toHaveCount(0);
    await expect(timer).toHaveText(/01:00|00:59/);
    await page.clock.fastForward(61_000);
    await expect(page.getByRole("heading",{name:"Vault locked"})).toBeVisible();
    await expect(timer).toHaveCount(0);
  } finally {await user.cleanup();}
});

test("rejects unsupported, oversized, and modified data and handles local write failures", async ({ page }) => {
  const user = await account(page);
  try {
    await openNewVault(page);
    await page.getByRole("button", { name: "Add evidence", exact: true }).click();
    await page.getByLabel("Evidence title", { exact: true }).fill(title);
    await page.getByLabel("Evidence file").setInputFiles({
      name: "fictional.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>"),
    });
    await page.getByRole("button", { name: "Save evidence" }).click();
    await expect(page.getByRole("alert")).toContainText("Supported files");
    await page.getByLabel("Evidence file").evaluate((element) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(20 * 1024 * 1024 + 1)], "fictional.txt", { type: "text/plain" }));
      (element as HTMLInputElement).files = transfer.files;
    });
    await page.getByRole("button", { name: "Save evidence" }).click();
    await expect(page.getByRole("alert")).toContainText("at most 20 MB");
    await page.getByLabel("Evidence file").setInputFiles({
      name: "fictional.txt", mimeType: "text/plain", buffer: Buffer.from(content),
    });
    await page.evaluate(() => {
      const original = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        if (this.name === "payloads") {
          IDBObjectStore.prototype.add = original;
          throw new DOMException("Fictional quota error", "QuotaExceededError");
        }
        return original.apply(this, args);
      };
    });
    await page.getByRole("button", { name: "Save evidence" }).click();
    await expect(page.getByRole("alert")).toContainText("Unable to save locally");
    await expect(page.getByText("No evidence has been added.")).toBeVisible();
    await page.getByRole("button", { name: "Save evidence" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const open = indexedDB.open("medusa-evidence");
        open.onsuccess = () => resolve(open.result);
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction("payloads", "readwrite");
          const store = tx.objectStore("payloads");
          const request = store.getAll();
          request.onsuccess = () => {
            const row = request.result[0];
            const bytes = new Uint8Array(row.ciphertext);
            bytes[0] ^= 1;
            store.put(row);
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } finally { db.close(); }
    });
    await page.getByRole("button", { name: "Verify integrity" }).click();
    await expect(page.getByRole("alert")).toContainText("Evidence authentication failed");
    await page.getByRole("button", { name: "Delete evidence", exact: true }).click();
    await confirm(page);
    await expect(page.getByText("No evidence has been added.")).toBeVisible();
    await page.reload();
    await unlock(page);
    await expect(page.getByText("No evidence has been added.")).toBeVisible();
  } finally { await user.cleanup(); }
});

function pngTextChunk(text: string) {
  const data = Buffer.concat([Buffer.from("tEXt"), Buffer.from(text)]);
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length - 4);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([head, data, tail]);
}

test("exports a flattened SafeShare PNG with permanent masks and no source metadata", async ({ page }) => {
  const user = await account(page);
  try {
    await openNewVault(page);
    const pixels = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 10;
      canvas.height = 10;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#ff0000";
      context.fillRect(0, 0, 10, 10);
      return canvas.toDataURL().split(",")[1];
    });
    const png = Buffer.from(pixels, "base64");
    const original = Buffer.concat([png.subarray(0, 33), pngTextChunk("Description\0Fictional private metadata"), png.subarray(33)]);
    await page.getByRole("button", { name: "Add evidence", exact: true }).click();
    await page.getByLabel("Evidence title", { exact: true }).fill(title);
    await page.getByLabel("Evidence file").setInputFiles({ name: "fictional.png", mimeType: "image/png", buffer: original });
    await page.getByRole("button", { name: "Save evidence" }).click();
    await page.getByRole("button", { name: "Open SafeShare" }).click();
    await page.getByRole("button", { name: "Download photo copy" }).click();
    await expect(page.getByRole("dialog", { name: "Download without covering anything?" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Place a cover instead" }).click();
    await expect(page.getByRole("button", { name: "Download photo copy" })).toBeDisabled();
    await page.getByRole("button", { name: "Cancel cover" }).click();
    await expect(page.getByRole("button", { name: "Undo last cover" })).toBeDisabled();
    await page.getByRole("button", { name: "Place a cover instead" }).click();
    await page.getByRole("button", { name: "Wider", exact: true }).click();
    await page.getByRole("button", { name: "Narrower", exact: true }).click();
    await page.getByRole("button", { name: "Taller", exact: true }).click();
    await page.getByRole("button", { name: "Shorter", exact: true }).click();
    for (let index = 0; index < 4; index++) {
      await page.getByRole("button", { name: "Move left", exact: true }).press("Enter");
      await page.getByRole("button", { name: "Move up", exact: true }).press("Enter");
    }
    await page.getByRole("button", { name: "Keep this cover" }).click();
    const sanitizedDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download photo copy" }).click();
    const sanitized = await readFile(await (await sanitizedDownload).path());
    expect(sanitized.includes("Fictional private metadata")).toBe(false);
    const chunkTypes = [];
    for (let offset = 8; offset < sanitized.length; offset += sanitized.readUInt32BE(offset) + 12) {
      chunkTypes.push(sanitized.toString("ascii", offset + 4, offset + 8));
    }
    expect(chunkTypes.every((type) => ["IHDR", "PLTE", "IDAT", "IEND"].includes(type))).toBe(true);
    const samples = await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (byte) => byte.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      image.close();
      return [Array.from(context.getImageData(2, 2, 1, 1).data), Array.from(context.getImageData(8, 8, 1, 1).data)];
    }, sanitized.toString("base64"));
    expect(samples).toEqual([[0, 0, 0, 255], [255, 0, 0, 255]]);
    await page.getByRole("button", { name: "Close photo editor" }).click();
    await page.getByRole("button", { name: "Export original" }).click();
    const originalDownload = page.waitForEvent("download");
    await confirm(page);
    expect(await readFile(await (await originalDownload).path())).toEqual(original);
  } finally { await user.cleanup(); }
});

test("syncs only technical metadata, recovers from errors, and clears the vault on Quick Exit", async ({ page }) => {
  const user = await account(page);
  const requests: { url: string; postData: string | null }[] = [];
  page.on("request", (request) => requests.push({ url: request.url(), postData: request.postData() }));
  try {
    await page.goto("/app");
    const starter = page.getByRole("region", { name: "Record what happened" });
    await starter.getByLabel("What happened?").fill("Fictional sync case");
    const responsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/incidents/quick-record" && response.status() === 201);
    await starter.getByRole("button", { name: "Save what happened" }).click();
    const { case: { id: caseId }, incident: { id: incidentId } } = await (await responsePromise).json();
    await starter.getByRole("link", { name: "Save evidence privately" }).click();
    await page.getByLabel("Vault passphrase", { exact: true }).fill(passphrase);
    await page.getByLabel("Confirm vault passphrase").fill(passphrase);
    await page.getByRole("button", { name: "Create vault", exact: true }).click();
    await page.getByRole("button", { name: "Add evidence", exact: true }).click();
    await page.getByRole("combobox", { name: "Source", exact: true }).selectOption("text");
    await page.getByLabel("Evidence text", { exact: true }).fill(content);
    await page.getByLabel("Evidence title", { exact: true }).fill(title);
    await page.getByText("Add details or link a situation (optional)", { exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Save with a case" })).toHaveValue(caseId);
    await expect(page.getByRole("combobox", { name: "Save with an incident" })).toHaveValue(incidentId);
    await page.context().setOffline(true);
    await expect(page.getByRole("combobox", { name: "Save with a case" })).toHaveCount(0);
    await page.context().setOffline(false);
    await expect(page.getByRole("combobox", { name: "Save with a case" })).toHaveValue(caseId);
    await expect(page.getByRole("combobox", { name: "Save with an incident" })).toHaveValue(incidentId);
    await page.getByRole("button", { name: "Save evidence", exact: true }).click();
    await expect(page.getByText("Evidence saved and encrypted on this device.")).toBeVisible();
    await page.getByRole("button", { name: "Edit details and links" }).click();
    await expect(page.getByRole("combobox", { name: "Link case", exact: true })).toHaveValue(caseId);
    await expect(page.getByRole("combobox", { name: "Link incident", exact: true })).toHaveValue(incidentId);
    await page.getByRole("button", { name: "Save details" }).click();

    const evidencePath = new URL(`${api}/cases/${caseId}/evidence`).pathname;
    const matchesEvidence = (url: URL) => url.pathname === evidencePath;
    await page.route(matchesEvidence, (route) => route.request().method() === "POST" ? route.abort() : route.continue());
    await page.getByRole("button", { name: "Sync metadata", exact: true }).click();
    await confirm(page);
    await expect(page.getByRole("alert")).toContainText("encrypted original is still on this device");
    await expect(page.getByText("Metadata sync incomplete.", { exact: false })).toBeVisible();
    await page.unroute(matchesEvidence);
    await page.getByRole("button", { name: "Retry metadata sync" }).click();
    await confirm(page);
    await expect(page.getByText("Evidence metadata synchronized.")).toBeVisible();
    const sent = requests.filter((request) => matchesEvidence(new URL(request.url)) && request.postData);
    expect(sent.length).toBeGreaterThan(0);
    for (const request of sent) {
      expect(Object.keys(JSON.parse(request.postData!)).sort()).toEqual(
        ["id","modality","mime_type","byte_size","sha256_hash","encryption_iv_b64","local_vault_key_ref","captured_at","encryption_alg","exif_stripped"].sort(),
      );
    }
    expect(requests.every((request) => request.url.startsWith(origin) || request.url.startsWith(api))).toBe(true);
    expect(requests.some((request) => request.postData?.includes(content) || request.postData?.includes(title))).toBe(false);
    await page.getByRole("button", { name: "Verify integrity" }).click();
    await expect(page.getByText("Local and server SHA-256 verified.")).toBeVisible();
    await page.getByRole("button", { name: "Preview text" }).click();
    await expect(page.getByText(content, { exact: true })).toBeVisible();
    await page.route("https://www.google.com/**", async (route) => {
      expect(route.request().headers()["referer"]).toBeUndefined();
      await route.fulfill({ body: "<title>Neutral</title><p>Neutral destination</p>", contentType: "text/html" });
    });
    await page.getByRole("button", { name: "Quick Exit", exact: true }).click();
    await expect(page.getByText("Neutral destination")).toBeVisible();
    await page.goto("/app/vault");
    await expect(page.getByText(title, { exact: true })).toHaveCount(0);
    await unlock(page);
    await page.getByRole("button", { name: title, exact: true }).click();
    await page.getByRole("button", { name: "Delete evidence", exact: true }).click();
    await confirm(page);
    await expect(page.getByText("No evidence has been added.")).toBeVisible();
  } finally { await user.cleanup(); }
});
