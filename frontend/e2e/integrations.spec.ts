import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const headers = { Origin: origin, "X-MEDUSA-CSRF": "1" };

test.setTimeout(120_000);

test("shows each integration's consent state and turns them off after confirmation", async ({ page, context }) => {
  const user = { email: `medusa-e2e-${randomUUID()}@example.org`, password: randomUUID(), display_alias: "Fictional Tester" };
  const registered = await registerFixture(context.request, `${api}/auth/register`, { headers, data: user });
  expect(registered.status()).toBe(201);
  const token = (await registered.json()).access_token as string;
  const auth = { Authorization: `Bearer ${token}` };
  try {
    const synced = await context.request.post(`${api}/cases`, { headers: auth, data: { title: "Fictional synced case", storage_mode: "metadata_sync" } });
    const syncedId = (await synced.json()).id as string;
    expect((await context.request.post(`${api}/consent`, { headers: auth, data: {
      case_id: syncedId, scope: "metadata_sync", purpose: "Fictional metadata sync", provider_disclosed: "medusa_postgres",
      granted: true, policy_version: "vault-v1",
    } })).status()).toBe(201);
    expect((await context.request.post(`${api}/cases`, { headers: auth, data: { title: "Fictional local case" } })).status()).toBe(201);

    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Welcome, Fictional Tester" })).toBeVisible();
    await page.getByRole("link", { name: "Optional features" }).click();
    await expect(page.getByRole("heading", { name: "Optional features", level: 1 })).toBeVisible();
    await expect(page.getByText("MEDUSA does not contact social networks, police or emergency services for you.", { exact: false })).toBeVisible();

    const external = page.locator("section", { has: page.getByRole("heading", { name: "Get a second opinion" }) });
    await expect(external.locator(".integration-state")).toHaveText("Unavailable");
    await expect(external.getByText(/You can still check messages/)).toBeVisible();
    await expect(external.getByRole("button", { name: /Allow second opinions/ })).toHaveCount(0);

    const sync = page.locator("section", { has: page.getByRole("heading", { name: "Save evidence details" }) });
    await expect(sync.getByRole("switch")).toHaveCount(0);
    await sync.getByRole("button",{name:"Manage cases"}).click();
    await expect(sync.locator(".integration-state")).toHaveText("On");
    const syncedRow = sync.locator("li", { hasText: "Fictional synced case" });
    const localRow = sync.locator("li", { hasText: "Fictional local case" });
    await syncedRow.getByRole("switch", { name: "Turn off for this case" }).click();
    await expect(syncedRow.getByText("Details already saved in your account", { exact: false })).toBeVisible();
    await syncedRow.getByRole("button", { name: "Cancel" }).click();
    await expect(sync.locator(".integration-state")).toHaveText("On");
    await syncedRow.getByRole("switch", { name: "Turn off for this case" }).click();
    await syncedRow.getByRole("button", { name: "Turn off", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "New details for this case will stay on this device." })).toBeVisible();
    await expect(sync.locator(".integration-state")).toHaveText("Off");
    // The page's session restore rotated the registration session, so check the server with a fresh one.
    const fresh = await context.request.post(`${api}/auth/login`, { headers, data: { email: user.email, password: user.password } });
    auth.Authorization = `Bearer ${(await fresh.json()).access_token}`;
    const caseState = await context.request.get(`${api}/cases/${syncedId}`, { headers: auth });
    expect((await caseState.json()).storage_mode).toBe("device_only");

    await localRow.getByRole("switch", { name: "Turn on for this case" }).click();
    await localRow.getByRole("button", { name: "Turn on", exact: true }).click();
    await expect(localRow.getByRole("switch", { name: "Turn off for this case" })).toBeVisible();

    const history = page.locator("details", {hasText:"Your permissions"});
    await history.locator("summary").click();
    await expect(history.locator("li", { hasText: "Fictional synced case" }).getByText("Withdrawn")).toBeVisible();
    await expect(history.locator("li", { hasText: "Fictional local case" }).getByRole("button", { name: "Remove permission" })).toBeVisible();

    const library = page.locator("section", { has: page.getByRole("heading", { name: "Read without internet" }) });
    await expect(library.locator(".integration-state")).toHaveText("Not saved");
    const pack = await (await context.request.get(`${api}/public-library?language=si`)).json();
    await page.evaluate(async (saved) => {
      const cache = await caches.open("medusa-public-library-v2");
      await cache.put("/public-library/si.json", new Response(JSON.stringify({ ...saved, saved_at: "2026-12-01T00:00:00Z" }),
        { headers: { "Content-Type": "application/json" } }));
      // A pack in the retired format is removed rather than shown.
      await (await caches.open("medusa-public-reference-v1")).put("/public-reference/si.json", new Response("{}"));
    }, pack);
    await page.reload();
    await expect(library.locator(".integration-state")).toHaveText("Saved");
    const sinhala = library.locator("li", { hasText: "Sinhala" });
    await expect(sinhala.getByText("Content last updated")).toBeVisible();
    expect(await page.evaluate(() => caches.has("medusa-public-reference-v1"))).toBe(false);
    await sinhala.getByRole("button", { name: "Remove from this device" }).click();
    await sinhala.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(library.locator(".integration-state")).toHaveText("Not saved");
    expect(await page.evaluate(async () => Boolean(await (await caches.open("medusa-public-library-v2")).match("/public-library/si.json")))).toBe(false);

    await external.getByRole("link", { name: "Check a message" }).click();
    await page.getByText("Change saving or language (optional)", { exact: true }).click();
    await expect(page.getByText("External analysis is unavailable.", { exact: false })).toBeVisible();
  } finally {
    const fresh = await context.request.post(`${api}/auth/login`, { headers, data: { email: user.email, password: user.password } });
    expect(fresh.status()).toBe(200);
    const deletion = await context.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${(await fresh.json()).access_token}` }, data: { password: user.password },
    });
    expect(deletion.status()).toBe(204);
  }
});

test("compact case management hides names and searches all pages",async({page})=>{
  await page.setViewportSize({width:360,height:740});
  const cases=Array.from({length:14},(_,i)=>({case_id:"fixture-"+i,case_title:"Private title "+i,enabled:false,synced_references:0}));
  let discreet=false;
  await page.route("**/api/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith("/auth/refresh"))return route.fulfill({json:{user:{id:"fixture",display_alias:"Anu",avatar_initials:"A"},access_token:"mock",expires_in:3600}});
    if(path.endsWith("/preferences"))return route.fulfill({json:{discreet_mode:discreet,quick_exit_url:"https://example.org/"}});
    if(path.endsWith("/integrations"))return route.fulfill({json:{external_ai:{available:false,enabled:false,active_consents:[]},metadata_sync:{cases}}});
    const items=path.endsWith("/cases")?cases.map((c,i)=>({id:c.case_id,created_at:"2026-05-04",case_code:"MD-"+(1000+i)})):[];
    return route.fulfill({json:{items,pagination:{next_cursor:null}}});
  });
  for(const lang of ["en","si","ta"]){
    if(lang==="en") await page.goto("/app/module/integrations");
    else {
      await page.evaluate(l=>localStorage.setItem("medusa-language",l),lang);
      await page.reload();
    }
    await expect(page.locator("html")).toHaveAttribute("lang",lang);
    const panel=page.locator('[aria-labelledby="sync-heading"]');
    await expect(panel.locator("button[aria-expanded]")).toBeVisible();
    await expect(panel.getByRole("switch")).toHaveCount(0);
    await panel.locator("button[aria-expanded]").click();
    await expect(panel.getByRole("switch")).toHaveCount(5);
    await expect(panel.getByText(/MD-1000/)).toHaveCount(0);
    if(!discreet){
      await panel.getByText("Load more").click();
      await expect(panel.getByRole("switch")).toHaveCount(10);
      await panel.getByRole("searchbox").fill("Private title 13");
    }else{
      await expect(page.locator("body")).not.toContainText("Private title");
      await panel.getByRole("searchbox").fill("14");
    }
    await expect(panel.getByRole("switch")).toHaveCount(1);
    await panel.getByRole("switch").click();
    await expect(panel.locator(".integration-confirm")).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
    discreet=true;
  }
});

test("groups permissions without exposing internal labels or losing individual controls",async({page})=>{
  await page.setViewportSize({width:360,height:740});
  const receipts=["local_rules","local_rules","medusa_cpu_image","medusa_postgres"].map((provider,i)=>({
    id:"receipt"+i, provider_disclosed:provider, case_id:i<2?null:"76a41e47", granted:true,
    scope:i<2?"ai_text_analysis":i===2?"ai_image_screening":"metadata_sync",
    granted_at:"2026-12-21T10:0"+i+":00Z", revoked_at:null as string|null,purpose:""
  }));
  await page.route("**/api/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith("/auth/refresh"))return route.fulfill({json:{user:{id:"fixture",display_alias:"Anu",avatar_initials:"A"},access_token:"mock",expires_in:3600}});
    if(path.endsWith("/preferences"))return route.fulfill({json:{discreet_mode:true,quick_exit_url:"https://example.org/"}});
    if(path.endsWith("/integrations"))return route.fulfill({json:{external_ai:{available:false,enabled:false,active_consents:[]},metadata_sync:{cases:[{case_id:"76a41e47",case_title:"Private name",enabled:true}]}}});
    if(path.endsWith("/receipt0/revoke")) {receipts[0].revoked_at=new Date().toISOString();return route.fulfill({json:receipts[0]});}
    return route.fulfill({json:{items:receipts,pagination:{next_cursor:null}}});
  });
  await page.goto("/app/module/integrations");
  await page.getByText("Your permissions",{exact:true}).click();
  await expect(page.locator(".sharing-settings")).not.toContainText(/metadata|sync\b|server|local_rules|medusa_postgres|medusa_cpu_image|SHA-256|#76a41e47/i);
  const list=page.locator(".permission-list");
  await expect(list.locator("li")).toHaveCount(3);
  await list.getByText("View choices").click();
  await expect(list).not.toContainText(/local_rules|medusa_|76a41e47|Private name/);
  const group=list.locator("details");
  const buttons=group.getByRole("button",{name:"Remove permission"});
  await expect(buttons).toHaveCount(2);
  await buttons.first().click();
  await expect(group.getByText("Withdrawn")).toBeVisible();
  await expect(buttons).toHaveCount(1);
});
