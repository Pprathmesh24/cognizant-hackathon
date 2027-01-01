import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { isReserved, madeUp, settle } from "../../apps/edge/src/addresses.ts";
import { originOf } from "../../apps/edge/src/env.ts";
import { cookie, readCookie } from "../../apps/edge/src/sessions.ts";
import { movedTo } from "../../apps/edge/src/target.ts";
// @ts-expect-error plain JavaScript tools
import { badRoute, hosting, routesOf } from "../../tools/hosting.mjs";
// @ts-expect-error plain JavaScript tools
import { act, domainReady, plan } from "../../tools/release.mjs";
// @ts-expect-error plain JavaScript fixture
import { pretendCloudflare } from "../fixtures/pretend-cloudflare.mjs";

const env = { APEX: "1", SCHEME: "https", BASE_HOST: "vowgenesis.com" } as any, staging = { APEX: "", SCHEME: "https", BASE_HOST: "me.workers.dev", SITE_PREFIX: "stg-" } as any;

it("knows which routes Cloudflare accepts, and refuses the one we used to plan", () => {
  for (const r of [...routesOf("vowgenesis.com").vow, ...routesOf("vowgenesis.com").juniper]) expect(badRoute(r), r.pattern).toBeNull();
  for (const pattern of ["stg-*.vowgenesis.com/*", "a.*.vowgenesis.com/*", "*vowgenesis.com/*", "*.example.com/*", "*.vowgenesis.com/x"]) expect(badRoute({ pattern, zone_name: "vowgenesis.com" }), pattern).toBeTypeOf("string");
  expect(() => hosting({ env: "staging", domain: "vowgenesis.com" })).toThrow(/wildcard cannot follow "stg-"/); expect(() => hosting({ domain: "not a domain" })).toThrow();
});
it("sends www, the old name and plain http to one https address, and leaves staging alone", () => {
  const to = (u: string, e = env) => movedTo(new URL(u), e);
  expect(to("http://vowgenesis.com/a?b=1")).toBe("https://vowgenesis.com/a?b=1"); expect(to("http://ida-lou-abc2345.vowgenesis.com/")).toBe("https://ida-lou-abc2345.vowgenesis.com/"); expect(to("https://www.vowgenesis.com/")).toBe("https://vowgenesis.com/");
  expect(to("https://vowgenesis.com/")).toBeNull(); expect(to("https://ida-lou-abc2345.vowgenesis.com/")).toBeNull(); expect(to("http://stg-vow.me.workers.dev/", staging)).toBeNull();
  expect(originOf(env, "vow")).toBe("https://vowgenesis.com"); expect(originOf(env, "fox-and-fern")).toBe("https://fox-and-fern.vowgenesis.com"); expect(originOf(staging, "vow")).toBe("https://stg-vow.me.workers.dev");
});
it("locks cookies to one host on the domain, and keeps staging's names so nobody is signed out there", () => {
  expect(cookie(env, "s", "v", 9)).toBe("__Host-s=v; Path=/; HttpOnly; SameSite=Lax; Max-Age=9; Secure"); expect(cookie(staging, "s", "v", 9)).toMatch(/^s=v; /);
  const asks = (c: string) => new Request("https://x", { headers: { cookie: c } }); expect(readCookie(env, asks("s=planted; __Host-s=mine"), "s")).toBe("mine"); expect(readCookie(env, asks("s=planted"), "s")).toBeNull(); expect(readCookie(staging, asks("s=mine"), "s")).toBe("mine");
});
it("makes addresses that are valid host names, and never a reserved one", () => {
  for (const words of [["ida", "lou"], ["Zoë", "O'Hara"], ["a".repeat(80), "b"], ["--", ""], ["xn--", "x"]]) { const l = madeUp(...words); expect(l, l).toMatch(/^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])$/); expect(l).not.toContain("--"); expect(isReserved(l), l).toBe(false); }
  for (const l of ["www", "vow", "juniper", "admin", "fox-and-fern", "stg-vow", "xn--80ak6aa92e", "-x", "x-"]) expect(isReserved(l), l).toBe(true);
});
it("tries another address when two couples meet on one, and gives up rather than loop", async () => {
  const taken = () => { throw new Error("D1_ERROR: UNIQUE constraint failed: sites.label"); }; const tried: string[] = [];
  const got = await settle(env, "ida-lou-aaaaaaa", "ida-lou-aaaaaaa", async (l) => { tried.push(l); if (tried.length < 3) taken(); });
  expect(got).toBe(tried[2]); expect(new Set(tried).size).toBe(3); for (const l of tried) expect(l).toMatch(/^ida-lou-[a-z0-9]{7}$/);
  let n = 0; await expect(settle(env, "ida-lou-aaaaaaa", "ida-lou-aaaaaaa", async () => { n++; taken(); })).rejects.toThrow(/UNIQUE/); expect(n).toBe(4);
  n = 0; await expect(settle(env, "x", "x-aaaaaaa", async () => { n++; throw new Error("the database is down"); })).rejects.toThrow(/down/); expect(n).toBe(1);
});
it("changes nothing until the domain's records and certificate are there", async () => {
  const h = hosting(), yes = async () => true; expect(await domainReady(h, { resolve: yes, hello: yes })).toEqual({ ok: true }); expect(await domainReady(hosting({ env: "staging" }), {})).toEqual({ ok: true });
  expect((await domainReady(h, { resolve: async (x: string) => x === "vowgenesis.com", hello: yes })).why).toMatch(/needs: AAAA \* 100::, proxied$/);
  expect((await domainReady(h, { resolve: yes, hello: async (x: string) => x === "vowgenesis.com" })).why).toMatch(/certificate yet for \*\.vowgenesis\.com/);
});
it("releases to the domain with two Workers, rolls back, and takes down only its own copy", async () => {
  const dir = mkdtempSync(`${tmpdir()}/domain-`), account = "a".repeat(32), cloud = pretendCloudflare({ existing: ["stg-vow", "db:vow-staging"] }), state = () => { try { return JSON.parse(readFileSync(`${dir}/production.json`, "utf8")); } catch { return null; } };
  const go = (what: string, more: any = {}) => act(what, { env: "production", account, dir, run: cloud.run, smoke: async () => ({ ok: true }), ready: async () => ({ ok: true }), gate: () => ({ ok: true }), log: () => {}, source: "one", approve: plan(what, { env: "production", account, state: state(), source: more.source ?? "one" }).approval, ...more });
  try {
    await expect(go("deploy", { ready: async () => ({ ok: false, why: "no record" }) })).rejects.toThrow(/not ready: no record. Nothing was changed/); expect(cloud.workers.size).toBe(1);
    expect(await go("deploy")).toMatchObject({ ok: true, hosts: { vow: "https://vowgenesis.com", juniper: "https://juniper.vowgenesis.com" } }); expect([...cloud.workers.keys()]).toEqual(["stg-vow", "vow", "juniper-and-rye"]);
    const first = cloud.workers.get("vow").current; await go("deploy", { source: "two" }); expect(cloud.workers.get("vow").current).not.toBe(first); await go("rollback"); expect(cloud.workers.get("vow").current).toBe(first);
    expect(plan("teardown", { env: "production", account, state: state(), source: "one" }).changes.routes).toHaveLength(3); await go("teardown"); expect([...cloud.workers.keys()]).toEqual(["stg-vow"]); expect([...cloud.databases.keys()]).toEqual(["vow-staging"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
