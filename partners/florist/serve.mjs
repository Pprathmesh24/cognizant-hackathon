// Runs the same Worker code locally, without Cloudflare: node partners/florist/serve.mjs [port]
import http from "node:http";
import worker from "./src/worker.mjs";
const port = Number(process.argv[2] ?? process.env.PORT ?? 8792);
http.createServer(async (q, r) => {
  const parts = []; for await (const p of q) parts.push(p);
  const answer = await worker.fetch(new Request(`http://${q.headers.host}${q.url}`, { method: q.method, headers: q.headers, ...(parts.length ? { body: Buffer.concat(parts) } : {}) }));
  r.writeHead(answer.status, Object.fromEntries(answer.headers)); r.end(Buffer.from(await answer.arrayBuffer()));
}).listen(port, "127.0.0.1", () => console.log(`Marrow & Stem: http://florist.localhost:${port}/mcp`));
