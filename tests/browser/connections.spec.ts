import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

/** Scripted answers, a real browser, real consent windows. "Google" here is the local stand-in. */
mkdirSync("reports/screens", { recursive: true });
const shot = (p: Page, n: string) => p.screenshot({ path: `reports/screens/${n}.png`, fullPage: false });
const start = async (page: Page, a: string, b: string) => { await page.goto("http://vow.localhost:8787/"); await page.getByLabel("Your first name", { exact: true }).fill(a); await page.getByLabel("Their first name").fill(b); await page.getByRole("button", { name: "Make our website" }).click(); await expect(page.getByRole("button", { name: "Keep this wedding" })).toBeVisible(); };
const panel = (p: Page) => p.getByRole("region", { name: "Connected services" });

test("a service nobody here has seen: added with the plus button, drafted by the adviser, approved, used, and disconnected", async ({ page }) => {
  await start(page, "Noor", "Eli");
  await expect(panel(page)).toContainText("Nothing is connected."); await expect(page.locator("body")).not.toContainText(/flower quote|florist|bouquet/i);
  await panel(page).getByRole("button", { name: "Connect a service" }).click();
  const dialog = page.getByRole("dialog", { name: "Connect a service" });
  await expect(dialog).toContainText("A disposable demo can't hold access to Google."); // no false "connected"
  await dialog.getByRole("textbox", { name: "Address" }).fill("http://florist.localhost:8792/mcp"); await dialog.getByLabel(/Vow's server may contact/).check(); await dialog.getByRole("button", { name: "See what it offers" }).click();
  await expect(panel(page)).toContainText("Marrow & Stem"); await expect(panel(page)).toContainText("Not in use yet"); await shot(page, "service-found");

  await panel(page).getByRole("button", { name: "Ask the assistant to draft it" }).click();
  await expect(panel(page).getByRole("heading", { name: "Marrow & Stem helper" })).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  await panel(page).getByRole("button", { name: "Approve and switch on" }).click(); await expect(panel(page)).toContainText("Connected.");
  await panel(page).getByRole("button", { name: "See the network before and after" }).click();
  const diff = page.getByRole("dialog", { name: "Agent network, before and after" }); await expect(diff.locator("pre").nth(1)).toContainText("website_ext_"); await expect(diff.locator("pre").first()).not.toContainText("website_ext_"); await shot(page, "network-before-after"); await diff.getByRole("button", { name: "Close" }).click();

  const networks = await page.evaluate(async () => { const s = await (await fetch("/api/state")).json(); return (await fetch(`/api/service/compare?id=${s.outside[0].id}`)).json(); });
  mkdirSync("reports/networks", { recursive: true }); for (const k of ["before", "after"]) writeFileSync(`reports/networks/florist-${k}.network.json`, JSON.stringify(networks[k], null, 2));
  const form = page.getByRole("region", { name: "Marrow & Stem" }); await form.getByLabel("What would you like?").selectOption({ label: "Flower quote" });
  await form.getByLabel(/Event date/).fill("2027-06-12"); await form.getByLabel(/Table centres/).fill("10"); await form.getByRole("button", { name: "Ask Marrow & Stem" }).click();
  await expect(form).toContainText("£380.00"); await shot(page, "service-quote");
  await form.getByLabel("What would you like?").selectOption({ label: "Ask for a studio visit" }); await form.getByLabel(/^Day/).fill("2027-03-04"); await form.getByLabel(/People/).fill("2"); await form.getByRole("button", { name: "Ask Marrow & Stem" }).click();
  const ask = page.getByRole("dialog", { name: /Ask for a studio visit/ }); await expect(ask).toContainText("people: 2"); await ask.getByRole("button", { name: "Yes, send this" }).click(); await expect(form).toContainText("VISIT-");

  // The assistant is still open from the draft.
  await page.getByLabel("Message").fill('Get a flower quote: {"event_date":"2027-06-12","table_centres":5}'); await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("complementary")).toContainText("£190.00", { timeout: 30_000 }); await shot(page, "service-agent-quote"); await page.getByRole("button", { name: "Close", exact: true }).click();
  await panel(page).getByRole("button", { name: "Disconnect" }).click(); await expect(panel(page)).toContainText("Nothing is connected.");
  expect(await page.evaluate(async () => (await fetch("/wedding.network.json")).text())).not.toContain("ext_");
});

