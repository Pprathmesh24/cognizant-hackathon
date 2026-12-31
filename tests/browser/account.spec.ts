import { expect, type Page, test } from "@playwright/test";

/** Chrome's own virtual authenticator: a real passkey ceremony, without a finger. */
async function passkeys(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
}
const account = (p: Page) => p.getByRole("region", { name: "Your account" });

test("a demo is kept with a passkey, the partner joins, a preference is corrected, and it opens again after signing out", async ({ page, browser }) => {
  await passkeys(page);
  await page.goto("http://vow.localhost:8787/");
  await page.getByLabel("Your first name", { exact: true }).fill("Rae"); await page.getByLabel("Their first name").fill("Gus");
  await page.getByRole("button", { name: "Make our website" }).click();
  await page.getByRole("button", { name: "Keep this wedding" }).click();

  await expect(account(page)).toContainText("Sign in or create an account to keep this wedding.");
  expect(page.url()).not.toContain("keep="); // the link is out of the address
  await account(page).getByLabel("New here? Your first name").fill("Rae");
  await account(page).getByRole("button", { name: "Create an account" }).click();
  await expect(account(page).locator("pre")).toContainText(/(\w{5}-){3}\w{5}/);
  await account(page).getByRole("button", { name: "Keep this wedding" }).click();
  await expect(page.getByRole("region", { name: "Keep and share" })).toContainText("Rae, keeps this wedding");

  const memory = page.getByRole("region", { name: "What we remember" });
  await memory.getByLabel("Add a preference").fill("Candles, not fairy lights"); await memory.getByRole("button", { name: "Save preference" }).click();
  await memory.getByRole("button", { name: "Correct" }).click();
  await memory.getByLabel("Correct this preference").fill("Lanterns on the lake"); await memory.getByRole("button", { name: "Save preference" }).click();
  await expect(memory.locator("li", { hasText: "Lanterns on the lake" })).toBeVisible();
  await expect(memory.getByText("Earlier preferences, no longer used")).toBeVisible();

  // One invitation only: a second one would replace the first.
  const [reply] = await Promise.all([page.waitForResponse("**/api/partner/invite"), page.getByRole("button", { name: "Invite your partner" }).click()]);
  const invited = (await reply.json()).link as string;
  const other = await (await browser.newContext()).newPage(); await passkeys(other);
  await other.goto(invited);
  await account(other).getByLabel("New here? Your first name").fill("Gus"); await account(other).getByRole("button", { name: "Create an account" }).click();
  await account(other).getByRole("button", { name: "Join this wedding" }).click();
  await expect(other.getByRole("region", { name: "What we remember" })).toContainText("Lanterns on the lake");
  await other.context().close();

  await page.goto("http://vow.localhost:8787/");
  await account(page).getByRole("button", { name: "Sign out", exact: true }).click();
  await account(page).getByRole("button", { name: "Sign in", exact: true }).click();
  await account(page).getByRole("listitem").filter({ hasText: "Rae and Gus" }).getByRole("button", { name: "Open" }).click();
  await expect(page.getByRole("region", { name: "Keep and share" })).toContainText("Gus, second partner");
});
