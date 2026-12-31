// Uses the shared tools of two real agentic sites that other people built, from a local wedding.
// Run by hand: it needs the internet, so it is not part of `npm run verify`. Everything sent is
// invented and about nobody. Nothing is written anywhere on either site, and no model is asked.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { startStack } from "./stack.mjs";

const root = new URL("../", import.meta.url).pathname, checks = [], record = [], pass = (site, what, ok, detail = "") => { checks.push({ site, what, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${site}: ${what}${detail ? `  ${detail}` : ""}`); };
const SITES = [
  { url: "https://everyone-eats-table.netlify.app/", tool: "check_dish", message: "Check a dish", cases: [
    { args: { avoid: ["sesame"], diet: "vegan", contains: ["sesame"], dishDiet: "vegan" }, expect: (a) => a.status === "conflict" },
    { args: { avoid: ["sesame"], diet: "vegan", contains: [], dishDiet: "vegan" }, expect: (a) => a.status === "unconfirmed" },
  ] },
  { url: "https://lingo-bridge-271272218381.us-central1.run.app/", tool: "get_supported_languages", message: "List the languages", cases: [{ args: {}, expect: (a) => a.supportedLanguages?.some((l) => l.code === "fr" || /French/i.test(JSON.stringify(l))) }] },
];
const { stop } = await startStack({ fresh: true }); let browser;
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "chrome" }); const page = await (await browser.newContext()).newPage(); page.setDefaultTimeout(30_000);
  const get = (path) => page.evaluate(async (p) => { const r = await fetch(p); return r.json(); }, path), panel = page.getByRole("region", { name: "Connected services" });
  await page.goto("http://vow.localhost:8787/"); await page.getByLabel("Your first name", { exact: true }).fill("Noor"); await page.getByLabel("Their first name").fill("Eli"); await page.getByRole("button", { name: "Make our website" }).click(); await panel.waitFor();
  const original = JSON.stringify(await get("/wedding.network.json"));
  for (const s of SITES) {
    const origin = new URL(s.url).origin, host = new URL(s.url).host, asked = [], note = (r) => { if (r.url().startsWith(origin)) asked.push(new URL(r.url()).pathname); }; page.on("request", note);
    pass(host, "nothing is contacted before the couple adds it", asked.length === 0);
    await panel.getByRole("button", { name: "Connect a service" }).click(); const d = page.getByRole("dialog", { name: "Connect a service" });
    await d.getByLabel("What is at this address?").selectOption("site"); await d.getByRole("textbox", { name: "Address" }).fill(s.url); await d.getByLabel(/may contact this address/).check(); await d.getByRole("button", { name: "See what it offers" }).click();
    await panel.getByText("Not in use yet").or(d.getByRole("alert")).first().waitFor();
    const found = (await get("/api/state")).outside.find((o) => o.host === host), tool = found?.tools.find((t) => t.remote === s.tool);
    pass(host, `its shared tool ${s.tool} is read through its own bridge`, tool, found ? `${found.tools.length} usable, ${found.refused.length} refused` : await d.getByRole("alert").textContent().catch(() => "")); if (!tool) { page.off("request", note); continue; }
    await panel.getByRole("button", { name: "Draft a helper" }).click(); await panel.getByRole("button", { name: "Approve and switch on" }).click(); await panel.getByText("Connected.").waitFor();
    const nets = await get(`/api/service/compare?id=${found.id}`), form = page.getByRole("region", { name: found.name });
    pass(host, "the network gains one agent and one tool after approval", !JSON.stringify(nets.before).includes(tool.name) && JSON.stringify(nets.after).includes(`website_${tool.name}`));

    // The assistant's own path, with a scripted model choosing the tool. The visitor's answer and the site's answer are real.
    const ask = async (args, agree) => {
      await page.evaluate(() => { window.__answers = []; }); const dialog = page.getByRole("dialog", { name: new RegExp(tool.title, "i") });
      if (!(await page.getByLabel("Message").count())) await page.getByRole("button", { name: /^Ask the wedding/ }).click();
      const replies = await page.locator(".turn.agent:not(:has(.working)), .turn.problem").count();
      await page.getByLabel("Message").fill(`${s.message}: ${JSON.stringify(args)}`); await page.getByRole("button", { name: "Send", exact: true }).click(); await dialog.waitFor();
      const shown = await dialog.locator("ul").first().innerText(), contacted = asked.length; await dialog.getByRole("button", { name: agree ? "Go ahead" : "Don't do this" }).click();
      await page.waitForFunction((n) => document.querySelectorAll(".turn.agent:not(:has(.working)), .turn.problem").length > n && !document.querySelector(".working"), replies);
      return { shown, contacted, reply: await page.locator(".turn").last().innerText() };
    };
    const quiet = asked.length, no = await ask(s.cases[0].args, false); pass(host, "saying no contacts nobody", asked.length === quiet && no.contacted === quiet);
    for (const c of s.cases) {
      // The same call by the page's own route, to read the exact answer.
      const answer = await page.evaluate(async ({ name, args }) => {
        const engine = window.__vow.engine, scope = { base: engine.top.base, network: "wedding" }, entry = [...engine.actions.entries.values()].find((e) => e.name === name && e.network === scope.network) ?? [...engine.actions.entries.values()].find((e) => e.name === name);
        return new Promise((resolve, reject) => { setTimeout(() => reject(new Error("no answer")), 40_000); Promise.resolve(entry.execute(args, { requestId: crypto.randomUUID() })).then(resolve, reject); const press = setInterval(() => { const b = [...document.querySelectorAll("dialog button, [role=dialog] button")].find((x) => x.textContent === "Go ahead"); if (b) { clearInterval(press); b.click(); } }, 100); });
      }, { name: tool.name, args: c.args });
      pass(host, `a real answer to ${JSON.stringify(c.args).slice(0, 90)}`, answer.ok && c.expect(answer.answer), JSON.stringify(answer.answer ?? answer.reason).slice(0, 150)); record.push({ site: host, tool: s.tool, sent: c.args, answer });
    }
    const yes = await ask(s.cases[0].args, true); pass(host, "the assistant uses it after a person agrees", yes.contacted < asked.length, yes.reply.slice(0, 120)); await page.getByRole("button", { name: "Close", exact: true }).click(); await form.waitFor();
    const events = (await get("/api/state")).events.filter((e) => e.kind === "service_used"); pass(host, "our record names the tool and keeps no question or answer", events.length > 0 && events.every((e) => !/sesame|supportedLanguages/.test(JSON.stringify(e))));
    await panel.getByRole("button", { name: "Disconnect" }).click(); await panel.getByText("Nothing is connected.").waitFor(); const after = asked.length;
    const gone = await page.evaluate(async (name) => (await fetch(`/api/act/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json(), tool.name);
    pass(host, "disconnecting removes it and restores the network exactly", gone.ok === false && asked.length === after && JSON.stringify(await get("/wedding.network.json")) === original, `${gone.reason} ${asked.length - after} further requests, network ${JSON.stringify(await get("/wedding.network.json")) === original ? "as before" : "different"}`);
    record.push({ site: host, network_before: nets.before, network_after: nets.after, contacted_paths: [...new Set(asked)] }); page.off("request", note);
  }
} catch (e) { pass("run", "finished", false, e.message); } finally { await browser?.close(); stop(); }
mkdirSync(`${root}reports`, { recursive: true }); writeFileSync(`${root}reports/interop.json`, JSON.stringify({ at: new Date().toISOString(), command: "npm run test:interop", where: "local wedding, real outside sites over HTTPS", model: "scripted fixture chose the tool; the sites' answers are real", data: "invented, about nobody", checks, record }, null, 2));
process.exit(checks.every((c) => c.ok) ? 0 : 1);