test("Google, by the local stand-in: both partners' calendars, a tasting in each, a file and the budget", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const passkeys = async (p: Page) => { const c = await p.context().newCDPSession(p); await c.send("WebAuthn.enable"); await c.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } }); };
  const account = (p: Page) => p.getByRole("region", { name: "Your account" }), join = async (p: Page, name: string, then: string) => { await account(p).getByLabel("New here? Your first name").fill(name); await account(p).getByRole("button", { name: "Create an account" }).click(); await account(p).getByRole("button", { name: then }).click(); await expect(p.getByRole("region", { name: "Keep and share" })).toBeVisible(); };
  const google = async (p: Page, name: string, who: string) => { await panel(p).getByRole("button", { name: "Connect a service" }).click(); await p.getByRole("button", { name: `Connect ${name}` }).click(); await expect(p.getByRole("heading", { name: "Local stand-in for Google" })).toBeVisible(); await p.getByRole("combobox").selectOption(who); await p.getByRole("button", { name: "Allow" }).click(); await expect(panel(p)).toContainText(name); await expect(panel(p)).toContainText("not Google"); expect(p.url()).not.toMatch(/code=|state=|#connect/); };
  await passkeys(page); await start(page, "Bea", "Max"); await page.getByRole("button", { name: "Keep this wedding" }).click(); await join(page, "Bea", "Keep this wedding");
  const link = await page.evaluate(async () => (await (await fetch("/api/partner/invite", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()).link as string);
  const other = await (await browser.newContext()).newPage(); await passkeys(other); await other.goto(link); await join(other, "Max", "Join this wedding");
  await google(page, "Google Calendar", "one@example.com"); await google(other, "Google Calendar", "two@example.com"); await other.context().close(); await page.reload();

  // The caterer is asked by the wedding's assistant, and confirms in its own window.
  await page.evaluate(async () => { const { key } = await (await fetch("http://juniper.localhost:8790/.well-known/partner-key.json")).json(); await fetch("/api/vendor", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ site_url: "http://juniper.localhost:8790/", network: "juniper_and_rye", name: "Juniper & Rye", purpose: "catering", public_key: key }) }); }); await page.reload();
  const tasting = page.getByRole("region", { name: "Menu tasting" }); await tasting.getByRole("button", { name: "Ask for tasting times" }).click();
  await page.getByRole("button", { name: "Contact them", exact: true }).click();
  await expect(tasting).toContainText(/offered \d+ times/, { timeout: 30_000 }); await page.getByRole("button", { name: "Close", exact: true }).click();
  await tasting.getByRole("button", { name: "Find times that suit us both" }).click(); await expect(tasting).toContainText("Bea and Max are both free"); await shot(page, "tasting-times");

  const pick = tasting.getByRole("listitem").first(), said = await pick.textContent(); await pick.getByRole("button", { name: "Ask to book this" }).click();
  await page.getByRole("button", { name: "Contact them", exact: true }).click();
  const popup = page.waitForEvent("popup"); await page.getByRole("dialog", { name: /^Confirm with/ }).getByRole("button").first().click(); const w = await popup;
  await expect(w.locator("body")).toContainText("Book this tasting?"); await w.getByRole("button", { name: /^Confirm/ }).click();
  await expect(tasting).toContainText(/Code TASTE-\w{8}/, { timeout: 30_000 }); await expect(tasting).toContainText(said!.split(" at ")[0]!); await page.getByRole("button", { name: "Close", exact: true }).click();
  await tasting.getByRole("button", { name: "Add it to our calendars" }).click(); const add = page.getByRole("dialog", { name: /wedding calendars/ }); await expect(add).toContainText("No invitations are sent"); await shot(page, "calendar-review"); await add.getByRole("button", { name: "Yes, add it" }).click();
  await expect(tasting).toContainText("Bea's calendar: added. Max's calendar: added.");
  await tasting.getByRole("button", { name: "Add it to our calendars" }).click(); await add.getByRole("button", { name: "Yes, add it" }).click(); await expect(tasting).toContainText("Bea's calendar: already there");

  await google(page, "Google Drive", "one@example.com"); const files = page.getByRole("region", { name: "Wedding files" }); await files.getByRole("button", { name: "Make this folder" }).click();
  await files.getByLabel("File", { exact: true }).setInputFiles({ name: "Invitation.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") }); await files.getByLabel("It is a").selectOption("invitation"); await files.getByRole("button", { name: /^Add to/ }).click(); await expect(files).toContainText("Invitation.png is in Invitations.");
  await google(page, "Google Sheets", "one@example.com"); await page.getByRole("button", { name: "Make the budget spreadsheet" }).click(); await page.getByRole("button", { name: "Make it", exact: true }).click(); await expect(page.locator(".sheet")).toContainText("Both match."); await shot(page, "connected-services");
  await panel(page).getByRole("listitem").filter({ hasText: "Google Sheets" }).getByRole("button", { name: "Disconnect" }).click(); await expect(panel(page)).toContainText("Anything already saved in Google stays there.");
});

