import { setTimeout } from "node:timers/promises";
import type { APIRequestContext } from "@playwright/test";

/** Keep fictional account creation within the real API's per-IP quota. */
export async function registerFixture(request: APIRequestContext, url: string, options: {
  headers: Record<string, string>;
  data: { email: string; password: string; display_alias: string };
}) {
  const response = await request.post(url, options);
  if (response.status() !== 429) return response;

  const retryAfter = Number(response.headers()["retry-after"]);
  if (!Number.isInteger(retryAfter) || retryAfter < 1 || retryAfter > 60) return response;
  await response.dispose();
  await setTimeout(retryAfter * 1000 + 1000);
  return request.post(url, options);
}
