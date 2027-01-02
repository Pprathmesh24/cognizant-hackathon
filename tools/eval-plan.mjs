// Is a paid evaluation ready, and what would each stage cost? It sends nothing and shows no key.
//   npm run eval:ready        after npm run evals, whose counts of calls and text it uses
import { existsSync, readFileSync } from "node:fs";
import { PRICES_READ_ON, PROVIDERS } from "../packages/genesis/src/providers.ts";
import { readiness } from "./env-local.mjs";
import { spentOn, STAGES, target } from "./paid.mjs";
const root = new URL("../", import.meta.url).pathname, load = (f) => (existsSync(root + f) ? JSON.parse(readFileSync(root + f, "utf8")) : null);

/**
 * From a scripted run: the characters each case really sent, as tokens. A real model takes more turns than the script and
 * writes more, so the expected figure assumes both. `most` is the worst that the site's own limits allow, and is what the
 * run's own ceiling should never have to reach.
 */
export const ASSUME = { more_calls: 2, tokens_per_estimated: 1.15, written_per_call: 450, kept_share: 0.5 };
export function estimate(rows, price, limits = { tokens: 160_000, output_share: 0.15 }) {
  const n = rows.length, calls = Math.ceil(rows.reduce((s, r) => s + r.model_calls, 0) * ASSUME.more_calls), input = Math.ceil(rows.reduce((s, r) => s + r.read_estimate, 0) * ASSUME.more_calls * ASSUME.tokens_per_estimated), output = calls * ASSUME.written_per_call;
  const kept = input * ASSUME.kept_share, usd = (input * price.in + output * price.out) / 1e6, withKept = ((input - kept) * (price.cacheWrite ?? price.in) + kept * (price.cacheRead ?? price.in) + output * price.out) / 1e6;
  return { conversations: n, calls, input, output, usd, usd_if_half_is_kept: withKept, most: (rows.reduce((s, r) => s + (r.messages ?? 1), 0) * limits.tokens * ((1 - limits.output_share) * (price.cacheWrite ?? price.in) + limits.output_share * price.out)) / 1e6 };
}
export const SMOKE = [{ model_calls: 3, read_estimate: 2600 }];

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const r = readiness(), run = load("reports/evals-scripted.json"), { stage_b } = load("evals/hosted.json");
  console.log(`.env.local: ${r.file ? "found" : "missing"}${r.private === false ? ", but other accounts on this computer can read it (chmod 600 .env.local)" : ""}\nDefault provider: ${r.default_provider ?? (r.unknown_default ? "not one we know" : "not set")}`);
  for (const [p, s] of Object.entries(r.keys)) console.log(`  ${PROVIDERS[p].name}: key ${s}`);
  if (!run) { console.log("\nRun npm run evals first. The estimate uses its counts."); process.exit(1); }
  const rows = run.runs.scripted, sets = { A: SMOKE, B: rows.filter((x) => stage_b.includes(x.id)), C: rows, growth: load("reports/evals-growth-scripted.json")?.runs.scripted, fresh: load("reports/evals-fresh-scripted.json")?.runs.scripted, unseen: load("reports/evals-unseen-scripted.json")?.runs.scripted }, hard = load("evals/hardest.json"), sonnet = PROVIDERS.anthropic.models[0].price, usd = (n) => `$${n.toFixed(n < 0.1 ? 3 : 2)}`;
  console.log(`\nEstimates, not measurements. Prices read on ${PRICES_READ_ON}. Assumes ${ASSUME.more_calls} times the script's calls and ${ASSUME.written_per_call} tokens written per call.\n"Most" is every message reaching the site's own limit of 160,000 tokens.`);
  for (const [s, what] of Object.entries(STAGES)) { if (s === "hardest") continue; if (!sets[s]) { console.log(`\nStage ${s}: run node tools/evals.mjs --set ${s} first.`); continue; } console.log(`\nStage ${s}: ${what}`); console.table(Object.fromEntries(["anthropic", "openai"].flatMap((p) => PROVIDERS[p].models.map((m) => { const e = estimate(sets[s], m.price), t = target(p, m.id); return [m.name, { conversations: s === "A" ? "-" : e.conversations, calls: e.calls, read: e.input, written: e.output, expected: usd(e.usd), "if half is kept": usd(e.usd_if_half_is_kept), most: s === "A" ? "-" : usd(e.most), approved: usd(t.approved_usd), spent: usd(spentOn(t)) }]; })))); }
  console.log(`\nStage C really cost a third of what this expects, and the long talks a fifth: real answers were short, and most of the text was kept by the provider.`);
  // These were measured with Claude Sonnet 5.6, so they are better than an estimate. Another model is scaled by its price, and will not use exactly as many tokens.
  const costs = (x, price) => [0, 1].map((k) => usd(x.ids.reduce((n, id) => n + hard.measured_usd[id][k], 0) * x.repeat * (price.in / sonnet.in))).join(" to "); console.log(`\nStage hardest: ${STAGES.hardest}. From what each case cost on 1 January 2027, the last time and at most, scaled by price.`);
  console.table(Object.fromEntries(PROVIDERS.anthropic.models.slice(0, 2).map((m) => [m.name, Object.fromEntries([[`all ${hard.ids.length}, ${hard.repeat} times`, hard], [`the ${hard.reasoning.ids.length} about judgement, ${hard.reasoning.repeat} times`, hard.reasoning]].map(([name, x]) => [name, costs(x, m.price)]))])));
  console.log("\nNothing was sent. A paid run stays blocked until the owner approves an amount.");
}
