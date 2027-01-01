// Does looking something up find it? A long invented history with known answers, asked through the same tool the assistant
// uses. No model is involved: this measures what a model would be given to read.
const IDEAS = [["photos", "Black and white portraits by the lake"], ["photos", "No flash during the ceremony"], ["music", "A string quartet while people arrive"], ["music", "Nothing by the band we saw in Leeds"], ["flowers", "Dried lavender instead of fresh bouquets"], ["flowers", "No lilies, because of the cats"], ["food", "A cheese tower instead of a cake"], ["food", "Coffee must be served with the speeches"], ["style", "Dark green ribbon on the chairs"], ["style", "Handwritten signs, nothing printed"], ["travel", "Taxis home after midnight for those nearby"], ["guests", "Children are welcome until nine"], ["guests", "Seat the cousins far from each other"], ["budget", "Spend more on food than on decoration"], ["other", "A minute of silence for Grandad"], ["other", "Keep the speeches a surprise"]];
const ASK = [["lake portraits", "lake"], ["flash photography", "flash"], ["what plays while people arrive", "quartet"], ["lavender", "lavender"], ["lilies", "lilies"], ["cheese", "cheese"], ["coffee speeches", "Coffee"], ["ribbon", "ribbon"], ["signs", "signs"], ["taxis", "Taxis"], ["children", "Children"], ["cousins seating", "cousins"], ["decoration", "decoration"], ["Grandad", "Grandad"], ["surprise", "surprise"]];

export async function memoryCheck({ newWedding, must }) {
  const { couple } = await newWedding("Memory", "Check"), problems = [], look = async (about, words = "") => couple.read("act", "recall_decisions", { about, words }), prefer = async (topic, statement, replaces) => must(await couple.post("/api/memory/prefer", { topic, statement, ...(replaces ? { replaces } : {}) }), "prefer");
  const all = async () => (await couple.get("/api/memory")).preferences, idOf = async (t) => (await all()).find((p) => p.statement?.includes(t) && p.status === "current").id;
  for (const [t, s] of IDEAS) await prefer(t, s);
  for (let i = 0; i < 60; i++) await prefer("other", `Passing thought ${i + 1} about ${["napkins", "umbrellas", "sparklers", "slippers", "fans", "blankets"][i % 6]}`);
  const date = async (value, reason) => { const v = (await couple.state()).details.date.version; must(await couple.post("/api/details", { reason, changes: [{ key: "date", value, version: v }] }), "date"); };
  for (const [d, why] of [["2027-06-19", "The first choice clashed with a marathon"], ["2027-06-26", "The house had a boiler fault"], ["2027-07-03", "Everyone is free in July"]]) await date(d, why);
  // One preference changed its mind nine times. The one that counts must still come first.
  await prefer("music", "First dance to song 0"); for (let i = 1; i <= 9; i++) await prefer("music", `First dance to song ${i}`, await idOf(`song ${i - 1}`));
  must(await couple.post("/api/memory/forget", { kind: "preference", id: await idOf("lilies") }), "forget");

  let found = 0, asked = 0, relevant = 0, returned = 0; const missed = [];
  for (const [q, want] of ASK) {
    const r = await look(q), texts = r.preferences.map((p) => p.statement), hit = texts.some((t) => t.includes(want));
    if (want === "lilies") { if (JSON.stringify(r).includes("lilies")) problems.push("something forgotten came back"); continue; }
    asked++; if (hit) found++; else missed.push(q); returned += texts.length; relevant += texts.filter((t) => t.includes(want)).length;
  }
  const why = await look("date", "July"); asked++; if (why.history[0]?.why === "Everyone is free in July" && why.history[0].status.includes("current")) found++; else missed.push("date"); if (why.now[0]?.value !== "Saturday, 3 July 2027") problems.push("the date given as current is not the current one");
  if (why.history.filter((h) => h.what === "Date" && /current/.test(h.status)).length !== 1) problems.push("more than one date was called current");
  const dance = (await look("first dance")).preferences; asked++; if (dance[0]?.statement === "First dance to song 9" && dance[0].status === "current") found++; else missed.push("first dance"); if (dance.filter((p) => p.status === "current").length !== 1) problems.push("a replaced choice was called current");
  const many = await look("passing thought"); if (many.preferences.length > 8 || !/More records match/.test(many.note)) problems.push("it does not say that more was found than is shown");
  if (found < asked * 0.9) problems.push(`only ${found} of ${asked} records were found`);
  return { kind: "no model: the look-up itself", records: IDEAS.length + 60 + 10 + 3, questions: asked, found, relevance: returned ? relevant / returned : 0, missed, problems };
}
