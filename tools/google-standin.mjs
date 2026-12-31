// A LOCAL STAND-IN, NOT GOOGLE. It copies only the documented behaviour of the few Google
// endpoints we use, in memory, so consent, scopes, expiry, revocation, repeats and conflicts can be
// tested without an account. Passing here does not prove the live service works.
import http from "node:http";
import { createHash, randomBytes } from "node:crypto";

const people = ["one@example.com", "two@example.com"], G = "https://www.googleapis.com/auth/";
const rand = (n = 12) => randomBytes(n).toString("hex"), etag = () => `"${rand(6)}"`;
export function makeGoogle() {
  const s = { codes: new Map(), tokens: new Map(), grants: new Map(), calendars: new Map(), busy: new Map(), files: new Map(), ids: new Set(), sheets: new Map(), calls: [], fail: null, invites: 0 };
  const html = (t) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Local stand-in for Google</title><body style="font:18px/1.5 system-ui;max-width:36rem;margin:3rem auto">${t}`;
  async function handle(q, r) {
    const url = new URL(q.url, `http://${q.headers.host}`), parts = []; for await (const p of q) parts.push(p);
    const raw = Buffer.concat(parts), path = url.pathname, form = () => new URLSearchParams(raw.toString()), json = () => JSON.parse(raw.toString() || "null");
    const send = (status, body, headers = {}) => { r.writeHead(status, { "content-type": "application/json", ...headers }); r.end(body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body)); };
    const err = (code, message) => send(code, { error: { code, message } });
    if (path === "/standin/state") return send(200, { calls: s.calls, invites: s.invites, files: [...s.files.values()].map(({ body, ...f }) => ({ ...f, size: body?.length })), events: [...s.calendars.values()].flatMap((c) => [...c.events.values()]), sheets: [...s.sheets.values()].map((x) => x.values) });
    if (path === "/standin/set" && q.method === "POST") { // Changes a person made in Google, outside our app.
      const b = json(); if (b.busy) s.busy.set(b.user, b.busy); if (b.sheet) [...s.sheets.values()].at(-1).values = b.sheet; if (b.revoke) for (const [k, g] of s.grants) if (g.user === b.revoke) s.grants.delete(k);
      if (b.expire) for (const t of s.tokens.values()) t.until = 0; if (b.moveEvent) for (const c of s.calendars.values()) for (const e of c.events.values()) { e.summary = b.moveEvent; e.etag = etag(); } s.fail = b.fail ?? null; return send(200, {});
    }
    s.calls.push(`${q.method} ${path.replace(/[0-9a-f]{20,}|standin-\w+/g, "*")}`);
    if (s.fail) { const f = s.fail; if (!f.path || path.includes(f.path)) { s.fail = null; return err(f.status, "The stand-in was told to fail."); } }
    if (path === "/o/oauth2/v2/auth") {
      const p = url.searchParams, scopes = p.get("scope").split(" "), user = p.get("standin_user"), back = new URL(p.get("redirect_uri")); back.searchParams.set("state", p.get("state"));
      if (p.get("client_id") !== "standin-client" || p.get("code_challenge_method") !== "S256" || p.get("access_type") !== "offline") return send(400, html("<h1>That request is not valid.</h1>"), { "content-type": "text/html" });
      if (!user) return send(200, html(`<h1>Local stand-in for Google</h1><p>This is not Google. No account is used.</p><form>${[...p].map(([k, v]) => `<input type="hidden" name="${k}" value="${v.replace(/[&"<]/g, "")}">`).join("")}<p><label>Practice account <select name="standin_user">${people.map((x) => `<option>${x}</option>`).join("")}</select></label></p>${scopes.map((x) => `<p><label><input type="checkbox" name="allow" value="${x}" checked> ${x.replace(G, "")}</label></p>`).join("")}<button name="go" value="1">Allow</button> <button name="deny" value="1">Cancel</button></form>`), { "content-type": "text/html" });
      if (p.get("deny")) back.searchParams.set("error", "access_denied");
      else { const code = rand(), allow = p.getAll("allow"); s.codes.set(code, { user, scopes: p.get("go") || allow.length ? scopes.filter((x) => allow.includes(x)) : scopes, challenge: p.get("code_challenge"), redirect: p.get("redirect_uri") }); back.searchParams.set("code", code); }
      return send(302, "", { location: back.href });
    }
    if (path === "/token") {
      const f = form(), issue = (g, refresh) => { const access = rand(20); s.tokens.set(access, { grant: g, until: Date.now() + 3_600_000 }); return send(200, { access_token: access, expires_in: 3599, scope: s.grants.get(g).scopes.join(" "), token_type: "Bearer", ...(refresh ? { refresh_token: g } : {}) }); };
      if (f.get("client_id") !== "standin-client" || f.get("client_secret") !== "standin-secret") return send(401, { error: "invalid_client" });
      if (f.get("grant_type") === "refresh_token") return s.grants.has(f.get("refresh_token")) ? issue(f.get("refresh_token"), false) : send(400, { error: "invalid_grant" });
      const c = s.codes.get(f.get("code")); s.codes.delete(f.get("code"));
      if (!c || c.redirect !== f.get("redirect_uri") || createHash("sha256").update(f.get("code_verifier") ?? "").digest("base64url") !== c.challenge) return send(400, { error: "invalid_grant" });
      const g = rand(24); s.grants.set(g, { user: c.user, scopes: c.scopes }); return issue(g, true);
    }
    if (path === "/revoke") { const t = form().get("token"), g = s.grants.has(t) ? t : s.tokens.get(t)?.grant; return g && s.grants.delete(g) ? send(200, {}) : send(400, { error: "invalid_token" }); }

    const t = s.tokens.get((q.headers.authorization ?? "").replace("Bearer ", "")), g = t && t.until > Date.now() ? s.grants.get(t.grant) : null;
    if (!g) return err(401, "Invalid Credentials");
    const may = (x) => g.scopes.includes(G + x) || (err(403, "Request had insufficient authentication scopes."), false);
    let m;
    if (path === "/calendar/v3/freeBusy") { if (!may("calendar.freebusy")) return; const b = json(); return send(200, { timeMin: b.timeMin, timeMax: b.timeMax, calendars: { primary: { busy: (s.busy.get(g.user) ?? []).filter((x) => x.end > b.timeMin && x.start < b.timeMax) } } }); }
    if (path === "/calendar/v3/calendars" && q.method === "POST") { if (!may("calendar.app.created")) return; const id = `standin-${rand(6)}`; s.calendars.set(id, { user: g.user, events: new Map() }); return send(200, { id, ...json() }); }
    if ((m = /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([a-v0-9]+))?$/.exec(path))) {
      if (!may("calendar.app.created")) return; const c = s.calendars.get(decodeURIComponent(m[1])); if (!c || c.user !== g.user) return err(404, "Not Found");
      if (url.searchParams.get("sendUpdates") !== "none" && q.method !== "GET") s.invites++;
      if (q.method === "POST") { const e = json(); if (!/^[a-v0-9]{5,1024}$/.test(e.id)) return err(400, "Invalid resource id value."); if (c.events.has(e.id)) return err(409, "The requested identifier already exists."); e.etag = etag(); c.events.set(e.id, e); return send(200, e); }
      const e = c.events.get(m[2]); if (!e) return err(404, "Not Found");
      if (q.method === "PUT") { if (q.headers["if-match"] && q.headers["if-match"] !== e.etag) return err(412, "Precondition Failed"); const n = { ...json(), id: e.id, etag: etag() }; c.events.set(e.id, n); return send(200, n); }
      return send(200, e);
    }
    if (path === "/drive/v3/files/generateIds") { if (!may("drive.file")) return; const id = `standin-${rand(8)}`; s.ids.add(id); return send(200, { ids: [id] }); }
    if (path === "/drive/v3/files" && q.method === "POST") {
      if (!may("drive.file")) return; const b = json(), id = b.id ?? `standin-${rand(8)}`; if (b.id && s.files.has(id)) return err(409, "A file already exists with the provided ID.");
      s.files.set(id, { ...b, id, user: g.user }); if (b.mimeType === "application/vnd.google-apps.spreadsheet") s.sheets.set(id, { user: g.user, values: [] }); return send(200, { id, name: b.name, webViewLink: `http://${q.headers.host}/file/${id}` });
    }
    if (path === "/upload/drive/v3/files" && q.method === "POST") {
      if (!may("drive.file")) return; const edge = /boundary=([\w-]+)/.exec(q.headers["content-type"])?.[1], text = raw.toString("latin1"), [, meta, file] = text.split(`--${edge}`), info = JSON.parse(Buffer.from(meta.slice(meta.indexOf("\r\n\r\n") + 4), "latin1").toString()), type = /Content-Type: ([^\r]+)/i.exec(file)[1], start = file.indexOf("\r\n\r\n") + 4;
      if (s.files.has(info.id)) return err(409, "A file already exists with the provided ID."); if (!s.ids.has(info.id)) return err(400, "The provided file ID is not usable."); const parent = s.files.get(info.parents?.[0]); if (!parent || parent.user !== g.user) return err(404, "File not found");
      const body = Buffer.from(file.slice(start, -2), "latin1"); s.files.set(info.id, { ...info, mimeType: type, user: g.user, body, sha: createHash("sha256").update(body).digest("hex") }); return send(200, { id: info.id, name: info.name, webViewLink: `http://${q.headers.host}/file/${info.id}` });
    }
    if ((m = /^\/v4\/spreadsheets\/([^/]+)\/values(?:\/([^:]+)|:batchUpdate)$/.exec(path))) {
      if (!may("drive.file")) return; const sh = s.sheets.get(m[1]); if (!sh || sh.user !== g.user) return err(404, "Requested entity was not found.");
      if (q.method === "GET") return send(200, { range: "Sheet1!A1:D60", majorDimension: "ROWS", values: sh.values }); const b = json(); if (b.valueInputOption !== "RAW") return err(400, "The stand-in accepts RAW only."); sh.values = b.data[0].values; return send(200, { totalUpdatedCells: sh.values.flat().length });
    }
    return err(404, "The stand-in has no such endpoint.");
  }
  return { state: s, server: http.createServer((q, r) => void handle(q, r).catch((e) => { r.writeHead(500); r.end(String(e)); })) };
}
if (import.meta.url === `file://${process.argv[1]}`) { const port = Number(process.argv[2] ?? 8801); makeGoogle().server.listen(port, "127.0.0.1", () => console.log(`Local stand-in for Google on ${port}. This is not Google.`)); }
