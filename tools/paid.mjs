// Who may be paid, how much, and what has been spent. Used by every tool that can make a paid call.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PRICES_READ_ON, PROVIDERS } from "../packages/genesis/src/providers.ts";
import { ceiling, notApproved } from "./ceiling.mjs";
import { keyFor, readiness } from "./env-local.mjs";

const root = new URL("../", import.meta.url).pathname, LEDGER = `${root}.private/paid-runs.json`, YES = `${root}.private/paid-approval.json`, LOCK = `${root}.private/paid-runs.lock`;
export const STAGES = { A: "connection, tools and structured answers, straight to the provider", B: "a small set of real conversations", C: "every conversation", growth: "drafting, unknown services, very long talks", fresh: "the new cases of 1 January, used once", unseen: "new cases nobody has worked on", hardest: "the twelve hardest, five times each" };
const read = (f, none) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : none);
/** An approval in force is private and is never committed. The published file holds only the settings, with nothing approved. */
export const agreed = (file = YES) => { const open = read(`${root}evals/hosted.json`, {}); return { ...open, approved_usd: { ...open.approved_usd, ...read(file, {}).approved_usd } }; };
/** One paid run at a time. A lock left by a program that has ended is taken over. */
export function alone(file = LOCK) { const pid = Number(read(file, null)?.pid); if (pid && pid !== process.pid) try { process.kill(pid, 0); return false; } catch { /* it has ended */ } mkdirSync(new URL(".", `file://${file}`).pathname, { recursive: true }); writeFileSync(file, JSON.stringify({ pid: process.pid })); process.on("exit", () => rmSync(file, { force: true })); return true; }
/** The model as the tools need it. Only models whose published price we have read can be used for a paid run. */
export function target(provider, model, approvals = agreed()) {
  const p = PROVIDERS[provider], m = p?.models.find((x) => x.id === model); if (!m) return null;
  return { name: `${provider}-${m.id}`.replace(/[^\w.-]+/g, "-"), provider, model_id: m.id, base_url: p.base, price: m.price, usd_per_million_in: m.price.in, usd_per_million_out: m.price.out, price_read_on: PRICES_READ_ON, max_output: approvals.max_output ?? 6000, forced_tool: provider === "openai", approved_usd: approvals.approved_usd?.[`${provider}/${m.id}`] ?? 0 };
}
export const spentOn = (t, file = LEDGER) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []).filter((r) => r.model === `${t.provider}/${t.model_id}`).reduce((n, r) => n + r.usd, 0);
/**
 * Amounts and dates only, outside the repository. It is written before each call, with the most that call can cost, and
 * again when the real cost is known. So a run that is interrupted, a call that fails and a call tried again are all counted.
 */
export function ledger(t, stage, file = LEDGER) {
  const id = randomUUID(), at = new Date().toISOString();
  return (state, done = false) => { const row = { id, at, model: `${t.provider}/${t.model_id}`, stage, calls: state.calls, usd: state.usd, measured_usd: state.measured ?? null, held_or_unknown_usd: state.usd - (state.measured ?? 0), finished: done }; mkdirSync(new URL(".", `file://${file}`).pathname, { recursive: true }); writeFileSync(`${file}.new`, JSON.stringify([...read(file, []).filter((r) => r.id !== id), row], null, 2)); renameSync(`${file}.new`, file); };
}

/** Everything that must be true before the first paid call. Anything missing means no, and nothing is sent. */
export function allow(opt, has, { approvals, file, ledger: book = LEDGER, stage = opt("stage") ?? "A" } = {}) {
  const provider = opt("provider") ?? readiness(file).default_provider, model = opt("model") ?? PROVIDERS[provider]?.models[0].id, usd = Number(opt("max-usd") ?? NaN), calls = Number(opt("max-calls") ?? NaN);
  const t = target(provider, model, approvals); if (!t) return { no: `${provider ?? "no provider"} ${model ?? ""} is not in the price list, so its cost cannot be limited.` };
  const no = notApproved(t, usd, spentOn(t, book)); if (no) return { no }; if (!has("live-paid")) return { no: "a paid run needs --live-paid." };
  const key = keyFor(provider, file); if (!key) return { no: `.env.local has no key for ${PROVIDERS[provider].name}. No other provider is used instead.` };
  const write = ledger(t, stage, book), paid = ceiling({ changed: (state) => write(state), maxUsd: usd, maxCalls: calls, usdIn: t.price.in, usdOut: t.price.out, cacheRead: t.price.cacheRead, cacheWrite: t.price.cacheWrite, maxOutput: t.max_output });
  return { target: t, key, paid, finish: () => paid.state.calls && write(paid.state, true) };
}
