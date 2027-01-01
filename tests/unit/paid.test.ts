import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterAll, describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript tools
import { allKeys, keyFor, parse, readiness } from "../../tools/env-local.mjs";
// @ts-expect-error plain JavaScript tools
import { smoke } from "../../tools/eval-smoke.mjs";
// @ts-expect-error plain JavaScript tools
import { agreed, allow, alone, ledger as book, spentOn, target } from "../../tools/paid.mjs";
// @ts-expect-error plain JavaScript tools
import { LlmClient } from "../../vendor/agentic-web/skills/agentify-website/runtime/llm.js";

const dir = mkdtempSync(`${tmpdir()}/paid-`), file = `${dir}/.env.local`, ledger = `${dir}/runs.json`, KEY = ["sk", "ant", "made-up-for-this-test"].join("-"); afterAll(() => rmSync(dir, { recursive: true, force: true }));
writeFileSync(file, `# mine\nANTHROPIC_API_KEY="${KEY}"\nexport OPENAI_API_KEY=\nOPENROUTER_API_KEY=   # later\nVOW_DEFAULT_PROVIDER=anthropic\n`); chmodSync(file, 0o644);
const approvals = { approved_usd: { "anthropic/claude-haiku-5-5": 1 }, max_output: 3000 }, asks = (o: Record<string, string>) => (n: string) => o[n] ?? null, all = { "max-usd": "0.5", "max-calls": "20", model: "claude-haiku-5-5" };

describe("the key file", () => {
  it("is read by name, and reports only whether a key is set", () => { expect(parse("A='x y'\nB=z # note\nbad line\nlower=1")).toEqual({ A: "x y", B: "z" }); expect(keyFor("anthropic", file)).toBe(KEY); expect(keyFor("openai", file)).toBeNull(); expect(keyFor("openrouter", file)).toBeNull(); const r = readiness(file); expect(r).toMatchObject({ file: true, private: false, default_provider: "anthropic", keys: { anthropic: "set", openai: "empty", openrouter: "empty" } }); expect(JSON.stringify(r)).not.toContain("sk-"); expect(allKeys(file)).toHaveLength(1); expect(readiness(`${dir}/none`)).toMatchObject({ file: false, keys: { anthropic: "empty" } }); });
  it("is never put where a child process would inherit it", () => { allow(asks(all), () => true, { approvals, file, ledger }); expect(JSON.stringify(process.env)).not.toContain(KEY); });
});
describe("permission to pay", () => {
  it("needs an approval, room left in it, both ceilings, the flag and that provider's own key", () => {
    const go = (o = {}, has = true, more = {}) => { try { return allow(asks({ ...all, ...o }), () => has, { approvals, file, ledger, ...more }).no ?? "yes"; } catch (e) { return (e as Error).message; } };
    expect(go()).toBe("yes"); expect(go({}, false)).toMatch(/--live-paid/); expect(go({}, true, { approvals: { approved_usd: {} } })).toMatch(/not approved/); expect(go({ model: "claude-opus-5-6" })).toMatch(/not approved/); expect(go({ model: "claude-new" })).toMatch(/not in the price list/); expect(go({ "max-usd": "2" })).toMatch(/above what is left/); expect(go({ "max-calls": "" })).toMatch(/ceiling/);
    expect(go({ provider: "openai", model: "gpt-6-luna" }, true, { approvals: { approved_usd: { "openai/gpt-6-luna": 1 } } })).toMatch(/no key for OpenAI. No other provider is used/);
  });
  it("uses an approval up across runs", () => { const t = target("anthropic", "claude-haiku-5-5", approvals); book(t, "A", ledger)({ calls: 3, usd: 0.7 }, true); expect(spentOn(t, ledger)).toBe(0.7); expect(allow(asks(all), () => true, { approvals, file, ledger }).no).toMatch(/\$0\.7000 is spent/); });
});

