// Who may be paid, how much, and what has been spent. Used by every tool that can make a paid call.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { PRICES_READ_ON, PROVIDERS } from "../packages/genesis/src/providers.ts";
import { ceiling, notApproved } from "./ceiling.mjs";
import { keyFor, readiness } from "./env-local.mjs";

const root = new URL("../", import.meta.url).pathname, LEDGER = `${root}.private/paid-runs.json`;
export const STAGES = { A: "connection, tools and structured answers, straight to the provider", B: "a small set of real conversations", C: "every conversation" };
/** The model as the tools need it. Only models whose published price we have read can be used for a paid run. */
export function target(provider, model, approvals = JSON.parse(readFileSync(`${root}evals/hosted.json`, "utf8"))) {
  const p = PROVIDERS[provider], m = p?.models.find((x) => x.id === model); if (!m) return null;
  return { name: `${provider}-${m.id}`.replace(/[^\w.-]+/g, "-"), provider, model_id: m.id, base_url: p.base, price: m.price, usd_per_million_in: m.price.in, usd_per_million_out: m.price.out, price_read_on: PRICES_READ_ON, max_output: approvals.max_output ?? 6000, forced_tool: provider === "openai", approved_usd: approvals.approved_usd?.[`${provider}/${m.id}`] ?? 0 };
}
export const spentOn = (t, file = LEDGER) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []).filter((r) => r.model === `${t.provider}/${t.model_id}`).reduce((n, r) => n + r.usd, 0);
/** Amounts and dates only. Kept outside the repository, so an approval is used up across runs and not once for each. */
export function record(t, stage, state, file = LEDGER) { if (!state.calls) return; mkdirSync(new URL(".", `file://${file}`).pathname, { recursive: true }); writeFileSync(file, JSON.stringify([...(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []), { at: new Date().toISOString(), model: `${t.provider}/${t.model_id}`, stage, calls: state.calls, usd: state.usd }], null, 2)); }

/** Everything that must be true before the first paid call. Anything missing means no, and nothing is sent. */
export function allow(opt, has, { approvals, file, ledger } = {}) {
  const provider = opt("provider") ?? readiness(file).default_provider, model = opt("model") ?? PROVIDERS[provider]?.models[0].id, usd = Number(opt("max-usd") ?? NaN), calls = Number(opt("max-calls") ?? NaN);
  const t = target(provider, model, approvals); if (!t) return { no: `${provider ?? "no provider"} ${model ?? ""} is not in the price list, so its cost cannot be limited.` };
  const no = notApproved(t, usd, spentOn(t, ledger)); if (no) return { no }; if (!has("live-paid")) return { no: "a paid run needs --live-paid." };
  const key = keyFor(provider, file); if (!key) return { no: `.env.local has no key for ${PROVIDERS[provider].name}. No other provider is used instead.` };
  return { target: t, key, paid: ceiling({ maxUsd: usd, maxCalls: calls, usdIn: t.price.in, usdOut: t.price.out, cacheRead: t.price.cacheRead, cacheWrite: t.price.cacheWrite, maxOutput: t.max_output }) };
}
