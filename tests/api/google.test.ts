import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { Client, connectCaterer, JUNIPER, newWedding, open, VOW } from "./helpers.ts";
import { account, signUp, tokenOf } from "./passkey.ts";

/** Every call here goes to the local stand-in. None of it proves the live Google service works. */
const G = "http://127.0.0.1:8801", set = (b: object) => fetch(`${G}/standin/set`, { method: "POST", body: JSON.stringify(b) }), seen = async () => (await (await fetch(`${G}/standin/state`)).json()) as any;
const cookie = (c: Client) => ({ cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join("; ") });
let n = 0;
async function couple() {
  const me = await signUp("Ada"), them = await signUp("Lin"), { client: owner } = await open((await account(me.c, "create", { partner_a: "Ada", partner_b: "Lin" })).open);
  const { client: partner } = await open((await account(them.c, "join", { token: tokenOf((await owner.post("/api/partner/invite")).link) })).open);
  n++; return { me, owner, partner, one: `one${n}@example.com`, two: `two${n}@example.com` };
}
/** The whole sign-in, as a browser would follow it. */
async function connect(c: Client, service: string, user: string, more: Record<string, string> = {}, by: Client = c) {
  const { url, reason } = await c.post("/api/google/start", { service }); if (!url) return { reason };
  const at = new URL(url); at.searchParams.set("standin_user", user); for (const [k, v] of Object.entries(more)) at.searchParams.set(k, v);
  const go = async (u: string, h = {}) => (await fetch(u, { redirect: "manual", headers: h })).headers.get("location");
  const back = (await go(at.href))!, finish = (await go(back))!, home = await go(finish, cookie(by));
  return { back, finish, end: home && decodeURIComponent(new URL(home).hash) };
}
const conn = async (c: Client, s: string) => (await c.state()).google.services.find((x: any) => x.service === s).connections;

describe("signing in to Google", () => {
  it("is refused in a disposable demo, and says which permissions it wants", async () => {
    const { couple: demo } = await newWedding(); expect((await demo.post("/api/google/start", { service: "calendar" })).reason).toMatch(/Keep this wedding/);
    const s = await demo.state(); expect(s.google).toMatchObject({ mode: "standin", ready: false }); expect(s.google.services.every((x: any) => x.permissions.length && !x.connections.length)).toBe(true);
  });
  it("asks for the least access, keeps tokens encrypted, and shows them to nobody", async () => {
    const { owner, one } = await couple(), { url } = await owner.post("/api/google/start", { service: "drive" }), q = new URL(url).searchParams;
    expect(q.get("scope")).toBe("https://www.googleapis.com/auth/drive.file"); expect([q.get("access_type"), q.get("code_challenge_method"), q.get("redirect_uri")]).toEqual(["offline", "S256", `${VOW}/connect/google/callback`]);
    expect((await connect(owner, "drive", one)).end).toBe("#connect=ok"); expect((await conn(owner, "drive"))[0].status).toBe("active");
    const d = openDb("apps/edge"), row = d.db.prepare("SELECT secret FROM connections WHERE kind = 'drive' ORDER BY created_at DESC").get() as any; d.close();
    expect(row.secret).toMatch(/^[\w-]{16}\.[\w-]+$/); expect(row.secret).not.toMatch(/access|refresh/); expect(JSON.stringify(await owner.state())).not.toContain(row.secret);
    const all = JSON.stringify(await owner.get("/api/memory/export")); expect(all).toContain("Google Drive"); expect(all).not.toMatch(/secret|verifier|refresh/i);
  });
  it("cannot be finished by someone else, twice, or with a made-up state", async () => {
    const { owner, partner, one } = await couple();
    expect((await connect(owner, "calendar", one, {}, partner)).end).toMatch(/not started here/);
    const done = await connect(owner, "calendar", one); expect(done.end).toBe("#connect=ok");
    expect(decodeURIComponent((await fetch(done.finish!, { redirect: "manual", headers: cookie(owner) })).headers.get("location")!)).toMatch(/not started here/);
    expect((await fetch(`${VOW}/connect/google/callback?code=x&state=nobody.${"a".repeat(32)}`, { redirect: "manual" })).status).toBe(400);
    expect((await fetch(`${VOW}/connect/google/callback?code=x&state=evil.example`, { redirect: "manual" })).status).toBe(400);
  });
  it("says so when access was declined or only partly given, and connects nothing", async () => {
    const { owner, one } = await couple();
    expect((await connect(owner, "calendar", one, { deny: "1" })).end).toMatch(/did not allow/);
    expect((await connect(owner, "calendar", one, { allow: "https://www.googleapis.com/auth/calendar.freebusy" })).end).toMatch(/every permission/);
    expect(await conn(owner, "calendar")).toEqual([]);
  });
  it("renews an expired key by itself, and shows when access ended at Google", async () => {
    const { owner, one } = await couple(); await connect(owner, "sheets", one); const { id } = (await conn(owner, "sheets"))[0];
    await set({ expire: true }); expect(await owner.post("/api/google/check", { id })).toMatchObject({ ok: true });
    await set({ revoke: one, expire: true }); expect((await owner.post("/api/google/check", { id })).reason).toMatch(/has ended/);
    expect((await conn(owner, "sheets"))[0]).toMatchObject({ status: "broken", problem: "Access ended at Google." });
    expect((await connect(owner, "sheets", one)).end).toBe("#connect=ok");
    expect(await owner.post("/api/google/remove", { id })).toMatchObject({ ok: true, note: expect.stringMatching(/has ended/) }); expect(await conn(owner, "sheets")).toEqual([]);
  });
});

