import { expect, type Page, test } from "@playwright/test";
import { connectCaterer, newWedding, open } from "../api/helpers.ts";

const MODEL = "**/chat/completions", cookies = (c: { cookies: Map<string, string> }, url: string) => [...c.cookies].map(([name, value]) => ({ name, value, url }));
/** The couple's page, with the assistant open. */
async function couple(page: Page) { const w = await newWedding("Ida", "Lou"); await connectCaterer(w.couple); await page.context().addCookies(cookies(w.couple, w.origin)); await page.goto(w.origin); await page.locator(".ask-open").click(); return w; }
const say = async (page: Page, text: string) => { await page.getByLabel("Message").fill(text); await page.getByRole("button", { name: "Send", exact: true }).click(); };
const problem = (page: Page) => page.locator(".assistant .turn.problem").last();

test("each way a model can fail is explained in plain words, keeps the message, and can be tried again", async ({ page }) => {
  await couple(page); let answer: { status: number; body: string } | null = null; await page.route(MODEL, (r) => (answer ? r.fulfill({ ...answer, contentType: "application/json" }) : r.continue()));
  const e = (status: number, message: string) => ({ status, body: JSON.stringify({ error: { message, type: "x_error" } }) });
  for (const [what, says, todo] of [[e(401, "invalid x-api-key sk-secret"), "did not accept your key", "Open Model settings"], [e(402, "Insufficient credits"), "no money left", "Add credit"], [e(429, "insufficient_quota"), "no money left", "Add credit"], [e(404, "model_not_found"), "does not offer the model", "choose another one"], [e(400, "prompt is too long: 9 tokens > 8 maximum"), "too long for the model", "Ask for one thing at a time"]] as const) {
    answer = what; await say(page, "Is Saturday still free for the florist's visit?"); await expect(problem(page)).toContainText(says); await expect(problem(page)).toContainText(todo); await expect(problem(page)).toContainText("Nothing was changed or booked."); expect(await problem(page).innerText()).not.toMatch(/HTTP|\b4\d\d\b|sk-|error|localhost|token/i);
    await expect(page.locator(".assistant .turn.you").last()).toContainText("Is Saturday still free");
  }
  await page.locator(".assistant").screenshot({ path: "reports/screens/model-failure.png" });
  const before = await page.locator(".assistant .turn.you").count(); answer = null; await problem(page).getByRole("button", { name: "Try again" }).click(); await expect(page.locator(".assistant .turn").last()).toHaveClass(/agent/); await expect(page.locator(".working")).toHaveCount(0); expect(await page.locator(".assistant .turn.you").count()).toBe(before);
});

test("a short break is waited out without the person doing anything", async ({ page }) => {
  await couple(page); let n = 0; await page.route(MODEL, (r) => (++n === 1 ? r.fulfill({ status: 529, body: "{}" }) : n === 2 ? r.abort("connectionreset") : r.continue())); await say(page, "Do we have anything left to decide about parking?");
  await expect(page.locator(".working")).toContainText("Trying again"); await expect(page.locator(".working")).toHaveCount(0, { timeout: 20_000 }); await expect(page.locator(".assistant .turn.problem")).toHaveCount(0); expect(n).toBeGreaterThan(2); expect(await page.evaluate(() => (window as any).__vow.spent)).toMatchObject({ resent: 2, failed: null });
});

test("what was already agreed stays, is named, and is not done twice when the message is sent again", async ({ page }) => {
  const w = await couple(page); let broken = true, saves = 0; const sent: string[] = [];
  page.on("request", (r) => { if (/\/api\/act\/save_partner_answers$/.test(r.url()) && r.method() === "POST") saves++; });
  // The model is lost right after the quote has been saved.
  await page.route(MODEL, (r) => { const raw = r.request().postData() ?? "", last = JSON.parse(raw).messages.at(-1); sent.push(raw); return broken && last.role === "tool" && last.name === "website_save_partner_answers" ? r.fulfill({ status: 401, body: "{}" }) : r.continue(); });
  await say(page, "Ask our caterer for a quote for everyone who has confirmed."); const seen = async () => { for (const name of ["Contact them", "Go ahead"]) { const b = page.getByRole("dialog").getByRole("button", { name, exact: true }); if (await b.isVisible()) await b.click(); } };
  await expect(async () => { await seen(); await expect(problem(page)).toContainText("Already done, and it stays:", { timeout: 250 }); }).toPass({ timeout: 25_000 }); await expect(problem(page)).toContainText("Save what they answered"); await expect(problem(page)).not.toContainText("Nothing was changed");
  expect(saves).toBe(1); const kept = (await w.couple.state()).mealQuote; expect(kept).toBeTruthy(); expect((await w.couple.state()).vendors.some((v: any) => v.status === "booked")).toBe(false);
  broken = false; const from = sent.length; await problem(page).getByRole("button", { name: "Try again" }).click(); await expect(async () => { await seen(); await expect(page.locator(".working")).toHaveCount(0, { timeout: 250 }); }).toPass({ timeout: 25_000 });
  const first = JSON.parse(sent[from]!).messages; expect(JSON.stringify(first)).toContain("not to be done again: Save what they answered"); expect(first.at(-1).content).toContain("Ask our caterer for a quote");
});

