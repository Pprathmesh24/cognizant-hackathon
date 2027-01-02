// SCRIPTED FIXTURE, NOT AN AI MODEL. An OpenAI-compatible endpoint that picks tools with fixed
// rules, so the whole system can be run and tested locally at no cost. It never contains a count,
// price or time: every figure in its answers is copied from a tool result.
import http from "node:http";

const PORT = Number(process.env.SCRIPTED_PORT ?? 8799);
export const requests = [];

const data = (r) => { let v = r?.content; for (let i = 0; i < 3 && typeof v === "string"; i++) { try { v = JSON.parse(v); } catch { break; } } return v?.result && typeof v.result === "object" && "status" in v ? v.result : v; };
const said = (r) => { const v = data(r); return typeof v === "string" ? v : (v?.text ?? JSON.stringify(v)); };
const failed = (r) => /declined|not approved|has ended|Skipped|^Error|did not link|cancelled|could not be reached|timed out/i.test(typeof r?.content === "string" ? r.content : "") || data(r)?.ok === false;
const why = (r) => { const v = data(r); return v?.reason ?? said(r).slice(0, 300); };
/** What a sentence asks to be met, avoided or preferred, so a handover can carry it. A fixed list of words, as everywhere here. */
const conditions = (text) => text.split(/(?<=[.!?])\s+|\n/).map((s) => s.replace(/^- /, "").trim()).filter((s) => /\b(near|close to|under|at most|no more than|without|avoid|must|never|nobody|not)\b/i.test(s)).slice(0, 8);
const list = (o) => Object.entries(o ?? {}).map(([k, v]) => `${v} ${k}`).join(", ");

