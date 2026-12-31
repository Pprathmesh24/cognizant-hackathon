import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { purge, TENANT_TABLES } from "../../apps/edge/src/purge.ts";

const folder = new URL("../../apps/edge/migrations/", import.meta.url);
const schema = readdirSync(folder).sort().map((f) => readFileSync(new URL(f, folder), "utf8")).join("\n");
it("covers every table that holds wedding data", () => {
  // Asked of a database with every migration applied, so tables that were renamed or rebuilt count as they end up.
  const made = new DatabaseSync(":memory:"); made.exec(schema);
  const tables = (made.prepare("SELECT m.name FROM sqlite_master m WHERE m.type = 'table' AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) c WHERE c.name = 'tenant_id')").all() as Array<{ name: string }>).map((t) => t.name);
  expect(tables.sort()).toEqual([...TENANT_TABLES].sort());
});
it("removes an expired wedding completely and leaves a live one alone", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;" + schema);
  const d1 = { prepare: (sql: string) => ({ bind: (...v: string[]) => ({ run: () => db.prepare(sql).run(...v) }) }), batch: async (list: any[]) => list.map((s) => s.run()) } as unknown as D1Database;
  for (const [id, until] of [["old", "2027-01-01"], ["new", "2027-02-01"], ["kept", "2027-01-01"]]) {
    db.prepare("INSERT INTO tenants (id, created_at, expires_at) VALUES (?,?,?)").run(id!, "2026-12-11", until!);
    db.prepare("INSERT INTO sites (tenant_id, label, kind, depth, status, created_at) VALUES (?,?,'wedding',1,'active','x')").run(id!, id!);
    db.prepare("INSERT INTO guests (tenant_id, id, name, household, status, wave) VALUES (?,?,?,?,'yes',1)").run(id!, "g1", "Someone", "h1");
    db.prepare("INSERT INTO facts VALUES (?,'date','\"2027-06-12\"',1,'x')").run(id!);
    db.prepare("INSERT INTO action_log VALUES (?,?,'submit_rsvp','done','{}','2027-01-09')").run(`t:${id}:guest:g1`, "k");
    db.prepare("INSERT INTO events (tenant_id, at, kind, detail) VALUES (?,'x','created','{}')").run(id!);
  }
  db.exec("UPDATE tenants SET persistent = 1 WHERE id = 'kept'"); // kept: never ended by a date
  await purge({ DB: d1, SCHEME: "http", BASE_HOST: "localhost" } as any, new Date("2027-01-10T00:00:00Z"));
  for (const t of ["tenants", "sites", "guests", "events", "facts", "action_log"]) expect(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).toEqual({ n: 2 });
  expect(db.prepare("SELECT id FROM tenants ORDER BY id").all()).toEqual([{ id: "kept" }, { id: "new" }]);
});
