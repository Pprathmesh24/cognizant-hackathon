import { type FormEvent, useState } from "react";
import { Account, linkInHash } from "./account.tsx";
import { Assistant } from "./agent.tsx";
import { press, type State } from "./api.ts";
import { Scene } from "./parts.tsx";
import { Technical } from "./technical.tsx";

export function VowPage({ state, reload }: { state: State; reload: () => Promise<void> }) {
  // A one-use link waits here while the person signs in. It is taken out of the address at once.
  const [link, setLink] = useState(() => { const l = linkInHash(); if (l) history.replaceState(null, "", location.pathname); return l; });
  const [a, setA] = useState(""), [b, setB] = useState(""), [style, setStyle] = useState("dusk"), [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const start = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setProblem("");
    const r = await press("start_wedding", { partner_a: a.trim(), partner_b: b.trim(), style });
    if (r.ok) location.href = r.open; else { setProblem(r.reason); setBusy(false); }
  };
  return (
    <>
      <div className="opening">
        <Scene lanterns={140} />
        <nav className="top"><span className="mark">Vow</span><a href="#account">{state.account ? state.account.name : "Sign in"}</a><a href="#businesses">Businesses</a></nav>
        <form className="start" onSubmit={start}>
          <h1>Your wedding website, ready for what happens next.</h1>
          <p>It starts as an invitation. When your guests need more, it suggests what to add, and you decide.</p>
          <div className="names"><label>Your first name<input value={a} onChange={(e) => setA(e.target.value)} required maxLength={24} autoComplete="off" /></label><label>Their first name<input value={b} onChange={(e) => setB(e.target.value)} required maxLength={24} autoComplete="off" /></label></div>
          <fieldset><legend>Look</legend>{[["dusk", "Dusk"], ["meadow", "Meadow"], ["ink", "Ink"]].map(([v, n]) => <label key={v} className={`look ${v}`}><input type="radio" name="style" checked={style === v} onChange={() => setStyle(v!)} />{n}</label>)}</fieldset>
          <button disabled={busy}>{busy ? "Making your website" : "Make our website"}</button>
          {problem && <p role="alert" className="problem">{problem}</p>}
          <small>A demonstration with invented guests. Your copy is private and is deleted after 21 days, unless you choose to keep it.</small>
        </form>
      </div>
      <main className="page">
        <Account state={state} reload={reload} link={link} done={() => setLink(null)} />
        <section id="businesses" className="businesses">
          <h2>Independent businesses it can work with</h2>
          <p>Each runs its own website with its own assistant, prices and bookings. All are invented.</p>
          <ul>{state.businesses.map((x: any) => <li key={x.key} className={`biz ${x.key}`}><a href={x.url}><h3>{x.name}</h3><p>{x.about}</p></a></li>)}</ul>
        </section>
        <Technical state={state} />
      </main>
      <Assistant name="Vow" samples={["We're getting married next June. Where do we start?", "What will 250 guests need?"]} />
    </>
  );
}
