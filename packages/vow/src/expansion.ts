import { type Assessment, assess, type Blueprint, type DemandRule, evaluateDemand, type GroundTruth, type HostRules, mayPrompt, type Suggestion } from "../../genesis/src/index.ts";
import type { Facts } from "./logistics.ts";
import type { WeddingProfile } from "./seed.ts";

/** Ten people is roughly where a couple can no longer sort it out by text message. */
export const RULES: DemandRule[] = [
  { key: "stay", facts: ["need_rooms"], threshold: 10 },
  { key: "arrivals", facts: ["arrive_air", "arrive_train"], threshold: 10 },
];
/** The most rooms or passengers one hotel or one vehicle run can take, from partner listings. */
const ONE_PROVIDER = { stay: 40, arrivals: 49 };

export const NEEDS: Record<string, { title: string; line: (n: number) => string }> = {
  stay: { title: "Somewhere to stay", line: (n) => `${n} guests have asked for a room nearby.` },
  arrivals: { title: "Getting there", line: (n) => `${n} guests are coming by air or train and need collecting.` },
};

export interface SuggestionCard { key: string; members: string[]; affected: number; title: string; body: string; assessment: Assessment; settled: Suggestion[] }

/** One card for needs that belong together. Settled needs never appear. */
export function currentCard(facts: Facts, states: Map<string, Suggestion>, covered: ReadonlySet<string>, now: Date): SuggestionCard | null {
  const demand = evaluateDemand(RULES, facts as unknown as Record<string, number>, covered).filter((d) => d.active);
  const open = demand.filter((d) => mayPrompt(states.get(d.key)!, now));
  if (!open.length) return null;
  const has = (k: string) => open.some((d) => d.key === k);
  const affected = open.reduce((n, d) => n + d.affected, 0);
  const providers = open.reduce((n, d) => n + Math.ceil(d.affected / ONE_PROVIDER[d.key as keyof typeof ONE_PROVIDER]), 0);
  const assessment = assess({
    affected, threshold: 10, settled: false, administrative: false,
    providersNeeded: providers,
    linkedConstraints: (has("arrivals") ? 2 : 0) + (has("stay") && has("arrivals") ? 2 : 0) + (facts.step_free > 0 && providers > 1 ? 1 : 0),
    independentUsers: affected,
    separateOwner: open.some((d) => !!states.get(d.key)?.owner),
  });
  return {
    key: open.length > 1 ? "guest_logistics" : open[0]!.key,
    members: open.map((d) => d.key), affected, assessment,
    title: open.length > 1 ? "Rooms and travel for your guests" : NEEDS[open[0]!.key]!.title,
    body: open.map((d) => NEEDS[d.key]!.line(d.affected)).join(" "),
    settled: [...states.values()].filter((s) => !has(s.key) && s.state !== "open"),
  };
}

const BOTH = ["internal", "external"] as const;
export const HOST_RULES: HostRules = {
  capabilities: {
    get_logistics_plan: { placements: BOTH },
    prepare_guest_requests: { placements: BOTH },
    save_partner_answers: { placements: BOTH },
    save_logistics_plan: { placements: BOTH },
    check_step_free: { placements: BOTH },
    get_my_trip: { placements: ["external"] },
    choose_pickup: { placements: ["external"] },
  },
  requiredWhen: [
    { fact: "need_rooms", capability: "prepare_guest_requests" },
    { fact: "travellers", capability: "prepare_guest_requests" },
    { fact: "step_free", capability: "check_step_free" },
  ],
  partners: ["rooms", "coaches"],
  constraintKeys: ["arrive_by", "ceremony_at", "travel_budget"],
  reservedNames: ["wedding_coordinator", "capability_advisor", "service_advisor", "pickup_helper"],
  maxDepth: 3,
  maxSites: 6,
};

/** What the server knows. Only needs in the card count, so a delegated need is left out. */
export function groundTruth(card: SuggestionCard, facts: Facts, profile: WeddingProfile, depth: number, siteCount: number): GroundTruth {
  const stay = card.members.includes("stay");
  const arrivals = card.members.includes("arrivals");
  return {
    signal: card.key,
    facts: {
      ...(stay ? { need_rooms: facts.need_rooms } : {}),
      ...(arrivals ? { arrive_air: facts.arrive_air, arrive_train: facts.arrive_train, travellers: facts.arrive_air + facts.arrive_train } : {}),
      step_free: facts.step_free,
    },
    constraints: { ...(arrivals ? { arrive_by: profile.arriveBy, ceremony_at: profile.ceremonyAt } : {}), travel_budget: profile.travelBudget },
    depth, siteCount,
  };
}

/** A plain rule-built draft, offered when no model is available. Always labelled as such. */
export function ruleDraft(truth: GroundTruth, placement: "internal" | "external"): Blueprint {
  const rooms = (truth.facts.need_rooms ?? 0) > 0;
  const travel = (truth.facts.travellers ?? 0) > 0;
  const access = (truth.facts.step_free ?? 0) > 0;
  const guest = placement === "external";
  const agents: Blueprint["agents"] = [{
    name: guest ? "travel_host" : "logistics_coordinator",
    duty: guest ? "Helps guests with their own trip and keeps the whole plan consistent for the couple." : "Keeps rooms, pick-ups, timing and cost consistent with each other.",
    capabilities: ["get_logistics_plan", "prepare_guest_requests", "save_logistics_plan", "save_partner_answers", ...(guest ? ["get_my_trip", "choose_pickup"] : [])],
    handsOffTo: access ? ["access_checker"] : [],
  }];
  // A second agent only where the job is different: nothing here needs one per partner.
  if (access) agents.push({ name: "access_checker", duty: "Answers whether trips and hotels have enough step-free places.", capabilities: ["check_step_free"], handsOffTo: [] });
  return {
    schema: "genesis.blueprint/1",
    slug: rooms && travel ? "guest-travel" : rooms ? "guest-rooms" : "guest-pickups",
    title: rooms && travel ? "Guest rooms and travel" : rooms ? "Guest rooms" : "Guest pick-ups",
    purpose: `Coordinates ${[rooms && "rooms", travel && "pick-ups"].filter(Boolean).join(" and ")} for wedding guests.`,
    placement,
    responsibilities: [
      ...(rooms ? ["Match rooms to the guests who asked for one"] : []),
      ...(travel ? ["Get every traveller to the venue before the ceremony"] : []),
      ...(access ? ["Keep step-free places for the guests who need them"] : []),
      "Stay inside the travel budget the couple set",
    ],
    agents,
    partners: [...(rooms ? ["rooms"] : []), ...(travel ? ["coaches"] : [])],
    constraints: Object.entries(truth.constraints).map(([key, value]) => ({ key, value })),
    evidence: { signal: truth.signal, facts: truth.facts },
    rationale: "Built from fixed rules because no model was used. It covers each need in the current replies and nothing else.",
  };
}
