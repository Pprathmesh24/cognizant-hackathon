/** Keeps a paid run under both ceilings. Before each call it sets aside the most that call could cost, so the total can never pass the limit. */
export function ceiling({ maxUsd, maxCalls, usdIn, usdOut, maxOutput = 1200 }) {
  for (const [k, v] of Object.entries({ maxUsd, maxCalls, usdIn, usdOut })) if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw new Error(`A paid run needs ${k}.`);
  if (!(maxUsd > 0) || maxUsd > 30 || !(maxCalls > 0)) throw new Error("Set a dollar ceiling above 0 and at most 30, and a call ceiling.");
  const state = { calls: 0, usd: 0, measured: 0, assumed: 0 }, price = (i, o) => (i * usdIn + o * usdOut) / 1e6;
  return {
    state,
    /** Counts two characters as a token, which is more than any common tokenizer needs for our English and JSON. */
    before(chars) { const most = price(Math.ceil(chars / 2), maxOutput); if (state.calls >= maxCalls) throw new Error("The call ceiling is reached."); if (state.usd + most > maxUsd) throw new Error("The next call could pass the dollar ceiling."); state.calls++; state.usd += most; return most; },
    /** Swaps what was set aside for what was used. If the provider did not say, or the call broke, the full amount stays. */
    after(most, usage) { const i = usage?.prompt_tokens, o = usage?.completion_tokens; if (!Number.isFinite(i) || !Number.isFinite(o)) { state.assumed += most; return most; } const real = price(i, o); state.usd += real - most; state.measured += real; return real; },
  };
}

/**
 * One request as a paid provider should get it. It keeps the output limit the site asked for, so the site's own token
 * budgets are what is measured. Sampling settings are left out: current Claude models refuse them. Models that cannot be
 * told which tool to use get "auto", and the site still accepts only the draft it asked for.
 */
export function paidRequest(body, target) {
  const { messages, tools, tool_choice, max_tokens } = body, most = target.max_output, asked = Number(max_tokens);
  const forces = tool_choice === "required" || (!!tool_choice && typeof tool_choice === "object"), choice = forces && !target.forced_tool ? "auto" : tool_choice;
  return { model: target.model_id, messages, ...(tools?.length ? { tools, ...(choice ? { tool_choice: choice } : {}) } : {}), stream: false, max_tokens: asked > 0 ? Math.min(asked, most) : most };
}
/** Why this model may not be called, or null. Anything missing means no. */
export function notApproved(target, maxUsd) {
  if (!target?.model_id || !String(target.base_url).startsWith("https://") || !target.price_read_on || !(target.max_output > 0)) return "that model has no address, published price or output limit in evals/hosted.json.";
  if (!(target.approved_usd > 0)) return "the owner has not approved any spending on that model (approved_usd in evals/hosted.json).";
  return maxUsd <= target.approved_usd ? null : `the ceiling is above the $${target.approved_usd} the owner approved.`;
}
