// Starts the sites, makes a kept wedding, stops everything, starts again and checks nothing was lost.
import { startStack } from "./stack.mjs";
const state = ".wrangler/restart-state";
const { account, signIn, signUp } = await import("../tests/api/passkey.ts");
const { open } = await import("../tests/api/helpers.ts");
const results = [], check = (ok, text) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${text}`); };
let first = await startStack({ fresh: true, state });
const me = await signUp("Wren"), made = await account(me.c, "create", { partner_a: "Wren", partner_b: "Kai" }), { client } = await open(made.open);
const { venue } = (await client.state()).details;
await client.post("/api/details", { changes: [{ key: "venue", value: "The Boathouse", version: venue.version }], reason: "The house was sold" });
first.stop(); await new Promise((r) => setTimeout(r, 1500));
const second = await startStack({ fresh: false, state });
try {
  check((await client.state()).role === "couple", "the same session still works after a restart");
  check((await client.state()).venue === "The Boathouse", "the changed venue is still current");
  const found = await client.read("act", "recall_decisions", { about: "venue" });
  check(found.history?.[0]?.why === "The house was sold", "the reason is still remembered");
  check((await signIn(me.key)).r.ok === true, "the passkey still signs in");
} finally { second.stop(); }
process.exit(results.length === 4 && results.every(Boolean) ? 0 : 1);
