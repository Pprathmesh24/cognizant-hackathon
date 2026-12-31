import type { Env } from "./env.ts";

/** For measuring only, and only when USAGE_LOG is set, which the hosted configuration never does: what one request cost the database. No values are recorded. */
export function meter(env: Env, what: string): { env: Env; done: () => void } {
  if (!env.USAGE_LOG) return { env, done: () => {} };
  const used = { trips: 0, queries: 0, read: 0, written: 0 }, from = Date.now(), raw = new WeakMap<object, D1PreparedStatement>();
  const add = <T extends { meta: any }>(r: T): T => { used.queries++; used.read += r.meta.rows_read ?? 0; used.written += r.meta.rows_written ?? 0; return r; };
  const wrap = (s: D1PreparedStatement): D1PreparedStatement => {
    const w = {
      bind: (...v: unknown[]) => wrap(s.bind(...v)), run: async () => { used.trips++; return add(await s.run()); }, all: async () => { used.trips++; return add(await s.all()); },
      first: async (column?: string) => { used.trips++; const row = add(await s.all<Record<string, unknown>>()).results[0]; return row === undefined ? null : column ? row[column] : row; },
    } as unknown as D1PreparedStatement;
    raw.set(w, s); return w;
  };
  const DB = { prepare: (q: string) => wrap(env.DB.prepare(q)), batch: async (l: D1PreparedStatement[]) => { used.trips++; return (await env.DB.batch(l.map((s) => raw.get(s)!))).map(add); } } as unknown as D1Database;
  return { env: { ...env, DB }, done: () => console.log(`USAGE ${JSON.stringify({ what, ...used, ms: Date.now() - from })}`) };
}
