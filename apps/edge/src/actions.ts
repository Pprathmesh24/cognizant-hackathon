import { APPROVAL_SECONDS, checkApproval, digestOf, invalid, randomToken, type Review, signApproval, unb64url } from "../../../packages/genesis/src/index.ts";
import { PARTNERS } from "../../../packages/vow/src/sites.ts";
import type { Result } from "../../../packages/vow/src/types.ts";
import { type Actor, type Env, originOf, Refusal } from "./env.ts";
import { keyFor } from "./keys.ts";
import { once } from "./once.ts";
import { eventRef, type PartnerCall, PARTNER_HANDLERS, PARTNER_REVIEWS } from "./partner.ts";
import { reviewStart, startWedding } from "./platform.ts";
import { compile, type Target } from "./target.ts";
import { whoIs } from "./sessions.ts";
import { reviewService, useService } from "./services.ts";
import { type Call, WEDDING_HANDLERS, WEDDING_REVIEWS } from "./wedding.ts";

/**
 * act: this site's own agents. shared: another site, through the bridge. form: a person
 * pressing this page's own button. review: what a person is shown before a write.
 */
export type Door = "act" | "shared" | "form" | "review" | "shared-review";
const plain = (v: unknown): Record<string, any> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {});

/** Reads carry their arguments and any private context in headers, so neither is ever in a URL or a log of URLs. */
export function readInput(request: Request) {
  // Another site's page cannot add this header without permission, which we never give.
  if (request.headers.get("x-site-action") !== "1") throw new Refusal("Requests must come from this site.");
  const parse = (name: string) => { const t = request.headers.get(name); try { return t ? plain(JSON.parse(new TextDecoder().decode(unb64url(t)))) : {}; } catch { throw new Refusal("That request could not be read.", 400); } };
  return { args: parse("x-action-args"), sly_data: parse("x-private-context") };
}

export async function runAction(request: Request, env: Env, target: Target, door: Door, name: string, body: Record<string, any>): Promise<Result> {
  const { site } = await compile(env, target);
  const shared = door.startsWith("shared"), review = door.endsWith("review");
  const published = (shared ? site.bridgeActions : site.pageActions).find((a) => a.name === name);
  if (!published) throw new Refusal("This site has no such action.", 404);
  const isGet = request.method === "GET";
  if (isGet && published.how !== (review ? "review" : "get")) throw new Refusal("This action cannot be read.", 405);
  const args = plain(body.args), given = plain(body.sly_data);
  const problem = invalid(published.inputSchema, args);
  if (problem) throw new Refusal(`${problem}.`, 400);
  const sly = Object.fromEntries((published.slyData?.reads ?? []).filter((k) => k in given).map((k) => [k, given[k]]));

  const requestId = String(body.request_id ?? "").slice(0, 200) || randomToken();
  let scope: string, run: () => Promise<Result> | Result, show: (() => Promise<Review> | Review) | undefined;
  if (target.kind === "partner") {
    const call: PartnerCall = { env, partner: target.key, args, sly, requestId };
    scope = `partner:${target.key}:${eventRef(sly)}`;
    run = () => PARTNER_HANDLERS[target.key][name]!(call);
    show = PARTNER_REVIEWS[name] && (() => PARTNER_REVIEWS[name]!(call));
  } else if (target.kind === "vow") {
    scope = "vow";
    run = () => vowAction(env, name, args);
    show = name === "start_wedding" ? () => reviewStart(args) : undefined;
  } else {
    const { w } = target;
    // A shared call ignores cookies, so a site cannot borrow the session of whoever is browsing it.
    const actor: Actor = shared ? { role: "public", subject: null } : (await whoIs(w.env, request, w.db, w.site.label)).actor;
    const call: Call = { w, actor, args, sly, shared, proof: typeof sly.partner_access === "string" ? sly.partner_access : null };
    scope = `t:${w.db.tenant}:${actor.role}:${actor.account ?? actor.subject ?? ""}`;
    // Tools of an outside service have no code of their own here. One gateway serves them all.
    const outside = name.startsWith("ext_");
    run = () => (outside ? useService(call, name) : WEDDING_HANDLERS[name]!(call));
    show = outside ? () => reviewService(call, name) : WEDDING_REVIEWS[name] && (() => WEDDING_REVIEWS[name]!(call));
  }
  if (published.how === "get") return run();
  if (published.how === "post") return once(env, scope, requestId, name, run);

  // Pressing the page's own button is the decision, so a form needs no second question.
  if (door === "form") return once(env, scope, requestId, name, run);
  const key = await keyFor(env, "approval"), digest = await digestOf(args, sly);
  if (review) {
    const shown = await show!();
    return { ok: true, ...shown, approval: await signApproval({ scope, action: name, digest, jti: randomToken(), exp: Math.floor(Date.now() / 1000) + APPROVAL_SECONDS }, key) };
  }
  const approved = await checkApproval(body.approval, key, { scope, action: name, digest }, new Date());
  if (!approved.ok) return { ok: false, code: "needs_review", reason: approved.reason };
  return once(env, scope, approved.jti, name, run);
}

async function vowAction(env: Env, name: string, args: Record<string, any>): Promise<Result> {
  if (name === "start_wedding") return startWedding(env, args);
  if (name === "estimate_needs") {
    const n = Number(args.guests);
    return { ok: true, guests: n, usually_needed: ["a venue", "catering", ...(n >= 40 ? ["rooms nearby for guests who travel"] : []), ...(n >= 80 ? ["coaches from the station or airport"] : [])], basis: "A planning rule of thumb. Your guests' own replies decide what is really needed." };
  }
  return { ok: true, demo: true, businesses: businesses(env).filter((b) => !args.need || b.need === args.need).map(({ name, about, url }) => ({ name, about, website: url })) };
}

const NEED = { rooms: "rooms", coaches: "travel", venue: "venue", photography: "photography" } as const;
export const businesses = (env: Env) => [
  ...(["venue", "caterer", "photography", "rooms", "coaches"] as const).filter((k) => k !== "caterer" || env.CATERER_URL).map((key) => key === "caterer"
    ? { key, need: "catering", name: "Juniper & Rye", about: "Seasonal wedding catering: menus, dietary needs, quotes and tastings. Built separately, without Genesis.", url: `${env.CATERER_URL.replace(/\/$/, "")}/` }
    : { key, need: NEED[key] as string, name: PARTNERS[key].brand as string, about: PARTNERS[key].description as string, url: `${originOf(env, PARTNERS[key].host)}/` }),
];
