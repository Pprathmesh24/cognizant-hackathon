import { claimedIssuer, unb64url, verify } from "../../../packages/genesis/src/index.ts";
import { money, type Result } from "../../../packages/vow/src/types.ts";
import { saveBudget } from "./details.ts";
import { type Actor, Refusal } from "./env.ts";
import { active, digest, google, idFor, keepData, must, needPerson } from "./google.ts";
import type { ConnectionRow } from "./services.ts";
import type { Call, VendorRow, Wedding } from "./wedding.ts";

/** What the couple can do with their Google connections. A person starts each step, and sees each write first. */
type Slot = { day: string; slot: string };
interface Booked extends Slot { code: string; people: number; where: string; minutes: number }
const MINUTES = 90, iso = () => new Date().toISOString();

/** One o'clock in the morning, universal time, on a month's last Sunday: when clocks in London change. */
const lastSunday = (year: number, month: number) => { const end = new Date(Date.UTC(year, month + 1, 0, 1)); return end.getTime() - end.getUTCDay() * 86_400_000; };
/** A London clock time as an exact moment, through the summer change. By rule, because the built-in time zones take a new Worker several milliseconds to load. */
export function london(day: string, time: string): Date {
  const guess = Date.parse(`${day}T${time}:00Z`), year = new Date(guess).getUTCFullYear();
  return new Date(guess - (guess >= lastSunday(year, 2) && guess < lastSunday(year, 9) ? 3_600_000 : 0));
}

/** Times or a booking, signed by the connected caterer. Saving them sends nothing to anyone. */
export async function saveTasting(call: Call): Promise<Result> {
  const { w } = call;
  if (call.shared || call.actor.role !== "couple") throw new Refusal("Only the couple can arrange a tasting.");
  const caterer = (await w.vendors()).find((v: VendorRow) => v.key === "caterer" && v.public_key), me = await w.origin();
  const open = async (token: unknown, typ: string) => {
    if (typeof token !== "string") return null;
    const c = caterer && claimedIssuer(token) === new URL(caterer.site_url).origin ? await verify(token, JSON.parse(caterer.public_key!)) : null;
    if (!c || c.typ !== typ || c.kind !== "tasting" || c.aud !== me || !w.isOurs(c.iat) || c.exp * 1000 < Date.now()) throw new Refusal("That answer could not be verified as coming from your caterer, so nothing was saved.");
    return c as Record<string, any>;
  };
  const offer = await open(call.sly.tasting_offer, "offer"), receipt = await open(call.sly.tasting_receipt, "receipt");
  if (!offer && !receipt) throw new Refusal("The caterer returned no tasting times or booking.");
  const good = (s: any) => /^\d{4}-\d\d-\d\d$/.test(s?.day) && /^\d\d:\d\d$/.test(s?.slot);
  const slots = ((offer?.slots ?? []) as Slot[]).filter(good).slice(0, 60).map(({ day, slot }) => ({ day, slot }));
  const booked: Booked | null = receipt && good(receipt) ? { day: receipt.day, slot: receipt.slot, code: String(receipt.code).slice(0, 30), people: Number(receipt.people) || 2, where: String(receipt.where ?? "").slice(0, 80), minutes: MINUTES } : null;
  await w.db.batch([
    w.db.prepare(`INSERT INTO tasting (tenant_id, offered, offered_until, booked, vendor, updated_at) VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT (tenant_id) DO UPDATE SET offered = COALESCE(excluded.offered, tasting.offered), offered_until = COALESCE(excluded.offered_until, tasting.offered_until), booked = COALESCE(excluded.booked, tasting.booked), vendor = excluded.vendor, updated_at = excluded.updated_at`,
      offer ? JSON.stringify(slots) : null, offer ? new Date(offer.exp * 1000).toISOString() : null, booked && JSON.stringify(booked), caterer!.name, iso()),
    w.db.event(booked ? "tasting_booked" : "tasting_offered", booked ? { with: caterer!.name, day: booked.day, at: booked.slot } : { with: caterer!.name, times: slots.length }),
  ]);
  return booked ? { ok: true, booked: { day: booked.day, at: booked.slot, code: booked.code } } : { ok: true, times: slots.length, first: slots.slice(0, 6).map((s) => `${s.day} ${s.slot}`), next: "The couple can check these against both their calendars on the page." };
}
export async function tastingRow(w: Wedding) {
  const r = await w.db.one<any>("SELECT * FROM tasting WHERE tenant_id = ?1");
  return { vendor: r?.vendor ?? null, offered: r?.offered && r.offered_until > iso() ? (JSON.parse(r.offered) as Slot[]) : [], booked: r?.booked ? (JSON.parse(r.booked) as Booked) : null };
}
async function bothCalendars(w: Wedding, actor: Actor) {
  needPerson(actor);
  const people = await w.db.all<{ account_id: string; name: string }>("SELECT m.account_id, a.name FROM members m JOIN accounts a ON a.id = m.account_id WHERE m.tenant_id = ?1 AND m.role IN ('owner','partner') ORDER BY m.role");
  if (people.length < 2) throw new Refusal("Both partners need to join first, because each has to agree to share when they are busy.", 409);
  const rows = await w.db.all<ConnectionRow>("SELECT * FROM connections WHERE tenant_id = ?1 AND kind = 'calendar' AND status = 'active'"), missing = people.filter((p) => !rows.some((r) => r.id === idFor("calendar", p.account_id)));
  if (missing.length) throw new Refusal(`${missing.map((m) => m.name).join(" and ")} ${missing.length > 1 ? "have" : "has"} not connected a calendar yet, so we can't see when you are both free.`, 409);
  return people.map((p) => ({ name: p.name, c: rows.find((r) => r.id === idFor("calendar", p.account_id))! }));
}
/** The caterer's times that suit both people. Only busy times are read, and none of them are kept. */
export async function matchTasting(w: Wedding, actor: Actor): Promise<Result> {
  const { offered } = await tastingRow(w);
  if (!offered.length) throw new Refusal("Ask the caterer for tasting times first.", 409);
  const both = await bothCalendars(w, actor), span = offered.map((s) => { const start = london(s.day, s.slot); return { ...s, start, end: new Date(start.getTime() + MINUTES * 60_000) }; }).filter((s) => s.start.getTime() > Date.now());
  if (!span.length) throw new Refusal("Those times have passed. Ask the caterer again.", 409);
  const from = new Date(Math.min(...span.map((s) => s.start.getTime()))), to = new Date(Math.max(...span.map((s) => s.end.getTime())));
  const busy = await Promise.all(both.map(async ({ c }) => { const cal = (await must(w, c, "POST", "/calendar/v3/freeBusy", { json: { timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: "primary" }] } })).body?.calendars?.primary; if (!cal || cal.errors?.length || !Array.isArray(cal.busy)) throw new Refusal("One calendar could not be read, so we can't say when you are both free.", 502); return cal.busy as Array<{ start: string; end: string }>; }));
  const free = span.filter((s) => busy.every((list) => !list.some((b) => Date.parse(b.start) < s.end.getTime() && Date.parse(b.end) > s.start.getTime())));
  return { ok: true, checked: span.length, free: free.map(({ day, slot }) => ({ day, slot })), people: both.map((b) => b.name) };
}

