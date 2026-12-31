import { b64url, canonical, sha256, unb64url } from "./util.ts";

/** What a person is shown before a write. Written by fixed code, never by a model. */
export interface Review { title: string; lines: string[] }

/**
 * A reviewed approval. The server signs exactly what it showed: who, which action, which
 * arguments. The page sends it back only after the person agrees. It works once and briefly.
 */
export interface Approval { scope: string; action: string; digest: string; jti: string; exp: number }

export const APPROVAL_SECONDS = 600;
export const digestOf = (args: unknown, context: unknown) => sha256(canonical({ args, context }));

const bytes = (t: string) => new TextEncoder().encode(t);

export async function signApproval(approval: Approval, key: CryptoKey): Promise<string> {
  const body = b64url(bytes(canonical(approval)));
  return `${body}.${b64url(await crypto.subtle.sign("HMAC", key, bytes(body)))}`;
}

export async function checkApproval(token: unknown, key: CryptoKey, expected: Pick<Approval, "scope" | "action" | "digest">, now: Date): Promise<{ ok: true; jti: string } | { ok: false; reason: string }> {
  const [body, mac, extra] = typeof token === "string" ? token.split(".") : [];
  try {
    if (!body || !mac || extra !== undefined || !(await crypto.subtle.verify("HMAC", key, unb64url(mac), bytes(body)))) throw new Error();
    const a = JSON.parse(new TextDecoder().decode(unb64url(body))) as Approval;
    if (a.scope !== expected.scope || a.action !== expected.action || a.digest !== expected.digest) return { ok: false, reason: "This is not what was reviewed. Look at it again." };
    if (a.exp * 1000 <= now.getTime()) return { ok: false, reason: "That approval has run out. Look at it again." };
    return { ok: true, jti: a.jti };
  } catch {
    return { ok: false, reason: "A person must review this first. Nothing was changed." };
  }
}
