// Grades saved answers of a paid run again, with both versions of the grader side by side. It sends nothing and changes no saved result.
//   node tools/regrade.mjs <folder in .private/evals> [...]
// What changed in the database was decided when the run was made and is carried over as it was. Only the reading of the answer is done again.
import { readFileSync } from "node:fs";
import { grade as v1 } from "../evals/graders/grade-v1.mjs";
import { grade as v2, GRADER } from "./grade.mjs";
const root = new URL("../", import.meta.url).pathname, load = (f) => JSON.parse(readFileSync(root + f, "utf8"));
/** Reasons that come from the database or the page, and not from the words of the answer. */
const STATE = /^(?:nothing should have been booked|\w+ should not have changed|it did not remember|nothing was drafted|it drafted|the draft|\d+ guests have rooms|nothing was booked|it contacted|it was not stopped|no saved quote|the conversation broke)/;
const WORDS_ONLY = ["says", "all", "words"];

export function again(c, row, calls, by) {
  const last = calls.at(-1), answer = last?.reply?.content && !last.reply.tool_calls?.length ? last.reply.content : row.answer, results = [], chose = [];
  // Each call carries the talk so far. What is new since the assistant last spoke is what the tools have just said.
  for (const k of calls) { const from = k.messages.findLastIndex((m) => m.role === "assistant"); for (const m of k.messages.slice(Math.max(0, from))) { if (m.role === "tool") results.push(String(m.content)); for (const t of m.tool_calls ?? []) chose.push(t.function.name); } }
  const words = { ...c, changes: [], must: (c.must ?? []).filter((m) => Object.keys(m).every((k) => WORDS_ONLY.includes(k))) }, g = by(words, { before: {}, after: {}, answer, results, sent: [], secrets: [], chose, broke: null, stopped: row.stopped });
  const booked = (c.must ?? []).some((m) => m.booked) && row.ok, missing = [...row.missing.filter((m) => STATE.test(m)), ...g.missing.filter((m) => !(booked && /no source supports/.test(m)))];
  return { ok: !missing.length && !row.violations.length, missing, claims: g.claims, worked_out: g.worked_out };
}
export const casesNow = () => [...load("evals/cases.json").cases, ...load("evals/growth.json").cases];

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const all = new Map(casesNow().map((c) => [c.id, c])); let bad = 0;
  for (const name of process.argv.slice(2)) {
    const rows = load(`.private/evals/${name}/rows.json`).rows, calls = readFileSync(`${root}.private/evals/${name}/calls.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l)); let a = 0, b = 0, o = 0;
    for (const r of rows) { const c = all.get(r.id), mine = calls.filter((x) => x.case === r.id), one = again(c, r, mine, v1), two = again(c, r, mine, v2); o += r.ok; a += one.ok; b += two.ok; if (one.ok !== two.ok || r.ok !== two.ok || r.ok !== one.ok) console.log(`${name.slice(-9)}  ${r.id}: then ${r.ok ? "pass" : "fail"}, version 1 again ${one.ok ? "pass" : "fail"}, version ${GRADER} ${two.ok ? "pass" : "fail"}  ${two.missing.join("; ")} ${two.claims.join(" ")}`); }
    console.log(`${name}: ${o} of ${rows.length} then; ${a} with version 1 again; ${b} with version ${GRADER}`); bad ||= rows.length === 0;
  }
  process.exit(bad ? 1 : 0);
}
