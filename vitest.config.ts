import { defineConfig } from "vitest/config";
// API files run one at a time: some of them write to the database file directly to move the clock,
// which must not happen while another file is in the middle of a request.
export default defineConfig({ test: { fileParallelism: false, testTimeout: 20_000, exclude: ["**/node_modules/**", "tests/browser/**", "vendor/**"] } });
