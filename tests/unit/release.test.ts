import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript tools
import { act, plan, releaseGate, removing } from "../../tools/release.mjs";
// @ts-expect-error plain JavaScript tools
import { reachable } from "../../tools/hosted.mjs";
// @ts-expect-error plain JavaScript fixture
import { pretendCloudflare } from "../fixtures/pretend-cloudflare.mjs";

const account = "a".repeat(32), subdomain = "example-owner", pass = async () => ({ ok: true }), gate = () => ({ ok: true });
let dir = ""; beforeEach(() => { dir = mkdtempSync(`${tmpdir()}/release-`); }); afterEach(() => rmSync(dir, { recursive: true, force: true }));
const state = () => { try { return JSON.parse(readFileSync(`${dir}/staging.json`, "utf8")); } catch { return null; } };
const go = (what: string, cloud: any, more: any = {}) => { const source = more.source ?? "one"; return act(what, { env: "staging", account, subdomain, dir, run: cloud.run, smoke: pass, gate, log: () => {}, source, approve: plan(what, { env: "staging", account, subdomain, state: state(), source }).approval, ...more }); };
const live = (cloud: any) => Object.fromEntries([...cloud.workers].map(([n, w]: any) => [n, w.current]));

describe("releases, rehearsed against a pretend Cloudflare", () => {
  it("does nothing without the approval code for this exact plan", async () => {
    const cloud = pretendCloudflare(), old = plan("deploy", { env: "staging", account, subdomain, source: "one" }).approval;
    await expect(go("deploy", cloud, { approve: undefined })).rejects.toThrow(/Not approved/);
    await expect(go("deploy", cloud, { approve: old, source: "two" })).rejects.toThrow(/Not approved/); // the source changed after the yes
    await expect(go("deploy", cloud, { approve: old, account: "b".repeat(32) })).rejects.toThrow(/Not approved/);
    await expect(go("deploy", cloud, { gate: () => ({ ok: false, why: "a permission was broken" }) })).rejects.toThrow(/a permission was broken/);
    for (const what of ["--help", "delete", ""]) expect(() => plan(what, { env: "staging", account, subdomain, source: "one" })).toThrow(/There is no/);
    expect(cloud.log).toEqual([]);
  });
  it("deploys twelve staging Workers and two databases, and keeps every secret out of commands and state", async () => {
    const cloud = pretendCloudflare(); expect(await go("deploy", cloud)).toMatchObject({ ok: true, status: "live" });
    expect(cloud.workers.size).toBe(12); expect([...cloud.workers.keys()].every((n: any) => n.startsWith("stg-"))).toBe(true); expect([...cloud.databases.keys()]).toEqual(["vow-staging", "juniper-staging"]);
    expect(cloud.workers.get("stg-vow").secrets).toEqual(["PARTNER_KEYS", "SITE_SECRET"]); expect(cloud.workers.get("stg-juniper-and-rye").secrets).toEqual(["SIGNING_KEY"]);
    const kept = readdirSync(dir).map((f) => readFileSync(`${dir}/${f}`, "utf8")).join() + cloud.log.map((l: any) => l.command).join();
    expect(kept).not.toMatch(/"d"|PARTNER_KEYS|SITE_SECRET|SIGNING_KEY/);
  });
  it("puts every Worker back when the new version fails its smoke test", async () => {
    const cloud = pretendCloudflare(); await go("deploy", cloud); const before = live(cloud);
    const r = await go("deploy", cloud, { source: "two", smoke: async () => ({ ok: false, why: "the wedding page did not open" }) });
    expect(r).toMatchObject({ ok: false, status: "rolled back" }); expect(live(cloud)).toEqual(before); expect(state().versions).toEqual(before);
  });
  it("puts back only what changed when a deploy stops half way", async () => {
    let broken = false; const cloud = pretendCloudflare({ failOn: (a: string[]) => broken && a[0] === "deploy" && a.join().includes("stg-fennimore-house") });
    await go("deploy", cloud); const before = live(cloud), from = cloud.log.length; broken = true;
    expect(await go("deploy", cloud, { source: "two" })).toMatchObject({ ok: false, status: "rolled back" }); expect(live(cloud)).toEqual(before);
    expect(cloud.log.slice(from).filter((l: any) => l.command.startsWith("rollback"))).toHaveLength(3);
  });
  it("rolls back on request, then takes down only what it made", async () => {
    const cloud = pretendCloudflare({ existing: ["my-blog", "db:my-notes"] }); await go("deploy", cloud); const first = live(cloud); await go("deploy", cloud, { source: "two" }); expect(live(cloud)).not.toEqual(first);
    expect(await go("rollback", cloud)).toMatchObject({ ok: true }); expect(live(cloud)).toEqual(first); await expect(go("rollback", cloud)).rejects.toThrow(/no earlier version/);
    expect(await go("teardown", cloud)).toMatchObject({ status: "removed" }); expect([...cloud.workers.keys()]).toEqual(["my-blog"]); expect([...cloud.databases.keys()]).toEqual(["my-notes"]); expect(state()).toBeNull();
    await expect(go("teardown", cloud)).rejects.toThrow(/nothing of ours/);
  });
  it("stops before changing anything if a name is already taken by another project", async () => {
    for (const taken of ["stg-vow", "db:vow-staging"]) { const cloud = pretendCloudflare({ existing: [taken] }); await expect(go("deploy", cloud)).rejects.toThrow(/not made by this tool/); expect(cloud.workers.size + cloud.databases.size).toBe(1); }
  });
  it("can finish a first deploy that broke, or take it down", async () => {
    let broken = true; const cloud = pretendCloudflare({ failOn: (a: string[]) => broken && a[0] === "deploy" && a.join().includes("site-03") });
    expect(await go("deploy", cloud)).toMatchObject({ ok: false, status: "incomplete" }); broken = false;
    expect(await go("deploy", cloud)).toMatchObject({ ok: true, status: "live" }); expect(cloud.workers.size).toBe(12); expect(cloud.databases.size).toBe(2);
  });
  it("says when a rollback of code would not be enough", () => {
    expect(removing([{ name: "a", sql: "ALTER TABLE x ADD COLUMN y TEXT; -- DROP TABLE x" }, { name: "b", sql: "DROP TABLE x" }, { name: "c", sql: "ALTER TABLE a RENAME TO b" }])).toEqual(["b", "c"]);
    expect(releaseGate("no such source")).toMatchObject({ ok: false });
  });
});

describe("waiting for new public addresses", () => {
  it("asks only those still silent, and gives up with their names", async () => {
    const asked: string[] = []; let round = 0; const ask = async (u: string) => { asked.push(u); if (u.includes("b.")) round++; if (u.includes("b.") && round < 3) throw new Error("no such host"); return { ok: true }; };
    expect(await reachable({ a: "https://a.test", b: "https://b.test" }, { wait: 0, ask } as any)).toEqual({ ok: true });
    expect(asked.filter((u) => u.includes("a."))).toHaveLength(1); expect(asked.filter((u) => u.includes("b."))).toHaveLength(3);
    expect(await reachable({ b: "https://b.test" }, { tries: 2, wait: 0, ask: async () => ({ ok: false }) } as any)).toEqual({ ok: false, why: "no answer yet from https://b.test" });
  });
});
