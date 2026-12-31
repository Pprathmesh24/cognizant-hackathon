import { type FormEvent, useState } from "react";
import { Assistant } from "./agent.tsx";
import { press, post, type State } from "./api.ts";
import { HelperView } from "./changes.tsx";
import { MyTrip } from "./logistics.tsx";
import { Countdown, day, Scene } from "./parts.tsx";
import { Delegate, Planner, VendorView } from "./planner.tsx";
import { Technical } from "./technical.tsx";

type Props = { state: State; reload: () => Promise<void> };

export function WeddingPage({ state, reload }: Props) {
  const { a, b } = state.couple;
  const samples = state.role === "couple" ? ["How many people have said yes so far?", "Ask our caterer for a quote for everyone who has confirmed."] : ["When should we arrive, and what happens on the day?"];
  return (
    <>
      {state.operator && <DemoBar state={state} reload={reload} />}
      <div className="hero">
        <Scene lanterns={state.logistics?.facts.confirmed ?? 90} />
        <nav className="top"><span className="mono">{a[0]}{b[0]}</span><span><a href="#story">Our story</a><a href="#day">The day</a>{state.role === "guest" && <a href="#reply">Reply</a>}{state.role === "couple" && <a href="#planning">Planning</a>}</span></nav>
        <div className="title"><h1>{a} <i>and</i> {b}</h1><p>{day(state.date)}<br />{state.venue}, {state.place}</p><Countdown date={state.date} at={state.ceremony} /></div>
      </div>
      <main className="page">
        {state.role === "guest" && <><Reply state={state} reload={reload} />{(state.me?.trip || state.me?.room) && <MyTrip state={state} reload={reload} />}{state.services.map((s: any) => <ServiceLink key={s.label} s={s} />)}</>}
        <section id="story" className="story">{state.story.map((s: string, i: number) => <p key={i} className={i === 0 ? "first" : ""}>{s}</p>)}</section>
        <section id="day" className="day"><h2>The day</h2><ol>{state.schedule.map((s: any) => <li key={s.at}><time>{s.at}</time><div><strong>{s.what}</strong><span>{s.where}</span></div></li>)}</ol>{(state.address || state.dressCode) && <p>{state.address && <>{state.venue}, {state.address}. </>}{state.dressCode && <>Dress code: {state.dressCode}.</>}</p>}</section>
        {state.role === "couple" && <Planner state={state} reload={reload} />}
        {state.role === "delegate" && <Delegate state={state} reload={reload} />}
        {state.role === "vendor" && <VendorView state={state} />}
        {state.role === "helper" && state.helper && <HelperView state={state} reload={reload} />}
        <Technical state={state} />
      </main>
      <Assistant name="the wedding coordinator" samples={samples} />
    </>
  );
}

export function ServiceLink({ s }: { s: any }) {
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); const r = await post("/api/handoff", { label: s.label }); location.href = r.ok ? r.url : s.url; };
  return <section className="service-link"><h2>{s.title}</h2><p>This has its own website, linked to this one.</p><button disabled={busy} onClick={() => void go()}>Open {s.title.toLowerCase()}</button></section>;
}

