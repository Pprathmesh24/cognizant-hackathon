import { describe, expect, it } from "vitest";
import { checkApproval, digestOf, signApproval } from "../../packages/genesis/src/index.ts";
import { Refusal } from "../../apps/edge/src/env.ts";
import { once } from "../../apps/edge/src/once.ts";

const key = await crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]) as CryptoKey;
const at = new Date("2027-01-05T10:00:00Z"), now = at.getTime() / 1000;
describe("approvals", () => {
  it("fit one exact write, for a short time", async () => {
    const digest = await digestOf({ quote: "A" }, {}), what = { scope: "t:1:couple", action: "save", digest };
    const token = await signApproval({ ...what, jti: "j", exp: now + 60 }, key);
    expect(await checkApproval(token, key, what, at)).toEqual({ ok: true, jti: "j" });
    for (const other of [{ scope: "t:2:couple" }, { action: "cancel" }, { digest: await digestOf({ quote: "B" }, {}) }]) expect((await checkApproval(token, key, { ...what, ...other }, at)).ok).toBe(false);
    expect((await checkApproval(token, key, what, new Date(at.getTime() + 61_000))).ok).toBe(false);
    for (const bad of [undefined, "", "a.b", `${token}.x`, token.slice(0, -3) + "AAA"]) expect((await checkApproval(bad, key, what, at)).ok).toBe(false);
  });
});

describe("running a write once", () => {
  const rows = new Map<string, any>();
  const env = { DB: { prepare: (sql: string) => ({ bind: (...v: any[]) => ({
    run: async () => { if (sql.startsWith("INSERT")) { const k = v[0] + v[1]; if (rows.has(k)) return { meta: { changes: 0 } }; rows.set(k, { action: v[2], state: "started", result: null }); } else Object.assign(rows.get(v[1] + v[2]), { state: "done", result: v[0] }); return { meta: { changes: 1 } }; },
    first: async () => rows.get(v[0] + v[1]),
  }) }) } } as any;
  it("repeats the first answer", async () => {
    let runs = 0; const go = () => once(env, "s", "1", "save", () => ({ ok: true, n: ++runs }));
    expect(await go()).toEqual({ ok: true, n: 1 }); expect(await go()).toEqual({ ok: true, n: 1, repeated: true });
    expect(await once(env, "s", "1", "other", () => ({ ok: true }))).toMatchObject({ ok: false });
  });
  it("keeps a refusal, and says a crash may have happened", async () => {
    expect(await once(env, "s", "2", "save", () => { throw new Refusal("No."); })).toEqual({ ok: false, reason: "No." });
    await expect(once(env, "s", "3", "save", () => { throw new Error("connection lost"); })).rejects.toThrow();
    let ran = false;
    expect(await once(env, "s", "3", "save", () => { ran = true; return { ok: true }; })).toMatchObject({ ok: false, status: "unknown" });
    expect(ran).toBe(false); // never retried blindly
  });
});
