// Looks at one batch and says what is out of the ordinary, and what changed just before it. Arithmetic only: no model, no network, no clock.
const BAD = new Set(["unreachable", "bad_answer", "failed", "violation"]), COUNTED = new Set(["ok", ...BAD]);
export const RULE = { least_calls: 5, least_failures: 3, times_usual: 3, sure: 3 };

/** How surprising this many failures is, given the usual share. The usual share is never taken as zero, so a short history cannot make one failure look certain. */
const surprise = (failed, calls, usual) => (failed / calls - usual) / Math.sqrt((usual * (1 - usual)) / calls);

export function analyse(batch) {
  const groups = new Map();
  for (const c of batch.counters) { if (!COUNTED.has(c.outcome)) continue; const g = groups.get(`${c.name}|${c.slot}`) ?? { name: c.name, slot: c.slot, hours: new Map() }, h = g.hours.get(c.hour) ?? { calls: 0, failed: 0, ms: 0, releases: new Set(), schemas: new Set(), outcomes: {} }; h.calls += c.count; h.ms += c.ms; if (BAD.has(c.outcome)) { h.failed += c.count; h.outcomes[c.outcome] = (h.outcomes[c.outcome] ?? 0) + c.count; } h.releases.add(c.release); h.schemas.add(c.schema); g.hours.set(c.hour, h); groups.set(`${c.name}|${c.slot}`, g); }
  // A "changed" count is not a call, but it says which new tools were seen, and when.
  for (const c of batch.counters) if (c.outcome === "changed") groups.get(`${c.name}|${c.slot}`)?.hours.get(c.hour)?.schemas.add(c.schema);
  const newest = batch.counters.map((c) => c.hour).sort().at(-1), incidents = [], healthy = [];
  for (const g of groups.values()) {
    const hours = [...g.hours].sort(([a], [b]) => a.localeCompare(b)), now = g.hours.get(newest); if (!now) continue;
    const past = hours.filter(([h]) => h < newest), calls = past.reduce((n, [, h]) => n + h.calls, 0), failed = past.reduce((n, [, h]) => n + h.failed, 0), usual = Math.max((failed + 1) / (calls + 20), 0.01), share = now.calls ? now.failed / now.calls : 0;
    const odd = now.calls >= RULE.least_calls && now.failed >= RULE.least_failures && share >= RULE.times_usual * usual && surprise(now.failed, now.calls, usual) >= RULE.sure;
    if (!odd) { healthy.push(`${g.name} ${g.slot}`); continue; }
    const before = past.at(-1)?.[1], fresh = (k) => [...now[k]].filter((x) => before && !before[k].has(x));
    // Which other connectors failed too? If none did, the fault is not ours.
    incidents.push({ what: g.name, where: g.slot, hour: newest, calls: now.calls, failed: now.failed, kinds: now.outcomes, usual_share: Math.round(usual * 1000) / 1000, share: Math.round(share * 1000) / 1000, new_schema: fresh("schemas"), new_release: fresh("releases"), history_hours: past.length });
  }
  for (const i of incidents) { const alone = incidents.filter((x) => x.what === i.what).length === 1; i.likely_cause = i.new_schema.length ? "the service changed what it offers" : i.new_release.length && !alone ? "our own release" : alone ? "the service itself" : "something shared"; i.act_on = i.likely_cause === "our own release" || i.likely_cause === "something shared" ? "release" : i.where; }
  const all = batch.counters.filter((c) => COUNTED.has(c.outcome));
  return { v: 1, kind: batch.kind, newest_hour: newest, calls: all.reduce((n, c) => n + c.count, 0), failed: all.filter((c) => BAD.has(c.outcome)).reduce((n, c) => n + c.count, 0), incidents, healthy };
}
