import { describe, expect, it } from "vitest";
import { asked, carries, claimsMore, doing, explainReceipt, Handover, handoverForm, Ledger, type Part, points, Progress, standing, withBudget, Workflow } from "../../packages/genesis/src/index.ts";

// None of these sentences comes from an evaluation case. Most are not about weddings, because this part of the engine knows nothing of them.
const inside = (name: string) => ({ type: "function", function: { name, description: name, parameters: handoverForm() } });
const outside = (name: string) => ({ type: "function", function: { name, description: name, parameters: { type: "object", properties: { request: { type: "string" } }, required: ["request"] } } });
const reply = (name: string, args: object, id = "c1") => ({ content: "", toolCalls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const sent = (r: any) => JSON.parse(r.toolCalls[0].function.arguments).request as string;
const person = (content: string) => [{ role: "system", content: "You help." }, { role: "user", content }];

describe("what a message asks for", () => {
  it.each([
    ["Book a hall. It must have a lift, and we cannot pay more than £900.", ["must have a lift", "£900"]],
    ["Ship the crates on Monday. Nothing may be stacked. Keep them under 5 degrees, no more than 3 per pallet.", ["Nothing may be stacked", "no more than 3"]],
    ["Get three desks. Keep the two tall ones side by side. I would rather wait a month than take grey.", ["side by side", "rather wait"]],
    ["Find a tutor for my son. He is deaf. He would like someone patient.", ["deaf", "patient"]],
  ])("%s", (text, parts) => { const all = points(text).join(" "); for (const p of parts) expect(all).toContain(p); });
  it("leaves out what asks for nothing", () => expect(points("Hello there. It was sunny today. Book a hall.")).toEqual([]));
  it("keeps the sentence that a short one leans on", () => expect(points("My aunt is coming by bus. She cannot climb.")[0]).toBe("My aunt is coming by bus. She cannot climb."));
  it("keeps another language as it is", () => expect(points("Nous voulons une salle avec un ascenseur et surtout pas de musique après vingt-trois heures.")).toHaveLength(1));
});

describe("whether a text still says it", () => {
  it("wants every number and every no", () => {
    expect(carries("A hall for at most 900 pounds with a lift", "No more than £900 for a hall with a lift")).toBe(false);
    expect(carries("A hall, no more than £900, with a lift", "We want no more than £900 for a hall with a lift")).toBe(true);
    expect(carries("A hall with a lift, no more than £90", "A hall with a lift, no more than £900")).toBe(false);
    expect(carries("Stack the crates", "Never stack the crates")).toBe(false);
    expect(carries("The limit is 1200", "The limit is 1,200")).toBe(true);
  });
});

describe("handing over on the same site", () => {
  const ask = "Move our office on 3 May. Nobody may work that weekend. The server must stay cold, and we can spend at most £4,000.";
  it("adds what the form left out, word for word", () => {
    const h = new Handover(), text = sent(h.send(reply("mover", { request: "Plan an office move on 3 May.", conditions: ["spend at most £4,000"] }), person(ask), [inside("mover")]));
    expect(text).toContain("Conditions:\n- spend at most £4,000"); expect(text).toContain("Nobody may work that weekend."); expect(text).toContain("The server must stay cold"); expect(h.log[0]!.added.length).toBeGreaterThan(0);
  });
  it("adds nothing when the request already says it", () => expect(sent(new Handover().send(reply("mover", { request: ask }), person(ask), [inside("mover")]))).toBe(ask));
  it("survives a second handover", () => {
    const first = sent(new Handover().send(reply("mover", { request: "Plan an office move on 3 May.", conditions: ["near the station"], unsettled: ["who keeps the keys"], done_when: "every desk has a place" }), person(ask), [inside("mover")]));
    const second = sent(new Handover().send(reply("packer", { request: "Pack the desks." }), person(first), [inside("packer")]));
    for (const p of ["near the station", "Nobody may work", "must stay cold", "£4,000"]) expect(second).toContain(p);
    expect(first).toContain("Not settled, so do not decide it: who keeps the keys"); expect(asked(first)).toContain("near the station");
  });
  it("copes with a form that is not one", () => { for (const a of [{ request: "x", conditions: "one" }, { request: "x", conditions: [1, null, {}] }, { request: "x", conditions: null }]) expect(sent(new Handover().send(reply("mover", a), person("Hi."), [inside("mover")]))).toMatch(/^x/); });
});

describe("handing over to another site", () => {
  const ask = "Rent us six tents for 4 July. They must be fireproof. My number is +44 7700 900123. Please do not tell them that my sister is ill.";
  it("sends only the form, and tells our own assistant what was not sent", () => {
    const h = new Handover(), r = h.send(reply("tents", { request: "Six tents for 4 July.", conditions: ["fireproof"] }), person(ask), [outside("tents")]), text = sent(r);
    expect(text).toBe("Six tents for 4 July.\nConditions:\n- fireproof"); expect(text).not.toMatch(/ill|7700/);
    const seen = h.view([...person(ask), { role: "assistant", tool_calls: r.toolCalls }, { role: "tool", name: "tents", tool_call_id: "c1", content: "Yes." }], [outside("tents")]).messages;
    expect(seen.at(-1).content).toMatch(/^Yes\.\n\n\(The person also said: .*not passed on to tents\. Do not say/s); expect(h.log[0]!.untold.join()).toMatch(/ill/);
  });
  it("takes out an address or a telephone number that a model wrote", () => { const t = sent(new Handover().send(reply("tents", { request: "Call +44 7700 900123 or a.b@example.com about 2027-07-04, order TN-123456.", conditions: ["ring 07700 900 123"] }), person("Tents."), [outside("tents")])); expect(t).not.toMatch(/7700|example\.com/); expect(t).toContain("2027-07-04"); expect(t).toContain("TN-123456"); });
  it("asks the model for the conditions in the same call, and the runtime still gets one text", () => {
    const shown = new Handover().view(person("x"), [outside("tents")]).tools![0].function.parameters; expect(shown.required).toEqual(["request", "conditions"]); expect(Object.keys(shown.properties)).toEqual(["request", "conditions"]);
    const r = new Handover().send(reply("tents", { request: "Six tents.", conditions: ["fireproof"], secret: "no" }), person("x"), [outside("tents")]); expect(Object.keys(JSON.parse(r.toolCalls[0]!.function.arguments))).toEqual(["request"]);
  });
  it("shows the model its own words again, because its notes are tied to them", () => {
    const h = new Handover(), args = { request: "Six tents.", conditions: ["fireproof"] }, r = h.send(reply("tents", args), person(ask), [outside("tents")]);
    expect(JSON.parse(h.view([...person(ask), { role: "assistant", tool_calls: r.toolCalls }], [outside("tents")]).messages.at(-1).tool_calls[0].function.arguments)).toEqual(args);
  });
  it("leaves every other tool alone", () => { const t = { type: "function", function: { name: "website_find", description: "", parameters: { type: "object", properties: { request: { type: "string" }, limit: { type: "integer" } } } } }, r = reply("website_find", { request: "a", limit: 2 }); expect(new Handover().send(r, person("x"), [t])).toBe(r); expect(new Handover().view(person("x"), [t]).tools![0]).toBe(t); });
  it("works through the budgeted client", async () => {
    const asks: any[] = [], h = new Handover(), client = withBudget({ chat: async (r: any) => { asks.push(r); return { ...reply("tents", { request: "Six tents.", conditions: ["fireproof"] }), finishReason: "tool_calls" }; } }, new Workflow(), () => "chat", undefined, {}, h);
    expect(sent(await client.chat({ messages: person(ask), tools: [outside("tents")] }))).toContain("- fireproof"); expect(asks[0].tools[0].function.parameters.required).toContain("conditions");
  });
});

describe("what an action's receipt really says", () => {
  const r = (error: string) => JSON.stringify({ action: "a", requestId: "1", status: "unknown", error });
  it("a closed window is not a booking", () => { const v = JSON.parse(explainReceipt(r("Action window cancelled; action not started."), "irreversible")); expect(v.status).toBe("not_started"); expect(v.message).toMatch(/Nothing was booked/); expect(v.error).toBeUndefined(); });
  it.each(["Action response timed out; outcome unknown. Check the site before retrying.", "Action bridge closed; outcome unknown.", "fetch failed", "The booking was not started."])("stays unknown: %s", (e) => expect(explainReceipt(r(e), "irreversible")).toBe(r(e)));
  it("a look-up that failed may be tried again", () => expect(JSON.parse(explainReceipt(r("fetch failed"), "read")).status).toBe("failed"));
  it("does not touch anything else", () => { for (const t of ["plain", '{"status":"succeeded"}', '{"note":"\\"status\\":\\"unknown\\""}']) expect(explainReceipt(t, "write")).toBe(t); });
});

describe("how things stand", () => {
  const p = (x: Partial<Part>): Part => ({ what: "beds", wanted: 10, done: 0, ...x });
  it.each<[string, Part[]]>([
    ["complete", [p({ done: 10 }), p({ what: "meals", done: 10 })]], ["partial", [p({ done: 10 }), p({ what: "meals", done: 4 })]], ["awaiting_approval", [p({ done: 10 }), p({ what: "meals", done: 2, ready: 8 })]],
    ["awaiting_information", [p({ done: 9, unclear: 1 })]], ["failed", [p({ failed: 10 })]], ["unknown", [p({ done: 10 }), p({ unknown: 3 })]], ["partial", [p({ ready: 4 })]],
  ])("%s", (outcome, parts) => expect(standing(parts).outcome).toBe(outcome));
  it("lists what is open, with the reason", () => expect(standing([p({ done: 10 }), p({ what: "meals", done: 4, why: "no answer yet" })])).toMatchObject({ finished: ["beds"], open: [{ what: "meals", left: 6, of: 10, because: "no answer yet" }] }));
});

describe("what one message did", () => {
  const ok = (v: object) => JSON.stringify({ status: "succeeded", result: v });
  const book = (...e: Array<[string, string, string?, { outside: boolean }?]>) => { const l = new Ledger(); e.forEach(([tool, content, effect, h], i) => l.see(`${i}`, tool, content, effect, h)); return l; };
  it("takes it from receipts", () => {
    expect(book(["save_x", ok({ ok: true }), "write"]).outcome()).toBe("complete"); expect(book(["save_x", ok({ ok: false, reason: "Too late." }), "write"]).entries()[0]).toMatchObject({ state: "refused", why: "Too late." });
    expect(book(["draft_x", ok({ ok: true, status: "Waiting for the owner." }), "write"]).outcome()).toBe("awaiting_approval"); expect(book(["pay", '{"status":"unknown","error":"x"}', "irreversible"]).outcome()).toBe("unknown");
    expect(book(["save_x", ok({ ok: true }), "write"], ["shop", "The user declined to contact shop.example. Proceed without it", undefined, { outside: true }]).outcome()).toBe("partial"); expect(book(["get_x", ok({ ok: true }), "read"]).outcome()).toBeNull();
  });
  it("forgets a refusal that was put right", () => expect(book(["save_x", ok({ ok: false }), "write"], ["save_x", ok({ ok: true }), "write"]).outcome()).toBe("complete"));
  it("notices an answer that claims more than happened", () => {
    expect(claimsMore("I've booked the hall for you.", book())).toBe(true); expect(claimsMore("I have saved it.", book(["save_x", ok({ ok: true }), "write"]))).toBe(false); expect(claimsMore("Nothing is booked. Shall I reserve it?", book())).toBe(false);
    expect(claimsMore("We have reserved the hall.", book(["reserve", '{"status":"not_started"}', "irreversible"]))).toBe(true); expect(claimsMore('They wrote: "we have booked you in".', book())).toBe(false);
  });
});

describe("what is being done now", () => {
  it.each([["website_check_venue_date", "Checking venue date"], ["website_quote_group_rooms", "Pricing group rooms"], ["website_ext_ab12_listGlazes", "Looking up glazes"], ["website_frobnicateKiln", "Using frobnicate kiln"]])("%s", (t, w) => expect(doing(t)).toBe(w));
  it("shows a step only while it is going on, and names a partner", () => {
    const p = new Progress("home.test"), e = (phase: string, x: object) => p.take({ phase, kind: "tool", ...x } as any);
    expect(e("start", { id: "1", tool: "website_get_plan", toolKind: "website", origin: "home.test" })).toBe("Looking up plan"); expect(e("end", { id: "1" })).toBe("");
    expect(p.take({ phase: "start", kind: "remote_call", id: "2", brand: "Hill Tents", peerOrigin: "tents.test", origin: "home.test" })).toBe("Asking Hill Tents"); expect(p.take({ phase: "start", kind: "remote_call", id: "3", brand: "Sky Floors", peerOrigin: "floors.test" })).toBe("Asking Hill Tents and Sky Floors");
    expect(e("start", { id: "4", tool: "website_price_tents", toolKind: "website", origin: "tents.test" })).toBe("Hill Tents: pricing tents"); expect(p.take({ phase: "update", kind: "tool", id: "4" })).toBeNull(); expect(p.take({ phase: "start", kind: "model_call", id: "5" })).toBeNull();
  });
});
