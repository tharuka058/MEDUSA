import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { registerFixture } from "./registerFixture";

const api = process.env.MEDUSA_E2E_API || "http://localhost:8000/api/v1";
const origin = process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173";
const headers = { Origin: origin, "X-MEDUSA-CSRF": "1" };
// Set only when the backend runs with MAIL_PROVIDER=file and its outbox is mounted here.
const outbox = process.env.MEDUSA_E2E_MAIL_DIR;
const acceptedMessage = /^(If an account uses that email, a reset link may arrive shortly\. Check your inbox and spam folder\.|Local test mode: no email is sent\. If the account exists, the reset link is available in the local developer output\.)$/;

test.setTimeout(120_000);

test("asks for a reset without revealing accounts and rejects a bad link", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await expect(page.getByText("does not unlock the Evidence Vault", { exact: false })).toBeVisible();
  await page.getByLabel("Email").fill(`medusa-e2e-nobody-${randomUUID()}@example.org`);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toHaveText(acceptedMessage);

  await page.goto("/reset-password");
  await expect(page.getByRole("alert")).toHaveText("This reset link is invalid, already used or expired. Request a new one.");
  await expect(page.getByRole("link", { name: "Request a new link" })).toBeVisible();

  await page.goto(`/reset-password#token=${"x".repeat(43)}`);
  await expect(page).toHaveURL(/\/reset-password$/);
  await page.getByLabel("New password", { exact: true }).fill("fictional maple river 42");
  await page.getByLabel("Confirm new password").fill("fictional maple river 24");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("alert")).toHaveText("The two passwords do not match.");
  await page.getByLabel("Confirm new password").fill("fictional maple river 42");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("alert")).toHaveText("This reset link is invalid, already used or expired. Request a new one.");
});

async function waitForLink(email: string) {
  for (let attempt = 0; attempt < 40; attempt++) {
    for (const name of (await readdir(outbox!)).filter((file) => file.endsWith(".json"))) {
      const message = JSON.parse(await readFile(join(outbox!, name), "utf8"));
      const link = message.to === email ? /\/reset-password#token=[\w-]+/.exec(message.body)?.[0] : undefined;
      if (link) return link;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("No reset message arrived in the development outbox.");
}

test("changes the password from an emailed link and signs out every session", async ({ page, context, browser }) => {
  test.skip(!outbox, "Needs MAIL_PROVIDER=file with the outbox mounted at MEDUSA_E2E_MAIL_DIR.");
  const user = { email: `medusa-e2e-${randomUUID()}@example.org`, password: randomUUID(), display_alias: "Fictional Tester" };
  const replacement = `fictional harbour lantern ${randomUUID().slice(0, 8)}`;
  let current: string = user.password;
  const registered = await registerFixture(context.request, `${api}/auth/register`, { headers, data: user });
  expect(registered.status()).toBe(201);
  const other = await browser.newContext({ baseURL: origin });
  try {
    // A second device that is signed in before the reset.
    const otherPage = await other.newPage();
    await otherPage.goto("/login");
    await otherPage.getByLabel("Email").fill(user.email);
    await otherPage.getByLabel("Password").fill(user.password);
    await otherPage.getByRole("button", { name: "Sign in" }).click();
    await expect(otherPage.getByRole("heading", { name: "Welcome, Fictional Tester" })).toBeVisible();

    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill(user.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByRole("status")).toHaveText(acceptedMessage);

    const link = await waitForLink(user.email);
    await page.goto(link);
    await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible();
    await expect(page).toHaveURL(/\/reset-password$/);
    await page.getByLabel("New password", { exact: true }).fill(replacement);
    await page.getByLabel("Confirm new password").fill(replacement);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("status")).toHaveText("Your password was changed. You were signed out on every device.");
    current = replacement;

    // The other device loses its session at the next refresh.
    await otherPage.reload();
    await expect(otherPage.getByRole("heading", { name: "Sign in" })).toBeVisible();

    // The link works once.
    await page.goto(link);
    await page.getByLabel("New password", { exact: true }).fill(`${replacement} again`);
    await page.getByLabel("Confirm new password").fill(`${replacement} again`);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("alert")).toHaveText("This reset link is invalid, already used or expired. Request a new one.");

    await page.goto("/login");
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill(user.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByLabel("Password").fill(replacement);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Welcome, Fictional Tester" })).toBeVisible();
  } finally {
    await other.close();
    const fresh = await context.request.post(`${api}/auth/login`, { headers, data: { email: user.email, password: current } });
    expect(fresh.status()).toBe(200);
    const deletion = await context.request.delete(`${api}/users/me`, {
      headers: { Authorization: `Bearer ${(await fresh.json()).access_token}` }, data: { password: current },
    });
    expect(deletion.status()).toBe(204);
  }
});
