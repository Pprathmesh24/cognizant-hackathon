/**
 * The only way to reach tenant tables. Each statement must filter or write by tenant_id = ?1,
 * and the tenant is bound here, so a handler cannot forget it or choose another one.
 */
export class TenantDb {
  constructor(private readonly db: D1Database, readonly tenant: string) {}

  prepare(sql: string, ...params: unknown[]): D1PreparedStatement {
    const scoped = /\btenant_id\s*=\s*\?1/.test(sql) || /INSERT\s+(OR\s+\w+\s+)?INTO\s+\w+\s*\(\s*tenant_id\b[^)]*\)\s*(VALUES\s*\(\s*\?1|SELECT\s+\?1)/i.test(sql);
    if (!scoped) throw new Error("Tenant query without tenant_id = ?1");
    return this.db.prepare(sql).bind(this.tenant, ...params);
  }
  private queue: Array<{ statement: D1PreparedStatement; done: (rows: any[]) => void; failed: (e: unknown) => void }> = [];
  /** Reads asked for at the same moment go to the database in one trip. Each trip costs processor time and a round trip. */
  private read<T>(statement: D1PreparedStatement): Promise<T[]> {
    return new Promise((done, failed) => {
      if (this.queue.push({ statement, done, failed }) > 1) return;
      queueMicrotask(async () => {
        const list = this.queue; this.queue = [];
        try {
          const found = list.length === 1 ? [await list[0]!.statement.all()] : await this.db.batch(list.map((x) => x.statement));
          list.forEach((x, i) => x.done(found[i]!.results));
        } catch (e) { for (const x of list) x.failed(e); }
      });
    });
  }
  async one<T>(sql: string, ...params: unknown[]): Promise<T | null> { return (await this.read<T>(this.prepare(sql, ...params)))[0] ?? null; }
  async all<T>(sql: string, ...params: unknown[]): Promise<T[]> { return this.read<T>(this.prepare(sql, ...params)); }
  async run(sql: string, ...params: unknown[]) { return (await this.prepare(sql, ...params).run()).meta.changes; }
  batch(statements: D1PreparedStatement[]) { return this.db.batch(statements); }

  event(kind: string, detail: Record<string, unknown>) {
    return this.prepare("INSERT INTO events (tenant_id, at, kind, detail) VALUES (?1, ?2, ?3, ?4)", new Date().toISOString(), kind, JSON.stringify(detail));
  }
}
