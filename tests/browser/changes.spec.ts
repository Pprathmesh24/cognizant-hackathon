import { expect, type Locator, test, type Page } from "@playwright/test";
import { Client, codeOf, connectCaterer, COACHES, JUNIPER, newWedding, PHOTOS, VENUE } from "../api/helpers.ts";

const shot = (at: Locator, n: string) => at.screenshot({ path: `reports/screens/${n}.png` });
async function agreed() {
  const w = await newWedding("Asha", "Tom"), { couple, origin } = w; await connectCaterer(couple); const ref = { event_ref: origin };
  const save = async (site: string, action: string, sly: object) => { const q = await new Client(site).shared(action, {}, { ...sly, ...ref }); await couple.act("save_partner_answers", {}, q.sly_data); return q.quote_id as string; };
  const day = (await couple.act("prepare_event_request")).sly_data, venue = await save(VENUE, "quote_venue", day); await save(PHOTOS, "quote_photography", day);
  await save(JUNIPER, "quote_menu", (await couple.act("prepare_meal_request")).sly_data); await save(COACHES, "quote_group_travel", (await couple.act("prepare_guest_requests")).sly_data);
  return { ...w, venue };
}
const signIn = async (page: Page, c: Client) => { await page.context().addCookies([...c.cookies].map(([name, value]) => ({ name, value, url: c.base }))); await page.goto(`${c.base}/`); };

test("the house closes early while the wedding page is shut, then a dish goes, and the couple decides both", async ({ page, browser }) => {
  const { couple, venue } = await agreed(), staff = await (await browser.newContext()).newPage();
  await staff.goto(`${VENUE}/`); const desk = staff.getByRole("region", { name: "For our staff" }); await desk.getByLabel("Quote or booking code").fill(venue); await desk.getByLabel("We close at").fill("21:00"); await desk.getByRole("button", { name: "Change our hours for this event" }).click(); await expect(desk).toContainText("Their website has been told.");
  await staff.goto(`${JUNIPER}/kitchen?wedding=${encodeURIComponent(`${couple.base}/wedding`)}&name=Asha+and+Tom#code=${await codeOf(couple)}`); expect(staff.url()).not.toContain("code="); await staff.getByRole("button", { name: "Sign in as demo staff" }).click(); await staff.getByRole("button", { name: "Add client" }).click();
  await staff.getByLabel("Main we can no longer serve them").selectOption("trout"); await staff.getByRole("button", { name: "Take it off their menu" }).click(); await expect(staff.locator("#answer")).toContainText("Their website has been told."); await staff.context().close();

  await signIn(page, couple); const changes = page.getByRole("region", { name: "Changes from businesses" });
  await expect(changes).toContainText("Fennimore House now closes at 21:00 on your day"); await expect(changes.getByRole("row", { name: /Meridian Coaches/ })).toContainText("needed at 21:00"); await expect(changes.getByRole("row", { name: /Juniper & Rye.*serves/ })).toContainText("needed at 16:30"); await shot(changes, "business-change");
  await expect(page.locator("#day")).toContainText("20:00"); await changes.getByRole("button", { name: "Change our day to fit" }).click(); await expect(page.locator("#day")).toContainText("18:30");
  await expect(changes).toContainText("20 guests chose trout"); await changes.getByRole("radio", { name: "20 to garden", exact: true }).check(); await changes.getByRole("button", { name: "Change their dinner" }).click();
  await expect(page.locator(".food")).toContainText("0 trout, 40 garden"); await expect(changes).toHaveCount(0); await expect(page.getByRole("region", { name: "Agreed with businesses" })).toContainText("These no longer fit"); await shot(page.getByRole("region", { name: "Agreed with businesses" }), "after-change");
});

test("a friend helps with pick-ups from their own phone, and the couple ends it", async ({ page, browser }) => {
  const { couple } = await agreed(); await signIn(page, couple); const mine = page.getByRole("region", { name: "Help with pick-ups" });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: couple.base });
  await mine.getByRole("button", { name: "Make a link" }).click(); await mine.getByRole("button", { name: "Copy link" }).click(); const link = await page.evaluate(() => navigator.clipboard.readText());
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage(); await phone.goto(link);
  await expect(phone.getByRole("heading", { name: "Noah, here are your pick-ups" })).toBeVisible(); await expect(phone.locator("main")).toContainText("Birmingham Airport"); await expect(phone.locator("body")).not.toContainText(/Budget|Guests and invitations|£/); await shot(phone.locator(".planning"), "pickup-helper");
  await phone.getByRole("button", { name: "Running late" }).first().click(); await expect(phone.getByRole("status")).toContainText("Saved.");
  await phone.getByRole("button", { name: "Ask the wedding coordinator" }).click(); await phone.getByLabel("Message").fill("What do I collect?"); await phone.getByRole("button", { name: "Send" }).click(); await expect(phone.getByRole("complementary")).toContainText(/people, \d+ step-free/);
  await page.reload(); await expect(mine).toContainText("running late by about 10 minutes"); await mine.getByRole("button", { name: "End now" }).click(); await expect(mine).toContainText("Ended by you");
  await phone.reload(); await expect(phone.getByRole("heading", { name: "Noah, here are your pick-ups" })).toHaveCount(0);
});
