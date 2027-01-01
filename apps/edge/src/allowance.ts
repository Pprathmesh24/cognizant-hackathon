import { costOf, estimateTokens, fitTask, microOf, mostOf, passed, type Price, priceOf, randomToken, sha256, type Task, usageIn, usdOf } from "../../../packages/genesis/src/index.ts";
import { answerFrom, TOPICS } from "../../../packages/vow/src/answers.ts";
import { LADDERS } from "../../../packages/vow/src/tasks.ts";
import type { Result } from "../../../packages/vow/src/types.ts";
import { type Actor, type Env, Refusal } from "./env.ts";
import type { Wedding } from "./wedding.ts";

/**
 * Questions a couple pays for, so guests need no key. It never uses anyone's own key: the money and
 * the key are the operator's, set apart for this, and off unless SPONSORED_AI says otherwise. Every
 * site of a wedding draws on the wedding's one allowance, so more sites never mean more money.
 */
interface Settings { provider: string; models: Record<string, string>; prices: Record<string, Price>; wedding_usd: number; total_usd: number; practice?: boolean }
/** Where a paid call may go. Anything else in the settings is an error. */
const PROVIDERS = ["https://openrouter.ai/api/v1", "https://api.otari.ai/api/v1", "https://api.anthropic.com/v1", "https://api.openai.com/v1"];
export const ROLES = ["couple", "delegate", "guest"] as const;
const STALE_MS = 10 * 60_000, PER_MINUTE: Record<string, number> = { couple: 40, delegate: 30, guest: 20 };
/** The most of a wedding's allowance one person may use in a day. The couple may use all of it. */
const ONE_PERSON = 0.2;
const money = (micro: number) => `$${usdOf(micro).toFixed(2)}`;

export function settings(env: Env): Settings | null {
  if (!env.SPONSORED_AI?.trim()) return null;
  const s = JSON.parse(env.SPONSORED_AI) as Settings, local = env.SCHEME === "http" && /^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(s.provider);
  if (!(PROVIDERS.includes(s.provider) || (local && s.practice))) throw new Error("SPONSORED_AI names a provider that is not allowed.");
  for (const r of ROLES) { const p = s.prices?.[s.models?.[r] ?? ""]; if (!p || !(p.in > 0) || !(p.out > 0)) throw new Error(`SPONSORED_AI needs a model and its price for ${r}.`);
    // Published prices for text a provider keeps are filled in, and nobody is charged less than the provider will ask for.
    const known = priceOf(s.provider, s.models[r]!); if (known && (p.in < known.in || p.out < known.out)) throw new Error(`SPONSORED_AI has a price for ${s.models[r]} below the published one.`); s.prices[s.models[r]!] = { ...known, ...p }; }
  return s.wedding_usd > 0 && s.total_usd > 0 ? s : null;
}
interface Row { status: "on" | "off"; roles: string; budget: number; spent: number; held: number; told: number; expires_at: string }
const row = (w: Wedding) => w.db.one<Row>("SELECT status, roles, budget, spent, held, told, expires_at FROM ai_allowances WHERE tenant_id = ?1");

/** A mistake in the settings turns this off. It must never stop a wedding's page from opening. */
const active = (env: Env) => { try { return settings(env); } catch (e) { console.error(e); return null; } };

export async function allowanceView(w: Wedding, actor: Actor) {
  const s = active(w.env), [a, use] = await Promise.all([s ? row(w) : null, w.db.all<any>("SELECT role, task, model, SUM(calls) AS calls, SUM(refused) AS refused, SUM(input) AS input, SUM(output) AS output, SUM(cost) AS cost FROM ai_use WHERE tenant_id = ?1 GROUP BY role, task, model")]);
  const count = (task: string) => use.filter((u) => u.model === "none" && u.task === task).reduce((n, u) => n + u.calls, 0), questions = { fromDetails: count("from_details"), toModel: count("asked_model") };
  if (!s) return { available: false, questions, why: "Not switched on. Nobody has agreed to pay for a model yet, so everyone uses their own key." };
  if (!s.practice && !actor.kept) return { available: false, questions, why: "Keep this wedding with an account first." };
  const used = ROLES.map((role) => { const mine = use.filter((u) => u.role === role && u.model !== "none"), add = (k: string) => mine.reduce((n, u) => n + u[k], 0); return { role, calls: add("calls"), refused: add("refused"), input: add("input"), output: add("output"), cost: usdOf(add("cost")) }; }).filter((u) => u.calls || u.refused);
  const on = a?.status === "on" && a.expires_at > new Date().toISOString();
  return { available: true, questions, practice: !!s.practice, most: s.wedding_usd, on, budget: a ? usdOf(a.budget) : 0, spent: a ? usdOf(a.spent) : 0, percent: a?.budget ? Math.floor((a.spent / a.budget) * 100) : 0, roles: a ? JSON.parse(a.roles) : ["guest"], expiresAt: a?.expires_at ?? null, used };
}