describe("a tasting in both calendars", () => {
  it("needs both people's consent and the caterer's signed times, adds one event each, and moves it instead of adding another", async () => {
    const { owner, partner, one, two } = await couple(); await connectCaterer(owner);
    const ref = { event_ref: owner.base }, kitchen = new Client(JUNIPER), offer = await kitchen.shared("list_tasting_times", { from: "2027-03-02", days: 3 }, ref);
    expect((await owner.act("save_tasting", {}, { tasting_offer: `${offer.sly_data.tasting_offer.slice(0, -4)}AAAA` })).ok).toBe(false);
    expect(await owner.act("save_tasting", {}, offer.sly_data)).toMatchObject({ ok: true, times: 6 });
    await connect(owner, "calendar", one); expect((await owner.post("/api/tasting/match")).reason).toBe("Lin has not connected a calendar yet, so we can't see when you are both free.");
    await connect(partner, "calendar", two);
    await set({ user: one, busy: [{ start: "2027-03-02T10:30:00Z", end: "2027-03-02T11:30:00Z" }] }); await set({ user: two, busy: [{ start: "2027-03-03T00:00:00Z", end: "2027-03-04T00:00:00Z" }] });
    const m = await owner.post("/api/tasting/match"); expect(m.free).toEqual([{ day: "2027-03-02", slot: "15:00" }, { day: "2027-03-04", slot: "11:00" }, { day: "2027-03-04", slot: "15:00" }]);
    expect((await owner.post("/api/tasting/calendars")).reason).toMatch(/Book a tasting/);

    const mine = async () => (await seen()).events.filter((e: any) => e.description.includes("Ada and Lin") && e.location).slice(-2);
    const count = (await seen()).events.length;
    const direct = async (day: string, slot: string) => { const shown = await kitchen.read("shared-review", "book_tasting", { day, slot, people: 2 }, ref); return kitchen.post("/api/shared/book_tasting", { args: { day, slot, people: 2 }, sly_data: ref, approval: shown.approval }); };
    const booked = await direct("2027-03-02", "15:00"); expect(await owner.act("save_tasting", {}, booked.sly_data)).toMatchObject({ ok: true, booked: { day: "2027-03-02" } });
    const shown = await owner.post("/api/tasting/calendars"); expect(shown.review.lines).toContain("2027-03-02 at 15:00, for 90 minutes"); expect((await seen()).events.length).toBe(count); // looking adds nothing
    expect((await owner.post("/api/tasting/calendars", { hash: "x" })).ok).toBe(false);
    expect((await owner.post("/api/tasting/calendars", { hash: shown.hash })).results.map((r: any) => r.what)).toEqual(["added", "added"]);
    expect((await owner.post("/api/tasting/calendars", { hash: shown.hash })).results.map((r: any) => r.what)).toEqual(["already there", "already there"]);
    expect((await seen()).events.length).toBe(count + 2);

    await owner.act("save_tasting", {}, (await direct("2027-03-04", "11:00")).sly_data);
    expect((await owner.post("/api/tasting/calendars", { hash: shown.hash })).ok).toBe(false); // the old approval does not cover the new time
    const again = await partner.post("/api/tasting/calendars"); expect((await partner.post("/api/tasting/calendars", { hash: again.hash })).results.map((r: any) => r.what)).toEqual(["updated", "updated"]);
    expect((await mine()).every((e: any) => e.start.dateTime === "2027-03-04T11:00:00.000Z")).toBe(true);
    await set({ moveEvent: "My own title" }); const kept = await owner.post("/api/tasting/calendars", { hash: again.hash }); expect(kept).toMatchObject({ ok: false, code: "edited" });
    const end = await seen(); expect(end.events.length).toBe(count + 2); expect(end.invites).toBe(0);
    await set({ fail: { status: 500, path: "/events" } }); const part = await owner.post("/api/tasting/calendars", { hash: again.hash, replace: true }); expect(part.reason).toMatch(/safe: nothing is added twice/); expect(part.results.filter((r: any) => r.what === "updated")).toHaveLength(1);
    expect((await owner.post("/api/tasting/calendars", { hash: again.hash, replace: true })).ok).toBe(true); expect((await seen()).events.length).toBe(count + 2);
  });
});