test("words appear as they arrive, and an answer that breaks off is never left standing as if it were whole", async ({ page }) => {
  // A page cannot be given a slow reply by the test tool, so its network is replaced for this one address.
  await page.addInitScript(() => {
    const real = window.fetch; (window as any).__plan = []; window.fetch = (async (u: any, i: any) => {
      if (!String(u?.url ?? u).endsWith("/chat/completions")) return real(u, i); const { words, ends } = (window as any).__plan.shift() ?? { words: ["All good."], ends: true }, enc = new TextEncoder(), line = (delta: object, finish: string | null) => enc.encode(`data: ${JSON.stringify({ id: "x", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
      return new Response(new ReadableStream({ async start(c) { for (const w of words) { c.enqueue(line({ content: w }, null)); await new Promise((r) => setTimeout(r, 400)); } if (ends) { c.enqueue(line({}, "stop")); c.enqueue(enc.encode("data: [DONE]\n\n")); c.close(); } else c.error(new TypeError("network error")); } }), { headers: { "content-type": "text/event-stream" } });
    }) as typeof fetch;
  });
  await couple(page); const plan = (p: object[]) => page.evaluate((x) => { (window as any).__plan = x; }, p), arriving = page.locator(".arriving");
  await plan([{ words: ["The band ", "has until ", "late."], ends: true }]); await say(page, "What did we agree about the band?"); await expect(arriving).toHaveText("The band"); await expect(page.locator(".working")).toBeVisible(); await expect(arriving).toContainText("The band has until"); await expect(page.locator(".assistant .turn.agent p").last()).toHaveText("The band has until late."); await expect(arriving).toHaveCount(0);
  const s = await page.evaluate(() => (window as any).__vow.spent); expect(s.first_words_ms).toBeLessThan(s.whole_ms - 700); expect(s.answer_began_ms).toBe(s.first_words_ms);
  await plan(Array.from({ length: 3 }, () => ({ words: ["Your deposit is "], ends: false }))); await say(page, "And the deposit?"); await expect(problem(page)).toContainText("The answer stopped halfway, so it was not used.", { timeout: 20_000 }); await expect(page.locator(".assistant .turns")).not.toContainText("Your deposit is");
});

test("a guest's long talk is shortened to what the couple pays for, and is never turned away", async ({ page }) => {
  const { couple: c, origin } = await newWedding("Ida", "Lou"), { client } = await open((await c.post("/api/invite", { guest: "g001" })).link); expect((await client.state()).paidBudgets).toBeUndefined(); expect((await c.post("/api/ai", { on: true, budget_usd: 1, roles: ["guest"], days: 5 })).ok).toBe(true);
  const s = await client.state(); expect(s.paidBudgets.tasks.chat.input).toBe(6000); expect(s.budgets.tasks.chat.input).toBe(12_000); expect((await c.state()).paidBudgets).toBeUndefined();
  await page.context().addCookies(cookies(client, origin)); await page.goto(origin); await page.locator(".ask-open").click();
  for (let i = 0; i < 6; i++) { await say(page, `${i ? "" : "My sister Bea must never be given sesame. "}Some notes about my train, part ${i}. ${"We walked along the river and the light was lovely. ".repeat(50)}`); await expect(page.locator(".working")).toHaveCount(0); }
  await expect(page.locator(".assistant .turn.problem")).toHaveCount(0); await expect(page.locator(".assistant .turns")).not.toContainText("too long"); const h = await page.evaluate(() => JSON.stringify((window as any).__vow.engine.history)); expect(h).toContain("must never be given sesame");
});
