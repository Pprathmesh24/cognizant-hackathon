// What the first requests of a freshly started Worker cost in processor time, which is where a hosted copy is slowest.
//   node tools/cold.mjs [starts] [--top]     about 8 seconds a start; writes reports/cold.json
// It comes from the profiler on this computer: compare two versions with it, not one version with Cloudflare's 10 ms.
import { mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { startStack } from "./stack.mjs";

const root = new URL("../", import.meta.url).pathname, starts = Number(process.argv[2] ?? 5), seen = new Map();
const { Client, VOW } = await import("../tests/api/helpers.ts");
// A stand-in for an assistant's own address, where it publishes who it is.
const about = http.createServer((q, r) => { const at = `http://127.0.0.1:${about.address().port}`; r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ client_id: `${at}/client.json`, client_name: "Test Assistant", redirect_uris: [`${at}/back`], token_endpoint_auth_method: "none" })); });
await new Promise((r) => about.listen(0, "127.0.0.1", r)); const site = `http://127.0.0.1:${about.address().port}`;
const late = setTimeout(() => { console.error("Stopped: this took over three minutes."); process.exit(1); }, 180_000);
for (let n = 0; n < starts; n++) {
  const { stop } = await startStack({ fresh: true });
  try {
    const [target] = await (await fetch("http://127.0.0.1:9229/json")).json(), ws = new WebSocket(target.webSocketDebuggerUrl, { headers: { origin: "http://localhost" } }), waiting = new Map(); let id = 0;
    await new Promise((r, x) => { ws.onopen = r; ws.onerror = () => x(new Error("The profiler refused the connection.")); });
    ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); };
    const ask = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    await ask("Profiler.enable"); await ask("Profiler.setSamplingInterval", { interval: 100 });
    const cost = async (name, act) => {
      await ask("Profiler.start"); const out = await act(); const p = (await ask("Profiler.stop")).result.profile;
      const idle = new Set(p.nodes.filter((x) => ["(idle)", "(program)"].includes(x.callFrame.functionName)).map((x) => x.id));
      seen.set(name, [...(seen.get(name) ?? []), p.samples.reduce((t, s, i) => t + (idle.has(s) ? 0 : p.timeDeltas[i]), 0) / 1000]);
      if (process.argv.includes("--top")) {
        const of = new Map(p.nodes.map((x) => [x.id, x])), up = new Map(p.nodes.flatMap((x) => (x.children ?? []).map((c) => [c, x.id]))), self = new Map(), total = new Map(), add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v / 1000), called = (x) => `${of.get(x).callFrame.functionName || "(anonymous)"} ${of.get(x).callFrame.url.split("/").at(-1)}:${of.get(x).callFrame.lineNumber}`;
        p.samples.forEach((x, i) => { if (idle.has(x)) return; add(self, called(x), p.timeDeltas[i]); const on = new Set(); for (let y = x; y !== undefined; y = up.get(y)) on.add(called(y)); for (const k of on) add(total, k, p.timeDeltas[i]); });
        for (const [k, m] of [["self", self], ["total", total]]) console.log(name, k, [...m].sort((a, b) => b[1] - a[1]).slice(0, 28).map(([f, v]) => `${v.toFixed(2)} ${f}`));
      }
      return out;
    };
    const made = await cost("Start a wedding, first request", () => new Client(VOW).form("start_wedding", { partner_a: "Ida", partner_b: "Lou" }));
    const url = new URL(made.open), couple = new Client(url.origin);
    await cost("Sign in, first request", () => couple.post("/api/enter", { token: url.hash.replace("#enter=", "") }));
    await couple.post("/api/demo/replies", { wave: 3 });
    await cost("The couple's page data, first request", () => couple.state());
    await cost("The couple's page data, second request", () => couple.state());
    await cost("The caterer totals, first request", () => couple.act("get_meal_totals"));
    const asks = `${url.origin}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: `${site}/client.json`, redirect_uri: `${site}/back`, code_challenge: "a".repeat(43), code_challenge_method: "S256", resource: `${url.origin}/mcp` })}`;
    await cost("An assistant asks to read the plans, first request", async () => { const r = await fetch(asks, { headers: { cookie: [...couple.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } }); if (r.status !== 200) throw new Error(`The assistant page answered ${r.status}.`); return r.text(); });
    ws.close();
  } finally { stop(); await new Promise((r) => setTimeout(r, 800)); }
}
clearTimeout(late);
const middle = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)], round = (x) => Math.round(x * 10) / 10;
const rows = [...seen].map(([request, l]) => ({ request, starts, middle_ms: round(middle(l)), worst_ms: round(Math.max(...l)) }));
mkdirSync(`${root}reports`, { recursive: true }); writeFileSync(`${root}reports/cold.json`, JSON.stringify({ at: new Date().toISOString(), where: "this computer's profiler", rows }, null, 2));
console.table(rows);
// The language data that was once loaded on first use made the first of these almost three times the second.
const [one, two] = ["first", "second"].map((x) => rows.find((r) => r.request === `The couple's page data, ${x} request`).middle_ms), ok = one <= two * 2;
console.log(`${ok ? "PASS" : "FAIL"}  a new Worker's first page data costs ${one} ms and its second ${two} ms: no more than twice as much`); process.exit(ok ? 0 : 1);
