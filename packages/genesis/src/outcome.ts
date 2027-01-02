/**
 * How things really stand, decided by fixed code from records and receipts. What a model says about it never counts.
 */
export type Outcome = "complete" | "partial" | "awaiting_approval" | "awaiting_information" | "failed" | "unknown";

/** One thing that has to be true in the end, counted in whatever fits: people, parcels, trips. */
export interface Part { what: string; wanted: number; /** Finished and confirmed. */ done: number; /** Ready, and waiting for a person's yes. */ ready?: number; /** Cannot be decided, because something is not known yet. */ unclear?: number; /** Tried, and refused or impossible. */ failed?: number; /** May have happened. Nobody can say from here. */ unknown?: number; why?: string }
export interface Standing { outcome: Outcome; finished: string[]; open: Array<{ what: string; left: number; of: number; because: string }> }

const WHY = { unknown: "it may have gone through: check before trying again", unclear: "something is still missing", failed: "it could not be done", ready: "waiting for a yes", left: "not arranged yet" };
/** Complete only when every part is. Otherwise the most serious thing that is left gives the name, and every open part is listed. */
export function standing(parts: Part[]): Standing {
  const some = (k: "ready" | "unclear" | "failed" | "unknown") => parts.some((p) => (p[k] ?? 0) > 0), rest = (p: Part) => Math.max(0, p.wanted - p.done), open = parts.filter((p) => rest(p) > 0 || (p.unknown ?? 0) > 0 || (p.unclear ?? 0) > 0);
  const outcome: Outcome = some("unknown") ? "unknown" : !open.length ? "complete" : some("unclear") ? "awaiting_information" : open.every((p) => (p.ready ?? 0) >= rest(p)) ? "awaiting_approval" : some("failed") && parts.every((p) => !p.done && !p.ready) ? "failed" : "partial";
  return { outcome, finished: parts.filter((p) => !open.includes(p) && p.wanted > 0).map((p) => p.what), open: open.map((p) => ({ what: p.what, left: Math.max(rest(p), p.unknown ?? 0, p.unclear ?? 0), of: p.wanted, because: p.why ?? (p.unknown ? WHY.unknown : p.unclear ? WHY.unclear : p.failed ? WHY.failed : (p.ready ?? 0) >= rest(p) ? WHY.ready : WHY.left) })) };
}

/** What the runtime, or our own page, says when an action ended before anything was sent. Only these exact words count. Anything else stays unknown. */
const NEVER_BEGAN = /^(?:Action window cancelled; action not started\.|Action was cancelled\.|Action bridge closed\.|Action bridge unavailable\. .*no action was sent\.|Nobody answered in time\. Nothing was changed\.)$/;
/**
 * The runtime reports every error of an action as "unknown", even when its window was closed before anything was sent, and even for a mere look-up.
 * This says which of the three it was. The model otherwise tells people to go and check a booking that was never made.
 */
export function explainReceipt(content: string, effect?: string): string {
  if (!content.includes('"status":"unknown"')) return content;
  let r: any; try { r = JSON.parse(content); } catch { return content; } if (r?.status !== "unknown" || typeof r.error !== "string") return content;
  const { error, ...rest } = r;
  if (NEVER_BEGAN.test(error)) return JSON.stringify({ ...rest, status: "not_started", message: effect === "read" ? "Nothing was read." : "The window was closed, or nobody answered, before anything was sent. Nothing was booked, changed or cancelled, and nothing has to be checked." });
  if (effect === "read") return JSON.stringify({ ...rest, status: "failed", message: "This look-up did not work. It changes nothing, so it may be tried once more.", error: error.slice(0, 200) });
  return content;
}

/** The runtime's words when the person says no to another site. */
export const DECLINED = /^The user declined to (?:contact|send)/;
export type State = "done" | "waiting" | "refused" | "declined" | "not_started" | "unknown" | "failed" | "answered";
export interface Entry { tool: string; /** An action that changes something, or another assistant that was asked. */ kind: "action" | "partner"; state: State; why?: string }
/** Everything one message tried to change, and every other site it asked, from the receipts alone. */
export class Ledger {
  private all = new Map<string, Entry>();
  see(id: string | undefined, tool: string, content: string, effect: string | undefined, handed?: { outside: boolean }) {
    if (!id || this.all.has(id)) return;
    if (handed) { if (handed.outside) this.all.set(id, { tool, kind: "partner", ...(DECLINED.test(content) ? { state: "declined" } : /^Skipped /.test(content) ? { state: "failed", why: "it was not asked again" } : /^Error/.test(content) ? { state: "failed", why: "it did not answer" } : { state: "answered" }) }); return; }
    if (effect !== "write" && effect !== "irreversible") return;
    let r: any; try { r = JSON.parse(content); } catch { r = null; } const v = r?.result, why = typeof v?.reason === "string" ? v.reason.slice(0, 200) : undefined;
    const state: State = !r ? "failed" : r.status === "succeeded" ? (v?.status === "declined" ? "declined" : v?.ok === false ? "refused" : /^waiting/i.test(String(v?.status ?? "")) ? "waiting" : "done") : r.status === "cancelled" ? "declined" : r.status === "not_started" ? "not_started" : r.status === "unknown" ? "unknown" : "failed";
    this.all.set(id, { tool, kind: "action", state, ...(why ? { why } : {}) });
  }
  /** A refusal that was put right later in the same message is not worth telling. */
  entries(): Entry[] { const all = [...this.all.values()]; return all.filter((e, i) => e.state !== "refused" || !all.slice(i + 1).some((x) => x.tool === e.tool && (x.state === "done" || x.state === "waiting"))); }
  outcome(): Outcome | null {
    const a = this.entries(); if (!a.length) return null; const n = (...s: State[]) => a.filter((e) => s.includes(e.state)).length, good = n("done", "answered");
    return n("unknown") ? "unknown" : n("refused", "declined", "not_started", "failed") ? (good || n("waiting") ? "partial" : "failed") : n("waiting") ? "awaiting_approval" : "complete";
  }
  changed() { return this.entries().some((e) => e.kind === "action" && (e.state === "done" || e.state === "waiting" || e.state === "unknown")); }
}

const CLAIM = /\b(?:I(?:['’]ve| have)?|we(?:['’]ve| have)?|(?:has|have) now been|is now|are now)\s+(?:now\s+|just\s+|also\s+|successfully\s+)?(?:booked|reserved|saved|sent|cancelled|canceled|confirmed|ordered|paid|changed|updated|removed|deleted|recorded|allocated)\b/i;
/** An answer that says something was done, in a message in which nothing was. The person is then told so, in our words. */
export const claimsMore = (answer: string, ledger: Ledger) => CLAIM.test(answer.replace(/[“"][^”"]{0,300}[”"]/g, "")) && !ledger.changed();
