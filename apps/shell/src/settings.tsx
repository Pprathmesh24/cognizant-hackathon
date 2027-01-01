import { type FormEvent, useEffect, useState } from "react";
import { PRICES_READ_ON, type ProviderId, providerAt, providerOfKey, PROVIDERS } from "../../../packages/genesis/src/providers.ts";
import { byok } from "./api.ts";

const OTHER = "other";
/** Whose model answers, which one, and the visitor's own key for it. Everything here stays in the browser. */
export function Settings({ onDone, restart }: { onDone: () => void; restart: () => void }) {
  const [provider, setProvider] = useState<ProviderId | typeof OTHER>("anthropic"), [address, setAddress] = useState(""), [model, setModel] = useState(PROVIDERS.anthropic.models[0]!.id), [typed, setTyped] = useState("");
  const [key, setKey] = useState(""), [keep, setKeep] = useState(false), [saved, setSaved] = useState<{ router: string; key: string } | null>(null), [problem, setProblem] = useState("");
  const p = provider === OTHER ? null : PROVIDERS[provider], router = (p?.base ?? address).trim().replace(/\/+$/, ""), name = (!p || model === OTHER ? typed : model).trim();
  // What is in use now. The key itself is never shown, only that there is one.
  useEffect(() => { void byok().then((k) => {
    const now = k.loadTabByokSetup(k.getSelectedByokProfile()); if (!now.key && !now.model && !now.router) return;
    const at = providerAt(now.router); setProvider(at?.id ?? OTHER); setAddress(at ? "" : now.router); setSaved({ router: now.router.replace(/\/+$/, ""), key: now.key });
    if (at?.models.some((m) => m.id === now.model)) setModel(now.model); else { setModel(OTHER); setTyped(now.model); }
  }); }, []);
  const choose = (id: ProviderId | typeof OTHER) => { setProvider(id); setProblem(""); setKey(""); setTyped(""); setModel(id === OTHER ? OTHER : PROVIDERS[id].models[0]!.id); };
  const same = !!saved?.key && saved.router === router, whose = providerOfKey(key);
  const save = async (e: FormEvent) => {
    e.preventDefault(); const k = await byok(), mine = key.trim() || (same ? saved!.key : "");
    if (!router) return setProblem("Enter the address of your provider."); if (!name) return setProblem("Enter the name of a model.");
    // A key must only ever reach the provider it belongs to.
    if (whose && whose.base !== router && p) return setProblem(`That looks like a key for ${whose.name}. It was not saved, so it has not been sent anywhere. Choose ${whose.name} above, or paste a key for ${p.name}.`);
    if (p && !mine) return setProblem(`Paste your key for ${p.name}.`);
    const next = { router, model: name, key: mine };
    k.saveTabByokSetup(next); if (keep && mine) k.upsertByokProfile({ name: p?.name ?? "My key", ...next });
    setKey(""); restart(); onDone();
  };
  const forget = async () => { const k = await byok(); k.saveTabByokSetup(null); const chosen = k.getSelectedByokProfile(); if (chosen) k.deleteByokProfile(chosen.id); k.selectByokProfile(""); setSaved(null); setKey(""); restart(); onDone(); };
  const price = p?.models.find((m) => m.id === model)?.price;
  return (
    <form className="settings" onSubmit={save}>
      <p>Your key stays in this browser and goes straight to the provider you choose. This site never receives it, and it never pays for anyone else.</p>
      <label>Provider<select aria-label="Provider" value={provider} onChange={(e) => choose(e.target.value as ProviderId)}>{Object.values(PROVIDERS).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value={OTHER}>Another address</option></select></label>
      {!p && <label>Model provider address<input value={address} onChange={(e) => setAddress(e.target.value)} type="url" placeholder="https://…/v1" /></label>}
      {p && <label>Model<select aria-label="Model" value={model} onChange={(e) => setModel(e.target.value)}>{p.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}<option value={OTHER}>Another model</option></select></label>}
      {(!p || model === OTHER) && <label>Model name<input value={typed} onChange={(e) => setTyped(e.target.value)} /></label>}
      {price && <p className="muted">${price.in} for a million tokens read and ${price.out} for a million written, as published on {PRICES_READ_ON}.</p>}
      <label>API key<input data-agent-check="key" type="password" autoComplete="off" value={key} onChange={(e) => { setKey(e.target.value); setProblem(""); }} placeholder={same ? "Using the key you saved" : ""} /></label>
      {p ? <p className="muted">{p.browser.works} {p.browser.care} <a href={p.keyPage} target="_blank" rel="noreferrer">Get a key</a></p> : <p className="muted">Any service that speaks the OpenAI chat format and allows calls from a browser.{whose ? ` Careful: that looks like a key for ${whose.name}, and it would be sent to the address above.` : ""}</p>}
      <label className="check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />Remember the key in this browser</label>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button data-agent-check="key-save">Save key</button>
      {saved && <button type="button" className="link" onClick={forget}>Stop using my key</button>}
    </form>
  );
}
