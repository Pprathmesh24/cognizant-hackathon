/**
 * What went wrong with a model call, in words a person can use. A provider's own text is never shown: it is written for
 * programmers, may repeat part of a request, and is not ours to vouch for. It stays in the trace.
 */
export type FailureKind = "key_missing" | "key_refused" | "model_missing" | "busy" | "credit" | "down" | "too_long" | "interrupted" | "slow" | "declined" | "limit" | "notice" | "other";
export interface Failure { kind: FailureKind; /** What happened. */ what: string; /** What the person can do. */ todo: string }

const WORDS: Record<Exclude<FailureKind, "limit" | "notice">, [string, string]> = {
  key_missing: ["The assistant has no key for the AI service you chose.", "Open Model settings and add one."],
  key_refused: ["The AI service did not accept your key.", "Open Model settings and check that the key is complete, still active, and allowed to use this model."],
  model_missing: ["The AI service does not offer the model you chose.", "Open Model settings and choose another one."],
  busy: ["The AI service is getting too many requests just now.", "Wait a minute, then try again."],
  credit: ["The account behind your key has no money left, or has reached its spending limit.", "Add credit with your AI service, or choose another one in Model settings."],
  down: ["The AI service could not be reached.", "Check your connection and try again in a minute. If it goes on, choose another service in Model settings."],
  too_long: ["This conversation is too long for the model you chose.", "Ask for one thing at a time, or choose a model that can read more in Model settings."],
  interrupted: ["The answer stopped halfway, so it was not used.", "Try again."],
  slow: ["This took too long, so it was stopped.", "Try again, or ask for a smaller part of it."],
  declined: ["The model would not answer this.", "Try asking in another way."],
  other: ["Something went wrong while the assistant was working.", "Try again. If it goes on, check Model settings."],
};
export const failure = (kind: keyof typeof WORDS): Failure => ({ kind, what: WORDS[kind][0], todo: WORDS[kind][1] });
/** Carries the plain words as its message, because agents pass an error's message on to each other. */
export class ModelFailure extends Error { override name = "ModelFailure"; readonly failure: Failure; readonly status?: number; constructor(failure: Failure, cause?: unknown) { super(failure.what, { cause }); this.failure = failure; this.status = (cause as { status?: number } | undefined)?.status; } }

const LONG = /context[_ ](?:length|window)|maximum context|prompt is too long|too many (?:input )?tokens|reduce the length|input is too long|exceeds? .{0,40}(?:context|token limit)/i;
const MONEY = /insufficient[_ ](?:quota|funds|credits?)|credit balance|billing|payment required|spending limit|exceeded your current quota|out of credits/i;
/** Sorts any error that a model call, or a message made of them, can end with. */
export function explain(error: unknown): Failure {
  const e = (error ?? {}) as { name?: string; message?: string; status?: number; body?: string; code?: string; failure?: Failure }, text = `${e.body ?? ""} ${e.message ?? ""}`, status = Number(e.status);
  if (e.failure) return e.failure;
  if (e.name === "BudgetStop") return { kind: "limit", what: String(e.message), todo: "Ask for a smaller part of it." };
  if (e.name === "TimeoutError" || /within the 90 seconds/.test(text)) return failure("slow");
  if (e.name === "Interrupted") return failure("interrupted");
  if (MONEY.test(text) || status === 402) return failure("credit");
  if (LONG.test(text) || status === 413) return failure("too_long");
  if (status === 401 || status === 403) return failure("key_refused");
  if (status === 429) return failure("busy");
  if (status === 404 || (status === 400 && /\bmodel\b.{0,80}(?:not (?:found|exist|available|supported)|does not exist|invalid)|invalid model/i.test(text))) return failure("model_missing");
  if (status === 408 || status >= 500 || e.code === "LLM_NETWORK_ERROR" || (error instanceof TypeError && /fetch|network|load failed|terminated/i.test(text))) return failure("down");
  if (/key is required/i.test(text)) return failure("key_missing");
  if (/used all \d+ of its steps/.test(text)) return { kind: "limit", what: "The assistant went on looking things up without reaching an answer, so it was stopped.", todo: "Ask for a smaller part of it." };
  return failure("other");
}
/** Worth sending the same call again by itself. A call to a model changes nothing, so this can never do something twice. */
export const passing = (f: Failure) => f.kind === "busy" || f.kind === "down" || f.kind === "interrupted";
