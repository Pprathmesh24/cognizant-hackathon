import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import { expect, test } from "@playwright/test";
import { newWedding } from "../api/helpers.ts";

test("someone lets their own assistant read the wedding, sees what it may read, and ends it", async ({ page }) => {
  // Stands for an assistant's website. Not Claude: that needs a public https address.
  let doc = ""; const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": q.url === "/client.json" ? "application/json" : "text/html" }); r.end(q.url === "/client.json" ? doc : "<h1>Back at the assistant</h1>"); });
  await new Promise<void>((d) => server.listen(0, "127.0.0.1", d));
  const site = `http://127.0.0.1:${(server.address() as { port: number }).port}`, client = `${site}/client.json`, redirect = `${site}/callback`;
  doc = JSON.stringify({ client_id: client, client_name: "Test Assistant", redirect_uris: [redirect], token_endpoint_auth_method: "none" });
  try {
    const { couple, origin } = await newWedding("Asha", "Tom"), verifier = randomBytes(32).toString("base64url");
    const ask = `${origin}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: client, redirect_uri: redirect, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", resource: `${origin}/mcp`, state: "s1" })}`;
    await page.goto(ask); await expect(page.getByRole("heading")).toHaveText("Sign in to your wedding first"); // the address alone gives nothing
    await page.context().addCookies([...couple.cookies].map(([name, value]) => ({ name, value, url: origin })));
    await page.goto(ask); await expect(page.getByRole("heading")).toHaveText("Let Test Assistant read your wedding plans?"); await expect(page.locator("body")).toContainText("can change nothing"); await page.screenshot({ path: "reports/screens/assistant-consent.png" });
    const budget = page.getByLabel(/budget/i); await budget.uncheck(); await page.getByRole("button", { name: "Allow", exact: true }).click(); await expect(page.getByRole("heading")).toHaveText("Back at the assistant");
    const code = new URL(page.url()).searchParams.get("code")!, token = async (body: Record<string, string>) => (await fetch(`${origin}/oauth/token`, { method: "POST", body: new URLSearchParams({ client_id: client, ...body }) })).json() as Promise<any>;
    const { access_token } = await token({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect, resource: `${origin}/mcp` });
    const list = async () => { const r = await fetch(`${origin}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${access_token}`, "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/list" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }) }); return { status: r.status, text: await r.text() }; };
    const tools = await list(); expect(tools.status).toBe(200); expect(tools.text).toContain("meal"); expect(tools.text).not.toMatch(/"name":"[^"]*budget/);
    await page.goto(`${origin}/`); const mine = page.getByRole("region", { name: "Assistants that can read this wedding" }); await expect(mine).toContainText("Test Assistant"); await expect(mine).toContainText("Can read");
    await mine.getByRole("button", { name: /End/ }).click(); await expect(mine).toContainText("Access has ended"); expect((await list()).status).toBe(401);
  } finally { server.closeAllConnections(); server.close(); }
});
