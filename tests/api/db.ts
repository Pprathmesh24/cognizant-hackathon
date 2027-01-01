import { readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
/** Opens the running test Worker's own database, read-only, to see what really changed. */
export function openDb(site: "apps/edge" | "partners/juniper", readOnly = true) {
  const folder = `${site}/.wrangler/test-state/v3/d1/miniflare-D1DatabaseObject/`;
  const file = readdirSync(folder).find((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite")!;
  const db = new DatabaseSync(folder + file, { readOnly, timeout: 5000 });
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%\\_cf\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite_%' AND name <> 'd1_migrations'").all() as Array<{ name: string }>).map((t) => t.name);
  /** Everything in the database that mentions this text, table by table. */
  const holding = (needle: string) => Object.fromEntries(tables.map((t) => [t, (db.prepare(`SELECT * FROM ${t}`).all() as object[]).map((r) => JSON.stringify(r)).filter((r) => r.includes(needle)).sort()]));
  return { db, tables, holding, close: () => db.close() };
}
