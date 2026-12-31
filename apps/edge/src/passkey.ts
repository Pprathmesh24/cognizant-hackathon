import { b64url, sha256, unb64url } from "../../../packages/genesis/src/index.ts";
import { Refusal } from "./env.ts";

/** What the browser sends after creating or using a passkey. Everything is base64url. */
export interface Attempt { id: string; client: string; auth: string; signature?: string; key?: string; alg?: number }
export const ALGORITHMS = [-7, -257]; // ES256 and RS256

const bytes = (v: unknown, max: number) => { const s = String(v ?? ""); if (!s || s.length > max || !/^[\w-]+$/.test(s)) throw new Refusal("That passkey could not be read.", 400); return unb64url(s); };
const hash = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Checks everything the browser signed over: purpose, challenge, address, site and user presence. */
export async function readAttempt(a: Attempt, want: { type: "webauthn.create" | "webauthn.get"; origin: string }) {
  const client = bytes(a.client, 4000), auth = bytes(a.auth, 4000);
  let c: { type?: string; challenge?: string; origin?: string; crossOrigin?: boolean };
  try { c = JSON.parse(new TextDecoder().decode(client)); } catch { throw new Refusal("That passkey could not be read.", 400); }
  if (c.type !== want.type || c.origin !== want.origin || c.crossOrigin === true) throw new Refusal("That passkey was used for a different site or purpose.");
  if (auth.length < 37 || !same(auth.slice(0, 32), await hash(new TextEncoder().encode(new URL(want.origin).hostname)))) throw new Refusal("That passkey belongs to a different site.");
  const flags = auth[32]!;
  if (!(flags & 1) || !(flags & 4)) throw new Refusal("Your device did not confirm that it was you.");
  return { challenge: String(c.challenge ?? ""), auth, client, flags, count: new DataView(auth.buffer, auth.byteOffset).getUint32(33) };
}
export const challengeHash = (challenge: string) => sha256(challenge);

/** The credential id inside the signed bytes must be the one we are about to store. */
export function checkCreated(auth: Uint8Array, flags: number, id: string) {
  if (!(flags & 64) || auth.length < 55) throw new Refusal("That passkey is incomplete.", 400);
  const length = (auth[53]! << 8) | auth[54]!;
  if (b64url(auth.slice(55, 55 + length)) !== id) throw new Refusal("That passkey does not match.", 400);
}
export async function importKey(spki: string, alg: number) {
  const rule = alg === -7 ? { name: "ECDSA", namedCurve: "P-256" } : alg === -257 ? { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } : null;
  if (!rule) throw new Refusal("This kind of passkey is not supported.", 400);
  try { return await crypto.subtle.importKey("spki", bytes(spki, 2000) as BufferSource, rule, false, ["verify"]); } catch { throw new Refusal("That passkey could not be read.", 400); }
}
/** ECDSA signatures arrive in DER; Web Crypto wants two 32-byte numbers. */
export function derToRaw(der: Uint8Array): Uint8Array {
  const out = new Uint8Array(64); let at = 2;
  if (der[0] !== 0x30 || der[1] !== der.length - 2) throw new Refusal("That signature could not be read.", 400);
  for (const end of [32, 64]) {
    const n = der[at + 1]!; let part = der.slice(at + 2, at + 2 + n);
    if (der[at] !== 2 || part.length !== n) throw new Refusal("That signature could not be read.", 400);
    while (part.length > 32 && part[0] === 0) part = part.slice(1);
    if (part.length > 32) throw new Refusal("That signature could not be read.", 400);
    out.set(part, end - part.length); at += 2 + n;
  }
  return out;
}
export async function checkSignature(a: Attempt, read: { auth: Uint8Array; client: Uint8Array }, spki: string, alg: number) {
  const digest = await hash(read.client), signed = new Uint8Array(read.auth.length + 32);
  signed.set(read.auth); signed.set(digest, read.auth.length);
  const sig = bytes(a.signature, 1200), key = await importKey(spki, alg);
  return crypto.subtle.verify(alg === -7 ? { name: "ECDSA", hash: "SHA-256" } : "RSASSA-PKCS1-v1_5", key, (alg === -7 ? derToRaw(sig) : sig) as BufferSource, signed as BufferSource);
}
