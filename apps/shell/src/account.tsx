import { type FormEvent, useState } from "react";
import { post, type State } from "./api.ts";
import { Copy, day } from "./parts.tsx";

const enc = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const dec = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
const device = () => (/iPhone|iPad|Android|Mac|Windows|Linux/.exec(navigator.userAgent)?.[0] ?? "This device");

/** The key itself never leaves the person's device. We get a public key and a signature. */
async function create(purpose: "register" | "add", name: string, token?: string) {
  const o = await post("/api/account/options", { purpose, token });
  if (!o.ok) throw new Error(o.reason);
  const c = (await navigator.credentials.create({ publicKey: {
    challenge: dec(o.challenge), rp: { id: o.rp, name: "Vow" }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: o.name ?? name, displayName: o.name ?? name },
    pubKeyCredParams: o.algorithms.map((alg: number) => ({ type: "public-key", alg })), authenticatorSelection: { residentKey: "required", userVerification: "required" }, timeout: 120_000,
  } })) as PublicKeyCredential;
  const r = c.response as AuthenticatorAttestationResponse;
  return { id: c.id, client: enc(r.clientDataJSON), auth: enc(r.getAuthenticatorData()), key: enc(r.getPublicKey()!), alg: r.getPublicKeyAlgorithm() };
}
async function use() {
  const o = await post("/api/account/options", { purpose: "login" });
  if (!o.ok) throw new Error(o.reason);
  const c = (await navigator.credentials.get({ publicKey: { challenge: dec(o.challenge), rpId: o.rp, userVerification: "required", timeout: 120_000 } })) as PublicKeyCredential;
  const r = c.response as AuthenticatorAssertionResponse;
  return { id: c.id, client: enc(r.clientDataJSON), auth: enc(r.authenticatorData), signature: enc(r.signature) };
}
export const linkInHash = () => { const m = /^#(device|partner|keep)=([\w-]+)$/.exec(location.hash); return m ? { purpose: m[1]!, token: m[2]! } : null; };

const WAITING: Record<string, string> = { keep: "Sign in or create an account to keep this wedding.", partner: "Sign in or create an account to join this wedding.", device: "Add a passkey on this device to sign in here." };

export function Account({ state, reload, link, done }: { state: State; reload: () => Promise<void>; link: { purpose: string; token: string } | null; done: () => void }) {
  const me = state.account;
  const [name, setName] = useState(""), [code, setCode] = useState(""), [codes, setCodes] = useState<string[]>([]), [problem, setProblem] = useState(""), [busy, setBusy] = useState(false), [recover, setRecover] = useState(false), [share, setShare] = useState(""), [names, setNames] = useState({ a: "", b: "" });
  const act = async (work: () => Promise<any>) => {
    setBusy(true); setProblem("");
    try { const r = await work(); if (r && !r.ok) setProblem(r.reason); else if (r?.recovery_codes) setCodes(r.recovery_codes); await reload(); return r?.ok ? r : null; }
    catch (e) { setProblem((e as Error).name === "NotAllowedError" ? "The passkey step was cancelled or timed out." : (e as Error).message); return null; }
    finally { setBusy(false); }
  };
  const finish = async () => { const r = await act(() => post(`/api/account/${link!.purpose === "keep" ? "keep" : "join"}`, { token: link!.token })); if (r) { done(); location.href = r.open; } };
  const go = async (label: string) => { const r = await act(() => post("/api/account/open", { label })); if (r) location.href = r.open; };
  if (link?.purpose === "device") return <section id="account" className="account" aria-label="Your account"><h2>Your account</h2><p>{WAITING.device}</p><button disabled={busy} onClick={() => void act(async () => { const r = await post("/api/account/add", { attempt: await create("add", "", link.token), token: link.token, device: device() }); if (r.ok) done(); return r; })}>Add a passkey here</button>{problem && <p role="alert" className="problem">{problem}</p>}</section>;
  return (
    <section id="account" className="account" aria-label="Your account"><h2>Your account</h2>
      {link && !me && <p role="status"><strong>{WAITING[link.purpose]}</strong></p>}
      {!me ? <>
        <p>An account keeps a wedding for as long as you want it, on every device. You sign in with a passkey, so there is no password. We ask for a first name and nothing else.</p>
        <div className="actions"><button disabled={busy} onClick={() => void act(async () => post("/api/account/login", { attempt: await use() }))}>Sign in</button><button className="link" onClick={() => setRecover(!recover)}>Use a recovery code</button></div>
        {recover && <form className="inline" onSubmit={(e: FormEvent) => { e.preventDefault(); void act(() => post("/api/account/recover", { code })); }}><label>Recovery code<input value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="off" /></label><button disabled={busy}>Use this code</button></form>}
        <form className="inline" onSubmit={(e: FormEvent) => { e.preventDefault(); void act(async () => post("/api/account/register", { name: name.trim(), attempt: await create("register", name.trim()), device: device() })); }}><label>New here? Your first name<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={24} autoComplete="given-name" /></label><button disabled={busy}>Create an account</button></form>
      </> : <>
        <p>Signed in as <strong>{me.name}</strong>. <button className="link" onClick={() => void act(() => post("/api/account/leave"))}>Sign out</button> <button className="link" onClick={() => void act(() => post("/api/account/leave-everywhere"))}>Sign out everywhere</button></p>
        {link && <div className="actions"><button disabled={busy} onClick={() => void finish()}>{link.purpose === "keep" ? "Keep this wedding" : "Join this wedding"}</button></div>}
        {codes.length > 0 && <div role="status" className="codes"><h3>Your recovery codes</h3><p>Save these now. Each works once, if you lose your passkey. They are not shown again.</p><pre>{codes.join("\n")}</pre><Copy text={codes.join("\n")} label="Copy codes" /> <button className="link" onClick={() => setCodes([])}>I have saved them</button></div>}
        <h3>Your weddings</h3>
        {me.weddings.length ? <ul className="plain">{me.weddings.map((w: any) => <li key={w.label}><span><strong>{w.a} and {w.b}</strong>, {day(w.date)}. {w.role === "owner" ? "You keep this one." : "You are the second partner."}</span> <button className="quiet small" disabled={busy} onClick={() => void go(w.label)}>Open</button></li>)}</ul> : <p>None yet.</p>}
        <form className="inline" onSubmit={async (e) => { e.preventDefault(); const r = await act(() => post("/api/account/create", { partner_a: names.a.trim(), partner_b: names.b.trim(), style: "dusk" })); if (r) location.href = r.open; }}><label>First partner<input value={names.a} onChange={(e) => setNames({ ...names, a: e.target.value })} required maxLength={24} /></label><label>Second partner<input value={names.b} onChange={(e) => setNames({ ...names, b: e.target.value })} required maxLength={24} /></label><button disabled={busy}>Start a wedding to keep</button></form>
        <details><summary>Passkeys and recovery</summary>
          <ul className="plain">{me.passkeys.map((k: any) => <li key={k.id}><span>{k.device}, added {day(k.created_at)}</span> {me.passkeys.length > 1 && <button className="link" onClick={() => void act(() => post("/api/account/remove-passkey", { id: k.id }))}>Remove</button>}</li>)}</ul>
          <p>{me.codesLeft} unused recovery codes.</p>
          <div className="actions"><button className="quiet" disabled={busy} onClick={() => void act(async () => post("/api/account/add", { attempt: await create("add", me.name), device: device() }))}>Add a passkey on this device</button><button className="quiet" onClick={async () => { const r = await act(() => post("/api/account/device-link")); if (r) setShare(r.link); }}>Add another device</button><button className="quiet" onClick={() => void act(() => post("/api/account/codes"))}>New recovery codes</button><button className="link" onClick={() => void act(() => post("/api/account/delete"))}>Delete my account</button></div>
          {share && <p>Open this on the other device within 10 minutes. It works once. <Copy text={share} label="Copy link" /></p>}
        </details>
      </>}
      {problem && <p role="alert" className="problem">{problem}</p>}
    </section>
  );
}
