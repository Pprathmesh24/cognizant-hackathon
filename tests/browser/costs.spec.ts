import { expect, test } from "@playwright/test";
import { newWedding, open } from "../api/helpers.ts";

const cookies = (c: { cookies: Map<string, string> }, url: string) => [...c.cookies].map(([name, value]) => ({ name, value, url }));

test("a guest's everyday question uses no model, and the couple can offer to pay for the rest and stop", async ({ page, browser }) => {
  const { couple, origin } = await newWedding("Ida", "Lou"), { client } = await open((await couple.post("/api/invite", { guest: "g001" })).link);
  const theirs = await browser.newContext(); await theirs.addCookies(cookies(client, origin)); const guest = await theirs.newPage(); let calls = 0, sent = ""; guest.on("request", (r) => { if (r.url().includes("/llm/")) calls++; if (r.url().includes("/api/answer")) sent = r.url(); });
  await guest.goto(origin); await guest.locator(".ask-open").click(); await guest.getByRole("button", { name: "When should we arrive, and what happens on the day?" }).click();
  const log = guest.getByRole("log"); await expect(log).toContainText("Please arrive by 13:30"); await expect(log).toContainText("No model was used"); expect(calls).toBe(0); expect(sent).toMatch(/about=arrive,schedule$/); // facts wanted, not the words asked

  await page.context().addCookies(cookies(couple, origin)); await page.goto(origin); const costs = page.getByRole("region", { name: "Assistant costs" });
  await expect(costs).toContainText("Off."); await expect(costs).toContainText("No money is spent"); await costs.getByLabel("The most to spend, in dollars").fill("0.50"); await costs.getByRole("button", { name: "Offer this" }).click(); await expect(costs.getByText(/^On until .* for guests/)).toBeVisible();

  await guest.getByRole("button", { name: "Ask the assistant instead" }).click(); await expect(log.locator(".turn.agent").last()).toContainText("coordinator"); expect(calls).toBeGreaterThan(0);
  await page.reload(); await expect(costs).toContainText(/1 of 1 questions needed no model/); await expect(costs).toContainText(/of \$0\.50 used/); await costs.getByText("What it went on").click(); await expect(costs).toContainText(/Guests: \d+ calls/);
  await costs.screenshot({ path: "reports/screens/assistant-costs.png" }); await guest.locator(".assistant").screenshot({ path: "reports/screens/answer-without-a-model.png" });
  await costs.getByRole("button", { name: "Stop paying now" }).click(); await expect(costs).toContainText("Nothing more is spent"); await expect(costs.getByText(/^Off\./).first()).toBeVisible(); await theirs.close();
});