const eventOf = (b: Booked, vendor: string, couple: string) => ({ summary: `Menu tasting with ${vendor}`, location: b.where, description: `For the wedding of ${couple}. Booking ${b.code}. A simulated booking.`, start: { dateTime: london(b.day, b.slot).toISOString(), timeZone: "Europe/London" }, end: { dateTime: new Date(london(b.day, b.slot).getTime() + b.minutes * 60_000).toISOString(), timeZone: "Europe/London" } });
/** One event in each partner's wedding calendar. The id is ours, so a repeat finds the same event. */
export async function tastingToCalendars(w: Wedding, actor: Actor, body: Record<string, any>): Promise<Result> {
  const { booked, vendor } = await tastingRow(w);
  if (!booked) throw new Refusal("Book a tasting with the caterer first.", 409);
  const both = await bothCalendars(w, actor), event = eventOf(booked, vendor!, await w.brand()), hash = await digest({ event, to: both.map((b) => b.c.id) });
  if (body.hash === undefined) return { ok: true, review: { title: `Add this to ${both.map((b) => b.name).join("'s and ")}'s wedding calendars?`, lines: [event.summary, `${booked.day} at ${booked.slot}, for ${booked.minutes} minutes`, booked.where, "No invitations are sent. If it is already there, it is updated, not added again."] }, hash };
  if (body.hash !== hash) throw new Refusal("The tasting changed after you looked. Look at it again.", 409);
  const done: Array<{ who: string; what: string }> = [];
  for (const { name, c } of both) {
    try {
      const data = JSON.parse(c.data ?? "{}"); let calendar: string = data.calendarId;
      if (!calendar) { calendar = (await must(w, c, "POST", "/calendar/v3/calendars", { json: { summary: `${await w.brand()}, wedding`, timeZone: "Europe/London" } })).body.id; await keepData(w, c, { calendarId: calendar }); }
      const id = `tasting${(await digest([w.db.tenant, c.id, "tasting"])).slice(0, 40)}`, path = `/calendar/v3/calendars/${encodeURIComponent(calendar)}/events`;
      let r = await google(w, c, "POST", `${path}?sendUpdates=none`, { json: { ...event, id } }), what = "added";
      if (r.status === 409) {
        // Already there from before. Change it only if nobody else has changed it since we looked.
        const seen = await must(w, c, "GET", `${path}/${id}`), known = data.tastingEtag;
        if (known && seen.etag !== known && body.replace !== true) { done.push({ who: name, what: "left alone, because it was edited in Google Calendar" }); continue; }
        if (seen.body.start?.dateTime === event.start.dateTime && seen.body.summary === event.summary && seen.body.status !== "cancelled") { r = seen; what = "already there"; }
        else { r = await google(w, c, "PUT", `${path}/${id}?sendUpdates=none`, { json: event, ifMatch: seen.etag ?? undefined }); what = "updated"; }
      }
      if (r.status === 412) { done.push({ who: name, what: "left alone, because it changed at the same moment" }); continue; }
      if (r.status >= 300) throw new Refusal(`${name}'s calendar could not be changed.`);
      await keepData(w, c, { tastingEtag: r.etag }); done.push({ who: name, what });
    } catch (e) { if (!(e instanceof Refusal)) throw e; done.push({ who: name, what: `not saved: ${e.message}` }); }
  }
  await w.db.event("calendar_saved", { results: done.map((d) => d.what) }).run();
  return { ok: done.every((d) => /added|there|updated/.test(d.what)), results: done, ...(done.some((d) => /not saved/.test(d.what)) ? { reason: "Not every calendar was saved. Trying again is safe: nothing is added twice." } : done.some((d) => /left alone/.test(d.what)) ? { code: "edited", reason: "One event was edited in Google Calendar, so we left it." } : {}) };
}

