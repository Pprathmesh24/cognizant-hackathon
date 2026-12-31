import { defineConfig } from "@playwright/test";
export default defineConfig({ testDir: "tests/browser", timeout: 45_000, expect: { timeout: 10_000 }, workers: 4, fullyParallel: true, reporter: "list", outputDir: ".test-output", use: { channel: process.env.BROWSER_CHANNEL ?? "chrome", actionTimeout: 8_000, viewport: { width: 1360, height: 900 }, screenshot: "only-on-failure" } });
