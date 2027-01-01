// An incident from start to finish, offline: a service changes under us, we notice, find the cause, leave only that service alone,
// suggest a repair, and recover after the couple approves. Everything is invented. No model is asked and nothing outside is contacted.
//   node tools/incident.mjs        about 20 seconds; writes reports/incident.json
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeBatch, readBatch } from "../packages/ops/allow.mjs";
import { analyse } from "../packages/ops/analyse.mjs";
import { changingService } from "../tests/fixtures/changing-service.mjs";
import { pretendCloudflare } from "../tests/fixtures/pretend-cloudflare.mjs";
import { startStack } from "./stack.mjs";
const root = new URL("../", import.meta.url).pathname, checks = [], timeline = [], began = Date.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (what, detail) => timeline.push({ after_ms: Date.now() - began, what, ...(detail ? { detail } : {}) });
const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, ...(detail !== undefined ? { detail } : {}) }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` ${JSON.stringify(detail)}`}`); };
const flowers = await changingService(), other = await changingService(), { stop } = await startStack({ fresh: true });
try {
  const { newWedding, connectCaterer, Client, JUNIPER } = await import("../tests/api/helpers.ts");
  const sql = (q, ...v) => { const dir = `${root}apps/edge/.wrangler/test-state/v3/d1/miniflare-D1DatabaseObject/`, db = new DatabaseSync(dir + readdirSync(dir).find((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite"), { timeout: 5000 }); try { const s = db.prepare(q); return /^SELECT/i.test(q) ? s.all(...v) : s.run(...v); } finally { db.close(); } };
  const add = async (c, url) => { const { id } = await c.post("/api/service/discover", { url, consent: true }); await c.post("/api/service/draft", { id }); const s = (await c.state()).outside.find((x) => x.id === id); await c.post("/api/service/approve", { id, hash: s.approval }); return (await c.state()).outside.find((x) => x.id === id); };
  const price = (s, args = { event_date: "2027-06-12", table_centres: 10 }) => [s.tools.find((t) => /quote_flowers|price_arrangements/.test(t.remote)).name, args];
  const [one, two] = await Promise.all([newWedding("Ida", "Lou"), newWedding("Noor", "Eli")]), [a, b] = await Promise.all([add(one.couple, flowers.url), add(two.couple, flowers.url)]), healthy = await add(one.couple, other.url);
  const slot = (h) => createHash("sha256").update(h).digest("hex").slice(0, 12), schema = sql("SELECT contract_hash h FROM connections WHERE id = ?", a.id)[0].h.slice(0, 12), hour = (back) => new Date(Date.now() - back * 3_600_000).toISOString().slice(0, 13);
  // Six quiet hours before now, written in as invented history: about one call in fifty failing.
  for (let h = 1; h <= 6; h++) for (const x of [flowers.host, other.host]) { sql("INSERT INTO ops_counters VALUES (?, 'connector_call', ?, 'local', ?, 'ok', 8, 700)", hour(h), slot(x), schema); if (h === 3) sql("INSERT INTO ops_counters VALUES (?, 'connector_call', ?, 'local', ?, 'unreachable', 1, 8000)", hour(h), slot(x), schema); }
  const look = () => { const made = makeBatch(sql("SELECT * FROM ops_counters ORDER BY hour, slot, outcome"), "synthetic"), read = readBatch(made.text); if (!read.ok) throw new Error(read.why); return { ...made, result: analyse(read.batch) }; };
  for (const [w, s] of [[one, a], [two, b], [one, healthy]]) await w.couple.act(...price(s)); await wait(150);
  check("a quiet day raises nothing", look().result.incidents.length === 0, look().result.incidents); step("Baseline: six invented quiet hours, then real calls that work");

  flowers.breakIt(); const from = flowers.calls.asked; step("Injected: the florist's new version renames a tool and a field");
  const answers = []; for (const [w, s] of [[one, a], [two, b]]) for (let i = 0; i < 8; i++) answers.push((await w.couple.act(...price(s))).reason);
  for (let i = 0; i < 4; i++) await one.couple.act(...price(healthy)); await wait(150);
  const sent = flowers.calls.asked - from; check("the failing service is asked at most three times per wedding, then left alone", sent === 6, { sent, attempts: 16 }); step("Isolated after three faults each", { attempts: 16, reached_the_service: sent });
  const found = look(), inc = found.result.incidents; step("Analysed the counters", inc);
  check("the analysis finds that one service and nothing else", inc.length === 1 && found.key.c[inc[0].where] === slot(flowers.host) && found.result.healthy.length === 1, inc);
  check("it ties the fault to the service's new tools, not to our release", inc[0]?.likely_cause === "the service changed what it offers" && inc[0].new_schema.length === 1 && !inc[0].new_release.length, inc[0]);
  check("what the analyser received holds only labels and counts", !/127\.0|flower|Ida|Noor|[0-9a-f]{12}/i.test(found.text), found.text.slice(0, 200));

  const state = await one.couple.state(), paused = state.outside.find((s) => s.id === a.id); await connectCaterer(one.couple); const asked = await one.couple.act("prepare_meal_request"), quote = await new Client(JUNIPER).shared("quote_menu", {}, asked.sly_data);
  check("everything else in the wedding still works", (await one.couple.act(...price(healthy))).ok && quote.ok && state.guests.length > 200, { quote: quote.reason });
  check("a repair is suggested and nothing is switched on", paused.status === "review" && paused.repair[0]?.remote === "price_arrangements" && !(await one.couple.act(...price(paused, { event_date: "2027-06-12", centrepieces: 10 }))).ok, paused.repair); step("Suggested", paused.repair);
  await one.couple.post("/api/service/draft", { id: a.id }); const draft = (await one.couple.state()).outside.find((s) => s.id === a.id);
  const wrong = await one.couple.post("/api/service/approve", { id: a.id, hash: "0".repeat(64) }), stranger = await new Client(one.origin).post("/api/service/approve", { id: a.id, hash: draft.approval }); check("a wrong version, or anyone but the couple, cannot approve it", !wrong.ok && !stranger.ok);
  const yes = await one.couple.post("/api/service/approve", { id: a.id, hash: draft.approval }), fixed = (await one.couple.state()).outside.find((s) => s.id === a.id), works = await one.couple.act(...price(fixed, { event_date: "2027-06-12", centrepieces: 10 }));
  check("after the couple approves that exact version, a real quote comes back", yes.ok && works.ok && works.answer.total === "£380.00", works); step("Approved by the couple, checked against the live service, and working");
  check("the other wedding is still waiting for its own couple", (await two.couple.state()).outside[0].status === "review");
  // The next hour. The clock is moved by moving the counts.
  sql("DELETE FROM ops_counters WHERE hour < ?", hour(0)); sql("UPDATE ops_counters SET hour = ?", hour(1)); for (let i = 0; i < 6; i++) await one.couple.act(...price(fixed, { event_date: "2027-06-12", centrepieces: 10 })); await wait(150);
  check("the next hour is quiet again", look().result.incidents.length === 0, look().result.incidents); step("Recovered");

  // Operations going missing must not be felt by anyone.
  const time = async () => { const t = []; for (let i = 0; i < 9; i++) { const f = performance.now(); if (!(await one.couple.act(...price(healthy))).ok) return Infinity; t.push(performance.now() - f); } return t.sort((x, y) => x - y)[4]; };
  const withIt = await time(); sql("ALTER TABLE ops_counters RENAME TO gone"); const without = await time(); sql("ALTER TABLE gone RENAME TO ops_counters");
  check("losing the counters slows and breaks nothing", without < withIt + 50, { median_ms_with: Math.round(withIt), median_ms_without: Math.round(without) });
  const good = JSON.parse(found.text), forged = [{ ...good, counters: [...good.counters, good.counters[0]] }, { ...good, approve: true }, { ...good, counters: [{ ...good.counters[0], slot: "Ida" }] }]; check("a repeated or forged batch is refused whole", forged.every((f) => !readBatch(JSON.stringify(f)).ok));

  // If the cause had been our own release, the way back is the release tool, and it too waits for a yes.
  const { act, plan } = await import("./release.mjs"), { mkdtempSync, readFileSync } = await import("node:fs"), dir = mkdtempSync(`${root}.deploy/rehearsal-`), who = { env: "staging", account: "a".repeat(32), subdomain: "example-owner" }, cloud = pretendCloudflare(), st = () => { try { return JSON.parse(readFileSync(`${dir}/staging.json`, "utf8")); } catch { return null; } };
  const go = (what, source, code) => act(what, { ...who, dir, source, run: cloud.run, smoke: async () => ({ ok: true }), gate: () => ({ ok: true }), log: () => {}, approve: code ?? plan(what, { ...who, state: st(), source }).approval });
  await go("deploy", "one"); const was = cloud.workers.get("stg-vow").current; await go("deploy", "two"); const refused = await go("rollback", "two", "no").then(() => false, () => true), back = await go("rollback", "two");
  check("a bad release goes back only after a yes, rehearsed on a pretend Cloudflare", refused && back.ok && cloud.workers.get("stg-vow").current === was); (await import("node:fs")).rmSync(dir, { recursive: true });
  const asks = await (await fetch("http://127.0.0.1:8799/log")).json(); check("no model was asked at any point", asks.length === 0, asks.length);
  const log = (await one.couple.state()).events.filter((e) => /^service_/.test(e.kind)).reverse().map((e) => ({ at: e.at, kind: e.kind, detail: e.detail }));
  mkdirSync(`${root}reports`, { recursive: true }); writeFileSync(`${root}reports/incident.json`, JSON.stringify({ at: new Date().toISOString(), kind: "simulated: our own florist, changed on purpose, on this computer", model_calls: asks.length, checks, timeline, analysis: found.result, batch_as_sent: good, what_the_couple_can_see: log, first_and_last_answers: [answers[0], answers[2], answers[3]] }, null, 2));
} finally { stop(); flowers.close(); other.close(); }
process.exit(checks.length === 15 && checks.every((c) => c.ok) ? 0 : 1);
