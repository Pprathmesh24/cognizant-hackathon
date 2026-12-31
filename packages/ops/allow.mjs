// What may leave the application for operations: whole numbers under fixed names. Everything else is refused, not cleaned.
// There is no free text anywhere in a batch, so a prompt, a name, an address or a key has nowhere to hide.
export const NAMES = ["connector_call", "eval_case", "scheduled_round"];
export const OUTCOMES = ["ok", "refused", "unreachable", "bad_answer", "changed", "held_back", "failed", "violation"];
export const KINDS = ["synthetic", "aggregate"];
export const LIMITS = { bytes: 65_536, counters: 200, count: 1_000_000, ms: 1_000_000_000 };
const HOUR = /^20\d\d-(0[1-9]|1[0-2])-([0-2]\d|3[01])T([01]\d|2[0-3])$/, whole = (v, most) => Number.isInteger(v) && v >= 0 && v <= most;
const only = (o, keys) => o !== null && typeof o === "object" && !Array.isArray(o) && Object.keys(o).every((k) => keys.includes(k));

/** Reads a batch as text. @returns {{ ok: true, batch: any } | { ok: false, why: string }} */
export function readBatch(text) {
  const no = (why) => ({ ok: false, why });
  if (typeof text !== "string" || new TextEncoder().encode(text).length > LIMITS.bytes) return no("The batch is too big.");
  let b; try { b = JSON.parse(text); } catch { return no("The batch is not JSON."); }
  if (!only(b, ["v", "kind", "counters"]) || b.v !== 1 || !KINDS.includes(b.kind) || !Array.isArray(b.counters)) return no("The batch has the wrong shape.");
  if (!b.counters.length || b.counters.length > LIMITS.counters) return no("The batch has no counters, or too many.");
  const seen = new Set();
  for (const c of b.counters) {
    if (!only(c, ["hour", "name", "slot", "release", "schema", "outcome", "count", "ms"])) return no("A counter has a field that is not allowed.");
    if (!HOUR.test(c.hour) || !NAMES.includes(c.name) || !OUTCOMES.includes(c.outcome)) return no("A counter has a name, hour or outcome that is not allowed.");
    // Labels made here, in order of appearance. They mean nothing outside this batch.
    if (!/^[crs]\d{1,2}$/.test(c.slot) || !/^r\d{1,2}$/.test(c.release) || !/^s\d{1,2}$/.test(c.schema)) return no("A counter has a label that is not allowed.");
    if (!whole(c.count, LIMITS.count) || !whole(c.ms, LIMITS.ms)) return no("A counter is not a sensible whole number.");
    const key = [c.hour, c.name, c.slot, c.release, c.schema, c.outcome].join(); if (seen.has(key)) return no("A counter appears twice."); seen.add(key);
  }
  return { ok: true, batch: b };
}

/** Turns our own rows into a batch. Hosts, versions and hashes become c1, r1, s1. The key to those labels stays here. */
export function makeBatch(rows, kind = "aggregate") {
  const maps = { c: new Map(), r: new Map(), s: new Map() }, label = (k, v) => { const m = maps[k]; if (!m.has(v)) m.set(v, `${k}${m.size + 1}`); return m.get(v); };
  const counters = rows.map((r) => ({ hour: r.hour, name: r.name, slot: label("c", r.slot), release: label("r", r.release), schema: label("s", `${r.slot}:${r.schema}`), outcome: r.outcome, count: r.count, ms: r.ms }));
  const text = JSON.stringify({ v: 1, kind, counters }), checked = readBatch(text);
  if (!checked.ok) throw new Error(checked.why);
  return { text, key: Object.fromEntries(Object.entries(maps).map(([k, m]) => [k, Object.fromEntries([...m].map(([v, l]) => [l, v]))])) };
}
