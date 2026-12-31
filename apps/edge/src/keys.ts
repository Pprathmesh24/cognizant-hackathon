import type { Env } from "./env.ts";

const cache = new Map<string, Promise<CryptoKey>>();
const text = (t: string) => new TextEncoder().encode(t);

/** Separate keys for separate jobs, all derived from one Worker secret. */
export function keyFor(env: Env, job: "approval" | "vault" | "client"): Promise<CryptoKey> {
  const id = `${job}:${env.SITE_SECRET}`;
  if (!cache.has(id)) cache.set(id, derive(env, job));
  return cache.get(id)!;
}
async function derive(env: Env, job: string) {
  if (!env.SITE_SECRET || env.SITE_SECRET.length < 32) throw new Error("SITE_SECRET is not set. Run npm run setup.");
  const base = await crypto.subtle.importKey("raw", text(env.SITE_SECRET), "HKDF", false, ["deriveKey"]);
  const how = { name: "HKDF", hash: "SHA-256", salt: text("vow"), info: text(job) };
  return job !== "vault"
    ? crypto.subtle.deriveKey(how, base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"])
    : crypto.subtle.deriveKey(how, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** A short code one business needs besides its signature, so knowing a wedding's address is not enough for its staff. */
export async function clientCode(env: Env, tenant: string, vendor: { key: string; site_url: string; public_key: string | null }) {
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", await keyFor(env, "client"), text(`${tenant} ${vendor.key} ${vendor.site_url} ${vendor.public_key ?? ""}`)));
  return `C-${[...mac.slice(0, 10)].map((b) => "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"[b % 32]).join("")}`;
}
