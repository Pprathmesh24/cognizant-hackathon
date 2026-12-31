import { describe, expect, it } from "vitest";
import { Client, connectCaterer, COACHES, JUNIPER, newWedding, open, ROOMS } from "./helpers.ts";

const ref = () => ({ event_ref: `http://t${Math.random().toString(36).slice(2, 10)}.localhost:8787` });
const rooms = new Client(ROOMS), coaches = new Client(COACHES);

describe("reservations", () => {
  it("cannot oversell with 40 parallel attempts", async () => {
    const sly = ref();
    const quotes = await Promise.all(Array.from({ length: 40 }, () => rooms.act("quote_group_rooms", { check_in: "2027-06-12", nights: 1, step_free: 2 }, sly)));
    const booked = await Promise.all(quotes.map((q) => rooms.act("reserve_rooms", { quote_id: q.quote_id }, sly)));
    // Every quote asks for the two cheapest step-free rooms, and that hotel has six.
    expect(booked.filter((b) => b.ok)).toHaveLength(3);
    expect(new Set(booked.filter((b) => !b.ok).map((b) => b.reason))).toEqual(new Set(["Something in this quote has been taken since. Ask for a new quote."]));
    const free = await rooms.act("check_rooms", { check_in: "2027-06-12" }, sly);
    expect(free.free.find((h: any) => h.hotel === "Signal Lodge").step_free).toBe(0);
    expect((await rooms.act("check_rooms", { check_in: "2027-06-12" }, ref())).free.find((h: any) => h.hotel === "Signal Lodge").step_free).toBe(6); // another visitor's demo is untouched
  });
  it("repeats safely, cancels and releases", async () => {
    const sly = ref();
    const q = await coaches.act("quote_group_travel", { date: "2027-06-12", arrive_by: "13:30", pickups: [{ place: "airport", ready_at: "10:05", passengers: 40, step_free: 1 }] }, sly);
    expect(q.ok).toBe(true);
    const id = crypto.randomUUID();
    const same = await Promise.all(Array.from({ length: 6 }, () => coaches.act("reserve_vehicles", { quote_id: q.quote_id }, sly, id)));
    expect(new Set(same.map((r) => r.code)).size).toBe(1);
    expect(same.every((r) => r.ok)).toBe(true);
    expect((await coaches.act("reserve_vehicles", { quote_id: q.quote_id }, sly)).code).toBe(same[0].code); // new request, same quote
    expect((await coaches.act("reserve_vehicles", { quote_id: q.quote_id }, ref())).ok).toBe(false); // someone else's quote
    const left = async () => (await coaches.act("check_vehicles", { date: "2027-06-12" }, sly)).free.map((v: any) => v.free).join();
    const during = await left();
    expect(await coaches.act("cancel_travel_booking", { code: same[0].code }, sly)).toMatchObject({ ok: true, status: "cancelled" });
    expect(await left()).not.toBe(during);
  });
  it("answers in words when the request is wrong", async () => {
    expect(await rooms.act("quote_group_rooms", { check_in: "2020-01-01", doubles: 2 })).toMatchObject({ ok: false, reason: "That date has passed." });
    expect(await rooms.act("quote_group_rooms", { check_in: "2027-06-12", doubles: 60 })).toMatchObject({ ok: false });
    expect(await coaches.act("quote_group_travel", { date: "2027-06-12", arrive_by: "13:30", pickups: [{ place: "moon", ready_at: "10:00", passengers: 4 }] })).toMatchObject({ ok: false });
  });
});

describe("the whole plan, without any model", () => {
  it("gets signed quotes, checks them and allocates 75 rooms and 65 seats", async () => {
    const { couple } = await newWedding();
    await couple.post("/api/demo/replies", { wave: 3 });
    expect((await couple.act("save_logistics_plan")).reason).toBe("This site has no such action."); // arrives only with an approved helper
    await couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "explore", placement: "internal" });
    await couple.post("/api/draft");
    const { proposal } = await couple.state();
    expect(await couple.post("/api/proposal/approve", { id: proposal.id, hash: proposal.hash })).toMatchObject({ ok: true, placement: "internal" });
    const asked = await couple.act("prepare_guest_requests");
    const [rq, tq] = await Promise.all([rooms.shared("quote_group_rooms", {}, asked.sly_data), coaches.shared("quote_group_travel", {}, asked.sly_data)]);
    expect(await couple.act("save_logistics_plan")).toMatchObject({ ok: false });
    const forged = rq.sly_data.room_receipt.split("."); forged[1] = btoa(JSON.stringify({ ...JSON.parse(atob(forged[1].replace(/-/g, "+").replace(/_/g, "/"))), total: 1 })).replace(/=+$/, "");
    expect(await couple.act("save_partner_answers", {}, { room_receipt: forged.join(".") })).toMatchObject({ ok: false });
    expect(await couple.act("save_partner_answers", {}, { travel_receipt: rq.sly_data.room_receipt })).toMatchObject({ ok: false }); // wrong kind
    const other = await newWedding("Noor", "Eli");
    expect(await other.couple.act("save_partner_answers", {}, rq.sly_data)).toMatchObject({ ok: false }); // another wedding's quote
    expect(await couple.act("save_partner_answers", {}, rq.sly_data)).toMatchObject({ ok: true, verified: "signatures checked" });
    expect(await couple.act("save_partner_answers", {}, tq.sly_data)).toMatchObject({ ok: true });
    expect(await couple.act("save_logistics_plan")).toMatchObject({ ok: true });
    const s = await couple.state();
    expect(s.guests.filter((g: any) => g.room)).toHaveLength(75);
    expect(s.guests.filter((g: any) => g.trip)).toHaveLength(65);
    const g = s.guests.find((x: any) => x.trip?.startsWith("station"));
    const { client: guest } = await open((await couple.post("/api/invite", { guest: g.id })).link);
    expect((await guest.state()).me.trip.from).toBe("Kingham station");
  });
  it("quotes 80 meals by the caterer's own rules and saves the signed answer", async () => {
    const { couple } = await newWedding();
    await connectCaterer(couple);
    const ask = await couple.act("prepare_meal_request");
    const q = await new Client(JUNIPER).shared("quote_menu", {}, ask.sly_data);
    expect(q).toMatchObject({ ok: true, meals: 80 });
    expect(await couple.act("save_partner_answers", {}, q.sly_data)).toMatchObject({ ok: true });
    expect((await couple.state()).mealQuote).toMatchObject({ meals: 80, total: q.total });
  });
});