/* Drive: files the couple picks, into one folder. */
const KINDS: Record<string, string> = { contract: "Contracts", invitation: "Invitations", photo: "Photos" };
const SIGNS: Array<[string, number[], number]> = [["application/pdf", [0x25, 0x50, 0x44, 0x46], 0], ["image/jpeg", [0xff, 0xd8, 0xff], 0], ["image/png", [0x89, 0x50, 0x4e, 0x47], 0], ["image/webp", [0x57, 0x45, 0x42, 0x50], 8]];
const FOLDER = "application/vnd.google-apps.folder", MB5 = 5 * 1024 * 1024;
const cleanName = (v: unknown, max = 80) => String(v ?? "").replace(/[^\p{L}\p{N} .,_()&'-]/gu, "").trim().slice(0, max);
export async function setFolder(w: Wedding, actor: Actor, body: Record<string, any>): Promise<Result> {
  const c = await active(w, "drive", needPerson(actor)), name = cleanName(body.name, 60), data = JSON.parse(c.data ?? "{}");
  if (name.length < 3) throw new Refusal("Give the folder a name.", 400);
  if (data.folder) throw new Refusal("This wedding already has a folder.", 409);
  const made = (await must(w, c, "POST", "/drive/v3/files?fields=id,name,webViewLink", { json: { name, mimeType: FOLDER } })).body;
  await keepData(w, c, { folder: made.id, folderName: name, link: made.webViewLink, sub: {} });
  return { ok: true, folder: name };
}
export async function uploadFile(w: Wedding, actor: Actor, request: Request): Promise<Result> {
  const c = await active(w, "drive", needPerson(actor)), data = JSON.parse(c.data ?? "{}"), kind = request.headers.get("x-file-kind") ?? "", once = request.headers.get("x-request-id") ?? "";
  if (!data.folder) throw new Refusal("Choose a folder name first.", 409);
  if (!Object.hasOwn(KINDS, kind) || !/^[\w-]{8,60}$/.test(once)) throw new Refusal("Say what kind of file this is.", 400);
  if (Number(request.headers.get("content-length") ?? 0) > MB5) throw new Refusal("Files can be up to 5 MB.", 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > MB5) throw new Refusal("Files can be up to 5 MB.", 413);
  // What the file is comes from its contents, not from its name.
  const type = SIGNS.find(([, sign, at]) => sign.every((b, i) => bytes[at + i] === b))?.[0];
  if (!type || (kind === "photo" && type === "application/pdf")) throw new Refusal(kind === "photo" ? "Photos can be JPEG, PNG or WebP." : "Files can be PDF, JPEG, PNG or WebP.", 415);
  let name = ""; try { name = cleanName(new TextDecoder().decode(unb64url(request.headers.get("x-file-name") ?? ""))); } catch { /* checked next */ }
  if (!name) throw new Refusal("The file needs a name.", 400);
  if (!data.sub[kind]) { data.sub[kind] = (await must(w, c, "POST", "/drive/v3/files?fields=id", { json: { name: KINDS[kind], mimeType: FOLDER, parents: [data.folder] } })).body.id; await keepData(w, c, { sub: data.sub }); }
  const files = (data.files ?? []) as any[]; let file = files.find((f) => f.once === once);
  if (file?.done) return { ok: true, name: file.name, link: file.link, repeated: true };
  if (!file) {
    if (files.length >= 200) throw new Refusal("This wedding has reached 200 files.", 409);
    // The id is fixed before the file is sent, so sending again after a lost answer cannot make a second copy.
    file = { once, id: (await must(w, c, "GET", "/drive/v3/files/generateIds?count=1")).body.ids[0], name, kind, at: iso() }; files.push(file); await keepData(w, c, { files });
  }
  const edge = `vow-${crypto.randomUUID()}`, head = new TextEncoder().encode(`--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ id: file.id, name, parents: [data.sub[kind]] })}\r\n--${edge}\r\nContent-Type: ${type}\r\n\r\n`), tail = new TextEncoder().encode(`\r\n--${edge}--`);
  const all = new Uint8Array(head.length + bytes.length + tail.length); all.set(head); all.set(bytes, head.length); all.set(tail, head.length + bytes.length);
  const r = await google(w, c, "POST", "/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink", { raw: all, type: `multipart/related; boundary=${edge}` });
  if (r.status !== 409 && r.status >= 300) throw new Refusal("Google Drive did not take the file. Trying again is safe.", 502);
  Object.assign(file, { done: true, link: r.body?.webViewLink ?? file.link ?? null }); await keepData(w, c, { files });
  await w.db.event("file_saved", { kind }).run();
  return { ok: true, name, folder: KINDS[kind], link: file.link };
}

/* Sheets: one budget, two places, compared with what both last agreed. */
interface Line { id: string; label: string; planned: number; spent: number }
const HEAD = ["Part", "Planned (£)", "Paid (£)", "Vow reference"], RANGE = "Sheet1!A1:D60", FIELDS = ["planned", "spent"] as const;
type Pair = { planned: number; spent: number };
const pence = (v: unknown) => { const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[£,\s]/g, "") || NaN); return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? Math.round(n * 100) : null; };
async function budgetSides(w: Wedding, c: ConnectionRow) {
  const data = JSON.parse(c.data ?? "{}"), here = await w.db.all<Line>("SELECT id, label, planned, spent FROM budget_lines WHERE tenant_id = ?1 ORDER BY rowid");
  const values: unknown[][] = data.sheet ? ((await must(w, c, "GET", `/v4/spreadsheets/${data.sheet}/values/${encodeURIComponent(RANGE)}?valueRenderOption=UNFORMATTED_VALUE`)).body?.values ?? []) : [];
  const base = (data.base ?? {}) as Record<string, Pair>, sheet = new Map<string, { planned: number | null; spent: number | null }>(), extra: string[] = [];
  for (const row of values.slice(1)) {
    const id = String(row[3] ?? "");
    if (here.some((l) => l.id === id)) { if (sheet.has(id)) throw new Refusal(`"${here.find((l) => l.id === id)!.label}" is in the spreadsheet twice. Remove one of the rows first.`, 409); sheet.set(id, { planned: pence(row[1]), spent: pence(row[2]) }); }
    else if (row.some((x) => String(x ?? "").trim())) extra.push(String(row[0] ?? "a row").slice(0, 60));
  }
  const take: any[] = [], send: any[] = [], conflicts: any[] = [];
  for (const l of here) for (const f of FIELDS) {
    const ours = l[f], theirs = sheet.get(l.id)?.[f], was = base[l.id]?.[f], item = { key: `${l.id}.${f}`, label: `${l.label}, ${f === "planned" ? "planned" : "paid"}`, here: money(ours), there: theirs == null ? null : money(theirs) };
    if (!data.sheet || !sheet.has(l.id)) { send.push({ ...item, there: null }); continue; }
    if (theirs === ours) continue;
    if (theirs == null) conflicts.push({ ...item, there: null, why: "The spreadsheet's amount is not a number we can read." });
    else if (was === ours) take.push({ ...item, value: theirs });
    else if (was === theirs) send.push(item);
    else conflicts.push({ ...item, value: theirs, why: "Both were changed since they last matched." });
  }
  return { data, here, take, send, conflicts, extra, hash: await digest({ here, values, base }) };
}
export async function budgetPreview(w: Wedding, actor: Actor): Promise<Result> {
  const s = await budgetSides(w, await active(w, "sheets", needPerson(actor)));
  return { ok: true, first: !s.data.sheet, hash: s.hash, take: s.take.map(({ value: _, ...x }) => x), send: s.send, conflicts: s.conflicts.map(({ value, ...x }) => ({ ...x, readable: value !== undefined })), extra: s.extra };
}
export async function budgetSync(w: Wedding, actor: Actor, body: Record<string, any>): Promise<Result> {
  const c = await active(w, "sheets", needPerson(actor)), s = await budgetSides(w, c), pick = (body.choices ?? {}) as Record<string, string>;
  if (body.hash !== s.hash) return { ok: false, code: "changed", reason: "One side changed after you looked. Look at it again." };
  const open = s.conflicts.filter((x) => pick[x.key] !== "here" && !(pick[x.key] === "there" && x.value !== undefined));
  if (open.length) return { ok: false, code: "conflict", reason: `Choose which amount to keep for ${open.map((o) => o.label).join("; ")}.` };
  const incoming = [...s.take, ...s.conflicts.filter((x) => pick[x.key] === "there")];
  // Our own records first, each on condition that it has not moved. Then the sheet gets the result.
  for (const x of incoming) {
    const [id, field] = x.key.split(".") as [string, "planned" | "spent"], line = s.here.find((l) => l.id === id)!, r = await saveBudget(w, actor, { id, field, was: line[field], value: x.value, reason: "Changed in the budget spreadsheet" }, "spreadsheet");
    if (!r.ok) return { ...r, code: "changed" };
    line[field] = x.value;
  }
  let sheet: string = s.data.sheet;
  if (!sheet) { const made = (await must(w, c, "POST", "/drive/v3/files?fields=id,webViewLink", { json: { name: `${await w.brand()}, wedding budget`, mimeType: "application/vnd.google-apps.spreadsheet" } })).body; sheet = made.id; await keepData(w, c, { sheet, link: made.webViewLink }); }
  const keepRows = s.extra.length ? ((await must(w, c, "GET", `/v4/spreadsheets/${sheet}/values/${encodeURIComponent(RANGE)}?valueRenderOption=UNFORMATTED_VALUE`)).body.values as unknown[][]).slice(1).filter((r) => !s.here.some((l) => l.id === String(r[3] ?? "")) && r.some((x) => String(x ?? "").trim())) : [];
  const now = await w.db.all<Line>("SELECT id, label, planned, spent FROM budget_lines WHERE tenant_id = ?1 ORDER BY rowid");
  // RAW keeps every cell plain: nothing we send can run as a formula.
  await must(w, c, "POST", `/v4/spreadsheets/${sheet}/values:batchUpdate`, { json: { valueInputOption: "RAW", data: [{ range: RANGE, majorDimension: "ROWS", values: [HEAD, ...now.map((l) => [l.label, l.planned / 100, l.spent / 100, l.id]), ...keepRows.map((r) => [0, 1, 2, 3].map((i) => r[i] ?? ""))] }] } });
  await keepData(w, c, { base: Object.fromEntries(now.map((l) => [l.id, { planned: l.planned, spent: l.spent }])), syncedAt: iso() });
  await w.db.event("budget_synced", { from_sheet: incoming.length, to_sheet: s.send.length, chosen: s.conflicts.length }).run();
  return { ok: true, from_sheet: incoming.length, to_sheet: s.send.length + s.conflicts.filter((x) => pick[x.key] === "here").length };
}