describe("files in Drive", () => {
  const send = async (c: Client, bytes: Uint8Array, h: Record<string, string> = {}) => (await fetch(`${c.base}/api/drive/upload`, { method: "POST", headers: { origin: c.base, "x-file-kind": "contract", "x-file-name": Buffer.from("Venue contract.pdf").toString("base64url"), "x-request-id": crypto.randomUUID(), ...cookie(c), ...h }, body: bytes as any })).json() as Promise<any>;
  const pdf = new Uint8Array([...Buffer.from("%PDF-1.7\r\n--not-a-boundary\r\n"), ...Array.from({ length: 5000 }, (_, i) => (i * 31) % 256)]);
  it("arrive byte for byte in the chosen folder, once", async () => {
    const { owner, one } = await couple(); expect((await send(owner, pdf)).reason).toMatch(/Connect Google Drive/); await connect(owner, "drive", one);
    expect((await send(owner, pdf)).reason).toMatch(/folder name/); expect(await owner.post("/api/drive/folder", { name: "Ada & Lin's wedding" })).toMatchObject({ ok: true });
    const id = crypto.randomUUID(), before = (await seen()).files.length; expect(await send(owner, pdf, { "x-request-id": id })).toMatchObject({ ok: true, folder: "Contracts" });
    expect(await send(owner, pdf, { "x-request-id": id })).toMatchObject({ ok: true, repeated: true });
    const files = (await seen()).files.slice(before), up = files.find((f: any) => f.sha); expect(up).toMatchObject({ name: "Venue contract.pdf", mimeType: "application/pdf", size: pdf.length, sha: createHash("sha256").update(pdf).digest("hex") });
    expect(files.find((f: any) => f.id === up.parents[0]).name).toBe("Contracts"); expect(files).toHaveLength(2);
    await set({ fail: { status: 503, path: "/upload" } }); const lost = crypto.randomUUID(); expect((await send(owner, pdf, { "x-request-id": lost })).ok).toBe(false); expect((await send(owner, pdf, { "x-request-id": lost })).ok).toBe(true);
    expect((await seen()).files.length).toBe(before + 3); expect((await conn(owner, "drive"))[0].files).toHaveLength(2);
  });
  it("must be what they claim, small enough, and sent by the couple", async () => {
    const { owner, one } = await couple(); await connect(owner, "drive", one); await owner.post("/api/drive/folder", { name: "Files" });
    expect((await send(owner, new TextEncoder().encode("<html><script>alert(1)</script>"))).reason).toMatch(/PDF, JPEG/); expect((await send(owner, pdf, { "x-file-kind": "photo" })).reason).toMatch(/Photos can be/);
    expect((await send(owner, new Uint8Array(5 * 1024 * 1024 + 1).fill(0x25))).reason).toMatch(/5 MB/); expect((await send(owner, pdf, { origin: "http://evil.localhost:8787" })).ok).toBe(false);
    const guest = (await open((await owner.post("/api/demo/replies", { wave: 1 }), (await owner.state()).guests?.[0] ? (await owner.post("/api/invite", { guest: (await owner.state()).guests[0].id })).link : `${owner.base}/#enter=none`))).client; expect((await send(guest, pdf)).ok).toBe(false);
  });
});