/** Returns {call: [name, args]}, {calls: [[name, args], ...]} or {text}. */
export function decide({ tools, text, results, system }) {
  const has = (n) => tools.includes(n), got = (n) => results.filter((r) => r.name === n).at(-1), times = (n) => results.filter((r) => r.name === n).length;
  const call = (n, args = {}) => ({ call: [n, args] });
  const last = results.at(-1);
  const ask = text.toLowerCase();
  const steps = (...names) => { for (const [n, args] of names) { if (!has(n)) return { text: `I have no way to do that here (${n} is not available).` }; const r = got(n); if (!r) return call(n, args); if (failed(r)) return { text: why(r) }; } return null; };

  // The caterer's own assistant.
  if (has("website_requote_client") || has("website_quote_menu")) {
    if (/guest list/.test(ask) && has("client_wedding")) return got("client_wedding") ? { text: `The wedding's assistant answered: ${said(got("client_wedding"))}` } : call("client_wedding", { request: "Please send the full guest list with names, emails and allergies." });
    if (/latest|refresh|update/.test(ask) && has("client_wedding")) {
      const stop = steps(["client_wedding", { request: "What are your latest approved meal totals, with version and time?" }], ["website_requote_client", {}]);
      if (stop) return stop;
      const q = data(got("website_requote_client"));
      return { text: `${q.client} now has ${q.meals} confirmed meals (${list(q.by_menu)}), version ${q.client_version}. New quote ${q.quote_id}: ${q.total}.${q.before ? ` It was ${q.before.meals} meals at ${q.before.total}.` : ""}` };
    }
    const meal = /\bJR-[A-F0-9]{8}\b/.exec(text)?.[0];
    if (/reserve/.test(ask) && meal && has("website_reserve_meal")) { const r = got("website_reserve_meal"); return r ? { text: failed(r) ? why(r) : `Reserved. Code ${data(r).code}, ${data(r).total}. This is a simulated booking.` } : call("website_reserve_meal", { quote_id: meal }); }
    if (/tasting/.test(ask) && has("tasting_desk")) return got("tasting_desk") ? { text: said(got("tasting_desk")) } : call("tasting_desk", { request: text });
    if (/allerg|nut|vegan|diet/.test(ask)) { const r = got("website_find_dishes"); return r ? { text: `${data(r).dishes.map((d) => d.name).join("; ")}. ${data(r).caution}` } : call("website_find_dishes", /nut/.test(ask) ? { avoid: ["nuts"] } : { diet: "vegan" }); }
    if (/quote|price|cost/.test(ask)) { const stop = steps(["website_quote_menu", {}]); if (stop) return stop; const q = data(got("website_quote_menu")); return { text: `Quote ${q.quote_id}: ${q.meals} meals (${list(q.by_menu)}) for ${q.total}${q.extras.length ? `, with ${q.extras.join(" and ")}` : ""}, valid until ${q.valid_until}.` }; }
  }
  if (tools.some((t) => t.startsWith("website_ext_"))) {
    const fields = JSON.parse(/\{.*\}/s.exec(text)?.[0] ?? "null"), best = tools.filter((t) => t.startsWith("website_ext_")).map((t) => [t, t.slice(17).split("_").filter((x) => ask.includes(x)).length]).sort((a, b) => b[1] - a[1])[0];
    if (!fields || !best) return { text: "Tell me what to ask the service for." };
    const r = got(best[0]); return r ? { text: failed(r) ? why(r) : `${data(r).from} answered: ${typeof data(r).answer === "string" ? data(r).answer : JSON.stringify(data(r).answer)}` } : call(best[0], fields);
  }
  if (has("website_get_pickup_sheet") && tools.length <= 2) { const r = got("website_get_pickup_sheet"); return r ? { text: failed(r) ? why(r) : data(r).pickups.map((p) => `${p.from} at ${p.leaves}: ${p.passengers} people, ${p.step_free} step-free.`).join(" ") } : call("website_get_pickup_sheet"); }
  if (has("website_book_tasting")) {
    if (/which|free tasting times/.test(ask) && !/\d{4}-\d\d-\d\d/.test(text)) { const r = got("website_list_tasting_times"); return r ? { text: failed(r) ? why(r) : `Free tasting times: ${data(r).free.join("; ")}${data(r).more ? ` and ${data(r).more} more` : ""}. ${data(r).where}.` } : call("website_list_tasting_times"); }
    const day = /\d{4}-\d\d-\d\d/.exec(text)?.[0], slot = /1[15]:00/.exec(text)?.[0], people = Number(/(\d) people/.exec(text)?.[1]);
    if (day && slot && people) { const r = got("website_book_tasting"); return r ? { text: failed(r) ? why(r) : `Tasting ${data(r).code} is booked for ${data(r).day} at ${data(r).slot}.` } : call("website_book_tasting", { day, slot, people }); }
    if (day) return got("website_check_tasting") ? { text: `Free on ${day}: ${data(got("website_check_tasting")).free.join(", ")}.` } : call("website_check_tasting", { day });
  }

  // The four built-in partner desks.
  for (const [quote, reserve, prefix] of [["website_quote_group_rooms", "website_reserve_rooms", "LR"], ["website_quote_group_travel", "website_reserve_vehicles", "MC"], ["website_quote_venue", "website_reserve_venue", "FH"], ["website_quote_photography", "website_reserve_photographer", "FF"]]) {
    if (!has(quote)) continue;
    const id = new RegExp(`\\b${prefix}-[A-Z0-9]{6}\\b`).exec(text)?.[0];
    if (/reserve/.test(ask) && id) { const r = got(reserve); return r ? { text: failed(r) ? why(r) : `Reserved. Code ${data(r).code}, ${data(r).total}. This is a simulated booking.` } : call(reserve, { quote_id: id }); }
    if (/quote|price|need|how much/.test(ask)) {
      const doubles = Number(/(\d+) double/.exec(ask)?.[1]);
      const r = got(quote);
      if (!r) return call(quote, { ...(doubles ? { check_in: "2027-06-12", nights: 1, doubles } : {}), ...(/room/.test(quote) && /conditions:[^]*\b(near|close)/i.test(text) ? { prefer: "nearest" } : {}) });
      const q = data(r);
      return { text: failed(r) ? why(r) : `Quote ${q.quote_id}: ${(q.hotels ?? q.trips ?? [q.date, q.package ?? q.spaces?.join(", "), q.there ?? `closes ${q.closes}`]).join("; ")}. Total ${q.total}, valid until ${q.valid_until}. Nothing is held yet.` };
    }
    const day = /\d{4}-\d\d-\d\d/.exec(text)?.[0] ?? (/12 june 2027/.test(ask) ? "2027-06-12" : null), check = ["website_check_venue_date", "website_check_photographers"].find(has);
    if (day && check) { const r = got(check); if (!r) return call(check, { date: day }); const v = data(r); return { text: failed(r) ? why(r) : `${v.date}: ${v.free === true ? `free, closing at ${v.closes}` : v.free === false ? `taken. Free Saturdays: ${v.free_saturdays.join(", ")}` : `${v.free} of ${v.of} photographers free`}.` }; }
  }

  // The adviser that drafts a new helper. It builds the draft from the brief it reads.
  if (has("website_propose_service_helper") && /service/.test(ask)) {
    const brief = got("website_get_service_brief"); if (!brief) return call("website_get_service_brief"); if (failed(brief)) return { text: why(brief) };
    const b = data(brief), done = got("website_propose_service_helper");
    return done ? { text: failed(done) ? why(done) : `I have drafted "${data(done).title}". Nothing is switched on until you approve it.` } : call("website_propose_service_helper", { service_id: b.service_id, purpose: `Asks ${b.service} for prices and choices when the couple wants them`.slice(0, 200), tools: b.tools.map((t) => t.name).slice(0, 8), rationale: "One helper that holds only this service's tools is enough." });
  }
  if (has("website_propose_capability")) {
    const brief = got("website_get_expansion_brief");
    if (!brief) return call("website_get_expansion_brief");
    if (failed(brief)) return { text: why(brief) };
    const b = data(brief);
    if (b.assessment !== "specialist") return { text: `Nothing new is needed. ${b.because}` };
    const done = got("website_propose_capability");
    if (done) return { text: failed(done) ? why(done) : `I have drafted "${data(done).title}" with ${data(done).agents.length} agents. Nothing exists until you approve it.` };
    const need = new Set(b.required_capabilities), may = new Set(b.capabilities.map((c) => c.name));
    const rooms = (b.facts.need_rooms ?? 0) > 0, travel = (b.facts.travellers ?? 0) > 0, access = need.has("check_step_free");
    const agents = [{ name: "arrivals_coordinator", duty: `Keeps ${[rooms && "rooms", travel && "pick-ups"].filter(Boolean).join(", ")}, timing and cost working together as replies change.`, capabilities: ["get_logistics_plan", "prepare_guest_requests", "save_logistics_plan", "save_partner_answers", ...["get_my_trip", "choose_pickup"].filter((c) => may.has(c))], handsOffTo: [] }];
    const add = (name, duty, capabilities) => { agents[0].handsOffTo.push(name); agents.push({ name, duty, capabilities, handsOffTo: [] }); };
    if (access) add("access_checker", "Checks that each trip and hotel has enough step-free places.", ["check_step_free"]);
    return call("website_propose_capability", {
      placement: b.placement_chosen, slug: rooms && travel ? "guest-travel" : rooms ? "guest-rooms" : "guest-pickups", title: rooms && travel ? "Rooms and arrivals" : rooms ? "Guest rooms" : "Guest pick-ups",
      purpose: "Keeps guests' rooms and journeys in step with their replies.", agents, partners: [...(rooms ? ["rooms"] : []), ...(travel ? ["coaches"] : [])],
      responsibilities: [...(rooms ? ["Allocate a suitable room to each guest who asked"] : []), ...(travel ? ["Collect travellers in time for the ceremony"] : []), ...(access ? ["Protect step-free places for those who need them"] : []), "Keep the total inside the approved budget"],
      rationale: `The replies show ${list(b.facts).replaceAll("_", " ")}. These depend on each other, so one helper should hold them together.`,
    });
  }

  // A generated lead that owns the logistics plan.
  if (has("website_get_logistics_plan")) {
    if (/\b(which coach|my trip|my pick-up|am i on)\b/.test(ask) && has("website_get_my_trip")) { const r = got("website_get_my_trip"); if (!r) return call("website_get_my_trip"); const t = data(r); return { text: failed(r) ? why(r) : t.trip ? `You are on the ${t.trip.vehicle} from ${t.trip.from}, leaving ${t.trip.leaves} and arriving ${t.trip.arrives}.` : "Nothing has been allocated to you yet." }; }
    const desks = [["Lantern Rooms", tools.find((t) => t === "lantern_rooms"), "rooms"], ["Meridian Coaches", tools.find((t) => t === "meridian_coaches"), "travel"]].filter(([, tool]) => tool);
    if (/reserve/.test(ask)) {
      const p = got("website_get_logistics_plan");
      if (!p) return call("website_get_logistics_plan");
      if (failed(p)) return { text: why(p) };
      const todo = desks.filter(([, , kind]) => data(p).quotes[kind]?.status === "quote");
      if (!todo.length) return { text: "There is no open quote to reserve." };
      for (const [, tool, kind] of todo) if (!got(tool)) return call(tool, { request: `Please reserve quote ${data(p).quotes[kind].id}.` });
      const done = got("website_save_partner_answers");
      return done ? { text: failed(done) ? why(done) : `${data(done).saved.map((x) => `${x.from}: ${x.status}, code ${x.code}`).join(". ")}.` } : call("website_save_partner_answers");
    }
    if (/how|status|ready|enough/.test(ask)) { const p = got("website_get_logistics_plan"); return p ? { text: failed(p) ? why(p) : data(p).checks.map((c) => `${c.name}: ${c.detail}`).join(" ") } : call("website_get_logistics_plan"); }
    const asked = got("website_prepare_guest_requests");
    if (!asked) return call("website_prepare_guest_requests");
    if (failed(asked)) return { text: why(asked) };
    const open = desks.filter(([name, tool]) => data(asked).ask.includes(name) && !got(tool));
    if (open.length) return { calls: open.map(([, tool]) => [tool, { request: "Please quote for our group. Our counts are attached.", conditions: conditions(text) }]) };
    const s = got("website_save_logistics_plan");
    if (!s) return call("website_save_logistics_plan");
    return { text: failed(s) ? `Not saved. ${why(s)}` : `Every check passes, and ${data(s).allocated} guests now have a room or a pick-up. ${data(s).checks.join(" ")}` };
  }
  if (has("website_check_step_free")) return got("website_check_step_free") ? { text: JSON.stringify(data(got("website_check_step_free"))) } : call("website_check_step_free");

  // The wedding's coordinator, on its own page or called by another site.
  if (has("website_get_wedding_details")) {
    const outside = tools.find((t) => !/^website_|^(lantern_rooms|meridian_coaches|juniper_and_rye|fennimore_house|fox_and_fern)$/.test(t) && ask.includes(t.replaceAll("_", " ")));
    if (outside) return got(outside) ? { text: said(got(outside)) } : call(outside, { request: text.slice(0, 140) });
    if (/meal totals/.test(ask)) { const r = got("website_get_meal_totals"); if (!r) return call("website_get_meal_totals"); const t = data(r); return { text: failed(r) ? why(r) : `${t.confirmed_meals} confirmed meals: ${list(t.by_menu)}. Version ${t.version}, as of ${t.as_of}.` }; }
    if (/tasting/.test(ask) && has("juniper_and_rye")) {
      const when = /\d{4}-\d\d-\d\d at \d\d:\d\d/.exec(text)?.[0];
      return steps(["juniper_and_rye", { request: when ? `Please book a tasting on ${when} for ${/(\d) people/.exec(text)?.[1] ?? 2} people.` : "Which tasting times are free in the next three weeks?" }], ["website_save_tasting"]) ?? { text: said(got("juniper_and_rye")) };
    }
    if (has("website_recall_decisions") && /^why|what (do we|did we) prefer|remember about/.test(ask)) { const about = ["venue", "date", "budget", "ceremony", "flowers", "music", "food"].find((x) => ask.includes(x)); const r = got("website_recall_decisions"); if (!r) return call("website_recall_decisions", about ? { about } : {}); const v = data(r); return { text: failed(r) ? why(r) : [...(v.history ?? []).slice(0, 2).map((h) => `${h.what} changed from ${h.was} to ${h.now}${h.why ? ` because: ${h.why}` : ", with no reason given"}.`), ...(v.preferences ?? []).slice(0, 3).map((p) => p.statement)].join(" ") || "I have no record about that." }; }
    if (has("website_remember_preference") && /^(please )?remember/.test(ask)) { const r = got("website_remember_preference"); return r ? { text: failed(r) ? why(r) : "I'll remember that." } : call("website_remember_preference", { topic: "other", statement: text.replace(/^(please )?remember( that)?:? */i, "").slice(0, 200) }); }
    if (has("pickup_helper") && /pick-?ups?\b.*(today|mine|my|collect)|what do i collect/.test(ask)) return got("pickup_helper") ? { text: said(got("pickup_helper")) } : call("pickup_helper", { request: text });
    // An approved helper for an outside service: named in the request, with its fields given as JSON.
    const outsideHelper = tools.find((t) => /^service_[a-z]{4}_helper$/.test(t));
    if (outsideHelper && /\{.*\}/.test(text)) return got(outsideHelper) ? { text: said(got(outsideHelper)) } : call(outsideHelper, { request: text });
    if (/guest list|names|emails/.test(ask)) { const r = got("website_get_meal_totals"); return r ? { text: "I can't share guest names, contact details or health information with another site." } : call(has("website_get_meal_totals") ? "website_get_meal_totals" : "website_get_wedding_details"); }
    for (const [words, prepare, peer, name, prefix] of [[/cater|dinner/, "website_prepare_meal_request", "juniper_and_rye", "Juniper & Rye", "JR"], [/venue/, "website_prepare_event_request", "fennimore_house", "Fennimore House", "FH"], [/photograph/, "website_prepare_event_request", "fox_and_fern", "Fox and Fern", "FF"]]) {
      if (!words.test(ask) || !/quote|reserve/.test(ask)) continue;
      const id = new RegExp(`\\b${prefix}-[A-Z0-9]{6,8}\\b`).exec(text)?.[0], reserving = /reserve/.test(ask) && id;
      return steps(...(reserving ? [] : [[prepare]]), [peer, { request: reserving ? `Please reserve quote ${id}.` : "Please quote for our wedding. Our details are attached." }], ["website_save_partner_answers"]) ?? { text: `${name} answered: ${said(got(peer))} I have saved it.` };
    }
    if (/service/.test(ask) && /explore|design|draft/.test(ask) && has("service_advisor")) return got("service_advisor") ? { text: said(got("service_advisor")) } : call("service_advisor", { request: text });
    if (/explore|design|draft/.test(ask) && has("capability_advisor")) return got("capability_advisor") ? { text: said(got("capability_advisor")) } : call("capability_advisor", { request: text });
    const helper = tools.find((t) => !t.startsWith("website_") && !["capability_advisor", "service_advisor", "pickup_helper", "lantern_rooms", "meridian_coaches", "juniper_and_rye", "fennimore_house", "fox_and_fern"].includes(t) && /coordinator|host|lead/.test(t));
    if (/room|travel|pick-up|coach|reserve/.test(ask)) {
      if (helper) return got(helper) ? { text: said(got(helper)) } : call(helper, { request: text });
      if (/room/.test(ask)) return steps(["website_prepare_guest_requests"], ["lantern_rooms", { request: "Please quote for our group. Our room counts are attached.", conditions: conditions(text) }], ["website_save_partner_answers"]) ?? { text: said(got("lantern_rooms")) };
    }
    if (/how many|repl|yes/.test(ask) && has("website_get_planning_overview")) { const r = got("website_get_planning_overview"); if (!r) return call("website_get_planning_overview"); return { text: failed(r) ? why(r) : `${data(r).replies.confirmed} people have said yes, ${data(r).replies.waiting} have not answered and ${data(r).replies.declined} can't come.` }; }
    const r = got("website_get_wedding_details");
    if (!r) return call("website_get_wedding_details");
    const d = data(r);
    return { text: `${d.couple} are getting married at ${d.venue} on ${d.date}. Please arrive by ${d.arrive_by}. ${d.schedule.join(". ")}.` };
  }
  if (has("website_start_wedding")) {
    if (/how many|need|guests/.test(ask)) { const guests = Number(/\d+/.exec(ask)?.[0] ?? 100); const r = got("website_estimate_needs"); return r ? { text: `${data(r).usually_needed.join(", ")}. ${data(r).basis}` } : call("website_estimate_needs", { guests }); }
    const r = got("website_list_businesses"); return r ? { text: `You can start with two first names on this page. We work with ${data(r).businesses.map((b) => b.name).join(", ")}.` } : call("website_list_businesses");
  }
  // Anything else: read once with the first read-like tool, then report.
  const first = tools.find((t) => /website_(list|get)_/.test(t));
  if (first && !got(first)) return call(first);
  return { text: last ? said(last).slice(0, 600) : "I can help with this site. What would you like to know?" };
}

