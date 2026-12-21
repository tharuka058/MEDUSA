import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const headers = { Origin: origin, "X-MEDUSA-CSRF": "1" };

test.setTimeout(120_000);

test("records a short incident directly from the incident log", async ({ page, context }) => {
  const user = { email: `medusa-e2e-${randomUUID()}@example.org`, password: randomUUID(), display_alias: "Fictional Tester" };
  const registered = await registerFixture(context.request, `${api}/auth/register`, { headers, data: user });
  expect(registered.status()).toBe(201);
  const token = (await registered.json()).access_token as string;
  try {
    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Welcome, Fictional Tester" })).toBeVisible();
    await page.locator(".module-nav").getByRole("button", { name: "Something happened", exact: true }).click();
    await page.getByRole("link", { name: "Incident Log" }).click();
    await expect(page.getByRole("heading", { name: "Incident Log", level: 1 })).toBeVisible();
    await expect(page.locator(".topbar-tools .companion-launcher")).toHaveCSS("position", "static");
    await page.getByLabel("What happened?").fill("Fictional unwanted messages");
    await page.getByText("Add details (optional)").click();
    await page.getByLabel("What kind of incident?").selectOption("harassment");
    await page.getByLabel("Where did it happen? (optional)").fill("Fictional social platform");
    await page.getByRole("button", { name: "Save what happened" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved. You can return to this record anytime." })).toBeVisible();
    await expect(page.locator(".incident-log-item h3")).toHaveText(["Fictional unwanted messages"]);
    await expect(page.locator(".incident-log-item").getByText("Case: Fictional unwanted messages")).toBeVisible();
    await expect(page.locator(".incident-log-item").getByText("Fictional social platform")).toBeVisible();
    await expect(page.locator(".incident-log-item").getByText("Harassment")).toBeVisible();
    await page.getByRole("button", { name: "Edit incident" }).click();
    await page.getByRole("button", { name: "Delete incident", exact: true }).click();
    await page.getByRole("dialog", { name: "Delete this incident?" }).getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator(".incident-log-item h3")).toHaveText(["Fictional unwanted messages"]);
    await page.getByRole("button", { name: "Delete incident", exact: true }).click();
    await page.getByRole("dialog", { name: "Delete this incident?" }).getByRole("button", { name: "Delete incident" }).click();
    await expect(page.getByText("No incidents recorded yet.")).toBeVisible();
  } finally {
    const fresh = await context.request.post(`${api}/auth/login`, { headers, data: { email: user.email, password: user.password } });
    expect(fresh.status()).toBe(200);
    const deletion = await context.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${(await fresh.json()).access_token}` }, data: { password: user.password },
    });
    expect(deletion.status()).toBe(204);
  }
});

async function seed(request: APIRequestContext, token: string) {
  const auth = { Authorization: `Bearer ${token}` };
  const cases: string[] = [];
  for (const title of ["Fictional school chat case", "Fictional profile case"]) {
    const response = await request.post(`${api}/cases`, { headers: auth, data: { title } });
    expect(response.status()).toBe(201);
    cases.push((await response.json()).id);
  }
  const incidents = [
    [cases[0], "Fictional first message", "harassment", "2026-01-03T10:00:00Z"],
    [cases[1], "Fictional copied profile", "impersonation", "2026-02-14T10:00:00Z"],
    [cases[0], "Fictional repeated calls", "unwanted_contact", "2026-03-20T10:00:00Z"],
  ] as const;
  for (const [caseId, title, incident_type, occurred_at] of incidents) {
    const response = await request.post(`${api}/cases/${caseId}/incidents`, { headers: auth, data: { title, incident_type, occurred_at } });
    expect(response.status()).toBe(201);
  }
  return cases;
}

test("lists incidents across cases, filters them and links into the graph and vault", async ({ page, context }) => {
  const user = { email: `medusa-e2e-${randomUUID()}@example.org`, password: randomUUID(), display_alias: "Fictional Tester" };
  const registered = await registerFixture(context.request, `${api}/auth/register`, { headers, data: user });
  expect(registered.status()).toBe(201);
  const token = (await registered.json()).access_token as string;
  try {
    const [schoolCase] = await seed(context.request, token);
    // Registration through context.request already set the refresh cookie, so the session restores.
    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Welcome, Fictional Tester" })).toBeVisible();

    await page.locator(".module-nav").getByRole("button", { name: "Something happened", exact: true }).click();
    await page.getByRole("link", { name: "Incident Log" }).click();
    await expect(page.getByRole("heading", { name: "Incident Log", level: 1 })).toBeVisible();
    const filterPanel = page.locator(".incident-log-filters");
    await expect(filterPanel.getByLabel("Case")).toBeHidden();
    await filterPanel.getByText("Filter incidents").click();
    await expect(filterPanel.getByLabel("Case")).toBeVisible();
    await page.setViewportSize({ width: 1920, height: 1080 });
    const filterBoxes = await filterPanel.locator(".incident-log-filter-grid :is(input, select)").evaluateAll((controls) =>
      controls.map((control) => {
        const { left, right, top, bottom } = control.getBoundingClientRect();
        return { left, right, top, bottom };
      }),
    );
    for (let first = 0; first < filterBoxes.length; first += 1) {
      for (let second = first + 1; second < filterBoxes.length; second += 1) {
        const a = filterBoxes[first];
        const b = filterBoxes[second];
        expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBe(true);
      }
    }
    const titles = page.locator(".incident-log-item h3");
    await expect(titles).toHaveText(["Fictional repeated calls", "Fictional copied profile", "Fictional first message"]);
    await page.getByLabel("Find an incident").fill("copied");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(titles).toHaveText(["Fictional copied profile"]);
    const match = page.locator(".incident-log-item", { hasText: "Fictional copied profile" });
    await match.getByRole("button", { name: "Edit incident" }).click();
    await match.getByLabel("Platform (optional)").fill("Fictional chat");
    await match.getByRole("button", { name: "Save changes" }).click();
    await expect(match.getByText("Fictional chat", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(titles).toHaveCount(3);

    await page.getByLabel("Order").selectOption("oldest");
    await expect(titles.first()).toHaveText("Fictional first message");

    await filterPanel.getByLabel("Case").selectOption(schoolCase);
    await expect(titles).toHaveText(["Fictional first message", "Fictional repeated calls"]);

    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.getByLabel("Category").selectOption("impersonation");
    await expect(titles).toHaveText(["Fictional copied profile"]);

    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.getByLabel("From date").fill("2026-02-01");
    await page.getByLabel("To date").fill("2026-02-28");
    await expect(titles).toHaveText(["Fictional copied profile"]);
    await page.getByLabel("From date").fill("2026-03-01");
    await expect(page.getByRole("alert")).toHaveText("The start date must be on or before the end date.");

    await page.getByRole("button", { name: "Clear filters" }).click();
    const first = page.locator(".incident-log-item", { hasText: "Fictional first message" });
    await first.getByLabel("Review state").selectOption("reviewed");
    await expect(page.getByRole("status").filter({ hasText: "Review state saved." })).toBeVisible();
    await filterPanel.getByLabel("Review state").selectOption("reviewed");
    await expect(titles).toHaveText(["Fictional first message"]);

    await first.getByRole("link", { name: "See connections" }).click();
    await expect(page).toHaveURL(new RegExp(`/app/attack-chain\\?case=${schoolCase}&incident=`));
    // The linked incident is preselected, so its detail heading replaces the selection prompt.
    await expect(page.getByRole("heading", { name: "Fictional first message", level: 3 })).toBeVisible();
    await expect(page.getByText("Select an incident or relationship for supporting records and review options.")).toHaveCount(0);

    await page.goBack();
    await page.locator(".incident-log-item").first().getByRole("link", { name: "Open linked vault evidence" }).click();
    await expect(page).toHaveURL(/\/app\/vault\?incident=/);
    await expect(page.getByRole("heading", { name: "Evidence Vault" })).toBeVisible();
    const passphrase = `fictional-${randomUUID()}`;
    await page.getByLabel("Vault passphrase", { exact: true }).fill(passphrase);
    await page.getByLabel("Confirm vault passphrase").fill(passphrase);
    await page.getByRole("button", { name: "Create vault" }).click();
    await expect(page.getByText("Showing evidence linked to the selected incident.")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("No evidence has been added.")).toBeVisible();
    await page.getByRole("button", { name: "Show all evidence" }).click();
    await expect(page).toHaveURL(/\/app\/vault$/);
    await expect(page.getByText("Showing evidence linked to the selected incident.")).toHaveCount(0);

    await page.goto("/app/module/incident-log");
    await page.getByRole("combobox", { name: "Language" }).first().selectOption("si");
    await expect(page.getByRole("heading", { name: "සිදුවීම් පෙරන්න" })).toBeVisible();
    await expect(page.locator(".incident-log-item h3").first()).toHaveText("Fictional repeated calls");
  } finally {
    // The page's session restore rotates the registration session, so sign in again to clean up.
    const fresh = await context.request.post(`${api}/auth/login`, { headers, data: { email: user.email, password: user.password } });
    expect(fresh.status()).toBe(200);
    const deletion = await context.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${(await fresh.json()).access_token}` }, data: { password: user.password },
    });
    expect(deletion.status()).toBe(204);
  }
});