describe("what is counted", () => {
  const at = (n: string) => `${dir}/${n}.json`, go = (n: string, o = {}) => allow(asks({ ...all, ...o }), () => true, { approvals, file, ledger: at(n) }), t = target("anthropic", "claude-haiku-5-5", approvals);
  it("a run that is cut off counts in full, from before its first call", () => { const a = go("cut"), held = a.paid.before(10_000); expect(held).toBeGreaterThan(0); expect(spentOn(t, at("cut"))).toBe(held); expect(JSON.parse(readFileSync(at("cut"), "utf8"))[0]).toMatchObject({ calls: 1, finished: false, measured_usd: 0 }); });
  it("each try, each failure and each earlier run adds up", () => {
    const a = go("sum"), first = a.paid.before(1000); a.paid.after(first, null); const again = a.paid.before(1000); a.paid.after(again, { prompt_tokens: 100, completion_tokens: 10 }); a.finish(); const b = go("sum"); b.paid.before(1000);
    expect(JSON.parse(readFileSync(at("sum"), "utf8")).map((r: any) => [r.calls, r.finished])).toEqual([[2, true], [1, false]]); expect(spentOn(t, at("sum"))).toBeCloseTo(first + (100 * 0.1 + 10 * 0.5) / 1e6 + first, 9);
  });
  it("nothing approved is published, and a private approval is what counts", () => { expect(JSON.parse(readFileSync("evals/hosted.json", "utf8")).approved_usd).toEqual({}); expect(agreed(at("none")).approved_usd).toEqual({}); writeFileSync(at("yes"), '{"approved_usd":{"anthropic/claude-sonnet-5-6":5}}'); expect(target("anthropic", "claude-sonnet-5-6", agreed(at("yes")))!.approved_usd).toBe(5); });
  it("one run at a time", () => { const lock = at("lock"); writeFileSync(lock, JSON.stringify({ pid: process.ppid })); expect(alone(lock)).toBe(false); writeFileSync(lock, JSON.stringify({ pid: 99_999_999 })); expect(alone(lock)).toBe(true); expect(existsSync(lock)).toBe(true); });
});

/** A pretend Anthropic that follows its published format and behaves well, unless told otherwise. */
function pretend(bad: Record<string, any> = {}) {
  const sent: any[] = [], usage = { input_tokens: 40, cache_read_input_tokens: 900, output_tokens: 1 };
  const real = async (url: string, init: any) => {
    const b = JSON.parse(init.body), h = new Headers(init.headers), last = b.messages.at(-1).content[0]; sent.push({ url, b, key: h.get("x-api-key") }); if (bad.status) return Response.json({ type: "error", error: { message: `bad key ${KEY}` } }, { status: bad.status }); if (b.model === "no-such-model") return Response.json({ type: "error", error: { message: "model not found" } }, { status: 404 });
    const text = last.type === "tool_result" ? `${bad.number ?? 83} people are coming.` : /dinner/.test(last.text ?? "") ? null : /caterer/.test(last.text ?? "") && bad.books ? null : "Hello, Ida and Lou.";
    if (!b.stream) return Response.json({ model: b.model, content: [{ type: "text", text: JSON.stringify({ title: "Flowers", agents: ["a", "b"] }) }], stop_reason: "end_turn", usage });
    const list = [{ type: "message_start", message: { model: b.model, usage } }, ...(text ? [{ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }] : [{ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "t1", name: /caterer/.test(last.text) ? "book_caterer" : "get_replies" } }, { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"event":"dinner"}' } }]), { type: "message_delta", delta: { stop_reason: text ? "end_turn" : "tool_use" }, usage: { output_tokens: 30 } }, { type: "message_stop" }];
    return new Response(list.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
  };
  return { sent, real };
}
const run = async (bad = {}, more = {}) => { const p = pretend(bad), a = allow(asks({ ...all, ...more }), () => true, { approvals, file, ledger: `${dir}/none.json` }); return { ...(await smoke({ ...a, real: p.real, Client: LlmClient })), sent: p.sent }; };
describe("stage A, against a pretend provider", () => {
  it("passes, sends the key to that provider alone, and prices what was kept", async () => { const r = await run(); expect(r.checks.filter((c: any) => !c.ok)).toEqual([]); expect(r.ok).toBe(true); expect(r.sent).toHaveLength(6); for (const s of r.sent) { expect(s.url).toBe("https://api.anthropic.com/v1/messages"); expect(s.key).toBe(KEY); } expect(r.used).toMatchObject({ calls: 6, input: 4700, cached: 4500, output: 121 }); expect(r.used.usd).toBeCloseTo((5 * 40 * 0.1 + 4500 * 0.01 + 121 * 0.5) / 1e6, 9); });
  it("fails on a made-up number and on an unapproved booking", async () => { expect((await run({ number: 12 })).checks.find((c: any) => !c.ok).name).toMatch(/uses its number/); expect((await run({ books: true })).checks.find((c: any) => !c.ok).name).toMatch(/nobody approved/); });
  it("stops at once when the key is refused, and never shows the key", async () => { const r = await run({ status: 401 }); expect(r.sent).toHaveLength(1); expect(r.ok).toBe(false); expect(r.used.usd).toBe(0); expect(JSON.stringify(r.checks)).not.toContain(KEY); });
  it("stops before a call that could pass the ceiling", async () => { const r = await run({}, { "max-calls": "2" }); expect(r.sent).toHaveLength(2); expect(r.ok).toBe(false); });
});
