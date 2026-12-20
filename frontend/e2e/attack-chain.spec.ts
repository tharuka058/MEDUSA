import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const cookie = { Origin: origin, "X-MEDUSA-CSRF": "1" };

test("turns fictional case records and reviewed findings into inspectable relationships and safety suggestions", async ({ page }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  const password = randomUUID();
  const registration = await registerFixture(page.request, `${api}/auth/register`, {
    headers: cookie, data: { email: `chain-${randomUUID()}@example.org`, password, display_alias: "Fictional Tester" },
  });
  expect(registration.status()).toBe(201);
  const { access_token } = await registration.json();
  const headers = { Authorization: `Bearer ${access_token}` };
  try {
    const created = await page.request.post(`${api}/cases`, { headers, data: { title: "Fictional attack-chain exercise" } });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    const base = `${api}/cases/${id}`;
    const incidentIds: string[] = [];
    const fixtures = [
      ["Fictional first unwanted message", "unwanted_contact", "2026-01-01T12:00:00Z"],
      ["Fictional identity misuse report", "impersonation", "2026-01-04T12:00:00Z"],
      ["Fictional repeated unwanted message", "unwanted_contact", "2026-01-05T12:00:00Z"],
      ["Fictional possible blackmail", "other", "2026-01-06T12:00:00Z"],
      ["Fictional unrelated memo", "other", "2026-01-06T13:00:00Z"],
    ];
    for (const [title, incident_type, occurred_at] of fixtures) {
      const response = await page.request.post(`${base}/incidents`, {
        headers, data: { title, incident_type, occurred_at, platform: "Fictional chat" },
      });
      expect(response.status()).toBe(201);
      incidentIds.push((await response.json()).id);
    }
    for (const reference of incidentIds.slice(0, 2)) {
      const observation = await page.request.post(`${base}/entities`, {
        headers, data: { incident_id: reference, identifier: "@fictional-observation", entity_type: "handle" },
      });
      expect(observation.status()).toBe(201);
    }

    const original = "Fictional evidence kept on the device.";
    const transmitted: string[] = [];
    page.on("request", (request) => {
      if (request.postData()) transmitted.push(request.postData()!);
    });
    await page.goto("/app/vault");
    const vaultPassphrase = randomUUID();
    await page.getByLabel("Vault passphrase", { exact: true }).fill(vaultPassphrase);
    await page.getByLabel("Confirm vault passphrase").fill(vaultPassphrase);
    await page.getByRole("button", { name: /create.*vault/i }).click();
    await page.getByRole("button", { name: "Add evidence", exact: true }).click();
    await page.getByRole("combobox", { name: "Source", exact: true }).selectOption("text");
    await page.getByLabel("Evidence text", { exact: true }).fill(original);
    await page.getByLabel("Evidence title", { exact: true }).fill("Fictional local record");
    await page.getByRole("button", { name: "Save evidence", exact: true }).click();
    await page.getByRole("button", { name: "Fictional local record", exact: true }).click();
    await page.getByRole("button", { name: "Edit details and links" }).click();
    await page.getByRole("combobox", { name: "Link case", exact: true }).selectOption(id);
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByRole("button", { name: "Save details" })).toBeHidden();

    await page.getByRole("link", { name: "Check messages", exact: true }).click();
    await page.getByRole("combobox", { name: "Analysis case" }).selectOption({ label: "Fictional attack-chain exercise" });
    await page.getByRole("combobox", { name: "Analysis incident (optional)" }).selectOption({ label: "Fictional possible blackmail" });
    await page.getByRole("textbox", { name: "Text excerpt" }).fill("Pay me or I will post the recording.");
    await page.getByRole("button", { name: "Analyze with local rules" }).click();
    await page.getByRole("combobox", { name: "Review Blackmail" }).selectOption("accepted");
    await page.getByRole("combobox", { name: "Review Coercion" }).selectOption("rejected");
    await page.getByRole("button", { name: "Save review to case" }).click();
    await expect(page.getByText("Review saved to the case.")).toBeVisible();

    await page.getByRole("link", { name: "Connect incidents", exact: true }).click();
    await page.getByRole("button", { name: "Run attack-chain analysis" }).click();
    await expect(page.getByText("Case analysis updated.")).toBeVisible();
    const graph = page.getByRole("region", { name: "Interactive incident graph" });
    await expect(graph.getByLabel("Inspect incident: Fictional identity misuse report")).toBeVisible();
    await graph.getByLabel("Inspect incident: Fictional identity misuse report").click();
    const details = page.getByRole("region", { name: "Graph details" });
    await expect(details.getByText("Reported handle", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Timeline view" }).click();
    await expect(page.getByRole("list", { name: "Incident timeline" })).toBeVisible();
    await page.getByRole("searchbox", { name: "Search incidents" }).fill("unrelated memo");
    await expect(page.getByText("No relationships match the current filters.")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search incidents" }).clear();

    await page.getByRole("button", { name: "Fictional first unwanted message ↔ Fictional identity misuse report" }).click();
    await details.getByRole("button", { name: "Confirm relationship" }).click();
    await expect(page.getByText("Relationship confirmed.")).toBeVisible();
    await page.getByRole("button", { name: "Fictional first unwanted message ↔ Fictional repeated unwanted message" }).click();
    await details.getByRole("button", { name: "Reject relationship" }).click();
    await expect(page.getByText("Relationship rejected.")).toBeVisible();
    const concerns = page.getByRole("region", { name: "Observed concerns" });
    await expect(concerns.getByRole("heading", { name: "Recorded pressure" })).toBeVisible();
    const alerts = page.getByRole("region", { name: "In-app safety alerts" });
    await alerts.getByRole("button", { name: "Acknowledge alert" }).click();
    await expect(alerts.getByText("Status: acknowledged")).toBeVisible();

    await page.getByRole("link", { name: "Prepare a report", exact: true }).click();
    await page.getByRole("checkbox", { name: /Fictional first unwanted message/ }).check();
    await page.getByRole("checkbox", { name: /Fictional identity misuse report/ }).check();
    await page.getByRole("checkbox", { name: /Fictional possible blackmail/ }).check();
    await page.getByLabel("Include user-reviewed findings").check();
    await page.getByLabel("Include confirmed relationships").check();
    await page.getByRole("button", { name: "Generate report preview" }).click();
    await expect(page.getByRole("heading", { name: "User-reviewed findings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "User-confirmed relationships" })).toBeVisible();
    await page.getByLabel("Edit report heading").fill("Fictional reviewed dossier");
    await page.getByLabel("Personal statement (on this device)").fill("Fictional statement kept on the device.");
    await expect(page.getByRole("button", { name: "Download JSON dossier" })).toBeDisabled();
    await page.getByLabel(/I reviewed this preview/).check();
    await page.evaluate(() => { window.print = () => {}; });
    await page.getByRole("button", { name: "Print or save PDF" }).click();
    await expect(page.getByText(/Print preview opened/)).toBeVisible();
    await expect(page.locator(".dossier-print h1")).toHaveText("Fictional reviewed dossier");
    const pdf = await page.pdf();
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(pdf.length).toBeGreaterThan(500);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));

    await page.getByRole("link", { name: "Evidence Vault", exact: true }).click();
    await page.getByLabel("Vault passphrase", { exact: true }).fill(vaultPassphrase);
    await page.getByRole("button", { name: /unlock vault/i }).click();
    await page.getByRole("button", { name: "Prepare dossier with local evidence" }).click();
    await page.getByLabel("Report case").selectOption(id);
    await page.getByRole("checkbox", { name: /Fictional first unwanted message/ }).check();
    await page.getByRole("button", { name: "Generate report preview" }).click();
    await page.getByRole("checkbox", { name: /Fictional local record/ }).check();
    await page.getByLabel(/I reviewed this preview/).check();
    const jsonButton = page.getByRole("button", { name: "Download JSON dossier" });
    await expect(jsonButton).toBeDisabled();
    await page.getByLabel(/I authorize including these decrypted files/).check();
    const [download] = await Promise.all([page.waitForEvent("download"), jsonButton.click()]);
    const contents = JSON.parse(await readFile(await download.path(), "utf8"));
    const encoded = Buffer.from(original).toString("base64");
    expect(contents.local_attachments[0].bytes_base64).toBe(encoded);
    expect(contents.local_attachments[0].sha256).toBe(createHash("sha256").update(original).digest("hex"));
    expect(transmitted.join(" ")).not.toContain(original);
    expect(transmitted.join(" ")).not.toContain(encoded);
    expect(transmitted.join(" ")).not.toContain("Fictional statement kept on the device.");

    await page.getByRole("link", { name: "Legal help", exact: true }).click();
    await page.getByLabel("Resource type").selectOption("platform");
    await expect(page.getByRole("heading", { name: "WhatsApp", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Recovery Centre", exact: true }).click();
    await page.getByLabel("Recovery case").selectOption(id);
    await page.getByLabel(/Review active sessions/).check();
    await page.getByLabel("My next step").fill("Review fictional sessions");
    await page.getByRole("button", { name: "Save recovery plan" }).click();
    await expect(page.getByText("Recovery plan saved.")).toBeVisible();
    await page.reload();
    await page.getByLabel("Recovery case").selectOption(id);
    await expect(page.getByLabel("My next step")).toHaveValue("Review fictional sessions");

    await page.getByRole("link", { name: "Trusted Circle", exact: true }).click();
    const fictionalChannel = "fictional-contact@example.org";
    const contactPassphrase = randomUUID();
    await page.getByLabel("Contact alias").fill("Fictional support person");
    await page.getByLabel("Optional contact channel").fill(fictionalChannel);
    await page.getByLabel("Contact encryption passphrase").fill(contactPassphrase);
    await page.getByLabel(/Allow a limited case summary/).check();
    await page.getByRole("button", { name: "Save contact" }).click();
    await expect(page.getByText("Contact saved.")).toBeVisible();
    await page.getByLabel("Reveal channel with passphrase").fill(contactPassphrase);
    await page.getByRole("button", { name: "Reveal channel" }).click();
    await expect(page.getByText(fictionalChannel)).toBeVisible();
    expect(transmitted.join(" ")).not.toContain(fictionalChannel);
    expect(transmitted.join(" ")).not.toContain(contactPassphrase);
    await page.getByLabel("Optional case for limited summary").selectOption(id);
    await page.getByRole("button", { name: "Prepare message" }).click();
    await expect(page.getByLabel("Message preview")).toHaveValue(/Limited case summary/);
    await expect(page.getByRole("button", { name: "Download message" })).toBeDisabled();
    await page.getByLabel(/I reviewed the exact text/).check();
    await expect(page.getByRole("button", { name: "Download message" })).toBeEnabled();
  } finally {
    const refreshed = await page.request.post(`${api}/auth/refresh`, { headers: cookie });
    expect(refreshed.status()).toBe(200);
    const { access_token } = await refreshed.json();
    const deleted = await page.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${access_token}` }, data: { password },
    });
    expect(deleted.status()).toBe(204);
  }
});
