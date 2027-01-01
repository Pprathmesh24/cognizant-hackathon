import type { Budgets, Task } from "../../genesis/src/index.ts";

/**
 * Provisional ceilings for each kind of work, in tokens for one call: the owner's proposals of 31 December
 * 2026. They are limits and not targets, and none has been measured on a hosted model yet. `inUse` says
 * whether anything asks for it today. `was` is the proposal where a measurement made us change it.
 */
export const TASKS = {
  guest_faq: { input: 1_000, output: 150, inUse: false, note: "Answered from the records with no model. The assistant's own instructions already need about 2,600." },
  guest_question: { input: 6_000, output: 500, inUse: true, was: { input: 3_000 }, note: "One call reads about 2,600 before the conversation grows." },
  couple_query: { input: 4_000, output: 800, inUse: false, note: "Not told apart from planning: size does not show how hard a question is, and only what is used is paid for." },
  planning: { input: 12_000, output: 3_000, inUse: true },
  planning_analysis: { input: 20_000, output: 5_000, inUse: true },
  coordination: { input: 24_000, output: 4_000, inUse: true },
  agent_draft: { input: 16_000, output: 6_000, inUse: true },
  site_change: { input: 12_000, output: 4_000, inUse: false, note: "For Customise with AI." },
  site_design: { input: 32_000, output: 16_000, inUse: false, note: "For Customise with AI." },
  site_design_large: { input: 64_000, output: 32_000, inUse: false, note: "For Customise with AI." },
} as const satisfies Record<string, { input: number; output: number; inUse: boolean; was?: { input?: number; output?: number }; note?: string }>;
export type TaskName = keyof typeof TASKS;
const pick = (...names: TaskName[]): Task[] => names.map((name) => ({ name, input: TASKS[name].input, output: TASKS[name].output }));
/** What a role may ask a paid model for, smallest first. The server chooses by size, never by what a page claims. */
export const LADDERS: Record<string, { ask: Task[]; draft: Task[] }> = {
  couple: { ask: pick("planning", "planning_analysis", "coordination"), draft: pick("agent_draft") },
  delegate: { ask: pick("planning"), draft: pick("agent_draft") },
  guest: { ask: pick("guest_question"), draft: [] },
};

/** The page's own limits for one message. A guest's question is short and may not set off a long chain of calls. */
export function budgetsFor(base: Budgets, role: string): Budgets {
  if (role === "couple" || role === "delegate") return base;
  if (role !== "guest" && role !== "public") return base;
  const least = (k: "chat" | "tool" | "partner") => ({ ...base.tasks[k], output: Math.min(base.tasks[k].output, TASKS.guest_question.output) });
  return { ...base, tasks: { ...base.tasks, chat: { ...least("chat"), input: Math.min(base.tasks.chat.input, 12_000) }, tool: least("tool"), partner: least("partner") }, workflow: { calls: Math.min(base.workflow.calls, 12), tokens: Math.min(base.workflow.tokens, 40_000) } };
}
