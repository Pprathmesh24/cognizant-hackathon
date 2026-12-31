import { expect, it } from "vitest";
import { connectCaterer, newWedding, open } from "./helpers.ts";

it("looks through what the wedding has before anything new is suggested, and respects what is settled", async () => {
  const w = await newWedding("Ida", "Lou"), ask = async (need: string) => w.couple.act("find_help", { need });
  const none = await ask("a string quartet for the drinks"); expect(none).toMatchObject({ ok: true, found: [], settled: [] }); expect(none.next).toMatch(/handle it themselves/);
  expect((await ask("someone to take photographs")).found.map((f: any) => f.name)).toContain("Fox and Fern");
  expect((await ask("hotel rooms for guests")).found.map((f: any) => f.name)).toContain("Lantern Rooms");
  expect((await ask("a caterer for the food")).found.some((f: any) => /Juniper/.test(f.name))).toBe(false); await connectCaterer(w.couple); expect((await ask("a caterer for the food")).found.some((f: any) => /Juniper/.test(f.name))).toBe(true);
  await w.couple.post("/api/suggestion", { keys: ["arrivals"], choice: "external" }); expect((await ask("coaches from the airport")).settled[0]).toMatch(/handled elsewhere/);
  const { client } = await open((await w.couple.post("/api/invite", { guest: "g001" })).link); expect((await client.act("find_help", { need: "hotel" })).ok).toBe(false);
});

it("keeps the server's side of a site's shared tools closed to everyone but the couple, and needs the site's own files", async () => {
  const w = await newWedding("Ida", "Lou"), { client: guest } = await open((await w.couple.post("/api/invite", { guest: "g001" })).link), url = "http://juniper.localhost:8790/";
  for (const path of ["/api/service/site", "/api/service/visited"]) expect((await guest.post(path, { url, consent: true, catalog: [] })).ok).toBe(false);
  expect((await w.couple.post("/api/service/site", { url })).reason).toMatch(/Agree first/);
  const place = await w.couple.post("/api/service/site", { url, consent: true }); expect(place).toMatchObject({ ok: false, code: "read_site", bridge: `${url}bridge/action-bridge.html` }); expect((await w.couple.state()).outside).toEqual([]);
  const catalog = [{ name: "list_menus", description: "Menus.", effect: "read", availability: "bridge", inputSchema: { type: "object", properties: {} } }];
  const made = await w.couple.post("/api/service/site", { url, consent: true, catalog }); expect(made.ok).toBe(true); expect((await w.couple.post("/api/service/site", { url: `${url}juniper_and_rye`, consent: true, catalog })).reason).toMatch(/already on your list/);
  expect((await w.couple.post("/api/service/visited", { id: made.id, tool: `ext_${made.id}_list_menus`, outcome: "ok" })).ok).toBe(false); // not approved yet
  await w.couple.post("/api/service/draft", { id: made.id }); const s = (await w.couple.state()).outside[0];
  expect(await w.couple.post("/api/service/approve", { id: made.id, hash: s.approval })).toMatchObject({ code: "read_site" }); // never approved on an old reading
  expect((await w.couple.post("/api/service/approve", { id: made.id, hash: s.approval, catalog: [{ ...catalog[0], description: "Something else." }] })).reason).toMatch(/changed while you were deciding/);
  await w.couple.post("/api/service/draft", { id: made.id }); const again = (await w.couple.state()).outside[0]; expect((await w.couple.post("/api/service/approve", { id: made.id, hash: again.approval, catalog: [{ ...catalog[0], description: "Something else." }] })).ok).toBe(true);
  const name = `ext_${made.id}_list_menus`; expect(await w.couple.raw(name, {})).toMatchObject({ ok: false, code: "needs_review" }); // reading or not, a person agrees first
  const go = await w.couple.act(name); expect(go).toMatchObject({ ok: true, visit: { remote: "list_menus", args: {}, base: url } }); expect(go.answer).toBeUndefined();
  for (let i = 0; i < 3; i++) await w.couple.post("/api/service/visited", { id: made.id, tool: name, outcome: "unreachable" });
  expect((await w.couple.act(name)).reason).toMatch(/keeps failing/); expect(JSON.stringify((await w.couple.state()).events)).toContain("service_held");
});
