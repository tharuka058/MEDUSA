import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 360, height: 740 }, serviceWorkers:"block" });
test("privacy settings recover safely and calculator exits locally",async({page})=>{
  let unavailable=true, reject=false;
  const saved={discreet_mode:false,quick_exit_url:"https://example.org/",sensitive_notifications_enabled:false};
  const patches:unknown[]=[];
  const deletes:string[]=[];
  await page.route("**/api/v1/**",async route=>{
    const req=route.request(), path=new URL(req.url()).pathname;
    if(req.method()==="DELETE"){deletes.push(path);return route.fulfill({status:204});}
    if(path.endsWith("/auth/refresh"))return route.fulfill({json:{user:{id:"fixture",display_alias:"Nili",avatar_initials:"N"},access_token:"mock",expires_in:3600}});
    if(path.endsWith("/preferences")){
      if(unavailable)return route.fulfill({status:503,json:{}});
      if(req.method()==="PATCH"){
        patches.push(req.postDataJSON());
        if(reject)return route.fulfill({status:500,json:{}});
        Object.assign(saved,req.postDataJSON());
      }
      return route.fulfill({json:saved});
    }
    if(path.endsWith("/auth/sessions"))return route.fulfill({json:{items:[{id:"other",device_label:"Phone",created_at:"2026-05-01",current:false}],pagination:{next_cursor:null}}});
    return route.fulfill({json:[]});
  });
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await page.goto("/app/privacy");
  await expect(button("Retry")).toBeVisible();
  await expect(page.getByRole("switch")).toHaveCount(0);
  unavailable=false;
  await button("Retry").click();
  const discreet=page.getByRole("switch",{name:"Discreet mode"});
  await discreet.click();
  await expect(page).toHaveTitle("Workspace");
  expect(patches).toEqual([{discreet_mode:true}]);
  reject=true;
  await discreet.click();
  await expect(page.getByText(/Could not confirm this change/)).toBeVisible();
  await expect(discreet).toBeChecked();
  reject=false;
  await page.getByLabel("Website address").fill("http://example.org");
  await button("Save website").click();
  await expect(page.getByText(/Enter an HTTPS/)).toBeVisible();
  await page.getByLabel("Quick Exit destination").selectOption("https://www.wikipedia.org/");
  await expect(page.getByText("Privacy settings saved.")).toBeVisible();
  await page.getByLabel("Vault auto-lock").selectOption("1");
  await button("View active sessions").click();
  await button("End session").click();
  await page.getByRole("dialog").getByText("End session",{exact:true}).click();
  await expect.poll(()=>deletes.length).toBe(1);
  await button("Delete my account").click();
  await page.getByLabel("Current password").fill("fictional");
  await button("Review deletion").click();
  await page.getByRole("dialog").getByText("Cancel").click();
  expect(deletes).toEqual(["/api/v1/auth/sessions/other"]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
  await page.getByLabel("Quick Exit destination").selectOption("calculator");
  await button("Test Quick Exit").click();
  await button("Leave now").click();
  await expect(page).toHaveTitle("Calculator");
  for(const key of ["7","×","6","="])await button(key).click();
  await expect(page.locator("output")).toHaveText("42");
  expect(await page.evaluate(()=>localStorage.getItem("medusa-offline-signout"))).toBe("1");
});
test.describe("installed app",()=>{
  test.use({serviceWorkers:"allow"});
  test("calculator works from the cached offline page",async({page,context})=>{
    test.skip(process.env.MEDUSA_E2E_PWA !== "1","Requires the production service worker");
    await page.goto("/offline");
    await page.evaluate(async()=>{await navigator.serviceWorker.ready; localStorage.setItem("medusa-exit-calculator","1");});
    await page.reload();
    await context.setOffline(true);
    await page.getByRole("button",{name:"Quick Exit", exact:true}).click();
    await expect(page).toHaveTitle("Calculator");
    await page.getByRole("button",{name:"5",exact:true}).click();
    await expect(page.locator("output")).toHaveText("5");
  });
});