test("a service that changes is paused, the likely repair is shown, and it works again only after the couple approves", async ({ page }) => {
  // @ts-expect-error plain JavaScript fixture
  const { changingService } = await import("../fixtures/changing-service.mjs"), service = await changingService();
  try {
    await start(page, "Ida", "Lou"); await panel(page).getByRole("button", { name: "Connect a service" }).click(); const dialog = page.getByRole("dialog", { name: "Connect a service" });
    await dialog.getByRole("textbox", { name: "Address" }).fill(service.url); await dialog.getByLabel(/Vow's server may contact/).check(); await dialog.getByRole("button", { name: "See what it offers" }).click();
    await panel(page).getByRole("button", { name: "Draft a helper" }).click(); await panel(page).getByRole("button", { name: "Approve and switch on" }).click(); await expect(panel(page)).toContainText("Connected.");
    const form = page.getByRole("region", { name: "Marrow & Stem" }), ask = async (field: RegExp) => { await form.getByLabel(/Event date/).fill("2027-06-12"); await form.getByLabel(field).fill("10"); await form.getByRole("button", { name: "Ask Marrow & Stem" }).click(); };
    await form.getByLabel("What would you like?").selectOption({ label: "Flower quote" }); await ask(/Table centres/); await expect(form).toContainText("£380.00"); service.breakIt();
    for (const says of [/answered with an error/, /answered with an error/, /changed what it does/]) { const done = page.waitForResponse((r) => /\/api\/act\/ext_/.test(r.url())); await form.getByRole("button", { name: "Ask Marrow & Stem" }).click(); await done; await expect(form.getByRole("status")).toContainText(says); }
    await page.reload(); await expect(panel(page)).toContainText("“Flower quote” is now “Price flower arrangements”."); await expect(panel(page)).toContainText("Gone: Flower quote"); await expect(form).toHaveCount(0); await panel(page).scrollIntoViewIfNeeded(); await shot(page, "service-repair");
    await expect(panel(page).getByRole("checkbox", { name: /Price flower arrangements/ })).toBeChecked(); await panel(page).getByRole("button", { name: "Draft a helper" }).click(); await expect(form).toHaveCount(0);
    await panel(page).getByRole("button", { name: "Approve and switch on" }).click(); await expect(form).toBeVisible(); await form.getByLabel("What would you like?").selectOption({ label: "Price flower arrangements" }); await ask(/Centrepieces/); await expect(form).toContainText("£380.00");
  } finally { service.close(); }
});
