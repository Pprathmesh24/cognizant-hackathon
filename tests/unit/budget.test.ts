import { describe, expect, it } from "vitest";
import { BUDGETS, type Budgets, BudgetStop, estimateTokens, tokensIn, type ModelReply, readBudgets, unusable, withBudget, Workflow } from "../../packages/genesis/src/index.ts";

const small = (over: Partial<Budgets["workflow"]> = {}, output = 100): Budgets => ({ tasks: { chat: { input: 200, output, calls: 5 }, tool: { input: 200, output, calls: 5 }, partner: { input: 200, output, calls: 3 }, draft: { input: 400, output: output * 4, calls: 3 } }, workflow: { calls: 6, tokens: 1000, ...over }, retries: 1 });
const words = (content: string, extra: Partial<ModelReply> = {}): ModelReply => ({ content, toolCalls: [], finishReason: "stop", usage: { prompt_tokens: 10, completion_tokens: 5 }, ...extra });
const using = (name: string, args: string, extra: Partial<ModelReply> = {}) => words("", { toolCalls: [{ function: { name, arguments: args } }], finishReason: "tool_calls", ...extra });
/** Stands in for the runtime's client: it posts through fetch, as the real one does, and gives scripted replies. */
function client(replies: Array<ModelReply | Error>) {
  const sent: any[] = [];
  return { sent, baseUrl: "http://model", async chat(r: any) { await fetch("http://model/chat/completions", { method: "POST", body: JSON.stringify({ messages: r.messages, stream: true }) }); const next = replies.shift() ?? words("done"); if (next instanceof Error) throw next; return next; } };
}
/** Runs with a pretend network and checks the real one is put back. */
async function online<T>(c: ReturnType<typeof client>, run: () => Promise<T>) { const real = globalThis.fetch, fake = (async (_: any, init: any) => { c.sent.push(JSON.parse(init.body)); return new Response("{}"); }) as typeof fetch; globalThis.fetch = fake; try { return await run(); } finally { expect(globalThis.fetch).toBe(fake); globalThis.fetch = real; } }
const ask = { messages: [{ role: "user", content: "hi" }] };