/**
 * An everyday question answered from the details as they are now. The page sends which facts it wants, never the
 * question. "none" means the assistant was asked instead. Only counts are kept, and no more than a few thousand a day.
 */
export async function answerNow(w: Wedding, actor: Actor, asked: URLSearchParams) {
  const about = (asked.get("about") ?? "").split(","), topics = TOPICS.filter((t) => about.includes(t)), moment = asked.get("moment") ?? "";
  const text = topics.length ? answerFrom((await w.row()).profile, { topics, moment: /^[a-z]{3,20}$/.test(moment) ? moment : undefined }) : null;
  const count = w.db.run("INSERT INTO ai_use (tenant_id, day, role, task, model, calls) VALUES (?1,?2,?3,?4,'none',1) ON CONFLICT DO UPDATE SET calls = calls + 1 WHERE calls < 5000", new Date().toISOString().slice(0, 10), actor.role, text ? "from_details" : "asked_model").catch(() => 0);
  if (w.env.LATER) w.env.LATER(count); else await count;
  return { ok: !!text, text };
}

export async function setAllowance(w: Wedding, actor: Actor, body: Record<string, any>): Promise<Result> {
  if (body.on !== true) { const n = await w.db.run("UPDATE ai_allowances SET status = 'off', updated_at = ?2 WHERE tenant_id = ?1 AND status = 'on'", new Date().toISOString()); if (n) await w.db.event("ai_off", {}).run(); return { ok: true, on: false }; }
  const s = active(w.env); if (!s) throw new Refusal("Paying for guests' questions is not switched on.", 409);
  if (!s.practice && !(actor.kept && actor.owner)) throw new Refusal("Only the person who keeps this wedding can set this.");
  const usd = Number(body.budget_usd), days = Number(body.days ?? 30), roles = ROLES.filter((r) => Array.isArray(body.roles) && body.roles.includes(r));
  if (!Number.isFinite(usd) || usd < 0.01 || usd > s.wedding_usd) throw new Refusal(`Choose an amount from $0.01 to $${s.wedding_usd.toFixed(2)}.`, 400);
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new Refusal("Choose between 1 and 90 days.", 400);
  if (!roles.length) throw new Refusal("Choose who may use it.", 400);
  const now = new Date(), budget = microOf(usd);
  // What was spent stays spent. Raising the amount lets the warnings be given again at the new levels.
  await w.db.batch([
    w.db.prepare(`INSERT INTO ai_allowances (tenant_id, status, roles, budget, expires_at, updated_at) VALUES (?1,'on',?2,?3,?4,?5)
      ON CONFLICT (tenant_id) DO UPDATE SET status = 'on', roles = excluded.roles, told = CASE WHEN excluded.budget > ai_allowances.budget THEN 0 ELSE ai_allowances.told END, budget = excluded.budget, expires_at = excluded.expires_at, updated_at = excluded.updated_at`, JSON.stringify(roles), budget, new Date(now.getTime() + days * 86_400_000).toISOString(), now.toISOString()),
    w.db.event("ai_on", { for: roles, most: money(budget), days }),
  ]);
  return { ok: true, on: true };
}

/** Does the couple pay for this person's questions now? Then the page must keep to the smaller limits that the server holds this person to. */
export async function pays(w: Wedding, role: string): Promise<boolean> {
  if (!active(w.env) || !LADDERS[role]) return false; const a = await row(w);
  return a?.status === "on" && a.expires_at > new Date().toISOString() && (JSON.parse(a.roles) as string[]).includes(role);
}

export interface Paid { model: string; provider: string; key?: string; maxOutput: number; settle: (how: { text: string } | "refused" | "unknown") => Promise<void> }
const SPENT = "The couple's allowance for questions is used up. The page itself still works, and you can carry on with your own key under Model settings.";
/**
 * Decides whether the couple pays for this call, and sets the most it could cost aside first. Null means they
 * have not offered to. A string is a refusal to show. One transaction, so calls made together cannot pass the limit.
 */
