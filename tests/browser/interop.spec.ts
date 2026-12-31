import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { Client, codeOf, connectCaterer, JUNIPER, newWedding } from "../api/helpers.ts";

async function kitchen(page: Page, couple: Client) {
  const wedding = couple.base;
  await page.goto(`${JUNIPER}/kitchen?wedding=${encodeURIComponent(`${wedding}/wedding`)}&name=Asha+and+Tom#code=${await codeOf(couple)}`);
  await page.getByRole("button", { name: "Sign in as demo staff" }).click();
  await page.getByRole("button", { name: "Add client" }).click();
  const card = page.locator(`[data-client="${wedding}"]`);
  await expect(card).toBeVisible();
  return { card, refresh: card.getByRole("button", { name: "Get latest numbers and requote" }), answer: page.locator("#answer"), ask: page.locator("#ask") };
}

test("the caterer's site reads fresh totals from the wedding's agent and requotes 80 to 83", async ({ browser }) => {
  const { couple, origin } = await newWedding();
  await connectCaterer(couple);
  // The first quote, for 80 meals, comes from the wedding side.
  const asked = await couple.act("prepare_meal_request");
  await new Client(JUNIPER).shared("quote_menu", {}, asked.sly_data);
  await couple.post("/api/grant", { vendor_key: "caterer", days: 30 });

  // A separate browser profile. The wedding site is not open in it, or anywhere else.
  const page = await (await browser.newContext()).newPage();
  const k = await kitchen(page, couple);
  await expect(k.card.getByRole("cell", { name: "80", exact: true })).toHaveCount(1);
  await couple.post("/api/demo/replies", { wave: 2 });
  await k.refresh.click();
  await k.ask.getByRole("button", { name: "Contact them" }).first().click();
  const save = page.getByRole("dialog").filter({ hasText: "Save a new quote" });
  await expect(save).toContainText("83 meals");
  await expect(save).toContainText("It was 80 meals");
  await save.getByRole("button", { name: "Confirm" }).click();
  await expect(k.answer).toContainText("83 confirmed meals");
  await expect(k.answer).toContainText("It was 80 meals");
  const row = k.card.locator("tr", { hasText: "latest totals read from the client's site" }).first();
  await expect(row).toContainText("83");

  // A later call is a new read, not a remembered answer.
  await couple.post("/api/demo/replies", { wave: 3 });
  await k.refresh.click();
  await k.ask.getByRole("button", { name: "Contact them" }).first().click();
  await save.getByRole("button", { name: "Confirm" }).click();
  await expect(k.answer).toContainText("250 confirmed meals");
  const trace = await page.evaluate(() => JSON.stringify((window as any).lastTrace));
  expect(trace).toContain("wedding_coordinator");
  expect(trace).not.toMatch(/eyJ[\w-]+\.[\w-]+\.[\w-]+/); // no signed proof in the trace
  for (const g of (await couple.state()).guests) expect(trace).not.toContain(g.name);
  mkdirSync("reports/traces", { recursive: true }); writeFileSync("reports/traces/caterer-reads-totals.json", JSON.stringify({ what: "The caterer's page asks the wedding's agent for totals. Private values are shown by name only.", model: "scripted fixture", trace: JSON.parse(trace) }, null, 2));
});

test("declining, missing approval, revoked approval and a guest-list request all share nothing", async ({ browser }) => {
  const { couple, origin } = await newWedding("Noor", "Eli");
  await connectCaterer(couple);
  const page = await (await browser.newContext()).newPage();
  const k = await kitchen(page, couple);
  const weddingCalls: string[] = [];
  page.on("request", (r) => { if (r.url().startsWith(`${origin}/api/`)) weddingCalls.push(r.url()); });

  await k.refresh.click();
  await k.ask.getByRole("button", { name: "Don't contact them" }).click();
  await expect(k.answer).not.toBeEmpty();
  await expect(k.answer).not.toContainText("Asking");
  expect(weddingCalls).toEqual([]);

  const attempt = async (name: string, expected: string | RegExp) => {
    await k.card.getByRole("button", { name }).click();
    await k.ask.getByRole("button", { name: "Contact them" }).first().click();
    await expect(k.answer).toContainText(expected);
    await expect(k.card.locator("tr", { hasText: "JR-" })).toHaveCount(0);
  };
  await attempt("Get latest numbers and requote", /has not approved|No approved totals/);
  const { id } = await couple.post("/api/grant", { vendor_key: "caterer", days: 30 });
  await attempt("Test: ask for the guest list", "can't share guest names");
  await couple.post("/api/grant/revoke", { id });
  await attempt("Get latest numbers and requote", /has not approved|No approved totals/);
  const denials = (await couple.state()).events.filter((e: any) => e.kind === "partner_refused").map((e: any) => e.detail.denial);
  expect(denials).toEqual(expect.arrayContaining(["unknown_provider", "grant_revoked"]));
});

test("the caterer's public page answers and asks before booking a tasting", async ({ page }) => {
  await page.goto(`${JUNIPER}/`);
  const box = page.getByPlaceholder("Type a request…");
  await box.fill("What can you serve without nuts?");
  await box.press("Enter");
  await expect(page.locator("#app")).toContainText("Chalk-stream trout");
  await box.fill("Please book a tasting on 2027-03-04 at 15:00 for 2 people.");
  await box.press("Enter");
  await page.getByRole("button", { name: /^Confirm/ }).click();
  await expect(page.locator("#app")).toContainText(/Tasting TASTE-\w{8} is booked/);
});

test("two questions at once are both asked, one after the other, and both get an answer", async ({ page }) => {
  const { couple, origin } = await newWedding("Asha", "Tom"); await page.context().addCookies([...couple.cookies].map(([name, value]) => ({ name, value, url: origin }))); await page.goto(origin); await page.locator(".ask-open").click();
  await page.waitForFunction(() => !!(window as any).__vow?.engine.onConsent);
  const both = page.evaluate(() => Promise.all(["First desk", "Second desk"].map((peerLabel) => (window as any).__vow.engine.onConsent({ peerLabel, peerOrigin: "https://desk.example", requestText: "Hello" }))));
  await expect(page.getByRole("dialog")).toHaveCount(1); await page.getByRole("dialog", { name: "Contact First desk?" }).getByRole("button", { name: "Contact them", exact: true }).click();
  await page.getByRole("dialog", { name: "Contact Second desk?" }).getByRole("button", { name: "Don't contact them" }).click(); expect(await both).toEqual(["allow", "decline"]); await expect(page.getByRole("dialog")).toHaveCount(0);
});
