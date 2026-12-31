import { expect, it } from "vitest";
import { newWedding, open } from "./helpers.ts";

it("everyday answers follow the details at once, tell a stranger nothing private, and only counts are kept", async () => {
  const { couple, origin } = await newWedding("Ida", "Lou"), { client: g } = await open((await couple.post("/api/invite", { guest: "g001" })).link);
  expect((await g.get("/api/answer?about=ceremony")).text).toContain("14:00"); const d = (await couple.state()).details;
  expect((await couple.post("/api/details", { changes: [{ key: "ceremonyAt", value: "14:30", version: d.ceremonyAt.version }, { key: "dressCode", value: "Black tie", version: d.dressCode?.version ?? 0 }] })).ok).toBe(true);
  expect((await g.get("/api/answer?about=ceremony,dress")).text).toMatch(/14:30.*Black tie/); expect((await g.get("/api/state")).dressCode).toBe("Black tie");
  const other = await newWedding("Ada", "Max"); expect((await other.couple.get("/api/answer?about=dress")).text).toContain("have not given"); // never another wedding's
  for (const q of ["none", "budget", "guests", "", "moment&moment=%3Cscript%3E"]) expect(await g.get(`/api/answer?about=${q}`)).toMatchObject({ ok: false, text: null });
  const s = await couple.state(); expect(s.ai.questions).toEqual({ fromDetails: 2, toModel: 5 }); expect(origin).toBeTruthy();
});
