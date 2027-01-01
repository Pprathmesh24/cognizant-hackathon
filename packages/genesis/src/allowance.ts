/**
 * Money for model calls that someone other than the asker pays for. Fixed arithmetic only. A dollar
 * for a million tokens is a millionth of a dollar for one, so prices need no conversion.
 */
/** Some providers keep text that is sent again. Reading it back costs less, and keeping it may cost more than sending it once. */
export interface Price { in: number; out: number; cacheRead?: number; cacheWrite?: number }
/** `input` is everything that was read. `read` and `write` are the parts of it that were kept already, or kept now. */
export interface Usage { input: number; output: number; read?: number; write?: number }
export const usdOf = (micro: number) => micro / 1e6;
export const microOf = (usd: number) => Math.round(usd * 1e6);

export const costOf = (p: Price, { input, output, read = 0, write = 0 }: Usage) => Math.ceil(Math.max(0, input - read - write) * p.in + read * (p.cacheRead ?? p.in) + write * (p.cacheWrite ?? p.in) + output * p.out);
/** The most one call can cost. Two bytes a token is more than common tokenizers need, so the real count comes in lower. */
export const mostOf = (p: Price, bytes: number, maxOutput: number) => costOf({ in: Math.max(p.in, p.cacheWrite ?? 0), out: p.out }, { input: Math.ceil(bytes / 2), output: maxOutput });

export const LEVELS = [50, 80, 95, 100] as const;
/** The highest level newly passed, or 0. Each is told once. */
export function passed(spent: number, budget: number, told: number): number {
  const at = budget > 0 ? (spent / budget) * 100 : 100;
  return [...LEVELS].reverse().find((l) => at >= l && l > told) ?? 0;
}

export interface Task { name: string; input: number; output: number }
/** The smallest task whose reading limit holds this request, or null when none does. */
export const fitTask = (ladder: readonly Task[], tokens: number): Task | null => ladder.find((t) => tokens <= t.input) ?? null;

/** What the provider said it counted, from the whole reply or the end of a stream. */
export function usageIn(text: string): Usage | null {
  const at = text.lastIndexOf('"usage"'); if (at < 0) return null;
  const read = (k: string) => { const m = new RegExp(`"${k}"\\s*:\\s*(\\d+)`).exec(text.slice(at)); return m ? Number(m[1]) : null; }, input = read("prompt_tokens"), output = read("completion_tokens"), kept = read("cached_tokens"), keeping = read("cache_write_tokens");
  return input === null || output === null ? null : { input, output, ...(kept ? { read: kept } : {}), ...(keeping ? { write: keeping } : {}) };
}
