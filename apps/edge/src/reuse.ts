import { type Offer, whatFits } from "../../../packages/genesis/src/index.ts";
import { NEEDS } from "../../../packages/vow/src/expansion.ts";
import { PARTNERS, WEDDING_CAPABILITIES } from "../../../packages/vow/src/sites.ts";
import type { Result } from "../../../packages/vow/src/types.ts";
import { servicesView } from "./services.ts";
import type { Wedding } from "./wedding.ts";

/** Tools that run the growing itself, or belong to someone else. Finding them would answer nothing. */
const SKIP = new Set(["find_help", "get_planning_overview", "get_expansion_brief", "propose_capability", "get_service_brief", "propose_service_helper", "get_my_invitation", "submit_rsvp", "get_my_trip", "choose_pickup", "get_pickup_sheet", "report_pickup", "save_partner_answers", "save_logistics_plan", "save_tasting", "remember_preference"]);
const SETTLED: Record<string, string> = { arranged: "already arranged", external: "handled elsewhere", dismissed: "not wanted", delegated: "handled by" };

const NEW = "service the couple added, with no helper yet";
/** Looks through what this wedding already has. It proposes nothing, and says so when there is nothing. */
export async function findHelp(w: Wedding, need: string): Promise<Result> {
  const [vendors, connected, row, states, sites, added] = await Promise.all([w.vendors(), w.connected(), w.row(), w.suggestions(), w.services(), servicesView(w)]);
  const offers: Array<Offer & { how: string }> = [
    ...Object.values(WEDDING_CAPABILITIES).filter((c) => !SKIP.has(c.name)).map((c) => ({ kind: "this site", name: c.name.replaceAll("_", " "), about: c.description, how: `website_${c.name}` })),
    ...vendors.map((v) => { const p = (PARTNERS as Record<string, { description: string; capabilities: Record<string, { description: string }> } | undefined>)[v.key]; return { kind: "connected business", name: v.name, about: p?.description ?? v.purpose, also: p ? Object.values(p.capabilities).map((c) => c.description) : v.key === "caterer" ? ["catering menus food dietary needs quotes tastings"] : [], how: "ask its assistant" }; }),
    ...connected.flatMap((c) => c.contract.tools.map((t) => ({ kind: "connected service", name: `${t.title}, ${c.contract.service}`, about: t.about, how: `hand over to ${c.blueprint.agents[0]!.name}` }))),
    ...added.filter((s) => s.status === "found" || s.status === "review").map((s) => ({ kind: NEW, name: s.name, about: `Offers: ${s.tools.map((t) => t.title).join(", ")}`, also: s.tools.map((t) => t.about), how: "hand over to service_advisor, which drafts a helper for the couple to approve" })),
    ...[row.internal, ...sites.map((s) => JSON.parse(s.blueprint!))].filter(Boolean).map((b) => ({ kind: "helper you approved", name: b.title, about: `${b.purpose} ${b.responsibilities.join(" ")}`, how: b.placement === "internal" ? `hand over to ${b.agents[0]!.name}` : "it has its own website, linked on the page" })),
  ];
  const found = whatFits(need, offers).filter((m) => m.score >= 0.4).map(({ offer }) => ({ kind: offer.kind, name: offer.name, about: offer.about.slice(0, 160), how: offer.how }));
  const settled = whatFits(need, Object.entries(NEEDS).map(([key, n]) => ({ kind: key, name: n.title, about: n.line(0), also: ["rooms hotels accommodation", "coaches transport travel pickups"].filter((_, i) => (i === 0) === (key === "stay")) })))
    .map(({ offer }) => states.get(offer.kind)!).filter((s) => SETTLED[s.state]).map((s) => `${NEEDS[s.key]!.title}: ${SETTLED[s.state]}${s.owner ? ` ${s.owner}` : ""}`);
  return { ok: true, need, found, settled, next: settled.length ? "The couple has already settled this. Do not suggest it again unless they ask." : found.some((f) => f.kind !== NEW) ? "Use what is here. Nothing new is needed." : found.length ? "The couple added this service, and it has no helper yet." : "Nothing here covers this. The couple can handle it themselves, or add a business or service by its address, and a helper can then be drafted for them to approve." };
}
