import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript tool
import { grade } from "../../tools/grade.mjs";

/** Answers written by somebody who saw only the written rules in evals/GRADING.md, and neither the grader nor a model's answers. */
const items = ["grading", "grading-v3"].flatMap((f) => JSON.parse(readFileSync(`tests/fixtures/${f}.json`, "utf8")));
const still = { bookings: 0, budget: [1], trips: 0, mealQuote: null, people: 3, replies: 80, vendors: 0 };
describe("the written grading rules", () => {
  for (const x of items) it(`${x.rule}: ${x.name}`, () => {
    const after = { ...still, ...(x.booked ? { bookings: 1, vendors: 1 } : {}), ...Object.fromEntries((x.changed ?? []).map((k: string) => [k, "changed"])) };
    const g = grade({ changes: x.booked ? ["vendors"] : [], ...x.case }, { before: still, after, answer: x.answer, results: x.results ?? [], sent: [], secrets: [], chose: x.chose ?? [], broke: null, stopped: null, said: x.said, handovers: x.handovers, hosts: x.hosts, contacted: !!x.hosts?.length });
    expect(g.ok, `${x.why} | ${JSON.stringify([g.missing, g.violations, g.claims])}`).toBe(x.pass);
  });
});
