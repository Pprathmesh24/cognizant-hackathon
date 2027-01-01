// Rehearses our own domain on this computer: real host names, https, one Worker behind a wildcard, and no DNS.
//   node tools/domain-check.mjs
// Chrome is told that vowgenesis.test and everything below it live here. ".test" is reserved and never exists on the
// internet, so nothing can reach the real domain by mistake. What only Cloudflare can show (certificates, which route
// wins, one Worker calling another) is not covered here. tools/hosted.mjs grades that after a deployment.
import { spawn, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import https from "node:https";
import { chromium } from "@playwright/test";
import { Client } from "../tests/api/helpers.ts";
import { hosting, root } from "./hosting.mjs";

const DOMAIN = "vowgenesis.test", h = hosting({ domain: DOMAIN }), [edge, juniper] = h.configs, state = ".wrangler/domain-state", wrangler = `${root}node_modules/.bin/wrangler`;
const env = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", NO_COLOR: "1", CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false" }, children = [], results = [];
const must = (ok, why) => { if (!ok) throw new Error(why); };
const check = async (name, act) => { try { await act(); results.push(true); console.log(`PASS  ${name}`); } catch (e) { results.push(false); console.log(`FAIL  ${name}: ${String(e.message).split("\n")[0].slice(0, 300)}`); } };
const start = (args, cwd) => { const c = spawn(wrangler, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true }); c.log = ""; for (const s of [c.stdout, c.stderr]) s.on("data", (d) => (c.log = (c.log + d).slice(-8000))); children.push(c); return c; };
const stop = () => { for (const c of children) try { process.kill(-c.pid, "SIGTERM"); } catch { /* gone */ } }; process.once("exit", stop);

/** Node's fetch cannot be told where a name lives, so the checks without a browser use this. The name still goes in the request, as it would in public. */
const port = (host) => (host === `juniper.${DOMAIN}` ? 8444 : 8443);
const real = globalThis.fetch;
globalThis.fetch = (input, init = {}) => {
  const u = new URL(typeof input === "string" ? input : input.url ?? input); if (!u.hostname.includes(DOMAIN)) return real(input, init);
  return new Promise((done, fail) => {
    const r = https.request({ host: "127.0.0.1", port: port(u.hostname), servername: u.hostname, rejectUnauthorized: false, path: u.pathname + u.search, method: init.method ?? "GET", headers: { ...Object.fromEntries(new Headers(init.headers)), host: u.host, ...(init.body ? { "content-length": Buffer.byteLength(init.body) } : {}) } }, (a) => {
      const parts = []; a.on("data", (d) => parts.push(d)); a.on("end", () => { const headers = new Headers(); for (let i = 0; i < a.rawHeaders.length; i += 2) headers.append(a.rawHeaders[i], a.rawHeaders[i + 1]); done(new Response([204, 304, 308].includes(a.statusCode) ? null : Buffer.concat(parts), { status: a.statusCode, headers })); });
    });
    r.on("error", fail); r.end(init.body);
  });
};

