// A small photographer's agentic site, written by hand for tests. It knows nothing about Vow: only
// the official public files, the official bridge page and the official runtime.
import { readFileSync } from "node:fs";
import http from "node:http";
const VENDOR = new URL("../../vendor/agentic-web/skills/agentify-website/", import.meta.url);
const input = { type: "object", properties: {}, additionalProperties: false };
const actions = { version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools: ["list_free_saturdays"] };
const register = `export const registerActions = (actions) => actions.register({ name: "list_free_saturdays", effect: "read", description: "List the Saturdays still free next June.", inputSchema: ${JSON.stringify(input)}, availability: "bridge", callerOrigins: ["*"], execute: async () => ({ ok: true, text: "Free Saturdays: 5 June and 12 June 2027." }) });`;
const files = (broken) => ({
  "/": "<!doctype html><title>Foxglove Studio</title><h1>Foxglove Studio</h1>",
  "/agent-manifest.json": { brand: "Foxglove Studio", networks: [{ name: "foxglove_studio", front_man: "studio_desk", hocon: "./foxglove_studio.network.json", description: "Wedding photography." }], llm_router: { base_url: "https://openrouter.ai/api/v1", mock: false }, peer_policy: { mode: "open" }, actions },
  "/foxglove_studio.network.json": { llm_config: { model_name: "openai/gpt-5-mini" }, tools: [
    { name: "studio_desk", function: { description: "Answers questions about dates and packages.", parameters: { type: "object", properties: { request: { type: "string", description: "The request." } }, required: ["request"] } }, instructions: "Use website_list_free_saturdays for dates. Never invent a date.", tools: ["website_list_free_saturdays", ...(broken ? ["missing_agent"] : [])] },
    { name: "website_list_free_saturdays", toolbox: "website_list_free_saturdays" }] },
  "/site-actions.js": register,
  "/bridge/agent-manifest.json": { networks: [{ name: "foxglove_studio" }], actions: { version: 1, module: "./bridge-actions.js" } },
  "/bridge/bridge-actions.js": register,
});
export const outsideSite = ({ broken = false } = {}) => new Promise((ready) => {
  const all = files(broken);
  const server = http.createServer((q, r) => {
    const path = new URL(q.url, "http://x").pathname;
    let body = all[path];
    if (path === "/bridge/action-bridge.html") body = readFileSync(new URL("templates/bridge/action-bridge.html", VENDOR));
    if (/^\/runtime\/[\w./-]+$/.test(path) && !path.includes("..")) { try { body = readFileSync(new URL(`.${path}`, VENDOR)); } catch {} }
    const type = path.endsWith(".js") ? "text/javascript" : path.endsWith(".json") ? "application/json" : path.endsWith(".css") ? "text/css" : "text/html";
    r.writeHead(body === undefined ? 404 : 200, { "content-type": type, "access-control-allow-origin": "*" });
    r.end(body === undefined ? "" : typeof body === "object" && !Buffer.isBuffer(body) ? JSON.stringify(body) : body);
  }).listen(0, "127.0.0.1", () => ready({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() }));
});
