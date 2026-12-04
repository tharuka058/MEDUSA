import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  use: {
    baseURL: process.env.MEDUSA_E2E_FRONTEND || "http://localhost:5173",
    channel: process.env.MEDUSA_E2E_BROWSER || undefined,
    trace: "off",
    screenshot: "off",
    video: "off",
  },
});
