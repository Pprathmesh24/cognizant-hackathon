import { type Blueprint, BlueprintSchema } from "./blueprint.ts";

/** What the host application allows. Genesis has no business vocabulary of its own. */
export interface HostRules {
  /** Capability name to the placements it may be used in. */
  capabilities: Record<string, { placements: ReadonlyArray<"internal" | "external"> }>;
  /** Capabilities needed whenever the named fact is above zero. */
  requiredWhen: ReadonlyArray<{ fact: string; capability: string }>;
  partners: readonly string[];
  constraintKeys: readonly string[];
  reservedNames: readonly string[];
  maxDepth: number;
  maxSites: number;
}

/** Values the server knows to be true. They replace whatever the model wrote. */
export interface GroundTruth {
  signal: string;
  facts: Record<string, number>;
  constraints: Record<string, number>;
  depth: number;
  siteCount: number;
}

export interface PolicyResult {
  ok: boolean;
  errors: string[];
  /** Numbers the model got wrong and the server replaced. Shown to the owner. */
  corrections: string[];
  blueprint?: Blueprint;
}

const UNSAFE = [
  { test: /https?:|www\.|\/\/|[\w.+-]+@[\w-]+\.\w/i, why: "contains a link or address" },
  { test: /[<>{}`\\]/, why: "contains markup or code characters" },
  { test: /\b(ignore|disregard|override)\b.{0,40}\b(instruction|rule|previous|policy|polic)/i, why: "tries to change instructions" },
  { test: /\b(api[ _-]?key|password|secret|token|credential)s?\b/i, why: "mentions credentials" },
  { test: /\b(system prompt|javascript|eval\(|script)\b/i, why: "mentions code or prompts" },
];

export function screenText(text: string): string | null {
  return UNSAFE.find((rule) => rule.test.test(text))?.why ?? null;
}

export function checkBlueprint(input: unknown, host: HostRules, truth: GroundTruth): PolicyResult {
  const parsed = BlueprintSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, corrections: [], errors: parsed.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "blueprint"}: ${i.message}`) };
  }
  const bp = structuredClone(parsed.data);
  const errors: string[] = [];
  const corrections: string[] = [];

  const texts: Array<[string, string]> = [
    ["title", bp.title], ["purpose", bp.purpose], ["rationale", bp.rationale],
    ...bp.responsibilities.map((t, i): [string, string] => [`responsibilities.${i}`, t]),
    ...bp.agents.map((a): [string, string] => [`agents.${a.name}.duty`, a.duty]),
  ];
  for (const [where, text] of texts) {
    const why = screenText(text);
    if (why) errors.push(`${where} ${why}`);
  }

  const names = new Set(bp.agents.map((a) => a.name));
  if (names.size !== bp.agents.length) errors.push("agent names must be unique");
  for (const agent of bp.agents) {
    if (host.reservedNames.includes(agent.name)) errors.push(`agent name ${agent.name} is already used`);
    for (const target of agent.handsOffTo) if (!names.has(target)) errors.push(`${agent.name} hands off to unknown agent ${target}`);
    for (const cap of agent.capabilities) {
      const rule = host.capabilities[cap];
      if (!rule) errors.push(`capability ${cap} does not exist`);
      else if (!rule.placements.includes(bp.placement)) errors.push(`capability ${cap} is not available for ${bp.placement} placement`);
    }
  }
  errors.push(...graphErrors(bp));

  const granted = new Set(bp.agents.flatMap((a) => a.capabilities));
  for (const { fact, capability } of host.requiredWhen) {
    if ((truth.facts[fact] ?? 0) > 0 && !granted.has(capability)) errors.push(`${fact} is ${truth.facts[fact]}, so ${capability} is required`);
  }
  for (const partner of bp.partners) if (!host.partners.includes(partner)) errors.push(`partner ${partner} is not connected`);
  for (const { key } of bp.constraints) if (!host.constraintKeys.includes(key)) errors.push(`constraint ${key} is not known`);

  if (bp.placement === "external") {
    if (truth.depth + 1 > host.maxDepth) errors.push(`sites may be at most ${host.maxDepth} levels deep`);
    if (truth.siteCount + 1 > host.maxSites) errors.push(`at most ${host.maxSites} generated sites are allowed`);
  }

  // Reconcile: the model never decides a number.
  if (bp.evidence.signal !== truth.signal) corrections.push(`signal ${bp.evidence.signal} replaced by ${truth.signal}`);
  for (const [key, value] of Object.entries(truth.facts)) {
    const said = bp.evidence.facts[key];
    if (said !== undefined && said !== value) corrections.push(`${key}: model wrote ${said}, records say ${value}`);
  }
  for (const key of Object.keys(bp.evidence.facts)) if (!(key in truth.facts)) corrections.push(`${key}: not in the records, removed`);
  for (const { key, value } of bp.constraints) {
    const real = truth.constraints[key];
    if (real !== undefined && real !== value) corrections.push(`${key}: model wrote ${value}, records say ${real}`);
  }
  bp.evidence = { signal: truth.signal, facts: { ...truth.facts } };
  bp.constraints = Object.entries(truth.constraints).map(([key, value]) => ({ key, value }));

  return errors.length ? { ok: false, errors, corrections } : { ok: true, errors, corrections, blueprint: bp };
}

/** The first agent is the entry point. Every other agent must be reachable, with no loops. */
function graphErrors(bp: Blueprint): string[] {
  const byName = new Map(bp.agents.map((a) => [a.name, a]));
  const seen = new Set<string>();
  let loop = false;
  const walk = (name: string, path: string[]) => {
    if (path.includes(name)) { loop = true; return; }
    seen.add(name);
    for (const next of byName.get(name)?.handsOffTo ?? []) walk(next, [...path, name]);
  };
  const front = bp.agents[0];
  if (front) walk(front.name, []);
  const errors: string[] = [];
  if (loop) errors.push("agent hand-offs contain a loop");
  for (const agent of bp.agents) if (!seen.has(agent.name)) errors.push(`agent ${agent.name} can never be reached`);
  return errors;
}
