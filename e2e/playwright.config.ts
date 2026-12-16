import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.BASE_URL ?? "http://127.0.0.1:3100";

export default defineConfig({
  testDir: ".",
  outputDir: "../node_modules/.cache/yoyo-playwright",
  use: {
    ...devices["Pixel 7"],
    baseURL,
    trace: "off",
    launchOptions: { executablePath: process.env.CHROMIUM_EXECUTABLE },
  },
  webServer: process.env.BASE_URL ? undefined : {
    command: "npm run dev",
    url: `${baseURL}/health`,
    env: { PORT: "3100", HOST: "127.0.0.1", DATABASE_URL: "", PUBLIC_ORIGIN: "" },
    timeout: 60_000,
  },
  workers: 1,
});