export async function reserve(w: Wedding, actor: Actor, session: string | null, ip: string, body: Record<string, any>, bytes: number, drafting: boolean): Promise<Paid | string | null> {
  const s = active(w.env), role = actor.role, ladder = LADDERS[role]; if (!s || !ladder) return null;
  const a = await row(w), now = new Date(), at = now.toISOString(), day = at.slice(0, 10);
  if (!a || a.status !== "on" || a.expires_at <= at || !(JSON.parse(a.roles) as string[]).includes(role)) return null;
  const model = s.models[role]!, price = s.prices[model]!, db = w.env.DB, t = w.db.tenant;
  const use = (task: string, set: string, ...v: number[]) => db.prepare(`INSERT INTO ai_use (tenant_id, day, role, task, model, ${set}) VALUES (?,?,?,?,?,${set.split(",").map(() => "?").join(",")}) ON CONFLICT DO UPDATE SET ${set.split(",").map((c) => `${c} = ${c} + excluded.${c}`).join(", ")}`).bind(t, day, role, task, model, ...v);
  const refuse = async (task: string, why: string) => { await use(task, "refused", 1).run(); return why; };
  const task: Task | null = fitTask(drafting ? ladder.draft : ladder.ask, estimateTokens([body.messages, body.tools])); if (!task) return refuse("too_long", drafting && !ladder.draft.length ? "Only the couple can design a helper." : "That conversation has grown too long for the couple's allowance. Reload the page to start again.");
  const wanted = Number(body.max_tokens ?? body.max_completion_tokens), maxOutput = Number.isInteger(wanted) && wanted > 0 ? Math.min(wanted, task.output) : task.output, amount = mostOf(price, bytes, maxOutput);

  const who = (await sha256(`${day}:${t}:${session ?? ip}`)).slice(0, 24), bump = (bucket: string, n: number) => db.prepare("INSERT INTO usage (day, bucket, count) VALUES (?,?,?) ON CONFLICT DO UPDATE SET count = count + excluded.count RETURNING count").bind(day, bucket, n);
  const [pace, share] = await db.batch<{ count: number }>([bump(`ai:${at.slice(11, 16)}:${who}`, 1), bump(`ai:day:${who}`, amount)]), giveBack = () => bump(`ai:day:${who}`, -amount);
  if (pace!.results[0]!.count > PER_MINUTE[role]!) { await giveBack().run(); return refuse(task.name, "That is a lot of questions at once. Wait a minute, then ask again."); }
  if (role !== "couple" && share!.results[0]!.count > Math.max(amount, a.budget * ONE_PERSON)) { await giveBack().run(); return refuse(task.name, "You have used your share of the couple's allowance for today. You can carry on with your own key under Model settings."); }

  const id = randomToken(12), old = new Date(now.getTime() - STALE_MS).toISOString(), mine = "EXISTS (SELECT 1 FROM ai_holds WHERE tenant_id = ? AND id = ?)", late = "(SELECT COALESCE(SUM(amount), 0) FROM ai_holds WHERE tenant_id = ? AND at <= ?)";
  const done = await db.batch<{ id: string }>([
    // A call nobody reported back on may have been charged, so it counts in full.
    db.prepare(`UPDATE ai_total SET spent = spent + ${late}, held = held - ${late}`).bind(t, old, t, old),
    db.prepare(`UPDATE ai_allowances SET spent = spent + ${late}, held = held - ${late} WHERE tenant_id = ?`).bind(t, old, t, old, t),
    db.prepare("DELETE FROM ai_holds WHERE tenant_id = ? AND at <= ?").bind(t, old),
    db.prepare(`INSERT INTO ai_holds (tenant_id, id, amount, at) SELECT ?1, ?2, ?3, ?4 FROM ai_allowances a, ai_total x WHERE a.tenant_id = ?1 AND a.status = 'on' AND a.expires_at > ?4 AND a.spent + a.held + ?3 <= a.budget AND x.stopped = 0 AND x.spent + x.held + ?3 <= ?5 RETURNING id`).bind(t, id, amount, at, microOf(s.total_usd)),
    db.prepare(`UPDATE ai_allowances SET held = held + ? WHERE tenant_id = ? AND ${mine}`).bind(amount, t, t, id),
    db.prepare(`UPDATE ai_total SET held = held + ? WHERE ${mine}`).bind(amount, t, id),
  ]);
  if (!done[3]!.results.length) { await giveBack().run(); await tell(w); return refuse(task.name, SPENT); }

  return { model, provider: s.provider, key: w.env.SPONSOR_KEY, maxOutput, settle: async (how) => {
    // A provider that says no charges nothing. One that says nothing may have charged everything.
    const used = typeof how === "object" ? usageIn(how.text) : null, cost = how === "refused" ? 0 : used ? costOf(price, used) : amount;
    const [first] = await db.batch<{ id: string }>([
      db.prepare(`UPDATE ai_allowances SET held = held - ?, spent = spent + ? WHERE tenant_id = ? AND ${mine} RETURNING tenant_id AS id`).bind(amount, cost, t, t, id),
      db.prepare(`UPDATE ai_total SET held = held - ?, spent = spent + ? WHERE ${mine}`).bind(amount, cost, t, id),
      db.prepare("DELETE FROM ai_holds WHERE tenant_id = ? AND id = ?").bind(t, id),
    ]);
    if (!first!.results.length) return; // settled already, or the wedding is gone
    await db.batch([use(task.name, "calls, assumed, input, output, cost", 1, used || how === "refused" ? 0 : 1, used?.input ?? 0, used?.output ?? 0, cost), bump(`ai:day:${who}`, cost - amount)]);
    await tell(w);
  } };
}
/** Tells the couple once at each level, on their page. Nothing is sent anywhere. */
async function tell(w: Wedding) {
  const a = await row(w), level = a ? passed(a.spent, a.budget, a.told) : 0; if (!level) return;
  if (await w.db.run("UPDATE ai_allowances SET told = ?2 WHERE tenant_id = ?1 AND told < ?2", level)) await w.db.event("ai_level", { percent: level, spent: money(a!.spent), of: money(a!.budget) }).run();
}
