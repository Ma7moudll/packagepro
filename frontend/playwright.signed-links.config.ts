import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  testMatch: "signed-links-browser.spec.ts",
  workers: 1,
  timeout: 120000,
  use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:3001" },
  webServer: {
    command: "NODE_OPTIONS=--max-old-space-size=2048 npm run dev",
    url: "http://localhost:3001",
    timeout: 180000,
    reuseExistingServer: false,
  },
});
