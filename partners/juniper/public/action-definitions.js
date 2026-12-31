const obj = (properties = {}, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const n = (description) => ({ type: "integer", minimum: 0, maximum: 600, description });
const day = { type: "string", format: "date", description: "Day, YYYY-MM-DD." };
export const DEFINITIONS = [
  { name: "get_menus", effect: "read", description: "Read the main courses with prices per head, what is included, extras and pricing rules.", inputSchema: obj() },
  { name: "find_dishes", effect: "read", description: "Find dishes that avoid declared allergens or suit a diet.", inputSchema: obj({
    avoid: { type: "array", maxItems: 8, description: "Allergens to avoid.", items: { type: "string", enum: ["milk", "celery", "mustard", "sulphites", "fish", "crustaceans", "nuts", "soya", "gluten", "egg", "oats"] } },
    diet: { type: "string", enum: ["vegan", "vegetarian", "gluten-free", "dairy-free"], description: "A diet the dish must suit." } }) },
  { name: "check_date", effect: "read", description: "Say whether our kitchen is free to cook on a date.", inputSchema: obj({ day }, ["day"]) },
  { name: "quote_menu", effect: "read", keepsRecord: true, slyData: { reads: ["meal_request"], writes: ["meal_receipt"] }, description: "Price a wedding meal by our own rules and keep the quote for 21 days. Books nothing. Uses the counts, dietary needs and extras a calling site attached, if any; otherwise give them here.", inputSchema: obj({
    day: { ...day, description: "Wedding date, YYYY-MM-DD." },
    beef: n("Beef mains."), trout: n("Trout mains."), garden: n("Vegan garden mains."), children: n("Children's meals."),
    vegetarian: n("How many eat vegetarian."), vegan: n("How many eat vegan."), gluten_free: n("How many need gluten-free."), dairy_free: n("How many need dairy-free."), nut_free: n("How many need nut-free."),
    extras: { type: "array", maxItems: 3, description: "Extras for everyone.", items: { type: "string", enum: ["late_supper", "welcome_canapes", "cheese_course"] } } }) },
  { name: "reserve_meal", effect: "irreversible", slyData: { reads: ["event_ref", "meal_request"], writes: ["meal_receipt"] }, description: "Reserve dinner for a saved quote. A simulated booking. It takes the place of this event's earlier one.", inputSchema: obj({ quote_id: { type: "string", description: "The quote's id, such as JR-4F2K9Q10." } }, ["quote_id"]) },
  { name: "cancel_meal", effect: "irreversible", slyData: { reads: ["event_ref"], writes: [] }, description: "Cancel a simulated dinner booking.", inputSchema: obj({ code: { type: "string", description: "The booking code." } }, ["code"]) },
  { name: "check_tasting", effect: "read", slyData: { reads: ["event_ref"], writes: [] }, description: "See which tasting times are free on a day.", inputSchema: obj({ day }, ["day"]) },
  { name: "list_tasting_times", effect: "read", slyData: { reads: ["event_ref"], writes: ["tasting_offer"] }, description: "List our free tasting times over the coming weeks. Holds nothing.", inputSchema: obj({ from: { ...day, description: "First day to look at. Tomorrow if left out." }, days: { type: "integer", minimum: 1, maximum: 28, description: "How many days to look ahead." } }) },
  { name: "book_tasting", effect: "irreversible", slyData: { reads: ["event_ref"], writes: ["tasting_receipt"] }, description: "Book a simulated tasting. For a client's wedding it takes the place of their earlier tasting.", inputSchema: obj({ day, slot: { type: "string", enum: ["11:00", "15:00"], description: "Start time." }, people: { type: "integer", minimum: 1, maximum: 6, description: "How many people." } }, ["day", "slot", "people"]) },
  { name: "requote_client", effect: "write", pageOnly: true, slyData: { reads: ["meal_totals"], writes: [] }, description: "Staff only: make a new quote from the totals a client's site just returned. The totals are passed privately, so there is nothing to type.", inputSchema: obj() },
];
const pack = (v) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(v ?? {})))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
export const read = async (door, name, args, sly, more = {}) => (await fetch(`/api/${door}/${name}`, { ...more, headers: { "x-kitchen": "1", "x-args": pack(args), "x-private": pack(sly) } })).json();
const send = async (door, name, body, more = {}) => (await fetch(`/api/${door}/${name}`, { ...more, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();

/** Shows a person what our own records say would happen. */
export function ask(shown, from) {
  return new Promise((done) => {
    const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
    const box = el("dialog", ""), list = el("ul", ""), end = (yes) => { box.close(); box.remove(); done(yes); };
    box.className = "review"; box.style.cssText = "max-width:540px;padding:24px;font:17px/1.5 system-ui";
    const title = el("h2", shown.ok ? shown.title : "This can't go ahead"); title.tabIndex = -1; title.autofocus = true;
    list.append(...(shown.ok ? shown.lines : [shown.reason]).map((l) => el("li", l)));
    box.append(title, ...(from ? [el("p", `Asked for by ${from}.`)] : []), list);
    if (shown.ok) { const yes = el("button", "Confirm"); yes.onclick = () => end(true); yes.style.marginRight = "12px"; box.append(yes); }
    const no = el("button", shown.ok ? "Don't do this" : "Close"); no.onclick = () => end(false); box.append(no);
    box.oncancel = (e) => { e.preventDefault(); end(false); };
    document.body.append(box); box.showModal();
  });
}

/** `pause` stops the runtime's clock while a person reads. The staff desk provides it. */
export function register(actions, { shared, pause = (f) => f() }) {
  const door = shared ? "shared" : "page", more = { credentials: shared ? "omit" : "same-origin" };
  for (const { pageOnly, keepsRecord, ...definition } of DEFINITIONS) {
    if (shared && pageOnly) continue;
    const { name, effect } = definition;
    actions.register({
      ...definition, ...(shared ? { availability: "bridge", callerOrigins: ["*"], confirmsInWindow: effect !== "read" } : {}),
      execute: async (args, { requestId, slyData, callerOrigin } = {}) => {
        if (effect === "read") return keepsRecord ? send(door, name, { args, sly_data: slyData, request_id: requestId }, more) : read(door, name, args, slyData, more);
        const shown = await read(`${door}-review`, name, args, slyData, more);
        // Nobody on our own page is asked about something that would be refused.
        if (!shown.ok && !shared) return { ok: false, reason: shown.reason };
        // On our own page the official runtime has already asked about anything irreversible.
        const yes = shown.ok && effect === "irreversible" && !shared ? true : await (shared ? ask(shown, callerOrigin) : (globalThis.pauseTurn ?? pause)(() => ask(shown)));
        if (!shown.ok) return { ok: false, reason: shown.reason };
        return yes ? send(door, name, { args, sly_data: slyData, approval: shown.approval }, more) : { ok: false, status: "declined", reason: "They said no. Nothing was changed." };
      },
    });
  }
}
