import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  use: {
    ...devices["Pixel 7"],
    baseURL: process.env.BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
  },
  // Matching tests share a demo seed until test-specific data is available.
  workers: 1,
});