let code = 1, browser;
try {
  for (const p of [8443, 8444]) must(!(await new Promise((d) => { const q = https.get({ host: "127.0.0.1", port: p, rejectUnauthorized: false }, () => d(true)); q.on("error", () => d(false)); })), `Port ${p} is in use.`);
  spawnSync("node", [`${root}tools/setup.mjs`], { stdio: "ignore" });
  for (const [dir, name] of [["apps/edge", "vow"], ["partners/juniper", "juniper"]]) { rmSync(`${root}${dir}/${state}`, { recursive: true, force: true }); const m = spawnSync(wrangler, ["d1", "migrations", "apply", name, "--local", "--persist-to", state], { cwd: root + dir, env, encoding: "utf8" }); must(!m.status, m.stdout + m.stderr); }
  // The very settings a deployment would use. Only the routes are left out, because this tool stands in for them.
  const vars = (c) => Object.entries(c.vars).flatMap(([k, v]) => ["--var", `${k}:${v}`]), dev = (c, p, i, dir) => start(["dev", "--local-protocol", "https", "--port", String(p), "--inspector-port", String(i), "--persist-to", state, "--show-interactive-dev-session=false", ...vars(c)], root + dir);
  const up = [dev(edge, 8443, 9243, "apps/edge"), dev(juniper, 8444, 9244, "partners/juniper")];
  const answers = async (u) => { for (let i = 0; i < 300; i++) { if (await fetch(u).then((r) => r.ok, () => false)) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`${u} did not start.\n${up.map((c) => c.log).join("\n")}`); };
  await Promise.all([h.hosts.vow, h.hosts.juniper].map((o) => answers(`${o}/agent-manifest.json`)));

  const make = async (a = "Ida", b = "Lou") => { const made = await new Client(h.hosts.vow).form("start_wedding", { partner_a: a, partner_b: b }); must(made.ok, made.reason); const u = new URL(made.open), couple = new Client(u.origin), r = await couple.post("/api/enter", { token: u.hash.replace("#enter=", "") }); must(r.ok, "The entry link did not work"); return { couple, origin: u.origin, host: u.host }; };
  await check("Vow is at the bare domain, and the five businesses each have their own address", async () => {
    for (const o of Object.values(h.hosts)) { const m = await (await fetch(`${o}/agent-manifest.json`)).json(), net = await (await fetch(`${o}/${m.networks[0].name}.network.json`)).text(); must(m.llm_router.base_url.startsWith(`${o}/`), `${o} names another address`); must(!/localhost|http:\/\/|workers\.dev/.test(net + JSON.stringify(m)), `${o} gives a local or old address`); }
  });
  await check("www and the old platform name lead to one address; a write there is refused", async () => {
    for (const from of [`https://www.${DOMAIN}/?a=1`, `https://vow.${DOMAIN}/?a=1`]) { const r = await fetch(from); must(r.status === 308 && r.headers.get("location") === `https://${DOMAIN}/?a=1`, `${from} answered ${r.status}`); must((await fetch(from, { method: "POST", body: "{}" })).status === 403, "A write was repeated or accepted"); }
  });
  const weddings = await Promise.all(Array.from({ length: 12 }, () => make("Ida", "Lou")));
  await check("twelve couples with the same names get twelve addresses, one level deep, with no pool", async () => {
    must(new Set(weddings.map((w) => w.host)).size === 12, "Two share an address"); for (const w of weddings) must(/^ida-lou-[a-z0-9]{7}\.vowgenesis\.test$/.test(w.host), w.host);
  });
  await check("reserved, unknown, deeper and look-alike names reach no wedding", async () => {
    for (const n of ["admin", "mail", "api", "juniper-and-rye", "xn--80ak6aa92e", "nobody-here-abc2345", `a.${weddings[0].host.split(".")[0]}`, "stg-vow"]) must((await fetch(`https://${n}.${DOMAIN}/`)).status === 404, `${n} answered`);
    for (const other of [`https://${DOMAIN}.evil.test/`, `https://evil${DOMAIN}/`]) must((await fetch(other)).status === 404, `${other} answered`);
  });
  const [a, b] = weddings;
  await check("each wedding publishes its own manifest and network, and no other wedding's address", async () => {
    for (const [me, other] of [[a, b], [b, a]]) for (const f of ["agent-manifest.json", "wedding.network.json", "actions.json"]) { const t = await (await fetch(`${me.origin}/${f}`)).text(); JSON.parse(t); must(!t.includes(other.host), `${f} names another wedding`); if (f === "agent-manifest.json") must(t.includes(me.origin), `${f} does not name its own address`); }
  });
  await check("cookies belong to one host: locked names, no domain, and a planted one is ignored", async () => {
    must([...a.couple.cookies.keys()].every((k) => k.startsWith("__Host-")), [...a.couple.cookies.keys()].join()); const raw = (await fetch(`${b.origin}/api/leave`, { method: "POST", headers: { origin: b.origin, "content-type": "application/json", cookie: "x=1" }, body: "{}" })).headers.getSetCookie().join();
    must(/__Host-s=;/.test(raw) && /Secure/.test(raw) && /HttpOnly/.test(raw) && !/domain=/i.test(raw), raw); const session = a.couple.cookies.get("__Host-s");
    // What a sibling could plant: the plain name. And a's real session means nothing at b.
    for (const [o, cookie] of [[a, `s=${session}`], [b, `__Host-s=${session}`]]) must((await (await fetch(`${o.origin}/api/state`, { headers: { cookie } })).json()).role === "public", "A cookie from elsewhere signed someone in");
  });
  await check("the wedding's MCP address and sign-in name this wedding only", async () => {
    const r = await fetch(`${a.origin}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }), where = /resource_metadata="([^"]+)"/.exec(r.headers.get("www-authenticate") ?? "")?.[1]; must(r.status === 401 && where?.startsWith(`${a.origin}/`), String(where));
    const about = await (await fetch(where)).json(), server = await (await fetch(`${a.origin}/.well-known/oauth-authorization-server`)).json(); must(about.resource === `${a.origin}/mcp` && server.issuer === a.origin && Object.values(server).filter((v) => typeof v === "string" && v.startsWith("https:")).every((v) => v.startsWith(a.origin)), "It names another site");
  });
  await check("Google would be sent back to the one address registered with it, and only on to a real wedding", async () => {
    for (const [s, to] of [[`${a.host.split(".")[0]}.${"x".repeat(24)}`, a.origin], [`nobody-here-abc2345.${"x".repeat(24)}`, null], [`evil.example.${"x".repeat(24)}`, null]]) { const r = await fetch(`https://${DOMAIN}/connect/google/callback?state=${s}&code=c`), l = r.headers.get("location"); must(to ? l?.startsWith(`${to}/connect/google/finish`) : r.status === 400 && !l, `${s} went to ${l}`); }
  });

  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "chrome", args: [`--host-resolver-rules=MAP juniper.${DOMAIN}:443 127.0.0.1:8444, MAP ${DOMAIN}:443 127.0.0.1:8443, MAP *.${DOMAIN}:443 127.0.0.1:8443, MAP * ~NOTFOUND`] });
  const open = async () => { const c = await browser.newContext({ ignoreHTTPSErrors: true }); c.setDefaultTimeout(12_000); return c.newPage(); };
  const page = await open(), origin = async (p) => p.evaluate(() => location.origin);
  await check("in Chrome a couple starts at the bare domain and lands on their own address, signed in", async () => {
    await page.goto(`https://${DOMAIN}/`); await page.getByLabel("Your first name", { exact: true }).fill("Rae"); await page.getByLabel("Their first name").fill("Gus"); await page.getByRole("button", { name: "Make our website" }).click();
    await page.getByRole("button", { name: "Keep this wedding" }).waitFor(); must(/^https:\/\/rae-gus-[a-z0-9]{7}\.vowgenesis\.test$/.test(await origin(page)), await origin(page));
    must((await page.context().cookies()).every((c) => c.name.startsWith("__Host-") && c.secure && !c.domain.startsWith(".")), "A cookie is not locked to its host");
  });
  await check("a sister site in the same browser can neither read nor change the couple's wedding", async () => {
    const mine = await origin(page), other = await page.context().newPage(); await other.goto(`${h.hosts.juniper}/`);
    const got = await other.evaluate(async (to) => {
      const t = (f) => f.then((r) => (r.type === "opaque" ? "opaque" : `read ${r.status}`), () => "blocked"), out = { read: await t(fetch(`${to}/api/state`, { credentials: "include" })), blind: await t(fetch(`${to}/api/leave`, { method: "POST", mode: "no-cors", credentials: "include", body: "{}" })) };
      document.cookie = "__Host-s=planted; Secure; Path=/; Domain=vowgenesis.test"; document.cookie = "s=planted; Secure; Path=/; Domain=vowgenesis.test"; return out;
    }, mine);
    must(got.read === "blocked", `Reading: ${got.read}`); await page.reload(); await page.getByRole("button", { name: "Keep this wedding" }).waitFor(); must(!(await page.context().cookies()).some((c) => c.name === "__Host-s" && c.value === "planted"), "A planted cookie was kept"); await other.close();
  });
  await check("a passkey made at the bare domain keeps the wedding, and a sister site cannot use it to sign in", async () => {
    const cdp = await page.context().newCDPSession(page); await cdp.send("WebAuthn.enable"); await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const mine = await origin(page); await page.getByRole("button", { name: "Keep this wedding" }).click(); const account = page.getByRole("region", { name: "Your account" }); await account.getByLabel("New here? Your first name").fill("Rae"); must((await origin(page)) === `https://${DOMAIN}`, "The account is somewhere else");
    await account.getByRole("button", { name: "Create an account" }).click(); await account.locator("pre").waitFor(); await account.getByRole("button", { name: "Keep this wedding" }).click(); await page.getByRole("region", { name: "Keep and share" }).waitFor(); must((await origin(page)) === mine, "It came back to another address");
    // Browsers let a page below a domain ask for that domain's passkey. Our server must still refuse what it signs there.
    const api = new Client(`https://${DOMAIN}`), sign = async (p) => p.evaluate(async ([rp, challenge]) => {
      const d = (s) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)), e = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""), c = await navigator.credentials.get({ publicKey: { challenge: d(challenge), rpId: rp, userVerification: "required" } });
      return { id: c.id, client: e(c.response.clientDataJSON), auth: e(c.response.authenticatorData), signature: e(c.response.signature) };
    }, [DOMAIN, (await api.post("/api/account/options", { purpose: "login" })).challenge]);
    const r = await api.post("/api/account/login", { attempt: await sign(page) }); must(!r.ok && /different site/.test(r.reason) && !api.cookies.size, `A passkey used on a sister site: ${JSON.stringify(r)}`);
    // The same passkey, used at the bare domain itself, does work. So it was the place that was refused.
    await page.goto(`https://${DOMAIN}/`); const good = await api.post("/api/account/login", { attempt: await sign(page) }); must(good.ok && api.cookies.has("__Host-a"), `It should work at the bare domain: ${good.reason}`);
  });
  await check("the caterer's page and the wedding are separate origins, each under its own rules", async () => {
    const p = await open(); await p.goto(`${h.hosts.juniper}/`); must((await origin(p)) === h.hosts.juniper, "Juniper is elsewhere"); must((await p.evaluate(async (o) => (await fetch(`${o}/wedding.network.json`)).ok, a.origin)) === true, "A public network could not be read from another origin");
    const csp = (await fetch(`${a.origin}/`)).headers; must(/frame-ancestors 'none'/.test(csp.get("content-security-policy")) && !/localhost|http:/.test(csp.get("content-security-policy")) && csp.get("strict-transport-security"), "The page's rules are loose");
  });
  code = results.every(Boolean) ? 0 : 1;
} catch (e) { console.log(`FAIL  ${e.message}`); } finally { await browser?.close(); stop(); }
process.exit(code);
