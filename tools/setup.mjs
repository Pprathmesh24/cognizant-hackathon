// Creates local-only secrets for both Workers. The files are git-ignored. Safe to run again:
// it adds what is missing and never replaces a key that exists.
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const at = (p) => new URL(`../${p}`, import.meta.url);
const key = () => { const { kty, crv, x, y, d } = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }); return { kty, crv, x, y, d }; };
const read = (file) => Object.fromEntries((existsSync(file) ? readFileSync(file, "utf8") : "").split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^'|'$/g, "")]; }));
const write = (file, vars) => writeFileSync(file, Object.entries(vars).map(([k, v]) => `${k}='${v}'\n`).join(""), { mode: 0o600 });

const vow = at("apps/edge/.dev.vars"), v = read(vow);
const partners = v.PARTNER_KEYS ? JSON.parse(v.PARTNER_KEYS) : {};
for (const name of ["rooms", "coaches", "venue", "photography"]) partners[name] ??= key();
write(vow, { ...v, PARTNER_KEYS: JSON.stringify(partners), SITE_SECRET: v.SITE_SECRET ?? randomBytes(32).toString("base64url") });

const juniper = at("partners/juniper/.dev.vars"), j = read(juniper);
write(juniper, { ...j, SIGNING_KEY: j.SIGNING_KEY ?? JSON.stringify(key()) });
console.log("Local keys are ready.");
