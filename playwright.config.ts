import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const windowsChrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const executablePath = existsSync(windowsChrome)
  ? windowsChrome
  : existsSync("/usr/bin/google-chrome")
    ? "/usr/bin/google-chrome"
    : existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : undefined;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  reporter: "line",
  use: {
    baseURL: "http://127.0.0.1:4179",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: executablePath ? { executablePath } : undefined,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 4179 --strictPort",
    // Require Vite to transform the root route module before starting browser
    // tests so cold route compilation is not misreported as application readiness.
    url: "http://127.0.0.1:4179/src/routes/__root.tsx",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
