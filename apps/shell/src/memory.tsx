import { type FormEvent, useCallback, useEffect, useState } from "react";
import { post, type State } from "./api.ts";
import { Copy, when } from "./parts.tsx";

type Props = { state: State; reload: () => Promise<void> };

/** Everything the assistant can look up, with a way to correct or forget each item. */
export function Memory({ state }: Props) {
  const [m, setM] = useState<any>(null), [f, setF] = useState({ topic: "other", statement: "", replaces: "" }), [problem, setProblem] = useState("");
  const load = useCallback(async () => setM(await (await fetch("/api/memory")).json()), []);
  useEffect(() => { void load(); }, [load, state.events?.[0]?.seq, JSON.stringify(state.details)]);
  const act = async (path: string, body: object) => { const r = await post(path, body); setProblem(r.ok ? "" : r.reason); await load(); return r.ok; };
  if (!m?.ok) return null;
  const now = m.preferences.filter((p: any) => p.status === "current"), before = m.preferences.filter((p: any) => p.status === "superseded");
  return (
    <section className="memory" aria-label="What we remember"><h3>What we remember</h3>
      <p>Your assistant looks these up when you ask. Nothing else about past conversations is kept.</p>
      <h4>Preferences</h4>
      {now.length ? <ul className="plain">{now.map((p: any) => <li key={p.id}><span>{p.statement} <small>{p.topic}. {p.source === "assistant" ? "Saved through the assistant" : "Written here"} by {p.actor}, {when(p.at)}.</small></span> <button className="link" onClick={() => setF({ topic: p.topic, statement: p.statement, replaces: p.id })}>Correct</button> <button className="link" onClick={() => void act("/api/memory/forget", { kind: "preference", id: p.id })}>Forget</button></li>)}</ul> : <p>None yet.</p>}
      {before.length > 0 && <details><summary>Earlier preferences, no longer used</summary><ul>{before.map((p: any) => <li key={p.id}><s>{p.statement}</s></li>)}</ul></details>}
      <form className="inline" onSubmit={async (e: FormEvent) => { e.preventDefault(); if (await act("/api/memory/prefer", { ...f, replaces: f.replaces || undefined })) setF({ topic: "other", statement: "", replaces: "" }); }}>
        <label>{f.replaces ? "Correct this preference" : "Add a preference"}<input value={f.statement} onChange={(e) => setF({ ...f, statement: e.target.value })} required minLength={3} maxLength={200} /></label>
        <label>About<select value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })}>{m.topics.map((t: string) => <option key={t}>{t}</option>)}</select></label><button>Save preference</button>{f.replaces && <button type="button" className="link" onClick={() => setF({ topic: "other", statement: "", replaces: "" })}>Cancel</button>}</form>
      <h4>What changed</h4>
      {m.changes.length ? <ul className="plain">{m.changes.map((c: any) => <li key={c.seq}><span><strong>{c.what}</strong>: {c.was ? `${c.was} became ` : ""}{c.now}. {c.reason ? `Because: ${c.reason}. ` : ""}<small>{c.actor}, {when(c.at)}. {c.current ? "Current." : "Changed again since."}</small></span> <button className="link" onClick={() => void act("/api/memory/forget", { kind: "history", id: c.key })}>Forget the past of this</button></li>)}</ul> : <p>Nothing has changed yet.</p>}
      <p><a href="/api/memory/export" download="our-wedding.json">Download everything we hold</a></p>
      {problem && <p role="alert" className="problem">{problem}</p>}
    </section>
  );
}

/** Keeping, sharing with the second partner, and deleting. */
export function Keeping({ state, reload }: Props) {
  const [link, setLink] = useState(""), [typed, setTyped] = useState(""), [problem, setProblem] = useState(""), [gone, setGone] = useState(false);
  const act = async (path: string, body: object = {}) => { const r = await post(path, body); setProblem(r.ok ? "" : r.reason); return r.ok ? r : null; };
  if (gone) return <p role="status">This wedding and everything in it has been deleted.</p>;
  return (
    <section className="keeping" aria-label="Keep and share"><h3>{state.kept ? "Who has access" : "Keep this wedding"}</h3>
      {state.kept ? <><ul className="plain">{state.partners.map((p: any) => <li key={p.name + p.role}><span><strong>{p.name}</strong>, {p.role === "owner" ? "keeps this wedding" : "second partner"}</span> {p.role === "partner" && state.owner && <button className="link" onClick={async () => { if (await act("/api/partner/remove")) await reload(); }}>Remove</button>}</li>)}</ul>
        {state.owner && state.partners.length < 2 && <button className="quiet" onClick={async () => { const r = await act("/api/partner/invite"); if (r) setLink(r.link); }}>Invite your partner</button>}
        {link && <p>Send this to your partner. It works once, within 7 days. <Copy text={link} label="Copy link" /></p>}</>
        : <><p>This is a demonstration copy and is deleted after 21 days. With an account you can keep it and open it on any device.</p><button className="quiet" onClick={async () => { const r = await act("/api/keep"); if (r) location.href = r.link; }}>Keep this wedding</button></>}
      {(!state.kept || state.owner) && <p>{state.paused ? "Closed for now. Nothing has been removed." : "You can close the website for a while. Guests, businesses and assistants are shut out, nothing is removed, and the address stays yours."} <button className="quiet" onClick={async () => { if (await act("/api/wedding/pause", { paused: !state.paused })) await reload(); }}>{state.paused ? "Open it again" : "Close for now"}</button>{!state.kept && " A demonstration still ends after 21 days."}</p>}
      {(!state.kept || state.owner) && <details><summary>Delete this wedding</summary><p>This removes the website, replies, agreements and history for everyone, gives up its address, and cannot be undone. Simulated bookings with the caterer stay in the caterer's own records.</p>
        <form className="inline" onSubmit={async (e: FormEvent) => { e.preventDefault(); if (await act("/api/wedding/delete", { confirm: typed })) setGone(true); }}><label>Type {state.couple.a} and {state.couple.b} to confirm<input value={typed} onChange={(e) => setTyped(e.target.value)} required autoComplete="off" /></label><button>Delete everything</button></form></details>}
      {problem && <p role="alert" className="problem">{problem}</p>}
    </section>
  );
}