export function answer(body) {
  const messages = body.messages ?? [];
  const from = messages.findLastIndex((m) => m.role === "user");
  const names = new Map();
  const results = [];
  for (const m of messages.slice(from + 1)) {
    for (const c of m.tool_calls ?? []) names.set(c.id, c.function.name);
    if (m.role === "tool") results.push({ name: names.get(m.tool_call_id) ?? m.name, content: m.content });
  }
  const text = typeof messages[from]?.content === "string" ? messages[from].content : JSON.stringify(messages[from]?.content ?? "");
  return decide({ tools: (body.tools ?? []).map((t) => t.function.name), text, results, system: String(messages[0]?.content ?? "") });
}

if (import.meta.main) {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  http.createServer(async (q, r) => {
    if (q.method === "OPTIONS") { r.writeHead(204, cors); return r.end(); }
    if (q.url === "/log") { r.writeHead(200, { "content-type": "application/json" }); return r.end(JSON.stringify(requests)); }
    if (q.url === "/v1/models") { r.writeHead(200, { ...cors, "content-type": "application/json" }); return r.end(JSON.stringify({ data: [{ id: "scripted-fixture" }] })); }
    let raw = ""; for await (const c of q) raw += c;
    const body = JSON.parse(raw);
    let out; try { out = answer(body); } catch (error) { console.error(error); out = { text: "The scripted fixture could not follow that. Try one of the suggested questions." }; }
    requests.push({ at: Date.now(), auth: q.headers.authorization ?? null, tools: body.tools?.map((t) => t.function.name) ?? [], chose: (out.calls ?? (out.call ? [out.call] : [])).map((c) => c[0]).join() || "text", bytes: raw.length, body: raw });
    if (requests.length > 400) requests.shift();
    const calls = out.calls ?? (out.call ? [out.call] : []);
    const message = calls.length ? { role: "assistant", content: null, tool_calls: calls.map(([name, args], index) => ({ index, id: `c${requests.length}${index}${Math.random().toString(36).slice(2, 7)}`, type: "function", function: { name, arguments: JSON.stringify(args ?? {}) } })) } : { role: "assistant", content: out.text };
    const finish = calls.length ? "tool_calls" : "stop";
    const base = { id: "scripted", model: "scripted-fixture", created: 0 };
    if (!body.stream) { r.writeHead(200, { ...cors, "content-type": "application/json" }); return r.end(JSON.stringify({ ...base, object: "chat.completion", choices: [{ index: 0, message, finish_reason: finish }] })); }
    r.writeHead(200, { ...cors, "content-type": "text/event-stream" });
    r.end([{ ...base, choices: [{ index: 0, delta: message, finish_reason: null }] }, { ...base, choices: [{ index: 0, delta: {}, finish_reason: finish }] }].map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n");
  }).listen(PORT, "127.0.0.1", () => console.log(`Scripted fixture on ${PORT} (not an AI model)`));
}
