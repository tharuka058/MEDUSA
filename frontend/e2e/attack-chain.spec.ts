import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const cookie = { Origin: origin, "X-MEDUSA-CSRF": "1" };

test("turns fictional case records and reviewed findings into inspectable relationships and safety suggestions", async ({ page }) => {
  test.setTimeout(120_000);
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

    await page.goto("/app/detection");
    await page.getByRole("combobox", { name: "Analysis case" }).selectOption({ label: "Fictional attack-chain exercise" });
    await page.getByRole("combobox", { name: "Analysis incident (optional)" }).selectOption({ label: "Fictional possible blackmail" });
    await page.getByRole("textbox", { name: "Text excerpt" }).fill("Pay me or I will post the recording.");
    await page.getByRole("button", { name: "Analyze with local rules" }).click();
    await page.getByRole("combobox", { name: "Review Blackmail" }).selectOption("accepted");
    await page.getByRole("combobox", { name: "Review Coercion" }).selectOption("rejected");
    await page.getByRole("button", { name: "Save review to case" }).click();
    await expect(page.getByText("Review saved to the case.")).toBeVisible();

    await page.goto(`/app/attack-chain?case=${id}`);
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
