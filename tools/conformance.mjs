// Runs the official, unmodified checker on every kind of site, several at a time.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
const root = new URL("../", import.meta.url).pathname;
const VOW = "http://vow.localhost:8787";
const send = async (base, path, body, cookie = "") => { const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json", origin: base, cookie }, body: JSON.stringify(body) }); return { json: await r.json(), cookie: r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("s=")) }; };

// A wedding with an approved separate travel site, built through the same calls the page makes.
async function wedding(placement) {
  const { json } = await send(VOW, "/api/form/start_wedding", { args: { partner_a: "Check", partner_b: "Site" } });
  const { origin, hash } = new URL(json.open);
  const { cookie } = await send(origin, "/api/enter", { token: hash.slice(7) });
  if (placement === "service" || placement === "helper") return await grown(origin, cookie, placement);
  if (!placement) return { origin };
  await send(origin, "/api/demo/replies", { wave: 3 }, cookie);
  await send(origin, "/api/suggestion", { keys: ["stay", "arrivals"], choice: "explore", placement }, cookie);
  await send(origin, "/api/draft", {}, cookie);
  const { proposal } = await (await fetch(`${origin}/api/state`, { headers: { cookie } })).json();
  const made = (await send(origin, "/api/proposal/approve", { id: proposal.id, hash: proposal.hash }, cookie)).json;
  if (!made.staged) return { origin };
  await send(origin, "/api/site/activate", { label: made.label, passed: true }, cookie);
  return { origin, portal: made.url };
}
/** Two more ways a wedding's network can differ: an outside service in use, and someone helping with pick-ups for a day. */
async function grown(origin, cookie, what) {
  const state = async () => (await fetch(`${origin}/api/state`, { headers: { cookie } })).json(), must = (r) => { if (!r.json.ok) throw new Error(`${what}: ${r.json.reason}`); return r.json; };
  if (what === "service") {
    const { id } = must(await send(origin, "/api/service/discover", { url: "http://florist.localhost:8792/mcp", consent: true }, cookie)); must(await send(origin, "/api/service/draft", { id }, cookie));
    must(await send(origin, "/api/service/approve", { id, hash: (await state()).outside[0].approval }, cookie));
  } else {
    const { Client, COACHES } = await import("../tests/api/helpers.ts"), couple = new Client(origin); for (const c of cookie.split("; ")) { const [k, ...v] = c.split("="); couple.cookies.set(k, v.join("=")); }
    const q = await new Client(COACHES).shared("quote_group_travel", {}, { ...(await couple.act("prepare_guest_requests")).sly_data, event_ref: origin }); await couple.act("save_partner_answers", {}, q.sly_data); must(await send(origin, "/api/pass", { name: "Noah", hours: 24 }, cookie));
  }
  return { origin };
}
const [plain, inside, apart, service, helper] = await Promise.all([wedding(), wedding("internal"), wedding("external"), wedding("service"), wedding("helper")]);
const sites = { "Vow": VOW, "Wedding": plain.origin, "Wedding with helper inside": inside.origin, "Wedding with linked travel site": apart.origin, "Wedding with outside service": service.origin, "Wedding with pick-up helper": helper.origin, "Generated travel site": apart.portal, "Lantern Rooms": "http://lantern-rooms.localhost:8787", "Meridian Coaches": "http://meridian-coaches.localhost:8787", "Fennimore House": "http://fennimore-house.localhost:8787", "Fox and Fern": "http://fox-and-fern.localhost:8787", "Juniper & Rye": "http://juniper.localhost:8790" };
// The checker's local mode accepts only plain "localhost". Each site is therefore served on its
// own localhost port. The forwarder swaps the site's own address in text and changes nothing else.
const front = (target) => new Promise((ready) => {
  const inner = new URL(target);
  const server = http.createServer(async (q, r) => {
    const chunks = []; for await (const c of q) chunks.push(c);
    const outer = `http://localhost:${server.address().port}`;
    const headers = { ...q.headers, host: inner.host, "accept-encoding": "identity" };
    if (headers.origin === outer) headers.origin = inner.origin;
    const forward = http.request({ host: "127.0.0.1", port: inner.port, path: q.url, method: q.method, headers }, async (a) => {
      const parts = []; for await (const c of a) parts.push(c);
      let body = Buffer.concat(parts);
      if (/json|html|javascript/.test(a.headers["content-type"] ?? "")) body = Buffer.from(body.toString("utf8").replaceAll(inner.origin, outer));
      const h = { ...a.headers }; delete h["transfer-encoding"]; delete h["content-length"];
      r.writeHead(a.statusCode, h); r.end(body);
    });
    forward.on("error", () => { r.writeHead(502); r.end(); });
    forward.end(Buffer.concat(chunks));
  }).listen(0, "localhost", () => ready(`http://localhost:${server.address().port}`));
});
const check = async (name, real) => { const url = await front(real); return run(name, url, real); };
// The checker looks for an installed Chrome. In our Docker image the browser is Playwright's own, so it is named.
const browser = process.env.BROWSER_CHANNEL === "chromium" ? ["--chrome", (await import("@playwright/test")).chromium.executablePath()] : [];
const reports = `${root}reports/conformance/`;
rmSync(reports, { recursive: true, force: true }); mkdirSync(reports, { recursive: true });
const checker = (url, more) => new Promise((done) => {
  const child = spawn("node", [`${root}vendor/agentic-web/conformance/check_site.mjs`, `${url}/`, "--local-site", "--scripted-only", ...browser, ...more], { env: { ...process.env, NO_COLOR: "1" } });
  let out = "", err = "";
  child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (err += d));
  // "close", not "exit": only then has all the output arrived.
  child.on("close", (code) => done({ code, out, err }));
});
/** One run, kept whole. The checker's own JSON is the record; the text is what it prints. */
async function run(name, url, real) {
  const file = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, ""), from = Date.now();
  const { code, out, err } = await checker(url, ["--json"]);
  let report = null; try { report = JSON.parse(out); } catch { /* kept as text below */ }
  writeFileSync(`${reports}${file}.json`, report ? JSON.stringify(report, null, 2) : JSON.stringify({ unreadable: true, out }));
  writeFileSync(`${reports}${file}.log`, err);
  return { name, url: real, code, seconds: Math.round((Date.now() - from) / 1000), report, file: `${file}.json`, out: out + err };
}
const only = process.argv.slice(2);
const queue = Object.entries(sites).filter(([n]) => !only.length || only.includes(n)), results = [];
await Promise.all([1, 2, 3, 4, 5].map(async () => { for (let next; (next = queue.shift()); ) results.push(await check(...next)); }));
const found = (r, level) => (r.report?.checks ?? []).filter((x) => x.status === level).map((x) => ({ code: x.code, title: x.title, messages: x.findings.filter((f) => f.status === level).map((f) => f.message) }));
const index = results.sort((a, b) => a.name.localeCompare(b.name)).map((r) => ({ site: r.name, url: r.url, exit: r.code, passed: r.code === 0 && r.report?.checks?.length > 0, seconds: r.seconds, warnings: found(r, "warn"), failures: found(r, "fail"), skipped: found(r, "skip"), report: `conformance/${r.file}` }));
writeFileSync(`${root}reports/conformance.json`, JSON.stringify({ at: new Date().toISOString(), checker: "vendor/agentic-web/conformance, unmodified", mode: "--local-site --scripted-only: no real model was asked", sites: index }, null, 2));
for (const [i, r] of index.entries()) console.log(`${r.passed ? "PASS" : "FAIL"}  ${r.site}  warnings: ${r.warnings.map((w) => w.code).join(" ") || "none"}  skipped: ${r.skipped.map((w) => w.code).join(" ") || "none"}${r.passed ? "" : `\n${results[i].out.slice(-3000)}`}`);
process.exit(index.length > 0 && index.every((r) => r.passed) ? 0 : 1);
