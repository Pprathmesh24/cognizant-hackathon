import { Client, VOW } from "./helpers.ts";

const enc = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as Uint8Array).toString("base64url");
const sha = async (b: Uint8Array | string) => new Uint8Array(await crypto.subtle.digest("SHA-256", typeof b === "string" ? new TextEncoder().encode(b) : (b as BufferSource)));
const der = (raw: Uint8Array) => { const int = (p: Uint8Array) => { let i = 0; while (i < 31 && p[i] === 0) i++; const b = p.slice(i); const v = b[0]! & 0x80 ? [0, ...b] : [...b]; return [2, v.length, ...v]; }; const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))]; return Uint8Array.from([0x30, body.length, ...body]); };

/** Does what a phone's authenticator does, with the same bytes, so the server's checks are really exercised. */
export class SoftKey {
  id = enc(crypto.getRandomValues(new Uint8Array(16))); count = 0;
  readonly pair: CryptoKeyPair;
  private constructor(pair: CryptoKeyPair) { this.pair = pair; }
  static async make() { return new SoftKey((await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair); }
  private async auth(host: string, flags: number, created: boolean) {
    const id = Buffer.from(this.id, "base64url"), count = Buffer.alloc(4); count.writeUInt32BE(this.count);
    return Buffer.concat([await sha(host), Buffer.from([flags]), count, ...(created ? [Buffer.alloc(16), Buffer.from([0, id.length]), id, Buffer.from([0xa0])] : [])]);
  }
  private client(type: string, challenge: string, origin: string) { return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false })); }
  async create(challenge: string, o: { origin?: string; host?: string; flags?: number } = {}) {
    return { id: this.id, client: enc(this.client("webauthn.create", challenge, o.origin ?? VOW)), auth: enc(await this.auth(o.host ?? "vow.localhost", o.flags ?? 0x45, true)), key: enc(await crypto.subtle.exportKey("spki", this.pair.publicKey)), alg: -7 };
  }
  async sign(challenge: string, o: { origin?: string; host?: string; flags?: number; type?: string; keepCount?: boolean } = {}) {
    if (!o.keepCount) this.count++;
    const client = this.client(o.type ?? "webauthn.get", challenge, o.origin ?? VOW), auth = await this.auth(o.host ?? "vow.localhost", o.flags ?? 5, false);
    const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, this.pair.privateKey, Buffer.concat([auth, await sha(client)])));
    return { id: this.id, client: enc(client), auth: enc(auth), signature: enc(der(raw)) };
  }
}
export const account = (c: Client, path: string, body: object = {}) => c.post(`/api/account/${path}`, body);
export const challenge = async (c: Client, purpose: string, token?: string) => (await account(c, "options", { purpose, token })).challenge as string;
export async function signUp(name: string) {
  const c = new Client(VOW), key = await SoftKey.make();
  const r = await account(c, "register", { name, attempt: await key.create(await challenge(c, "register")), device: "Test phone" });
  if (!r.ok) throw new Error(r.reason);
  return { c, key, codes: r.recovery_codes as string[] };
}
export async function signIn(key: SoftKey) { const c = new Client(VOW); const r = await account(c, "login", { attempt: await key.sign(await challenge(c, "login")) }); return { c, r }; }
export const tokenOf = (link: string) => link.split("=").at(-1)!;
