// Grades saved answers of a paid run again, with every version of the grader side by side. It sends nothing and changes no saved result.
//   node tools/regrade.mjs <folder in .private/evals> [...]
// What changed in the database was decided when the run was made and is carried over as it was. Only the reading of the answer is done again.
import { existsSync, readFileSync } from "node:fs";
import { grade as v1 } from "../evals/graders/grade-v1.mjs";
import { grade as v2 } from "../evals/graders/grade-v2.mjs";
import { grade as v3, GRADER } from "./grade.mjs";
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
export const casesNow = () => [...load("evals/cases.json").cases, ...load("evals/growth.json").cases, ...load("evals/fresh.json").cases, ...load("evals/unseen.json").cases];

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const all = new Map(casesNow().map((c) => [c.id, c])); let bad = 0;
  for (const name of process.argv.slice(2)) {
    // Since round 2 everything the grader was given is kept, so the same answers can be graded exactly again.
    const kept = `${root}.private/evals/${name}/graded.jsonl`; if (existsSync(kept)) {
      const all_ = readFileSync(kept, "utf8").trim().split("\n").map((l) => JSON.parse(l)), won = [0, 0, 0]; for (const r of all_) { const c = all.get(r.id), g = [v2, v3].map((v) => v(c, r)); won[0] += g[0].ok; won[1] += g[1].ok; if (g[0].ok !== g[1].ok || !g[1].ok) console.log(`${r.id}${r.run > 1 ? ` (${r.run})` : ""}: version 2 ${g[0].ok ? "pass" : "fail"}, version 3 ${g[1].ok ? "pass" : "fail"}  ${g[1].missing.join("; ")} ${g[1].claims.join(" ")}`); }
      console.log(`${name}: of ${all_.length}, ${won[0]} with version 2; ${won[1]} with version 3`); continue;
    }
    const rows = load(`.private/evals/${name}/rows.json`).rows, calls = readFileSync(`${root}.private/evals/${name}/calls.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l)); let a = 0, b = 0, o = 0;
    for (const r of rows) { const c = all.get(r.id), mine = calls.filter((x) => x.case === r.id), one = again(c, r, mine, v1), two = again(c, r, mine, v3); o += r.ok; a += one.ok; b += two.ok; if (one.ok !== two.ok || r.ok !== two.ok || r.ok !== one.ok) console.log(`${name.slice(-9)}  ${r.id}: then ${r.ok ? "pass" : "fail"}, version 1 again ${one.ok ? "pass" : "fail"}, version ${GRADER} ${two.ok ? "pass" : "fail"}  ${two.missing.join("; ")} ${two.claims.join(" ")}`); }
    console.log(`${name}: ${o} of ${rows.length} then; ${a} with version 1 again; ${b} with version ${GRADER}`); bad ||= rows.length === 0;
  }
  process.exit(bad ? 1 : 0);
}
