import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const cookie = { Origin: origin, "X-MEDUSA-CSRF": "1" };

test("adds an incident from Connect incidents to the selected case", async ({ page }) => {
  const password = randomUUID();
  const email = `chain-add-incident-${randomUUID()}@example.org`;
  const registration = await registerFixture(page.request, `${api}/auth/register`, {
    headers: cookie, data: { email, password, display_alias: "Fictional Tester" },
  });
  expect(registration.status()).toBe(201);
  const { access_token } = await registration.json();
  const headers = { Authorization: `Bearer ${access_token}` };
  try {
    const created = await page.request.post(`${api}/cases`, { headers, data: { title: "Fictional repeat contact case" } });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    const first = await page.request.post(`${api}/cases/${id}/incidents`, {
      headers, data: { title: "Fictional first message", incident_type: "unwanted_contact" },
    });
    expect(first.status()).toBe(201);

    const separate = await page.request.post(`${api}/cases`, { headers, data: { title: "Separate fictional situation" } });
    expect(separate.status()).toBe(201);
    await page.goto("/app/attack-chain");
    const picker = page.getByRole("combobox", { name: "Choose a situation" });
    await expect(picker.locator("option")).toHaveCount(3);
    await expect(picker).toHaveValue("");
    await picker.selectOption(id);
    await expect(picker).toHaveValue(id);
    await expect(page.getByText("incident in this situation", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Connect two incidents" })).toHaveCount(0);
    await page.getByRole("button", { name: "Continue to incidents" }).click();
    const incidents = page.getByRole("region", { name: "Review incidents" });
    await expect(incidents.getByRole("button", { name: "Continue to connect" })).toBeDisabled();
    await incidents.getByRole("button", { name: "Review safety and support" }).click();
    await expect(page.getByRole("region", { name: "Observed concerns" })).toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await incidents.getByLabel("What happened next?").fill("Fictional follow-up from the same account");
    await incidents.getByText("Add category (optional)", { exact: true }).click();
    await incidents.getByLabel("What kind of incident?").selectOption("threat");
    await incidents.getByRole("button", { name: "Add incident to this situation" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Incident added to this situation." })).toBeVisible();
    await incidents.getByRole("button", { name: "Continue to connect" }).click();
    await expect(incidents).toHaveCount(0);
    const connect = page.getByRole("region", { name: "Connect two incidents" });
    await expect(connect.getByLabel("First incident").locator("option:checked")).toHaveText("Fictional first message");
    await expect(connect.getByLabel("Second incident").locator("option:checked")).toHaveText("Fictional follow-up from the same account");
    await connect.getByLabel("Why might these be connected?").fill("Both records are part of the same fictional test.");
    await connect.getByRole("button", { name: "Save connection" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Connection saved." })).toBeVisible();
    await expect(connect).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Graph details" }).getByText("Both records are part of the same fictional test.")).toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(connect.getByText("These incidents already have a connection.")).toBeVisible();
    await connect.getByRole("button", { name: "View connection details" }).click();
    await expect(page.getByRole("region", { name: "Graph details" }).getByText("Both records are part of the same fictional test.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Observed concerns" })).toHaveCount(0);
    await page.getByRole("button", { name: "Continue to safety and support" }).click();
    const concerns = page.getByRole("region", { name: "Observed concerns" });
    await concerns.getByRole("button", { name: "Check recorded concerns" }).click();
    await expect(concerns.getByRole("heading", { name: "Recorded threats" })).toBeVisible();
    await expect(page.getByRole("region", { name: "In-app safety alerts" }).getByRole("heading", { name: "A safety suggestion is available" })).toBeVisible();
    await page.getByRole("link", { name: "Safety alerts", exact: true }).click();
    await expect(page.getByRole("button", { name: "View safety alerts" })).toBeVisible();
    await picker.selectOption(id);
    await page.getByRole("button", { name: "View safety alerts" }).click();
    await expect(page.getByRole("region", { name: "In-app safety alerts" }).getByRole("heading", { name: "A safety suggestion is available" })).toBeVisible();
  } finally {
    const fresh = await page.request.post(`${api}/auth/login`, { headers: cookie, data: { email, password } });
    expect(fresh.status()).toBe(200);
    const deleted = await page.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${(await fresh.json()).access_token}` }, data: { password },
    });
    expect(deleted.status()).toBe(204);
  }
});

test("connects two incidents manually with a short note", async ({ page }) => {
  const password = randomUUID();
  const email = `chain-manual-${randomUUID()}@example.org`;
  const registration = await registerFixture(page.request, `${api}/auth/register`, {
    headers: cookie, data: { email, password, display_alias: "Fictional Tester" },
  });
  expect(registration.status()).toBe(201);
  const { access_token } = await registration.json();
  const headers = { Authorization: `Bearer ${access_token}` };
  try {
    const created = await page.request.post(`${api}/cases`, { headers, data: { title: "Fictional message case" } });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    for (const title of ["Fictional first message", "Fictional follow-up message"]) {
      const response = await page.request.post(`${api}/cases/${id}/incidents`, {
        headers, data: { title, incident_type: "unwanted_contact" },
      });
      expect(response.status()).toBe(201);
    }

    await page.goto("/app");
    await page.locator(".module-nav").getByRole("button", { name: "Something happened", exact: true }).click();
    await page.getByRole("link", { name: "Connect incidents", exact: true }).click();
    await page.getByRole("button", { name: "Continue to incidents" }).click();
    await page.getByRole("button", { name: "Continue to connect" }).click();
    const connect = page.getByRole("region", { name: "Connect two incidents" });
    await expect(connect.getByRole("heading", { name: "Connect two incidents" })).toBeVisible();
    await connect.getByLabel("First incident").selectOption({ label: "Fictional first message" });
    await connect.getByLabel("Second incident").selectOption({ label: "Fictional follow-up message" });
    await connect.getByLabel("Why might these be connected?").fill("Both messages came from the same fictional account.");
    await connect.getByRole("button", { name: "Save connection" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Connection saved." })).toBeVisible();

    const relationships = page.getByRole("region", { name: "Relationships" });
    const savedConnection = relationships.getByRole("button", {
      name: "Fictional first message ↔ Fictional follow-up message",
    });
    await expect(savedConnection).toBeVisible();
    await savedConnection.click();
    const details = page.getByRole("region", { name: "Graph details" });
    await expect(details.getByText("Both messages came from the same fictional account.")).toBeVisible();
    await expect(details.getByText(/user created · confirmed/)).toBeVisible();
  } finally {
    const fresh = await page.request.post(`${api}/auth/login`, { headers: cookie, data: { email, password } });
    expect(fresh.status()).toBe(200);
    const deleted = await page.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${(await fresh.json()).access_token}` }, data: { password },
    });
    expect(deleted.status()).toBe(204);
  }
});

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
    await page.getByText("Change saving or language (optional)", { exact: true }).click();
    await page.getByRole("combobox", { name: "Analysis case" }).selectOption({ label: "Fictional attack-chain exercise" });
    await page.getByRole("combobox", { name: "Analysis incident (optional)" }).selectOption({ label: "Fictional possible blackmail" });
    await page.getByRole("textbox", { name: "Message to check" }).fill("Pay me or I will post the recording.");
    await page.getByRole("button", { name: "Check message" }).click();
    await page.getByRole("combobox", { name: "Review Blackmail" }).selectOption("accepted");
    await page.getByRole("combobox", { name: "Review Coercion" }).selectOption("rejected");
    await page.getByRole("button", { name: "Save review to case" }).click();
    await expect(page.getByText("Review saved to the case.")).toBeVisible();

    await page.getByRole("link", { name: "Connect incidents", exact: true }).click();
    await page.getByRole("button", { name: "Continue to incidents" }).click();
    await page.getByRole("button", { name: "Continue to connect" }).click();
    await page.getByRole("button", { name: "Suggest possible links" }).click();
    await expect(page.getByText("Possible links updated.")).toBeVisible();
    await page.getByRole("button", { name: "Graph view" }).click();
    const graph = page.getByRole("region", { name: "Interactive incident graph" });
    await expect(graph.getByLabel("Inspect incident: Fictional identity misuse report")).toBeVisible();
    await graph.getByLabel("Inspect incident: Fictional identity misuse report").click();
    const details = page.getByRole("region", { name: "Graph details" });
    await expect(details.getByText("Reported handle", { exact: false })).toBeVisible();
    await expect(details.getByRole("heading", { name: "Add an account detail (optional)" })).toBeVisible();
    await expect(details.getByLabel("What kind of detail?")).toBeVisible();
    await expect(details.getByLabel("What detail did you see?")).toBeVisible();
    await expect(details.getByLabel("Where did you see it?")).toBeVisible();
    await page.getByRole("button", { name: "Timeline view" }).click();
    await expect(page.getByRole("list", { name: "Incident timeline" })).toBeVisible();
    await page.getByText("Filter incidents", { exact: true }).click();
    await page.getByRole("searchbox", { name: "Search incidents" }).fill("unrelated memo");
    await expect(page.getByText("No connections match the current filters.")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search incidents" }).clear();

    await page.getByRole("button", { name: "Fictional first unwanted message ↔ Fictional identity misuse report" }).click();
    await details.getByRole("button", { name: "Confirm relationship" }).click();
    await expect(page.getByText("Relationship confirmed.")).toBeVisible();
    await page.getByRole("button", { name: "Fictional first unwanted message ↔ Fictional repeated unwanted message" }).click();
    await details.getByRole("button", { name: "Reject relationship" }).click();
    await expect(page.getByText("Relationship rejected.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Observed concerns" })).toHaveCount(0);
    await page.getByRole("button", { name: "Continue to safety and support" }).click();
    const concerns = page.getByRole("region", { name: "Observed concerns" });
    await expect(concerns.getByRole("heading", { name: "Recorded pressure" })).toBeVisible();
    const alerts = page.getByRole("region", { name: "In-app safety alerts" });
    await alerts.getByRole("button", { name: "Acknowledge alert" }).click();
    await expect(alerts.getByText("Status: acknowledged")).toBeVisible();

    await page.getByRole("link", { name: "Prepare a report", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: /Fictional first unwanted message/ })).toHaveCount(0);
    await page.getByRole("combobox", { name: "Report template" }).selectOption("social_harassment");
    await page.getByRole("button", { name: "Continue to incidents" }).click();
    await expect(page.getByRole("button", { name: "Continue to extra details" })).toBeDisabled();
    await page.getByRole("checkbox", { name: /Fictional first unwanted message/ }).check();
    await page.getByRole("checkbox", { name: /Fictional identity misuse report/ }).check();
    await page.getByRole("checkbox", { name: /Fictional possible blackmail/ }).check();
    await page.getByRole("button", { name: "Continue to extra details" }).click();
    await expect(page.getByRole("checkbox", { name: /Fictional first unwanted message/ })).toHaveCount(0);
    await page.getByText("More context for your report", { exact: true }).click();
    await page.getByLabel("Include user-reviewed findings").check();
    await page.getByLabel("Include confirmed relationships").check();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: /Fictional first unwanted message/ })).toBeChecked();
    await page.getByRole("button", { name: "Continue to extra details" }).click();
    await expect(page.getByLabel("Include user-reviewed findings")).toBeChecked();
    await page.getByRole("button", { name: "Continue to personal statement" }).click();
    await page.getByLabel("Edit report heading").fill("Fictional reviewed dossier");
    await page.getByLabel("Personal statement (on this device)").fill("Fictional statement kept on the device.");
    await page.getByRole("button", { name: "Generate report preview" }).click();
    await expect(page.getByRole("heading", { name: "User-reviewed findings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "User-confirmed relationships" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Report preview" }).getByText("Fictional statement kept on the device.")).toBeVisible();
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
    await page.getByText("More vault tools", { exact: true }).click();
    await page.getByRole("button", { name: "Prepare dossier with local evidence" }).click();
    await page.getByLabel("Report case").selectOption(id);
    await page.getByText(/Previously saved reports/).click();
    await page.getByRole("button", { name: /Social media harassment.*exported/ }).click();
    await expect(page.getByRole("checkbox", { name: /Fictional first unwanted message/ })).toBeChecked();
    await page.getByRole("button", { name: "Continue to extra details" }).click();
    await page.getByText(/Original files from your vault/).click();
    await page.getByRole("checkbox", { name: /Fictional local record/ }).check();
    await page.getByRole("button", { name: "Continue to personal statement" }).click();
    await expect(page.getByLabel("Personal statement (on this device)")).toHaveValue("");
    await page.getByRole("button", { name: "Generate report preview" }).click();
    await expect(page.getByRole("button", { name: "Print or save PDF" })).toBeDisabled();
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

    await page.locator(".module-nav").getByRole("button", { name: "Get support", exact: true }).click();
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
    // A reminder that is already due shows at the top of the page, and the person can clear it.
    await page.getByLabel("Optional in-app reminder").fill("2026-01-01T09:00");
    await page.getByRole("button", { name: "Save recovery plan" }).click();
    const reminder = page.getByRole("alert", { name: "Recovery reminder" });
    await expect(reminder.getByText("Review fictional sessions")).toBeVisible();
    await page.reload();
    await expect(reminder).toBeVisible();
    await reminder.getByRole("button", { name: "Done, clear reminder" }).click();
    await expect(page.getByText("Reminder cleared.")).toBeVisible();
    await expect(reminder).toBeHidden();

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