describe("limits", () => {
  it("allows a call exactly at each limit and stops one past it", () => {
    const w = new Workflow(small()); w.close(w.open("chat", 200)); expect(() => new Workflow(small()).open("chat", 201)).toThrow(/limit for talking to you is 200/);
    const calls = new Workflow(small({ calls: 2 })); for (let i = 0; i < 2; i++) calls.close(calls.open("chat", 1), { input: 1, output: 1 }); expect(() => calls.open("chat", 1)).toThrow("limit of 2 model calls");
    const kind = new Workflow(small()); for (let i = 0; i < 3; i++) kind.close(kind.open("partner", 1), { input: 1, output: 1 }); expect(() => kind.open("partner", 1)).toThrow("for partner sites"); expect(() => kind.open("chat", 1)).not.toThrow();
  });
  it("gives a smaller reply near the token limit, then stops", () => {
    const w = new Workflow(small({ tokens: 400 })); w.close(w.open("chat", 150), { input: 150, output: 50 });
    expect(w.open("chat", 136).output).toBe(64); const x = new Workflow(small({ tokens: 400 })); x.close(x.open("chat", 150), { input: 150, output: 50 }); expect(() => x.open("chat", 137)).toThrow("400 tokens"); expect(x.stopped).toContain("400 tokens");
  });
  it("sets room aside, so calls made together cannot pass the limit together", () => { const w = new Workflow(small({ tokens: 500 })); w.open("chat", 150); w.open("tool", 150); expect(() => w.open("tool", 1)).toThrow("500 tokens"); });
  it("counts a call in full when nobody says what it used", () => { const w = new Workflow(small()); w.close(w.open("chat", 20)); expect(w.tokens).toBe(120); const t = w.open("chat", 20); w.close(t, { input: 3, output: 2 }); w.close(t, { input: 3, output: 2 }); expect(w.tokens).toBe(125); });
  it("lets a draft be longer than an answer", () => expect(BUDGETS.tasks.draft.output).toBeGreaterThanOrEqual(BUDGETS.tasks.chat.output * 2));
});
describe("settings", () => {
  it("changes only what is named", () => { const b = readBudgets('{"workflow":{"calls":9},"tasks":{"draft":{"output":4000}}}'); expect(b.workflow).toEqual({ calls: 9, tokens: BUDGETS.workflow.tokens }); expect(b.tasks.draft.output).toBe(4000); expect(BUDGETS.workflow.calls).not.toBe(9); expect(readBudgets("")).toBe(BUDGETS); });
  it.each(["{", "[]", '{"workflow":{"calls":0}}', '{"workflow":{"calls":1.5}}', '{"workflow":{"calls":"9"}}', '{"workflow":{"calls":999}}', '{"other":1}', '{"tasks":{"chat":5}}', '{"tasks":{"spend":{"calls":1}}}', '{"__proto__":{"calls":1}}'])("refuses %s", (t) => expect(() => readBudgets(t)).toThrow());
});
describe("replies", () => {
  it.each([["a cut tool call", using("save", '{"a":1}', { finishReason: "length" })], ["truncated JSON", using("save", '{"a":')], ["JSON in Markdown", using("save", '```json\n{"a":1}\n```')], ["JSON with an explanation", using("save", 'Here it is: {"a":1}')], ["a list", using("save", "[1]")], ["null", using("save", "null")], ["nothing but a cut", words("", { finishReason: "length" })]])("never uses %s", (_, r) => expect(unusable(r)).toBeTruthy());
  it("uses whole calls, and calls without arguments", () => { expect(unusable(using("save", '{"a":1}'))).toBeNull(); expect(unusable(using("list", ""))).toBeNull(); expect(unusable(words("Hello"))).toBeNull(); });
  it("accepts only the draft when a draft is due", () => { expect(unusable(words('{"purpose":"x"}'), "propose")).toBeTruthy(); expect(unusable(using("other", "{}"), "propose")).toBeTruthy(); expect(unusable(using("propose", "{}"), "propose")).toBeNull(); });
});
describe("a model inside a budget", () => {
  it("sends the output limit, keeps everything else, and leaves the page's own network alone", async () => { const c = client([words("hello")]), w = new Workflow(small()); await online(c, () => withBudget(c, w, () => "chat").chat(ask)); expect(c.sent[0]).toEqual({ messages: ask.messages, stream: true, max_tokens: 100 }); expect(w.report()).toMatchObject({ calls: 1, tokens: 15, measured_calls: 1 }); expect(withBudget(c, w, () => "chat").baseUrl).toBe("http://model"); });
  it("tries a cut call once more, and counts both", async () => { const c = client([using("save", '{"a":'), using("save", '{"a":1}')]), w = new Workflow(small()); const r = await online(c, () => withBudget(c, w, () => "tool").chat(ask)); expect(r.toolCalls[0]!.function.arguments).toBe('{"a":1}'); expect(w.report()).toMatchObject({ calls: 2, tokens: 30, retries: 1, stopped: null }); expect(c.sent[1].messages.at(-1).content).toContain("not valid JSON"); });
  it("stops after its retries without handing the reply on", async () => { const c = client([using("save", "{"), using("save", "{"), using("save", '{"a":1}')]), w = new Workflow(small()); await expect(online(c, () => withBudget(c, w, () => "tool").chat(ask))).rejects.toThrow(BudgetStop); expect(c.sent).toHaveLength(2); expect(w.stopped).toContain("It was not used"); });
  it("has no retry left when the calls are used up", async () => { const c = client([using("save", "{"), using("save", '{"a":1}')]), w = new Workflow(small({ calls: 1 })); await expect(online(c, () => withBudget(c, w, () => "tool").chat(ask))).rejects.toThrow("limit of 1 model calls"); expect(c.sent).toHaveLength(1); });
  it("shares one total between sites", async () => { const c = client([]), w = new Workflow(small({ calls: 3 })), mine = withBudget(c, w, () => "chat"), theirs = withBudget(c, w, () => "partner"); await online(c, async () => { await mine.chat(ask); await theirs.chat(ask); await theirs.chat(ask); await expect(mine.chat(ask)).rejects.toThrow("3 model calls"); }); });
  it("asks for the draft by name and drops the words around it", async () => { const c = client([using("propose", '{"purpose":"x"}', { content: "Sure! Here is the draft:" })]), w = new Workflow(small()); const r = await online(c, () => withBudget(c, w, () => "draft", () => "propose").chat(ask)); expect(c.sent[0]).toMatchObject({ max_tokens: 400, tool_choice: { function: { name: "propose" } } }); expect(r.content).toBe(""); });
  it("keeps the same rule when a provider cannot be told which tool to use", async () => { const no = Object.assign(new Error("no"), { status: 400, body: "tool_choice is not supported" }), c = client([no, words("Here is a draft in words"), using("propose", "{}")]), w = new Workflow(small()); await online(c, () => withBudget(c, w, () => "draft", () => "propose").chat(ask)); expect(c.sent.map((s) => !!s.tool_choice)).toEqual([true, false, false]); expect(w.report()).toMatchObject({ calls: 3, retries: 1 }); });
  it("uses the other name for the limit when a provider asks", async () => { const no = Object.assign(new Error("no"), { status: 400, body: "Use 'max_completion_tokens' instead." }), c = client([no, words("hi")]), w = new Workflow(small()); await online(c, () => withBudget(c, w, () => "chat").chat(ask)); expect(c.sent[1]).toMatchObject({ max_completion_tokens: 100 }); expect(c.sent[1].max_tokens).toBeUndefined(); });
  it("does not repeat other failures, and counts one that may have been charged", async () => { const c = client([Object.assign(new Error("busy"), { status: 500 })]), w = new Workflow(small()); await expect(online(c, () => withBudget(c, w, () => "chat").chat(ask))).rejects.toThrow("busy"); expect(c.sent).toHaveLength(1); expect(w.tokens).toBe(estimateTokens([ask.messages, []]) + 100); });
  it("says when an answer was cut", async () => { const c = client([words("The coach leaves at", { finishReason: "length" })]); expect((await online(c, () => withBudget(c, new Workflow(small()), () => "chat").chat(ask))).content).toContain("cut short"); });
  it("does not count too few tokens, as measured with a real model", () => { expect(estimateTokens("x".repeat(3000))).toBe(1000); expect(tokensIn(3001)).toBe(1001); });
  it("adds almost no time", () => { const big = [{ role: "user", content: "x".repeat(30_000) }], w = new Workflow(readBudgets('{"workflow":{"calls":60,"tokens":400000},"tasks":{"chat":{"calls":60}}}')), from = performance.now(); for (let i = 0; i < 30; i++) w.close(w.open("chat", estimateTokens(big)), { input: 1, output: 1 }); expect((performance.now() - from) / 30).toBeLessThan(5); });
});
