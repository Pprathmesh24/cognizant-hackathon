/** Keeps a paid run under both ceilings. Before each call it sets aside the most that call could cost, so the total can never pass the limit. */
export function ceiling({ maxUsd, maxCalls, usdIn, usdOut, cacheRead = usdIn, cacheWrite = usdIn, maxOutput = 1200, changed = () => {} }) {
  for (const [k, v] of Object.entries({ maxUsd, maxCalls, usdIn, usdOut })) if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw new Error(`A paid run needs ${k}.`);
  if (!(maxUsd > 0) || maxUsd > 30 || !(maxCalls > 0)) throw new Error("Set a dollar ceiling above 0 and at most 30, and a call ceiling.");
  const state = { calls: 0, usd: 0, measured: 0, assumed: 0 }, price = (i, o, read = 0, write = 0) => (Math.max(0, i - read - write) * usdIn + read * cacheRead + write * cacheWrite + o * usdOut) / 1e6;
  return {
    state,
    /** `limit` is the output limit sent with this very call. Counts two characters as a token, which is more than any common tokenizer needs for our English and JSON. */
    before(chars, limit = maxOutput) { const all = Math.ceil(chars / 2), out = limit > 0 ? Math.min(limit, maxOutput) : maxOutput, most = Math.max(price(all, out), price(all, out, 0, all)); if (state.calls >= maxCalls) throw new Error("The call ceiling is reached."); if (state.usd + most > maxUsd) throw new Error("The next call could pass the dollar ceiling."); state.calls++; state.usd += most; changed(state); return most; },
    /** Swaps what was set aside for what was used. A charge the provider states itself comes first. If it did not say, or the call broke, the full amount stays. */
    after(most, usage) { const i = usage?.prompt_tokens, o = usage?.completion_tokens; if (!Number.isFinite(i) || !Number.isFinite(o)) { state.assumed += most; return most; } const d = usage.prompt_tokens_details ?? {}, real = Number.isFinite(usage.cost) ? usage.cost : price(i, o, d.cached_tokens, d.cache_write_tokens); state.usd += real - most; state.measured += real; changed(state); return real; },
  };
}

/**
 * One request as a paid provider should get it. It keeps the output limit the site asked for, so the site's own token
 * budgets are what is measured. Sampling settings are left out: current Claude models refuse them. Models that cannot be
 * told which tool to use get "auto", and the site still accepts only the draft it asked for.
 */
export function paidRequest(body, target) {
  const { messages, tools, tool_choice, max_tokens } = body, most = target.max_output, asked = Number(max_tokens);
  const forces = tool_choice === "required" || (!!tool_choice && typeof tool_choice === "object"), choice = forces && !target.forced_tool ? "auto" : tool_choice, stream = body.stream === true;
  return { model: target.model_id, messages, ...(tools?.length ? { tools, ...(choice ? { tool_choice: choice } : {}) } : {}), stream, ...(stream ? { stream_options: { include_usage: true } } : {}), max_tokens: asked > 0 ? Math.min(asked, most) : most };
}
/** Why this model may not be called, or null. Anything missing means no. */
export function notApproved(target, maxUsd, spent = 0) {
  if (!target?.model_id || !String(target.base_url).startsWith("https://") || !target.price_read_on || !(target.max_output > 0)) return "that model has no address, published price or output limit.";
  if (!(target.approved_usd > 0)) return "the owner has not approved any spending on that model (approved_usd, kept in .private/paid-approval.json and never committed).";
  return maxUsd + spent <= target.approved_usd ? null : `the ceiling is above what is left of the $${target.approved_usd} the owner approved ($${spent.toFixed(4)} is spent).`;
}