function Reply({ state, reload }: Props) {
  const { me } = state;
  const [f, setF] = useState({ attending: me.status !== "no", menu: me.menu ?? "garden", diet: me.diet ?? "", travel: me.travel ?? "drive", ready_at: me.readyAt ?? "10:05", needs_room: me.needsRoom, step_free: me.stepFree });
  const [note, setNote] = useState("");
  const away = f.travel !== "drive";
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const r = await press("submit_rsvp", f.attending ? { attending: true, menu: f.menu, ...(f.diet ? { diet: f.diet } : {}), travel: f.travel, needs_room: f.needs_room, step_free: f.step_free, ...(away ? { ready_at: f.ready_at } : {}) } : { attending: false });
    setNote(r.ok ? "Your reply is saved. You can change it any time." : r.reason); await reload();
  };
  return (
    <section id="reply" className="reply">
      <Card a={state.couple.a} b={state.couple.b} guest={me.name} state={state} />
      <form onSubmit={save}>
        <h2>Will you be there?</h2>
        <div className="choice"><label><input type="radio" checked={f.attending} onChange={() => setF({ ...f, attending: true })} />Yes, I'll be there</label><label><input type="radio" checked={!f.attending} onChange={() => setF({ ...f, attending: false })} />Sorry, I can't make it</label></div>
        {f.attending && <>
          <label>Dinner<select value={f.menu} onChange={(e) => setF({ ...f, menu: e.target.value })}>{!state.menusGone.includes("beef") && <option value="beef">Beef</option>}{!state.menusGone.includes("trout") && <option value="trout">Trout</option>}{!state.menusGone.includes("garden") && <option value="garden">Garden, vegan</option>}{!state.menusGone.includes("children") && <option value="children">Children's meal</option>}</select></label>
          <label>Dietary need<select value={f.diet} onChange={(e) => setF({ ...f, diet: e.target.value })}><option value="">None</option><option value="vegetarian">Vegetarian</option><option value="vegan">Vegan</option><option value="gluten_free">Gluten-free</option><option value="dairy_free">Dairy-free</option><option value="nut_free">Nut-free</option></select></label>
          <label>Getting there<select value={f.travel} onChange={(e) => setF({ ...f, travel: e.target.value })}><option value="drive">By car</option><option value="air">Flying to Birmingham</option><option value="train">Train to Kingham</option></select></label>
          {away && <label>Ready to be collected at<input type="time" value={f.ready_at} onChange={(e) => setF({ ...f, ready_at: e.target.value })} required /></label>}
          <label className="check"><input type="checkbox" checked={f.needs_room} onChange={(e) => setF({ ...f, needs_room: e.target.checked })} />I'd like a room nearby</label>
          <label className="check"><input type="checkbox" checked={f.step_free} onChange={(e) => setF({ ...f, step_free: e.target.checked })} />I need step-free access</label></>}
        <button>Save my reply</button>{note && <p role="status">{note}</p>}
      </form>
    </section>
  );
}

export function Card({ a, b, guest, state }: { a: string; b: string; guest: string; state: State }) {
  return <div className="card"><p className="to">{guest}</p><p>please join us for the wedding of</p><p className="script">{a} &amp; {b}</p><p>{day(state.date)}<br />{state.ceremony}, {state.venue}<br />{state.place}</p></div>;
}

function DemoBar({ state, reload }: Props) {
  const [busy, setBusy] = useState(false);
  const value = state.role === "couple" ? "" : state.role === "public" ? "public" : `${state.role}:${state.subject}`;
  const go = async (path: string, body: unknown) => { setBusy(true); await post(path, body); await reload(); setBusy(false); };
  const confirmed = state.logistics?.facts.confirmed;
  return (
    <div className="demo-bar" role="region" aria-label="Demo controls">
      <span>{state.kept ? "Invented guests" : "Demo, invented guests"}</span>
      <label>View as<select value={value} onChange={(e) => void go("/api/demo/view", { view: e.target.value })}>
        <option value="">The couple</option>{!state.kept && <><option value="guest:g001">A guest flying in</option><option value="guest:g010">A guest who drives</option><option value="delegate:Priya">Priya, a friend</option><option value="vendor:caterer">The caterer</option></>}<option value="public">Anyone</option>
        {!["", "guest:g001", "guest:g010", "delegate:Priya", "vendor:caterer", "public"].includes(value) && <option value={value}>{state.subject}</option>}
      </select></label>
      {state.role === "couple" && confirmed <= 80 && <button disabled={busy} onClick={() => void go("/api/demo/replies", { wave: 2 })}>3 more people say yes</button>}
      {state.role === "couple" && confirmed < 200 && <button disabled={busy} onClick={() => void go("/api/demo/replies", { wave: 3 })}>Everyone replies</button>}
    </div>
  );
}
