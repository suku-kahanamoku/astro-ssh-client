import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:14329";
export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  webServer: {
    command: "node tests/browser/server.mjs",
    url: baseURL + "/login",
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
  use: { baseURL, launchOptions: { executablePath: process.env.CHROME_BIN } },
});
