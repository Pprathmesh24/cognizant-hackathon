/**
 * When to grow, and how little growth is enough. Fully deterministic: no model runs until
 * the owner chooses to explore a suggestion.
 */

export interface DemandRule {
  key: string;
  /** Facts that count towards this need. */
  facts: readonly string[];
  /** Below this many, nothing is suggested. */
  threshold: number;
}

export interface Demand { key: string; affected: number; active: boolean }

export function evaluateDemand(rules: readonly DemandRule[], facts: Record<string, number>, covered: ReadonlySet<string>): Demand[] {
  return rules.map((rule) => {
    const affected = rule.facts.reduce((sum, f) => sum + (facts[f] ?? 0), 0);
    return { key: rule.key, affected, active: affected >= rule.threshold && !covered.has(rule.key) };
  });
}

export const CHOICES = ["explore", "later", "arranged", "external", "delegate", "dismiss", "reenable"] as const;
export type Choice = (typeof CHOICES)[number];
export type SuggestionState = "open" | "exploring" | "snoozed" | "arranged" | "external" | "delegated" | "dismissed";

export interface Suggestion { key: string; state: SuggestionState; owner: string | null; snoozeUntil: string | null }

export const freshSuggestion = (key: string): Suggestion => ({ key, state: "open", owner: null, snoozeUntil: null });

/** The owner's choice about one need. A settled choice stays settled until it is re-enabled. */
export function choose(current: Suggestion, choice: Choice, input: { owner?: string; now: Date; snoozeDays?: number }): Suggestion {
  const base = { key: current.key, owner: null, snoozeUntil: null };
  switch (choice) {
    case "explore": return { ...base, state: "exploring", owner: current.state === "delegated" ? current.owner : null };
    case "later": return { ...base, state: "snoozed", snoozeUntil: new Date(input.now.getTime() + (input.snoozeDays ?? 7) * 86_400_000).toISOString() };
    case "arranged": return { ...base, state: "arranged" };
    case "external": return { ...base, state: "external" };
    case "delegate":
      if (!input.owner) throw new Error("Choose who will handle this.");
      return { ...base, state: "delegated", owner: input.owner };
    case "dismiss": return { ...base, state: "dismissed" };
    case "reenable": return { ...base, state: "open" };
  }
}

/** Whether a need may be shown to the owner now. */
export function mayPrompt(s: Suggestion, now: Date): boolean {
  if (s.state === "open" || s.state === "exploring") return true;
  return s.state === "snoozed" && !!s.snoozeUntil && new Date(s.snoozeUntil) <= now;
}

/** Whether growth work on this need may start. Someone else's responsibility is left alone. */
export function mayAct(s: Suggestion, actor: string): { ok: boolean; reason?: string } {
  if (s.owner && s.owner !== actor) return { ok: false, reason: `${s.owner} is handling this. Take it back first if you want to change that.` };
  if (s.state === "external") return { ok: false, reason: "This is managed outside this site." };
  if (s.state === "arranged") return { ok: false, reason: "This is already arranged." };
  if (s.state === "dismissed") return { ok: false, reason: "This was dismissed." };
  return { ok: true };
}

export type Response = "nothing" | "software" | "existing_agent" | "specialist";

export interface SituationInput {
  affected: number;
  threshold: number;
  settled: boolean;
  /** Plain counting or record keeping. */
  administrative: boolean;
  /** How many different providers are needed to meet the need. */
  providersNeeded: number;
  /** Conditions that depend on each other, such as a pick-up time and a start time. */
  linkedConstraints: number;
  /** People other than the owner who need their own access. */
  independentUsers: number;
  /** Someone other than the owner is responsible. */
  separateOwner: boolean;
}

export interface Assessment {
  response: Response;
  because: string;
  rejected: Array<{ response: Response; because: string }>;
  placement?: { recommended: "internal" | "external"; because: string; ask: boolean };
}

/** The simplest adequate response. Each step up needs a reason the step below cannot meet. */
export function assess(s: SituationInput): Assessment {
  const rejected: Assessment["rejected"] = [];
  if (s.settled) return { response: "nothing", because: "The owner has already settled this.", rejected };
  if (s.affected < s.threshold) return { response: "nothing", because: `Only ${s.affected} affected, below the level worth raising (${s.threshold}).`, rejected };
  rejected.push({ response: "nothing", because: `${s.affected} people are affected and nobody is handling it.` });
  if (s.administrative) return { response: "software", because: "This is counting and record keeping. Ordinary software does it.", rejected };
  rejected.push({ response: "software", because: "It needs answers from other businesses, not only our own records." });
  if (s.providersNeeded <= 1 && s.linkedConstraints < 2) {
    return { response: "existing_agent", because: "One business can meet this. The existing coordinator can ask it directly.", rejected };
  }
  rejected.push({ response: "existing_agent", because: `It spans ${s.providersNeeded} providers and ${s.linkedConstraints} conditions that affect each other, and it has to be kept right as replies change.` });

  const reasons: string[] = [];
  if (s.independentUsers >= 40) reasons.push(`${s.independentUsers} people need to see and change their own details`);
  if (s.separateOwner) reasons.push("someone else is responsible for it");
  const external = reasons.length > 0;
  return {
    response: "specialist",
    because: "The answers from several businesses affect each other and change as people reply. One helper should keep them consistent.",
    rejected,
    placement: {
      recommended: external ? "external" : "internal",
      because: external ? `${reasons.join(", and ")}, so its own address is easier to share.` : "Only the owner works with it, so a separate address would add nothing.",
      ask: true,
    },
  };
}
