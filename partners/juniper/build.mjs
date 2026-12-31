// Puts this site's own files and the unmodified official runtime in one folder.
import { cpSync, rmSync } from "node:fs";
const here = import.meta.dirname, official = `${here}/../../vendor/agentic-web/skills/agentify-website`;
rmSync(`${here}/dist`, { recursive: true, force: true });
cpSync(`${here}/public`, `${here}/dist`, { recursive: true });
cpSync(`${official}/runtime`, `${here}/dist/runtime`, { recursive: true });
cpSync(`${official}/templates/bridge/action-bridge.html`, `${here}/dist/bridge/action-bridge.html`);
console.log("Built partners/juniper/dist");
