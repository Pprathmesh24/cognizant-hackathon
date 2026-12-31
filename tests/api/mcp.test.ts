import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { Client as McpClient, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Client as OldClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport as OldTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { Client, connectCaterer, JUNIPER, newWedding, open } from "./helpers.ts";
import { account, signUp, tokenOf } from "./passkey.ts";

// Stands for an assistant's own website, which publishes who it is. Local only.
let server: http.Server, site = "", redirect = "";
const docs: Record<string, any> = {};
beforeAll(async () => {
  server = http.createServer((q, r) => { if (q.url === "/away") { r.writeHead(302, { location: "/client.json" }); return r.end(); } const d = docs[q.url!]; r.writeHead(d ? 200 : 404, { "content-type": "application/json" }); r.end(typeof d === "string" ? d : JSON.stringify(d ?? {})); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  site = `http://127.0.0.1:${(server.address() as any).port}`; redirect = `${site}/callback`;
  docs["/client.json"] = { client_id: `${site}/client.json`, client_name: "Test Assistant", redirect_uris: [redirect], token_endpoint_auth_method: "none" };
  docs["/liar.json"] = { ...docs["/client.json"], client_id: "https://claude.ai/other" };
  docs["/big.json"] = JSON.stringify({ ...docs["/client.json"], client_id: `${site}/big.json`, padding: "x".repeat(6000) });
});
afterAll(() => void server.close());

const fetchAs = (c: Client, url: string, init: RequestInit = {}) => fetch(url, { redirect: "manual", ...init, headers: { cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join("; "), ...(init.headers as object) } });
const un = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
/** What a signed-in person does in the browser: read the page, tick boxes, press a button. */
async function consent(c: Client, url: string, o: { choice?: string; scopes?: string[]; origin?: string } = {}) {
  const page = await fetchAs(c, url), html = await page.text();
  if (page.status !== 200) return { status: page.status, html, back: null };
  const value = (n: string) => un(new RegExp(`name="${n}" value="([^"]*)"`).exec(html)![1]!), offered = [...html.matchAll(/name="scope" value="([^"]+)"/g)].map((m) => m[1]!);
  const form = new URLSearchParams({ q: value("q"), token: value("token"), choice: o.choice ?? "allow" });
  for (const s of offered.filter((s) => !o.scopes || o.scopes.includes(s))) form.append("scope", s);
  const r = await fetchAs(c, `${c.base}/oauth/decide`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: o.origin ?? c.base }, body: form });
  return { status: r.status, html, offered, back: r.headers.get("location") ? new URL(r.headers.get("location")!) : null };
}
const pkce = () => { const verifier = randomBytes(32).toString("base64url"); return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") }; };
const askUrl = (base: string, challenge: string, more: Record<string, string> = {}) => `${base}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: `${site}/client.json`, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256", resource: `${base}/mcp`, state: "s1", ...more })}`;
const token = async (base: string, body: Record<string, string>) => { const r = await fetch(`${base}/oauth/token`, { method: "POST", body: new URLSearchParams({ client_id: `${site}/client.json`, ...body }) }); return { status: r.status, ...((await r.json()) as any) }; };
async function connect(c: Client, scopes?: string[]) {
  const { verifier, challenge } = pkce(), { back } = await consent(c, askUrl(c.base, challenge), { scopes });
  return { code: back!.searchParams.get("code")!, verifier, ...(await token(c.base, { grant_type: "authorization_code", code: back!.searchParams.get("code")!, code_verifier: verifier, redirect_uri: redirect, resource: `${c.base}/mcp` })) };
}
const M = "2026-07-28", meta = { "io.modelcontextprotocol/protocolVersion": M, "io.modelcontextprotocol/clientCapabilities": {} };
const rpc = async (base: string, bearer: string | null, method: string, params: any = {}, headers: Record<string, string> = {}) => {
  const r = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": M, "mcp-method": method, ...(params.name ? { "mcp-name": params.name } : {}), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { _meta: meta, ...params } }) });
  return { status: r.status, auth: r.headers.get("www-authenticate"), ...((await r.json().catch(() => ({}))) as any) };
};
const call = (base: string, bearer: string | null, name: string, args = {}) => rpc(base, bearer, "tools/call", { name, arguments: args });
/** Remembers what the official client asks it to, like a real program would. */
const provider = () => { const k: any = {}; return { k, redirectUrl: redirect, clientMetadata: { client_name: "Test Assistant", redirect_uris: [redirect], token_endpoint_auth_method: "none" }, clientInformation: () => ({ client_id: `${site}/client.json` }), state: () => "from-client", tokens: () => k.tokens, saveTokens: (t: any) => { k.tokens = t; }, redirectToAuthorization: (u: URL) => { k.url = u; }, saveCodeVerifier: (v: string) => { k.verifier = v; }, codeVerifier: () => k.verifier } as any; };

describe("the official MCP client connects by itself", () => {
  it.each([["negotiating the version", { mode: "auto" }], ["pinned to 2026-07-28", { mode: { pin: M } }], ["by its own default", undefined]] as const)("%s", async (_, versionNegotiation) => {
    const { couple, origin } = await newWedding(), auth = provider(), url = new URL(`${origin}/mcp`);
    const make = () => new McpClient({ name: "test", version: "1" }, versionNegotiation ? { versionNegotiation } as any : undefined);
    const transport = new StreamableHTTPClientTransport(url, { authProvider: auth });
    await expect(make().connect(transport)).rejects.toThrow(); // it discovers where to ask, then stops for the person
    expect(auth.k.url.origin).toBe(origin);
    const { back } = await consent(couple, auth.k.url.href);
    expect(back!.searchParams.get("iss")).toBe(origin);
    await transport.finishAuth(back!.searchParams as any);
    const client = make(); await client.connect(new StreamableHTTPClientTransport(url, { authProvider: auth }));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["get_budget", "get_meal_totals", "get_schedule", "get_travel_requirements", "get_vendor_status", "list_changes"]);
    expect(tools.every((t) => t.annotations?.readOnlyHint === true && t.annotations.destructiveHint === false && t.title)).toBe(true);
    expect(((await client.callTool({ name: "get_meal_totals", arguments: {} })) as any).structuredContent.confirmed_meals).toBe(80);
    await client.close();
  });
  it("and so does the earlier generation of client", async () => {
    const { couple, origin } = await newWedding(), auth = provider(); auth.k.tokens = await connect(couple);
    const client = new OldClient({ name: "old", version: "1" }); await client.connect(new OldTransport(new URL(`${origin}/mcp`), { authProvider: auth }) as any);
    expect((await client.listTools()).tools).toHaveLength(6);
    expect(JSON.parse(((await client.callTool({ name: "get_schedule", arguments: {} })) as any).content[0].text).date).toBe("2027-06-12");
    await client.close();
  });
});

describe("what it reads", () => {
  it("matches the page, holds no guest, and follows changes with a cursor", async () => {
    const { couple, origin } = await newWedding(), t = (await connect(couple)).access_token as string;
    await connectCaterer(couple);
    const { cursor } = { cursor: (await call(origin, t, "list_changes")).result.structuredContent.next_cursor };
    const q = await new Client(JUNIPER).shared("quote_menu", {}, (await couple.act("prepare_meal_request")).sly_data); await couple.act("save_partner_answers", {}, q.sly_data);
    const s = await couple.state();
    await couple.post("/api/details", { changes: [{ key: "ceremonyAt", value: "14:30", version: s.details.ceremonyAt.version }], reason: "SECRET REASON" });
    const seen: any = {}; for (const n of ["get_schedule", "get_meal_totals", "get_travel_requirements", "get_vendor_status", "get_budget"]) seen[n] = (await call(origin, t, n)).result.structuredContent;
    expect(seen.get_schedule.ceremony).toBe("14:30");
    expect(seen.get_meal_totals.by_menu).toEqual(s.meals.by_menu);
    expect(seen.get_vendor_status.agreed).toEqual([expect.objectContaining({ for: "Dinner", status: "quoted, not booked", total: q.total })]);
    const changes = (await call(origin, t, "list_changes", { cursor })).result.structuredContent;
    expect(changes.changes.map((c: any) => c.what)).toEqual(["Dinner", "Ceremony"]);
    expect((await call(origin, t, "list_changes", { cursor: changes.next_cursor })).result.structuredContent.changes).toEqual([]);
    const everything = JSON.stringify([seen, changes]);
    for (const g of s.guests) expect(everything).not.toContain(g.name);
    expect(everything).not.toMatch(/SECRET REASON|token|@/);
    const d = openDb("apps/edge"); expect(Object.values(d.holding(t)).flat()).toEqual([]); // the token itself is stored nowhere
    const log = d.db.prepare("SELECT detail FROM events WHERE kind = 'assistant_read' LIMIT 50").all() as any[]; d.close();
    expect(log.every((l) => Object.keys(JSON.parse(l.detail)).sort().join() === "to,tool")).toBe(true);
  });
});

describe("who is refused", () => {
  it("no token, a made-up one, another wedding's, or the page's own cookie", async () => {
    const a = await newWedding(), b = await newWedding(), t = (await connect(a.couple)).access_token as string;
    for (const bad of [null, "x".repeat(43)]) for (const method of ["server/discover", "tools/list"]) { const r = await rpc(a.origin, bad, method); expect([r.status, r.auth]).toEqual([401, expect.stringContaining(`resource_metadata="${a.origin}/.well-known/oauth-protected-resource/mcp"`)]); expect(JSON.stringify(r)).not.toMatch(/Asha|2027/); }
    expect((await call(b.origin, t, "get_schedule")).status).toBe(401);
    expect((await fetchAs(a.couple, `${a.origin}/mcp`, { method: "POST", body: "{}" })).status).toBe(401);
    expect((await rpc(a.origin, t, "tools/list", {}, { origin: "https://evil.example" })).status).toBe(403);
    expect((await fetch(`${a.origin}/mcp`)).status).toBe(405);
  });
  it("too little scope, then expired, then revoked", async () => {
    const { couple, origin } = await newWedding(), c = await connect(couple, ["wedding.schedule"]), t = c.access_token as string;
    expect(c.scope).toBe("wedding.schedule");
    expect((await rpc(origin, t, "tools/list")).result.tools.map((x: any) => x.name)).toEqual(["get_schedule", "list_changes"]);
    const no = await call(origin, t, "get_budget");
    expect([no.status, no.auth]).toEqual([403, expect.stringContaining('error="insufficient_scope", scope="wedding.budget"')]);
    const line = (await couple.state()).budget[0]; await couple.post("/api/budget", { id: line.id, field: "planned", was: line.planned, value: line.planned + 100 });
    expect(JSON.stringify((await call(origin, t, "list_changes")).result)).not.toContain("Budget");
    const age = (kind: string) => { const d = openDb("apps/edge", false); d.db.prepare("UPDATE oauth_secrets SET expires_at = '2026-01-01' WHERE kind = ? AND grant_id = ?").run(kind, grant.id); d.close(); };
    const grant = (await couple.state()).assistants[0]; age("access");
    expect((await call(origin, t, "get_schedule")).status).toBe(401);
    const fresh = await token(origin, { grant_type: "refresh_token", refresh_token: c.refresh_token });
    expect((await call(origin, fresh.access_token, "get_schedule")).status).toBe(200);
    expect(await couple.post("/api/assistant/end", { id: grant.id })).toMatchObject({ ok: true });
    expect((await call(origin, fresh.access_token, "get_schedule")).status).toBe(401);
    expect((await token(origin, { grant_type: "refresh_token", refresh_token: fresh.refresh_token })).error).toBe("invalid_grant");
  });
  it("a repeated code or refresh token ends the access", async () => {
    const { couple, origin } = await newWedding();
    const c = await connect(couple), again = await token(origin, { grant_type: "authorization_code", code: c.code, code_verifier: c.verifier, redirect_uri: redirect });
    expect(again.error).toBe("invalid_grant"); expect((await call(origin, c.access_token, "get_schedule")).status).toBe(401);
    const e = await connect(couple), next = await token(origin, { grant_type: "refresh_token", refresh_token: e.refresh_token });
    expect((await token(origin, { grant_type: "refresh_token", refresh_token: e.refresh_token })).error).toBe("invalid_grant");
    expect((await call(origin, next.access_token, "get_schedule")).status).toBe(401);
  });
  it("the wrong verifier, address, program or audience", async () => {
    const { couple, origin } = await newWedding(), other = await newWedding();
    for (const wrong of [{ code_verifier: "y".repeat(43) }, { redirect_uri: `${site}/else` }, { client_id: "https://claude.ai/x" }, { resource: `${other.origin}/mcp` }] as Array<Record<string, string>>) {
      const p = pkce(), { back } = await consent(couple, askUrl(origin, p.challenge));
      expect((await token(origin, { grant_type: "authorization_code", code: back!.searchParams.get("code")!, code_verifier: p.verifier, redirect_uri: redirect, ...wrong })).access_token, JSON.stringify(wrong)).toBeUndefined();
    }
    const { challenge } = pkce();
    for (const bad of [{ redirect_uri: "https://evil.example/cb" }, { client_id: `${site}/liar.json` }, { client_id: `${site}/big.json` }, { client_id: `${site}/away` }, { client_id: "http://169.254.169.254/latest" }, { client_id: "https://10.0.0.1/c.json" }, { client_id: "https://localhost/c.json" }, { code_challenge_method: "plain" }, { resource: `${other.origin}/mcp` }, { response_type: "token" }]) {
      const r = await fetchAs(couple, askUrl(origin, challenge, bad as any)); expect([r.status, r.headers.get("location")], JSON.stringify(bad)).toEqual([400, null]);
    }
  });
  it("a guest, a stranger, a forged page and a changed mind", async () => {
    const { couple, origin } = await newWedding(), { challenge } = pkce(), url = askUrl(origin, challenge);
    const guest = (await open((await couple.post("/api/invite", { guest: "g001" })).link)).client;
    expect((await consent(guest, url)).status).toBe(403); expect((await consent(new Client(origin), url)).status).toBe(403);
    expect((await consent(couple, url, { origin: "http://evil.localhost:8787" })).status).toBe(403);
    expect((await consent(couple, url, { choice: "deny" })).back!.searchParams.get("error")).toBe("access_denied");
    expect((await couple.state()).assistants).toEqual([]);
  });
  it("a friend can share only travel, and only while it is their task; a removed partner's assistant stops", async () => {
    const { couple, origin } = await newWedding(); await couple.post("/api/demo/replies", { wave: 3 });
    const { client: friend } = await open((await couple.post("/api/suggestion", { keys: ["arrivals"], choice: "delegate", owner: "Priya" })).invite);
    const t = await connect(friend); expect(t.scope).toBe("wedding.schedule wedding.travel");
    expect((await call(origin, t.access_token, "get_travel_requirements")).result.structuredContent.pick_ups.groups.length).toBeGreaterThan(0);
    expect((await call(origin, t.access_token, "get_budget")).status).toBe(403);
    await couple.post("/api/suggestion", { keys: ["arrivals"], choice: "reenable" });
    expect((await call(origin, t.access_token, "get_travel_requirements")).status).toBe(401);
    const me = await signUp("Ada"), them = await signUp("Lin"), { client: owner } = await open((await account(me.c, "create", { partner_a: "Ada", partner_b: "Lin" })).open);
    const partner = (await open((await account(them.c, "join", { token: tokenOf((await owner.post("/api/partner/invite")).link) })).open)).client, p = await connect(partner);
    expect((await call(partner.base, p.access_token, "get_budget")).status).toBe(200);
    await owner.post("/api/partner/remove");
    expect((await call(partner.base, p.access_token, "get_budget")).status).toBe(401);
  });
  it("messages that break the protocol get the documented errors", async () => {
    const { couple, origin } = await newWedding(), t = (await connect(couple)).access_token as string;
    const code = (r: any) => [r.status, r.error?.code];
    expect(code(await rpc(origin, t, "tools/list", {}, { "mcp-protocol-version": "2025-11-25" }))).toEqual([400, -32020]);
    expect(code(await rpc(origin, t, "tools/list", {}, { "mcp-method": "tools/call" }))).toEqual([400, -32020]);
    expect(code(await rpc(origin, t, "tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": M } }))).toEqual([400, -32602]);
    expect(code(await rpc(origin, t, "tools/list", { _meta: { ...meta, "io.modelcontextprotocol/protocolVersion": "2030-01-01" } }, { "mcp-protocol-version": "2030-01-01" }))).toEqual([400, -32022]);
    expect(code(await rpc(origin, t, "resources/list"))).toEqual([404, -32601]);
    expect(code(await call(origin, t, "delete_everything"))).toEqual([400, -32602]);
    expect(code(await call(origin, t, "get_budget", { of: "someone else" }))).toEqual([400, -32602]);
    expect((await call(origin, t, "list_changes", { cursor: "c1 OR 1=1" })).result.isError).toBe(true);

  });
});
