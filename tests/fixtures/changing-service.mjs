// The florist's own code with a switch: after "break", it behaves like a new version whose main tool and one field have new names.
import http from "node:http";
import florist from "../../partners/florist/src/worker.mjs";
export async function changingService() {
  let changed = false; const calls = { asked: 0, listed: 0 };
  const swap = (t) => t.replaceAll("quote_flowers", "price_arrangements").replaceAll("table_centres", "centrepieces").replaceAll("Flower quote", "Price flower arrangements"), back = (t) => t.replaceAll("price_arrangements", "quote_flowers").replaceAll("centrepieces", "table_centres");
  const s = http.createServer(async (q, r) => {
    const parts = []; for await (const p of q) parts.push(p); let text = Buffer.concat(parts).toString(); const m = JSON.parse(text || "{}"); if (m.method === "tools/call") calls.asked++; if (m.method === "tools/list") calls.listed++;
    // The new version has never heard of the old name.
    if (changed) text = text.includes("quote_flowers") ? text.replaceAll("quote_flowers", "no_longer_here") : back(text);
    const headers = { ...q.headers }; if (changed && headers["mcp-name"]) headers["mcp-name"] = JSON.parse(text).params.name;
    const a = await florist.fetch(new Request(`http://x${q.url}`, { method: q.method, headers, ...(text ? { body: text } : {}) })), out = await a.text(), h = Object.fromEntries(a.headers); delete h["content-length"]; r.writeHead(a.status, h); r.end(changed ? swap(out) : out);
  });
  await new Promise((d) => s.listen(0, "127.0.0.1", d));
  return { url: `http://127.0.0.1:${s.address().port}/mcp`, host: `127.0.0.1:${s.address().port}`, calls, breakIt: () => (changed = true), close: () => { s.closeAllConnections(); s.close(); } };
}
