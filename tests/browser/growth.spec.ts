import { expect, type Page, test } from "@playwright/test";
import { VOW } from "../api/helpers.ts";
import { outsideSite } from "../fixtures/outside-site.mjs";

async function start(page: Page, a = "Asha", b = "Tom") {
  await page.goto(`${VOW}/`);
  await page.getByLabel("Your first name", { exact: true }).fill(a);
  await page.getByLabel("Their first name").fill(b);
  await page.getByRole("button", { name: "Make our website" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(a);
  await expect(page.getByRole("region", { name: "Demo controls" })).toBeVisible();
  expect(page.url()).not.toContain("enter="); // the sign-in link leaves the address bar
}
const suggestion = (page: Page) => page.getByRole("region", { name: "Suggestion" });
const assistant = (page: Page) => page.getByRole("complementary");
/** Accept each consent card until the assistant finishes, and return what the cards said. */
async function allowUntil(page: Page, text: string | RegExp) {
  const cards: string[] = [];
  const done = assistant(page).locator(".turn.agent p:not(.working)").last();
  await expect(async () => {
    const allow = page.getByRole("button", { name: "Contact them", exact: true });
    if (await allow.isVisible()) { cards.push(await page.getByRole("dialog").innerText()); await allow.click(); }
    const agree = page.getByRole("dialog").getByRole("button", { name: "Go ahead" });
    if (await agree.isVisible()) { cards.push(await page.getByRole("dialog").innerText()); await agree.click(); }
    const open = page.getByRole("dialog").getByRole("button", { name: /^Open / });
    if (await open.isVisible()) await open.click();
    await expect(done).toContainText(text, { timeout: 250 });
  }).toPass({ timeout: 25_000 });
  return cards;
}
async function explore(page: Page, where: string) {
  await page.getByRole("button", { name: "Everyone replies" }).click();
  await suggestion(page).getByRole("button", { name: "Explore options" }).click();
  await expect(suggestion(page)).toContainText("Would you prefer to manage this within your wedding website or create a separate dedicated website?");
  await suggestion(page).getByRole("button", { name: where }).click();
}

test("no suggestion for a few people, then an approved helper inside the site allocates everyone", async ({ page }) => {
  const modelCalls: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/chat/completions")) modelCalls.push(r.url()); });
  await start(page);
  await expect(suggestion(page)).toHaveCount(0);
  await page.getByRole("button", { name: "3 more people say yes" }).click();
  await expect(page.locator(".replies")).toContainText("83 coming");
  await explore(page, "Within our wedding website");
  expect(modelCalls).toEqual([]); // 188 replies and a suggestion, with no model call

  await suggestion(page).getByRole("button", { name: "Draft it for me" }).click();
  const draft = page.getByRole("region", { name: "Draft to review" });
  await expect(draft).toContainText("arrivals coordinator");
  await expect(draft).toContainText("scripted test fixture, not an AI model");
  const before = await (await page.request.get(new URL("/wedding.network.json", page.url()).href)).text();
  expect(before).not.toContain("arrivals_coordinator");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await draft.getByRole("button", { name: "Approve this draft" }).click();
  await expect(draft).toHaveCount(0);
  await expect(page.locator(".module").getByRole("heading", { name: "Rooms and arrivals" })).toBeVisible();
  expect(await (await page.request.get(new URL("/wedding.network.json", page.url()).href)).text()).toContain("arrivals_coordinator");

  await page.getByRole("button", { name: "Get quotes and allocate everyone" }).click();
  const cards = await allowUntil(page, "Every check passes");
  expect(cards.join()).toContain("Rooms for 75 guests");
  expect(cards.join()).toContain("65 passengers");
  await expect(page.locator(".logistics")).toContainText("guests have a room or a pick-up");
  await expect(page.locator(".checks .no")).toHaveCount(0);
  const saved = await (await page.request.get(new URL("/api/state", page.url()).href)).json();
  expect(saved.guests.filter((g: any) => g.room)).toHaveLength(75);
  expect(saved.guests.filter((g: any) => g.trip)).toHaveLength(65);
  for (const g of saved.guests) expect(cards.join()).not.toContain(g.name);

  // Reserving can't be undone, so each business confirms it in its own window, on its own site.
  const confirmed: string[] = [];
  page.context().on("page", async (popup) => {
    await popup.getByRole("button", { name: "Confirm", exact: true }).click();
    confirmed.push(new URL(popup.url()).host);
  });
  await page.getByRole("button", { name: "Reserve with both businesses" }).click();
  const reserving = await allowUntil(page, "Meridian Coaches: booked");
  expect(reserving.join()).toContain("Save what they answered?");
  expect(confirmed).toEqual(["lantern-rooms.localhost:8787", "meridian-coaches.localhost:8787"]);
  await expect(page.locator(".module")).toContainText(/Rooms reserved, code ROOM-\w{6}\. Coaches reserved, code RIDE-\w{6}/);
});

test("a separate travel website works on its own address, for the couple and for a guest", async ({ page }) => {
  await start(page, "Noor", "Eli");
  await explore(page, "A separate website");
  await suggestion(page).getByRole("button", { name: "Draft it for me" }).click();
  const draft = page.getByRole("region", { name: "Draft to review" });
  await expect(draft).toContainText("its own website");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await draft.getByRole("button", { name: "Approve this draft" }).click();
  const wedding = new URL(page.url()).origin;
  await page.getByRole("button", { name: "Open rooms and arrivals" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rooms and arrivals");
  const portal = new URL(page.url()).origin;
  expect(portal).not.toBe(wedding);
  await page.getByRole("button", { name: "Get quotes and allocate everyone" }).click();
  await allowUntil(page, "Every check passes");

  await page.goto(wedding);
  await page.getByLabel("View as").selectOption({ label: "A guest flying in" });
  await expect(page.getByRole("heading", { name: /here's your trip/ })).toContainText("Amara");
  await expect(page.locator(".planning")).toHaveCount(0);
  await page.getByRole("button", { name: "Open rooms and arrivals" }).click();
  await expect(page.locator(".my-trip")).toContainText("Birmingham Airport");
  await expect(page.locator(".logistics")).toHaveCount(0);
});

test("travel handed to a friend stays with them, and rooms alone gives a different helper", async ({ page, browser }) => {
  await start(page, "Mina", "Joe");
  await page.getByRole("button", { name: "Everyone replies" }).click();
  await suggestion(page).getByLabel("Decide about").selectOption("arrivals");
  await suggestion(page).getByRole("button", { name: "Delegate to someone" }).click();
  await page.getByRole("button", { name: "Hand it over" }).click();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy link" }).first().click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await suggestion(page).getByRole("button", { name: "Done" }).click();
  await expect(suggestion(page)).toContainText("Somewhere to stay");
  await expect(suggestion(page)).not.toContainText("by air or train");
  await expect(page.locator(".settled")).toContainText("Handled by Priya");

  const friend = await (await browser.newContext()).newPage();
  await friend.goto(link);
  await expect(friend.getByRole("heading", { name: /you're handling travel/ })).toBeVisible();
  await expect(friend.locator(".guests, .budget")).toHaveCount(0);

  await suggestion(page).getByRole("button", { name: "Explore options" }).click();
  await suggestion(page).getByRole("button", { name: "Within our wedding website" }).click();
  await suggestion(page).getByRole("button", { name: "Draft it for me" }).click();
  const draft = page.getByRole("region", { name: "Draft to review" });
  await expect(draft).toContainText("Guest rooms");
  await expect(draft).not.toContainText("pickup");
  await expect(draft).not.toContainText("Meridian");
});

test("the wedding's agent gets a caterer quote and the couple turns sharing on and off", async ({ page }) => {
  await start(page, "Ivy", "Sam");
  await page.getByRole("button", { name: "Check and connect Juniper & Rye" }).click();
  await page.getByRole("button", { name: "Ask them for a quote" }).click();
  const cards = await allowUntil(page, "80 meals");
  expect(cards.join()).toContain("80 meals:");
  expect(cards.join()).toContain("Dietary needs, as counts");
  expect(cards.join()).toContain("Save what they answered?");
  await expect(page.locator(".food")).toContainText("for 80 meals");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Share meal totals for 30 days" }).click();
  await expect(page.locator(".sharing")).toContainText("Not read yet");
  await page.getByRole("button", { name: "Stop sharing" }).click();
  await expect(page.getByRole("button", { name: "Share meal totals for 30 days" })).toBeVisible();
});

test("a visitor's key goes only to their provider, never to any of our sites", async ({ page }) => {
  const key = "sk-or-v1-test-only-not-a-real-key";
  const seen: Array<{ url: string; has: boolean }> = [];
  await page.route("https://openrouter.ai/**", (r) => r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "text/event-stream" }, body: `data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: "assistant", content: "Hello from the visitor's own model." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n` }));
  page.on("request", (r) => seen.push({ url: r.url(), has: JSON.stringify(r.headers()).includes(key) || (r.postData() ?? "").includes(key) || r.url().includes(key) }));
  await start(page, "Lena", "Max");
  await page.getByRole("button", { name: "Ask the wedding coordinator" }).click();
  await page.getByRole("button", { name: "Model settings" }).click();
  await page.getByLabel("Provider").selectOption("openrouter"); await page.getByLabel("Model", { exact: true }).selectOption("other"); await page.getByLabel("Model name").fill("test/model");
  await page.getByLabel("API key").fill(key);
  await page.getByRole("button", { name: "Save key" }).click();
  await page.getByLabel("Message").fill("Hello");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(assistant(page)).toContainText("Hello from the visitor's own model.");
  const carrying = seen.filter((s) => s.has).map((s) => new URL(s.url).host);
  expect(new Set(carrying)).toEqual(new Set(["openrouter.ai"]));
});

test("with Anthropic chosen, the key goes to Anthropic alone, in its own format, and a tool's answer is used", async ({ page }) => {
  const key = ["sk", "ant", "test-only-not-a-real-key"].join("-"), seen: Array<{ host: string; has: boolean }> = [], asked: any[] = [], sse = (list: any[]) => list.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), start_ = { type: "message_start", message: { model: "claude-sonnet-5-6", usage: { input_tokens: 900, output_tokens: 1 } } };
  await page.route("https://api.anthropic.com/**", (r) => {
    const q = r.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }; if (q.method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    if (q.method() !== "POST") return r.fulfill({ status: 404, headers: cors }); // the runtime looks whether a model address is a site
    asked.push({ url: q.url(), headers: q.headers(), body: q.postDataJSON() }); const first = asked.length === 1;
    return r.fulfill({ status: 200, headers: { ...cors, "content-type": "text/event-stream" }, body: sse([start_, ...(first ? [{ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_1", name: "website_get_wedding_details", input: {} } }, { type: "content_block_stop", index: 0 }] : [{ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "It is on " } }, { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Saturday, 12 June 2027." } }]), { type: "message_delta", delta: { stop_reason: first ? "tool_use" : "end_turn" }, usage: { output_tokens: 20 } }, { type: "message_stop" }]) });
  });
  page.on("request", (r) => seen.push({ host: new URL(r.url()).host, has: (JSON.stringify(r.headers()) + (r.postData() ?? "") + r.url()).includes(key) }));
  await start(page, "Lena", "Max"); await page.getByRole("button", { name: "Ask the wedding coordinator" }).click(); await page.getByRole("button", { name: "Model settings" }).click();
  const form = page.locator("form.settings"); await form.getByLabel("API key").fill("sk-or-v1-test-only-not-a-real-key"); await form.getByRole("button", { name: "Save key" }).click(); await expect(form.getByRole("alert")).toContainText("looks like a key for OpenRouter"); expect(await page.evaluate(() => JSON.stringify([sessionStorage, localStorage]))).not.toContain("sk-or-v1");
  await form.getByLabel("API key").fill(key); await form.getByRole("button", { name: "Save key" }).click(); await expect(form).toHaveCount(0);
  await page.getByLabel("Message").fill("Could you look up the details for me, please, and tell me which day it all happens?"); await page.getByRole("button", { name: "Send" }).click(); await expect(assistant(page)).toContainText("It is on Saturday, 12 June 2027.");
  expect(asked[0].url).toBe("https://api.anthropic.com/v1/messages"); expect(asked[0].headers["x-api-key"]).toBe(key); expect(asked[0].headers).not.toHaveProperty("authorization"); expect(asked[0].body.model).toBe("claude-sonnet-5-6"); expect(asked[1].body.messages.at(-1).content[0]).toMatchObject({ type: "tool_result", tool_use_id: "toolu_1" });
  expect(new Set(seen.filter((s) => s.has).map((s) => s.host))).toEqual(new Set(["api.anthropic.com"]));
  // The form shows what is in use but never the key, and can stop using it.
  await page.getByRole("button", { name: "Model settings" }).click(); await expect(form.getByLabel("Provider")).toHaveValue("anthropic"); await expect(form.getByLabel("API key")).toHaveValue(""); await form.getByRole("button", { name: "Stop using my key" }).click(); await expect(form).toHaveCount(0); expect(await page.evaluate(() => JSON.stringify([sessionStorage, localStorage, document.cookie]))).not.toContain("sk-ant");
});

test("any compatible site can be inspected, connected by address, and asked", async ({ page }) => {
  const [studio, faulty] = await Promise.all([outsideSite(), outsideSite({ broken: true })]);
  try {
    await start(page, "Rae", "Kit");
    const address = page.getByLabel("Connect another business that has an agentic website");
    const look = page.getByRole("button", { name: "Check this site" });
    await address.fill(`${VOW}/runtime/`); // a real address with no agentic site behind it
    await look.click();
    await expect(page.getByRole("alert")).toContainText("could not be loaded");

    await address.fill(faulty.url);
    await look.click();
    await expect(page.getByRole("alert")).toContainText("references missing tool 'missing_agent'");
    await expect(page.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);

    await address.fill(studio.url);
    await look.click();
    await expect(page.getByRole("dialog")).toContainText("list free saturdays");
    await expect(page.getByRole("dialog")).toContainText("It publishes no key");
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    // The list, not the dialog, which already shows the name before anything is connected.
    await expect(page.locator(".connected").getByRole("link", { name: "Foxglove Studio" })).toBeVisible();
    expect(await (await page.request.get(new URL("/wedding.network.json", page.url()).href)).text()).toContain(`${studio.url}foxglove_studio`);

    await page.getByRole("button", { name: "Ask the wedding coordinator" }).click();
    await page.getByLabel("Message").fill("Ask Foxglove Studio which Saturdays are free.");
    await page.getByRole("button", { name: "Send" }).click();
    const cards = await allowUntil(page, "12 June 2027");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toContain(new URL(studio.url).host);
  } finally { studio.close(); faulty.close(); }
});

test("the couple edits the day, gets a venue quote, says no once, then reserves in the venue's own window", async ({ page }) => {
  await start(page, "Una", "Jo");
  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByLabel("The day ends (24:00 is midnight)").fill("23:30");
  await page.getByLabel("What happens 1", { exact: true }).fill("Welcome on the lawn");
  await page.getByLabel(/^Why, if you want/).fill("Last trains");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.locator(".details")).toContainText("Saved.");
  await expect(page.locator("#day")).toContainText("Welcome on the lawn");

  const agreed = page.getByRole("region", { name: "Agreed with businesses" });
  const ask = agreed.locator(".answer", { hasText: "Venue" });
  await ask.getByRole("button", { name: "Ask for a quote" }).click();
  await page.getByRole("button", { name: "Contact them", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Don't do this" }).click();
  await expect(assistant(page).locator(".turn.agent p:not(.working)").last()).not.toBeEmpty();
  await expect(ask).toContainText("No quote yet"); // saying no saves nothing
  await ask.getByRole("button", { name: "Ask for a quote" }).click();
  const cards = await allowUntil(page, "I have saved it");
  expect(cards.join()).toContain("13:30 to 23:30");
  await expect(ask).toContainText("Quoted, not booked");

  let shown = "";
  page.context().once("page", async (popup) => { shown = await popup.getByRole("dialog").innerText(); await popup.getByRole("button", { name: "Confirm", exact: true }).click(); });
  await ask.getByRole("button", { name: "Reserve" }).click();
  await allowUntil(page, "Reserved. Code HOUSE");
  await expect(ask).toContainText(/Booked, code HOUSE-\w{6}/);
  expect(shown).toContain("Reserve with Fennimore House: £");

  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByLabel("Date", { exact: true }).fill("2027-07-17");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(agreed.getByRole("alert")).toContainText("Venue: The date, hours or guest count changed after this was booked.");
});

test("a write the server refuses goes straight back to the assistant, with no question to a person", async ({ page }) => {
  await start(page, "Ivo", "Bea"); await page.waitForFunction(() => (window as any).__vow?.engine);
  const r = await page.evaluate(async () => {
    const list: any[] = []; await ((await import("/site-actions.js" as string)) as any).registerActions({ register: (d: any) => list.push(d) });
    const stop = AbortSignal.timeout(5000); return list.find((d) => d.name === "save_partner_answers").execute({}, { requestId: crypto.randomUUID(), slyData: {}, signal: stop });
  });
  expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/answer|quote|receipt/i) }); await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("anything irreversible is put to a person even when its details cannot be loaded", async ({ page }) => {
  await page.goto("http://fennimore-house.localhost:8787/"); await page.waitForFunction(() => (window as any).__vow?.engine);
  await page.route("**/api/review/**", (r) => r.abort());
  const answer = page.evaluate(() => (window as any).__vow.engine.onActionConfirm([{ action: "website_reserve_venue", arguments: { quote_id: "FH-000000" } }]));
  const asked = page.getByRole("dialog"); await expect(asked).toContainText("could not be loaded"); await expect(asked.getByRole("button", { name: "Go ahead" })).toHaveCount(0);
  await asked.getByRole("button", { name: "Close" }).click(); expect(await answer).toBe(true); // the action then returns the reason, and does nothing
});