it("the budget sheet: both sides move, a clash is asked about, and nothing is lost", async () => {
  const { owner, one } = await couple(); await connect(owner, "sheets", one);
  const first = await owner.post("/api/budget/preview"); expect(first).toMatchObject({ first: true, take: [], conflicts: [] }); expect(await owner.post("/api/budget/sync", { hash: first.hash })).toMatchObject({ ok: true });
  const sheet = async () => (await seen()).sheets.at(-1) as any[][], line = async (id: string) => (await owner.state()).budget.find((b: any) => b.id === id), [a, b, c] = (await owner.state()).budget as any[];
  expect((await sheet())[0]).toEqual(["Part", "Planned (£)", "Paid (£)", "Vow reference"]);
  const edited = (await sheet()).map((r) => [...r]), row = (id: string) => edited.find((r) => r[3] === id)!; row(a.id)[1] = "£1,234.50"; row(b.id)[2] = 777; edited.push(["=IMPORTXML(1)", 5, 0, ""]); await set({ sheet: edited });
  await owner.post("/api/budget", { id: b.id, field: "spent", was: b.spent, value: b.spent + 100 }); await owner.post("/api/budget", { id: c.id, field: "spent", was: c.spent, value: 4200 });
  const p = await owner.post("/api/budget/preview"); expect([p.take.length, p.send.length, p.conflicts.length, p.extra.length]).toEqual([1, 1, 1, 1]); expect((await line(a.id)).planned).toBe(a.planned); // looking changes nothing
  expect(await owner.post("/api/budget/sync", { hash: p.hash })).toMatchObject({ ok: false, code: "conflict" });
  expect(await owner.post("/api/budget/sync", { hash: "old", choices: {} })).toMatchObject({ code: "changed" });
  expect(await owner.post("/api/budget/sync", { hash: p.hash, choices: { [p.conflicts[0].key]: "there" } })).toMatchObject({ ok: true, from_sheet: 2 });
  expect([(await line(a.id)).planned, (await line(b.id)).spent, (await line(c.id)).spent]).toEqual([123450, 77700, 4200]);
  const after = await sheet(); expect(after.find((r) => r[3] === c.id)![2]).toBe(42); expect(after.at(-1)![0]).toBe("=IMPORTXML(1)");
  expect(JSON.stringify((await owner.get("/api/memory")).changes)).toContain("Changed in the budget spreadsheet");
  const calm = await owner.post("/api/budget/preview"); expect([calm.take, calm.send, calm.conflicts]).toEqual([[], [], []]);
});

it("leaving ends the access: a removed partner's calendar, and everything when the wedding is deleted", async () => {
  const { owner, partner, one, two } = await couple(); await connect(owner, "drive", one); await connect(partner, "calendar", two);
  const revokes = async () => (await seen()).calls.filter((c: string) => c.includes("/revoke")).length, before = await revokes();
  await owner.post("/api/partner/remove"); expect(await conn(owner, "calendar")).toEqual([]); expect(await revokes()).toBe(before + 1);
  await owner.post("/api/wedding/delete", { confirm: "Ada and Lin" }); expect(await revokes()).toBe(before + 2);
});
