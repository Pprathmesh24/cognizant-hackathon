import { b64url, canonical, sha256, unb64url } from "./util.ts";

/**
 * Partner proof: an ES256-signed statement. Used for incoming calls ("access") and for
 * results a site wants another site to be able to trust ("receipt").
 *
 * This is our own convention carried in the official private context (sly_data). It is not
 * part of the Open Agentic Web profile.
 */
export interface Claims {
  typ: "access" | "receipt" | "notice";
  /** The signer's origin. */
  iss: string;
  /** The site the statement is meant for, or "*" for a receipt. */
  aud: string;
  iat: number;
  exp: number;
  jti: string;
  [extra: string]: unknown;
}

const ALG = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGN = { name: "ECDSA", hash: "SHA-256" } as const;
const enc = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)));

export async function sign(claims: Claims, privateJwk: JsonWebKey): Promise<string> {
  const key = await crypto.subtle.importKey("jwk", { ...privateJwk, key_ops: ["sign"], ext: true }, ALG, false, ["sign"]);
  const body = `${enc({ alg: "ES256", typ: "JWT" })}.${enc(claims)}`;
  return `${body}.${b64url(await crypto.subtle.sign(SIGN, key, new TextEncoder().encode(body)))}`;
}

export async function verify(token: string, publicJwk: JsonWebKey): Promise<Claims | null> {
  try {
    const [head, body, sig, extra] = token.split(".");
    if (!head || !body || !sig || extra !== undefined || token.length > 24_000) return null;
    const header = JSON.parse(new TextDecoder().decode(unb64url(head)));
    if (header.alg !== "ES256") return null;
    const { kty, crv, x, y } = publicJwk;
    const key = await crypto.subtle.importKey("jwk", { kty, crv, x, y }, ALG, false, ["verify"]);
    const good = await crypto.subtle.verify(SIGN, key, unb64url(sig), new TextEncoder().encode(`${head}.${body}`));
    return good ? JSON.parse(new TextDecoder().decode(unb64url(body))) : null;
  } catch {
    return null;
  }
}

/** Read a token's issuer without trusting it, to find which key to verify with. */
export function claimedIssuer(token: string): string | null {
  try {
    return String(JSON.parse(new TextDecoder().decode(unb64url(token.split(".")[1] ?? ""))).iss);
  } catch {
    return null;
  }
}

export function publicPart(jwk: JsonWebKey): JsonWebKey {
  return { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
}

export function isPublicKey(jwk: unknown): jwk is JsonWebKey {
  const k = jwk as JsonWebKey;
  return !!k && k.kty === "EC" && k.crv === "P-256" && typeof k.x === "string" && typeof k.y === "string" && !("d" in k);
}

export const thumbprint = (jwk: JsonWebKey) => sha256(canonical(publicPart(jwk)));

export interface Grant {
  id: string;
  providerOrigin: string;
  publicKey: JsonWebKey;
  scopes: string[];
  expiresAt: string;
  revokedAt: string | null;
}

export type Denial = "missing_proof" | "unknown_provider" | "bad_signature" | "wrong_audience" | "expired_proof" | "grant_revoked" | "grant_expired" | "scope_not_granted";

const MAX_AGE = 300;
const SKEW = 30;

/**
 * Decide whether a proof opens a scope at one site. Grants must already be limited to that
 * site's tenant. The caller must still record the jti once, so that a proof cannot be replayed.
 */
export async function authorise(input: { token: string | null; audience: string; scope: string; grants: Grant[]; now: Date }): Promise<{ ok: true; grant: Grant; claims: Claims } | { ok: false; denial: Denial }> {
  const no = (denial: Denial) => ({ ok: false as const, denial });
  if (!input.token) return no("missing_proof");
  const issuer = claimedIssuer(input.token);
  const candidates = input.grants.filter((g) => g.providerOrigin === issuer);
  if (!candidates.length) return no("unknown_provider");
  let last: Denial = "bad_signature";
  for (const grant of candidates) {
    const claims = await verify(input.token, grant.publicKey);
    if (!claims) continue;
    const now = input.now.getTime() / 1000;
    if (claims.typ !== "access" || claims.aud !== input.audience) { last = "wrong_audience"; continue; }
    if (!(claims.iat <= now + SKEW && claims.exp > now && claims.exp - claims.iat <= MAX_AGE && typeof claims.jti === "string" && claims.jti.length >= 16)) { last = "expired_proof"; continue; }
    if (grant.revokedAt) { last = "grant_revoked"; continue; }
    if (new Date(grant.expiresAt) <= input.now) { last = "grant_expired"; continue; }
    if (!grant.scopes.includes(input.scope)) { last = "scope_not_granted"; continue; }
    return { ok: true, grant, claims };
  }
  return no(last);
}
