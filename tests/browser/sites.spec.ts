import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { sharingSite } from "../fixtures/sharing-site.mjs";

/** Another agentic site's shared tools, bound without a line of code about that site. Real browser, official bridge, scripted model. */
const panel = (p: Page) => p.getByRole("region", { name: "Connected services" });
const start = async (page: Page) => { await page.goto("http://vow.localhost:8787/"); await page.getByLabel("Your first name", { exact: true }).fill("Noor"); await page.getByLabel("Their first name").fill("Eli"); await page.getByRole("button", { name: "Make our website" }).click(); await expect(panel(page)).toContainText("Nothing is connected."); };
const add = async (page: Page, url: string) => {
  await panel(page).getByRole("button", { name: "Connect a service" }).click(); const d = page.getByRole("dialog", { name: "Connect a service" });
  await d.getByLabel("What is at this address?").selectOption("site"); await d.getByRole("textbox", { name: "Address" }).fill(url); await d.getByLabel(/may contact this address/).check(); await d.getByRole("button", { name: "See what it offers" }).click(); return d;
};

test("an unfamiliar site's shared tool: found, drafted, approved, used by form and by assistant, changed, and removed", async ({ page }) => {
  const site = await sharingSite(); test.setTimeout(90_000);
  try {
    await start(page); const wanted: string[] = []; page.on("request", (r) => { if (r.url().startsWith(site.url)) wanted.push(r.url()); });
    const before = await page.evaluate(async () => (await fetch("/wedding.network.json")).text()); expect(before).not.toContain("ext_"); expect(wanted).toEqual([]);
    await add(page, site.url); await expect(panel(page)).toContainText("Bright Hire"); await expect(panel(page)).toContainText("Not in use yet");
    await expect(panel(page)).toContainText("Estimate power draw"); await panel(page).getByText("1 not usable").click(); await expect(panel(page)).toContainText("holdGenerator: it can change something there");
    expect(await page.evaluate(async () => (await fetch("/wedding.network.json")).text())).toBe(before); // looking changes nothing
    await panel(page).getByRole("button", { name: "Draft a helper" }).click(); await expect(panel(page)).toContainText("Your browser asks"); expect(site.seen).toEqual([]);
    await panel(page).getByRole("button", { name: "Approve and switch on" }).click(); await expect(panel(page)).toContainText("Connected.");
    const nets = await page.evaluate(async () => { const s = await (await fetch("/api/state")).json(); return { ...(await (await fetch(`/api/service/compare?id=${s.outside[0].id}`)).json()), manifest: await (await fetch("/agent-manifest.json")).json() }; });
    mkdirSync("reports/networks", { recursive: true }); for (const k of ["before", "after"]) writeFileSync(`reports/networks/site-tools-${k}.network.json`, JSON.stringify(nets[k], null, 2));
    expect(JSON.stringify(nets.before)).toBe(JSON.stringify(JSON.parse(before))); expect(JSON.stringify(nets.after)).toMatch(/website_ext_[a-z]{4}_estimate_power_draw/); expect(nets.manifest.allowed_peers).toContain(new URL(site.url).origin);

    const form = page.getByRole("region", { name: "Bright Hire" }), ask = page.getByRole("dialog", { name: /Estimate power draw/ });
    const fill = async () => { await form.getByLabel("fridge").check(); await form.getByLabel("urn").check(); await form.getByLabel(/^Supply/).selectOption("domestic"); await form.getByRole("button", { name: "Ask Bright Hire" }).click(); };
    await fill(); await expect(ask).toContainText("equipment: fridge, urn"); await expect(ask).toContainText("nothing else about your wedding"); await ask.getByRole("button", { name: "Don't do this" }).click(); expect(site.seen).toEqual([]); // refused before contact
    await form.getByRole("button", { name: "Ask Bright Hire" }).click(); await ask.getByRole("button", { name: "Yes, send this" }).click(); await expect(form).toContainText("2800"); await expect(form).toContainText("we have not checked it");
    expect(site.seen).toEqual([{ args: { equipment: ["fridge", "urn"], supply: "domestic" }, slyData: {} }]); expect(await form.locator("b").count()).toBe(0); // shown as text, never as markup

    await page.getByRole("button", { name: /^Ask the wedding/ }).click(); await page.getByLabel("Message").fill('Work out the power draw: {"equipment":["amplifier"],"supply":"generator"}'); await page.getByRole("button", { name: "Send", exact: true }).click();
    const said = page.getByRole("dialog", { name: /Estimate power draw/ }); await expect(said).toContainText("equipment: amplifier", { timeout: 30_000 }); await said.getByRole("button", { name: "Go ahead" }).click();
    await expect(page.getByRole("complementary")).toContainText("1200", { timeout: 30_000 }); await page.getByRole("button", { name: "Close", exact: true }).click(); expect(site.seen).toHaveLength(2);

    // It changes. The next use is stopped before anything is sent, and the helper stays off until the couple agrees again.
    site.become("v2"); await form.getByRole("button", { name: "Ask Bright Hire" }).click(); await ask.getByRole("button", { name: "Yes, send this" }).click(); await expect(panel(page)).toContainText("has changed what it does"); expect(site.seen).toHaveLength(2);
    await page.reload(); await expect(panel(page)).toContainText("Paused, because it changed"); await expect(panel(page)).toContainText("“Estimate power draw” is now “Power budget”"); expect(await page.evaluate(async () => (await fetch("/wedding.network.json")).text())).toBe(before);
    await panel(page).getByRole("button", { name: "Draft a helper" }).click(); await panel(page).getByRole("button", { name: "Approve and switch on" }).click(); await expect(panel(page)).toContainText("Connected.");
    // It goes away. The page says so, and everything else works.
    site.become("down"); await form.getByLabel("lights").check(); await form.getByLabel(/^Source/).selectOption("domestic"); await form.getByRole("button", { name: "Ask Bright Hire" }).click(); await page.getByRole("dialog", { name: /Power budget/ }).getByRole("button", { name: "Yes, send this" }).click(); await expect(form).toContainText("could not be reached", { timeout: 20_000 });
    await panel(page).getByRole("button", { name: "Disconnect" }).click(); await expect(panel(page)).toContainText("Nothing is connected."); expect(await page.evaluate(async () => (await fetch("/wedding.network.json")).text())).toBe(before);
    expect((await page.evaluate(async () => (await fetch("/agent-manifest.json")).json())).allowed_peers).not.toContain(new URL(site.url).origin);
  } finally { site.close(); }
});

test("a site that is not agentic, or sends us elsewhere, is refused before anything is added", async ({ page }) => {
  const site = await sharingSite();
  try {
    await start(page); site.become("elsewhere"); const d = await add(page, site.url); await expect(d).toContainText("points to another site");
    await d.getByRole("textbox", { name: "Address" }).fill("http://florist.localhost:8792/"); await d.getByRole("button", { name: "See what it offers" }).click(); await expect(d).toContainText("does not publish itself as an agentic site");
    await d.getByRole("button", { name: "Close" }).click(); await expect(panel(page)).toContainText("Nothing is connected.");
  } finally { site.close(); }
});
