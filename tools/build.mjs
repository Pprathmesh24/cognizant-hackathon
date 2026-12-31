// Builds the page shell and copies the unmodified runtime next to it.
import { cpSync, mkdirSync } from "node:fs";
import { build } from "vite";
const root = new URL("../", import.meta.url).pathname;
const out = `${root}apps/edge/public`;
// Vite empties the folder but keeps it, so a running dev server does not lose track of it.
await build({ configFile: `${root}apps/shell/vite.config.ts`, logLevel: "warn" });
const vendor = `${root}vendor/agentic-web/skills/agentify-website`;
cpSync(`${vendor}/runtime`, `${out}/runtime`, { recursive: true });
mkdirSync(`${out}/bridge`, { recursive: true });
cpSync(`${vendor}/templates/bridge/action-bridge.html`, `${out}/bridge/action-bridge.html`);
cpSync(`${root}apps/edge/static`, out, { recursive: true });
console.log("Built apps/edge/public");
