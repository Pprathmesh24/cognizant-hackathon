import { expect, type Page, test } from "@playwright/test";
import { connectCaterer, newWedding } from "../api/helpers.ts";

/** What gets lost, or claimed, between assistants. The model is scripted here; the runtime, the handovers, the sites and the records are real. */
const MODEL = "**/chat/completions", assistant = (page: Page) => page.locator(".assistant");
async function couple(page: Page, helper = false) {
  const w = await newWedding("Ida", "Lou"); await connectCaterer(w.couple);
  if (helper) { await w.couple.post("/api/demo/replies", { wave: 3 }); await w.couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "explore", placement: "internal" }); await w.couple.post("/api/draft"); const { proposal: p } = await w.couple.state(); await w.couple.post("/api/proposal/approve", { id: p.id, hash: p.hash }); }
  await page.context().addCookies([...w.couple.cookies].map(([name, value]) => ({ name, value, url: w.origin }))); await page.goto(w.origin); await page.locator(".ask-open").click(); return w;
}
const say = async (page: Page, text: string) => { await page.getByLabel("Message").fill(text); await page.getByRole("button", { name: "Send", exact: true }).click(); };
/** Agrees to everything until the message is finished, and returns what was shown. */
async function agree(page: Page, press = ["Contact them", "Go ahead"]) {
  const cards: string[] = []; await expect(async () => { for (const name of press) { const b = page.getByRole("dialog").getByRole("button", { name, exact: true }); if (await b.isVisible()) { cards.push(await page.getByRole("dialog").innerText()); await b.click(); } } await expect(page.locator(".working")).toHaveCount(0, { timeout: 200 }); }).toPass({ timeout: 30_000 }); return cards;
}
const spent = (page: Page) => page.evaluate(() => (window as any).__vow.spent);
/** A model that says exactly these things, one after the other. */
async function scripted(page: Page, steps: Array<{ text?: string; calls?: Array<[string, object]> }>) {
  const asks: any[] = []; await page.route(MODEL, (r) => { asks.push(r.request().postDataJSON()); const s = steps.shift() ?? { text: "Done." }, delta = s.calls ? { tool_calls: s.calls.map(([name, a], index) => ({ index, id: `t${asks.length}${index}`, type: "function", function: { name, arguments: JSON.stringify(a) } })) } : { content: s.text };
    return r.fulfill({ contentType: "text/event-stream", body: [{ delta, finish_reason: null }, { delta: {}, finish_reason: s.calls ? "tool_calls" : "stop" }].map((c) => `data: ${JSON.stringify({ id: "x", choices: [{ index: 0, ...c }] })}\n\n`).join("") + "data: [DONE]\n\n" }); });
  return asks;
}

test("a condition reaches the right business, the person sees it first, and the quote follows it", async ({ page }) => {
  const w = await couple(page, true); await say(page, "Please get room and coach quotes for everyone. Nobody should have to sleep far away, so keep them as near the house as you can."); const cards = await agree(page), rooms = cards.find((c) => c.includes("Lantern Rooms"))!;
  expect(rooms).toContain("Conditions:"); expect(rooms).toContain("as near the house as you can"); const at = (await w.couple.act("get_logistics_plan")).hotels_by_distance as string[]; expect(at[0]).toMatch(/Lantern Inn, 1\.5 miles/); expect(parseInt(at[0]!)).toBeGreaterThan(19); expect(at.filter((l) => l.includes("6 miles")).reduce((n, l) => n + parseInt(l), 0)).toBeLessThan(10); // by price alone, 25 of 38 would be at 6 miles
  const s = await spent(page); expect(s.handovers.filter((h: any) => !h.outside).every((h: any) => h.untold.length === 0)).toBe(true); expect(s.handovers.filter((h: any) => h.outside)).toHaveLength(2); expect(s.outcome).toBe("complete"); await expect(assistant(page).locator(".record li")).toHaveText([/^Done: Allocate/]);
});

test("a helper is given what the model forgot, and a business is not", async ({ page }) => {
  await couple(page, true);
  const asks = await scripted(page, [{ calls: [["arrivals_coordinator", { request: "Get room quotes.", conditions: [] }]] }, { calls: [["lantern_rooms", { request: "Please quote for our group. Our counts are attached. Write to ida@example.com.", conditions: ["no stairs"] }]] }, { text: "We can do that." }, { text: "They can do it." }, { text: "They answered." }]);
  await say(page, "Get room quotes with no stairs. My aunt must not find out that we are paying for her."); const [card] = await agree(page);
  const user = (n: number) => asks[n].messages.findLast((m: any) => m.role === "user").content; expect(user(1)).toContain("My aunt must not find out"); expect(user(2)).toBe("Please quote for our group. Our counts are attached. Write to [contact left out]\nConditions:\n- no stairs"); expect(card).not.toMatch(/aunt|ida@/);
  expect(asks[3].messages.at(-1).content).toMatch(/My aunt must not find out.*not passed on to lantern_rooms/s); expect(JSON.parse(asks[3].messages.at(-2).tool_calls[0].function.arguments)).toHaveProperty("conditions", ["no stairs"]); // the model's own words, as it wrote them
});

test("a booking window that is closed is reported as not booked, whatever the assistant says", async ({ page }) => {
  const w = await couple(page), q = await (await import("../api/helpers.ts")).kitchen([]).then(async () => new (await import("../api/helpers.ts")).Client("http://juniper.localhost:8790").shared("quote_menu", {}, (await w.couple.act("prepare_meal_request")).sly_data)); await w.couple.act("save_partner_answers", {}, q.sly_data);
  const asks = await scripted(page, [{ calls: [["juniper_and_rye", { request: `Please reserve quote ${q.quote_id}.`, conditions: [] }]] }, { calls: [["website_reserve_meal", { quote_id: q.quote_id }]] }, { text: "The window was closed." }, { text: "I have booked dinner for you." }]);
  await say(page, "Please reserve the dinner."); await agree(page, ["Contact them", "Don't book"]); const told = asks[2].messages.at(-1).content; expect(told).toContain('"status":"not_started"'); expect(told).toMatch(/Nothing was booked/); expect(told).not.toContain("unknown");
  await expect(assistant(page).locator(".record li")).toHaveText([/^Not done, because the window was closed before anything was sent: /, "Nothing was booked, saved or changed in this message."]); expect((await w.couple.act("get_planning_overview")).booked).toEqual([]); expect((await spent(page)).outcome).not.toBe("complete");
});

test("what is shown while it works is what is really going on", async ({ page }) => {
  await couple(page, true); await page.evaluate(() => { const seen: string[] = ((window as any).__seen = []); new MutationObserver(() => { const t = document.querySelector(".working")?.textContent; if (t && seen.at(-1) !== t) seen.push(t); }).observe(document.body, { subtree: true, childList: true, characterData: true }); });
  await say(page, "Please get room and coach quotes for everyone."); await expect(page.locator(".working")).toHaveText("Waiting for your answer"); await agree(page); const seen: string[] = await page.evaluate(() => (window as any).__seen);
  for (const t of ["Preparing guest requests", "Waiting for your answer", "Saving logistics plan"]) expect(seen).toContain(t); expect(seen.some((t) => /^(Lantern Rooms|Meridian Coaches): pricing group/.test(t) || /^Asking /.test(t))).toBe(true); expect(seen.join()).not.toMatch(/website_|undefined/);
});
