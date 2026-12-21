import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const groups = [
  ["Something happened", "Check messages", "Evidence Vault", "Incident Log", "Connect incidents", "Prepare a report"],
  ["Check something", "Check a photo", "Check a fake profile", "Check before sharing"],
  ["Stay safer", "Privacy checklist", "If your details leak", "Learning Hub"],
  ["Get support", "Recovery Centre", "Trusted Circle", "Legal help"],
  ["Settings", "Privacy settings", "Optional features", "Offline tools"],
];
const routes = [
  "/app", "/app/detection", "/app/vault", "/app/module/incident-log", "/app/attack-chain", "/app/reports",
  "/app/module/deepfake-scan", "/app/module/impersonation-watch", "/app/module/identity-shield",
  "/app/module/account-monitor", "/app/module/exposure-response", "/app/module/learning-hub",
  "/app/recovery", "/app/module/trusted-circle", "/app/module/legal-resources",
  "/app/privacy", "/app/module/integrations", "/offline",
];

test("sidebar keeps all destinations, follows navigation and supports the mobile drawer", async ({page,context,baseURL})=>{
  test.setTimeout(150_000);
  const api=process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
  const headers={Origin:baseURL!, "X-MEDUSA-CSRF":"1"};
  const password=randomUUID();
  const email="sidebar-"+randomUUID()+"@example.org";
  const registration=await registerFixture(context.request,api+"/auth/register",{
    headers,data:{email,password,display_alias:"Fictional Tester"}
  });
  expect(registration.status()).toBe(201);
  try {
    const nav=page.locator(".module-nav");
    const expanded=nav.locator('[aria-expanded="true"]');
    const dashboard=nav.getByRole("link",{name:"Dashboard"});
    const toggle=(name:string)=>nav.getByRole("button",{name,exact:true});
    const exit=page.getByRole("button",{name:"Quick Exit",exact:true});
    const errors:string[]=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.goto("/app");
    await expect(dashboard).toHaveAttribute("aria-current","page");
    expect(await nav.locator("a").evaluateAll(links=>links.map(link=>link.getAttribute("href")))).toEqual(routes);
    await expect(nav.getByRole("link")).toHaveCount(4);
    await expect(nav.getByRole("button")).toHaveCount(4);
    await expect(toggle("Settings")).toHaveCount(0);
    await expect(expanded).toHaveCount(0);
    expect(await nav.evaluate(n=>n.scrollHeight<=n.clientHeight)).toBe(true);
    await toggle(groups[0][0]).focus();
    await page.keyboard.press("Tab");
    await expect(toggle(groups[1][0])).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(expanded).toHaveCount(1);
    await page.keyboard.press("Space");
    await expect(expanded).toHaveCount(0);
    let index=0;
    for(const [title,...links] of groups){
      if(title!=="Settings"){
        await toggle(title).click();
        await expect(expanded).toHaveCount(1);
      }
      await expect(nav.getByRole("link",{name:"Privacy settings"})).toBeInViewport();
      for(const name of links){
        const link=nav.getByRole("link",{name,exact:true});
        await link.click();
        await expect(page).toHaveURL(new URL(routes[++index],baseURL).href);
        await expect(exit).toBeVisible();
        if(name==="Offline tools") break;
        await expect(link).toHaveAttribute("aria-current","page");
        if(title==="Settings") await expect(expanded).toHaveCount(0);
        else await expect(toggle(title)).toHaveAttribute("aria-expanded","true");
      }
    }
    await expect(page.locator('a[href="tel:119"]').first()).toBeVisible();
    await expect(page.locator('a[href="tel:109"]').first()).toBeVisible();
    await page.goto("/app/reports");
    await expect(nav.locator('[aria-current="page"]')).toHaveText("Prepare a report");
    await page.reload();
    await expect(toggle("Something happened")).toHaveAttribute("aria-expanded","true");
    await expect(nav.locator('[aria-current="page"]')).toHaveText("Prepare a report");
    await dashboard.click();
    await expect(expanded).toHaveCount(0);
    await page.emulateMedia({reducedMotion:"reduce"});
    for(const [width,height] of [[1024,600],[768,600],[320,480],[640,320]]){
      await page.setViewportSize({width,height});
      if(width<=820) await page.getByRole("button",{name:"Open navigation"}).click();
      await expect(nav).toBeVisible();
      await expect(exit).toBeVisible();
      await toggle("Something happened").click();
      if(height>500) await expect(nav.getByRole("link",{name:"Offline tools"})).toBeInViewport();
      await nav.getByRole("link",{name:"Offline tools"}).scrollIntoViewIfNeeded();
      await expect(nav.getByRole("link",{name:"Offline tools"})).toBeInViewport();
      expect(await nav.evaluate(n=>n.scrollWidth<=n.clientWidth && n.clientHeight>0)).toBe(true);
      await toggle("Something happened").click();
      if(width<=820) await page.keyboard.press("Escape");
    }
    await page.getByRole("button",{name:"Open navigation"}).click();
    await nav.getByRole("link",{name:"Privacy settings"}).click();
    await expect(nav).toBeHidden();
    await page.getByRole("button",{name:"Open navigation"}).click();
    await expect(expanded).toHaveCount(0);
    await expect(nav.getByRole("link",{name:"Privacy settings"})).toHaveAttribute("aria-current","page");
    await page.route("https://www.google.com/**",route=>route.fulfill({contentType:"text/html",body:"<title>Exit</title>"}));
    await exit.click();
    await expect(page).toHaveTitle("Exit");
    expect(errors).toEqual([]);
  } finally {
    const login=await context.request.post(api+"/auth/login",{headers,data:{email,password}});
    const token=(await login.json()).access_token;
    const cleanup=await context.request.delete(api+"/users/me",{headers:{Authorization:"Bearer "+token},data:{password}});
    expect(cleanup.status()).toBe(204);
  }
});
