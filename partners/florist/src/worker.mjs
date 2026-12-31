// Marrow & Stem: an optional, invented florist that offers only an MCP service. It is not one of the
// five built-in businesses, shares no code with them, and Vow has never heard of its tools.
const V = "2026-07-28", M = "io.modelcontextprotocol/";
const PRICE = { table_centre: 3800, bouquet: 12500, buttonhole: 950, arch: 42000 }, SEASON = { spring: ["ranunculus", "sweet pea", "narcissus"], summer: ["garden rose", "delphinium", "astrantia"], autumn: ["dahlia", "chrysanthemum", "rosehip"], winter: ["hellebore", "amaryllis", "ivy"] };
const count = (d, max) => ({ type: "integer", minimum: 0, maximum: max, description: d });
const TOOLS = {
  list_seasonal_stems: { title: "Flowers in season", description: "Which flowers are at their best in a season.", readOnly: true, input: { type: "object", properties: { season: { type: "string", enum: Object.keys(SEASON), description: "Time of year." } }, required: ["season"] },
    run: ({ season }) => ({ season, stems: SEASON[season] }) },
  quote_flowers: { title: "Flower quote", description: "A price for table centres, bouquets, buttonholes and an arch. Holds nothing.", readOnly: true, input: { type: "object", properties: { event_date: { type: "string", format: "date", description: "Day of the event." }, table_centres: count("How many tables.", 60), bouquets: count("How many bouquets.", 12), buttonholes: count("How many buttonholes.", 40), arch: { type: "boolean", description: "Include a flower arch." } }, required: ["event_date", "table_centres"] },
    run: async (a) => {
      const n = { table_centre: a.table_centres, bouquet: a.bouquets ?? 0, buttonhole: a.buttonholes ?? 0, arch: a.arch ? 1 : 0 };
      const lines = Object.entries(n).filter(([, c]) => c).map(([k, c]) => ({ item: k.replace("_", " "), number: c, total: `£${((PRICE[k] * c) / 100).toFixed(2)}` }));
      if (!lines.length) throw new Error("Ask for at least one arrangement.");
      return { quote: await ref("MS", { event_date: a.event_date, ...n }), event_date: a.event_date, lines, total: `£${(Object.entries(n).reduce((t, [k, c]) => t + PRICE[k] * c, 0) / 100).toFixed(2)}`, valid_days: 14, simulated: true };
    } },
  request_visit: { title: "Ask for a studio visit", description: "Asks for a simulated studio visit on a day.", readOnly: false, input: { type: "object", properties: { day: { type: "string", format: "date", description: "Preferred day." }, people: { type: "integer", minimum: 1, maximum: 6, description: "How many people." } }, required: ["day", "people"] },
    run: async (a) => ({ visit: await ref("VISIT", a), ...a, simulated: true }) },
};
const ref = async (p, v) => `${p}-${[...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(v))))].slice(0, 4).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const wrong = (s, a) => { if (!a || typeof a !== "object") return "arguments"; for (const k of Object.keys(a)) if (!s.properties[k]) return k; for (const k of s.required) if (a[k] === undefined) return k;
  for (const [k, v] of Object.entries(a)) { const p = s.properties[k]; if (p.enum ? !p.enum.includes(v) : p.type === "integer" ? !Number.isInteger(v) || v < p.minimum || v > p.maximum : p.type === "boolean" ? typeof v !== "boolean" : typeof v !== "string" || (p.format === "date" && !/^\d{4}-\d\d-\d\d$/.test(v))) return k; } return null; };

export default {
  async fetch(q) {
    const url = new URL(q.url), send = (status, body) => new Response(body && JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    if (url.pathname !== "/mcp") return new Response("Marrow & Stem, an invented florist for a demonstration. Its MCP service is at /mcp.\n", { status: url.pathname === "/" ? 200 : 404 });
    if (q.method !== "POST") return send(405);
    const m = await q.json().catch(() => null), id = m?.id ?? null, fail = (status, code, message, data) => send(status, { jsonrpc: "2.0", id, error: { code, message, data } });
    if (m?.jsonrpc !== "2.0" || typeof m.method !== "string") return fail(400, -32600, "Send one JSON-RPC message.");
    if (id === null) return send(202);
    const v = q.headers.get("mcp-protocol-version");
    if (!v || v !== m.params?._meta?.[`${M}protocolVersion`] || q.headers.get("mcp-method") !== m.method) return fail(400, -32020, "The headers and the message do not match.");
    if (v !== V) return fail(400, -32022, "That version is not supported.", { supported: [V], requested: v });
    const done = (result) => send(200, { jsonrpc: "2.0", id, result: { resultType: "complete", ...result } });
    if (m.method === "server/discover") return done({ supportedVersions: [V], capabilities: { tools: {} }, ttlMs: 3600000, cacheScope: "public", _meta: { [`${M}serverInfo`]: { name: "marrow-and-stem", title: "Marrow & Stem", version: "1.0.0" } } });
    if (m.method === "tools/list") return done({ ttlMs: 300000, cacheScope: "public", tools: Object.entries(TOOLS).map(([name, t]) => ({ name, title: t.title, description: t.description, inputSchema: t.input, annotations: { readOnlyHint: t.readOnly, destructiveHint: false } })) });
    if (m.method !== "tools/call") return fail(404, -32601, "There is no such method.");
    const t = Object.hasOwn(TOOLS, m.params.name) ? TOOLS[m.params.name] : null, a = m.params.arguments ?? {};
    if (!t) return fail(400, -32602, "There is no such tool.");
    const bad = wrong(t.input, a);
    try { if (bad) throw new Error(`Check this field: ${bad}.`); const r = await t.run(a); return done({ content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r, isError: false }); }
    catch (e) { return done({ content: [{ type: "text", text: e.message }], isError: true }); }
  },
};
