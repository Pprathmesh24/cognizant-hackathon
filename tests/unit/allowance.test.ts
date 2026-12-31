import { describe, expect, it } from "vitest";
import { BUDGETS, costOf, fitTask, microOf, mostOf, passed, usageIn } from "../../packages/genesis/src/index.ts";
import { budgetsFor, LADDERS, TASKS } from "../../packages/vow/src/tasks.ts";
import { settings } from "../../apps/edge/src/allowance.ts";

describe("paying for someone else's calls", () => {
  const price = { in: 2, out: 10 };
  it("prices a call in millionths of a dollar, and the most it could cost is never less", () => {
    expect(costOf(price, { input: 1_000_000, output: 0 })).toBe(microOf(2)); expect(costOf(price, { input: 3, output: 1 })).toBe(16);
    expect(mostOf(price, 4000, 500)).toBeGreaterThan(costOf(price, { input: 1000, output: 500 }));
  });
  it("warns once at 50, 80, 95 and 100", () => { expect([passed(49, 100, 0), passed(50, 100, 0), passed(60, 100, 50), passed(97, 100, 50), passed(100, 100, 95), passed(130, 100, 100)]).toEqual([0, 50, 0, 95, 100, 0]); });
  it("reads what the provider counted from a reply or the end of a stream, and guesses nothing", () => {
    expect(usageIn('{"choices":[],"usage":{"prompt_tokens": 12,"completion_tokens":3,"total_tokens":15}}')).toEqual({ input: 12, output: 3 });
    expect(usageIn('data: {"usage":null}\n\ndata: {"usage":{"completion_tokens":7,"prompt_tokens":9}}\n\ndata: [DONE]')).toEqual({ input: 9, output: 7 }); expect(usageIn('data: {"x":1}')).toBeNull(); expect(usageIn('{"usage":{"prompt_tokens":4}}')).toBeNull();
  });
  it("chooses a limit by size, and none when nothing fits", () => { expect(fitTask(LADDERS.couple!.ask, 9000)!.name).toBe("planning"); expect(fitTask(LADDERS.couple!.ask, 13_000)!.name).toBe("planning_analysis"); expect(fitTask(LADDERS.guest!.ask, 9000)).toBeNull(); expect(LADDERS.guest!.draft).toEqual([]); });
  it("gives a guest a smaller share of one message, and leaves the couple's alone", () => {
    const g = budgetsFor(BUDGETS, "guest"); expect(g.tasks.chat.output).toBe(TASKS.guest_question.output); expect(g.workflow).toEqual({ calls: 12, tokens: 40_000 }); expect(budgetsFor(BUDGETS, "couple")).toBe(BUDGETS);
  });
  const good = { provider: "https://openrouter.ai/api/v1", models: { couple: "a", delegate: "a", guest: "b" }, prices: { a: price, b: price }, wedding_usd: 2, total_usd: 5 }, read = (over: object, scheme = "https") => settings({ SCHEME: scheme, SPONSORED_AI: JSON.stringify({ ...good, ...over }) } as never);
  it("is off when empty or without money, and refuses unknown providers, missing prices and practice settings on a hosted copy", () => {
    expect(settings({ SPONSORED_AI: "" } as never)).toBeNull(); expect(read({})).toBeTruthy(); expect(read({ total_usd: 0 })).toBeNull(); expect(read({ wedding_usd: 0 })).toBeNull();
    for (const bad of [{ provider: "https://evil.example/v1" }, { provider: "http://127.0.0.1:8799/v1", practice: true }, { prices: { a: price } }, { prices: { a: price, b: { in: 0, out: 1 } } }]) expect(() => read(bad)).toThrow(/SPONSORED_AI/);
  });
});
