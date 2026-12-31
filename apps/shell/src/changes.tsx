import { type FormEvent, useState } from "react";
import { press, post, type State } from "./api.ts";
import { Copy, day, when } from "./parts.tsx";

type Props = { state: State; reload: () => Promise<void> };
const RULES = "Worked out by fixed rules from your own records. No AI was used.";

/** Something a business changed that touches this wedding, and what the couple could do about it. */
export function Changes({ state, reload }: Props) {
  const [problem, setProblem] = useState(""), [to, setTo] = useState<Record<string, string>>({});
  const decide = async (body: object) => { const r = await post("/api/change", body); setProblem(r.ok ? "" : r.reason); await reload(); };
  if (!state.changes.length && !problem) return null;
  return (
    <section className="suggest" aria-label="Changes from businesses">
      {state.changes.map((c: any) => { const a = c.assessment, p = a.proposal, pick = to[c.id] ?? p?.options?.[0]?.to; return (
        <div key={c.id}><h3>{a.title}</h3>
          <p>{c.via === "notice" ? `${c.from} told this website` : `Found when this website last checked ${c.from}`}, {when(c.at)}. {RULES}</p>
          {a.affected.length > 0 && <div className="scroll"><table><thead><tr><th>What it touches</th><th>Now</th><th>Would be</th><th>Agreed?</th></tr></thead><tbody>{a.affected.map((x: any) => <tr key={x.who}><td>{x.who}</td><td>{x.was}</td><td>{x.now}</td><td>{x.agreed === "booked" ? "Booked" : x.agreed === "quote" ? "Quote only" : "Your own plan"}</td></tr>)}</tbody></table></div>}
          {a.unaffected.length > 0 && <p>Not touched: {a.unaffected.join(", ")}.</p>}
          {p?.kind === "menu" && <fieldset><legend>What should those guests have instead?</legend>{p.options.map((o: any) => <label className="check" key={o.to}><input type="radio" name={c.id} checked={pick === o.to} onChange={() => setTo({ ...to, [c.id]: o.to })} /> {o.moves.map((m: any) => `${m.guests} to ${m.menu}`).join(", ")}</label>)}</fieldset>}
          <p>{a.note}</p>
          <div className="actions">{p && <button onClick={() => void decide({ id: c.id, decision: "apply", hash: c.hash, to: pick })}>{p.kind === "day" ? "Change our day to fit" : p.kind === "menu" ? "Change their dinner" : "Let guests choose it again"}</button>}<button className="quiet" onClick={() => void decide({ id: c.id, decision: "dismiss" })}>We'll handle this ourselves</button></div></div>); })}
      {problem && <p role="alert" className="problem">{problem}</p>}
    </section>
  );
}

/** What is being watched, and when it was last read. */
export function Watching({ state }: { state: State }) {
  return state.watching.length ? <details><summary>How you hear about changes</summary><ul>{state.watching.map((w: any) => <li key={w.name}>{w.name}: we read {w.how}{w.checkedAt ? `, last on ${when(w.checkedAt)}` : ", not read yet"}. {w.problem}</li>)}</ul><p>Reading these lists uses no AI and sends nothing about you.</p></details> : null;
}

const STATE: Record<string, string> = { active: "Can see pick-ups now", "not started": "Starts later", expired: "Time is over", ended: "Ended by you" };
export function Pickups({ state, reload }: Props) {
  const trips: any[] = state.logistics.coach?.trips ?? [], [name, setName] = useState("Noah"), [time, setTime] = useState("24"), [only, setOnly] = useState("all"), [link, setLink] = useState(""), [problem, setProblem] = useState("");
  if (!trips.length) return null;
  const give = async (e: FormEvent) => { e.preventDefault(); const r = await post("/api/pass", { name: name.trim(), ...(time === "day" ? { when: "day" } : { hours: Number(time) }), ...(only === "all" ? {} : { trips: [only] }) }); setProblem(r.ok ? "" : r.reason); setLink(r.ok ? r.link : ""); await reload(); };
  return (
    <section aria-label="Help with pick-ups"><h3>Help with pick-ups</h3>
      <p>Someone can look after pick-ups for a short time. They see times, places, vehicles and how many people. They do not see names, contacts, prices, bookings or anything else, and access ends by itself.</p>
      <form className="inline" onSubmit={(e) => void give(e)}><label>Who will help?<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={24} /></label>
        <label>Which pick-ups?<select value={only} onChange={(e) => setOnly(e.target.value)}><option value="all">All of them</option>{trips.map((t) => <option key={t.id} value={t.id}>{t.from}, {t.leaves}</option>)}</select></label>
        <label>For how long?<select value={time} onChange={(e) => setTime(e.target.value)}><option value="2">2 hours from now</option><option value="24">24 hours from now</option><option value="day">Only on {day(state.date)}</option></select></label><button>Make a link</button></form>
      {link && <p>Send {name} this link. It works once. <Copy text={link} label="Copy link" /></p>}
      <ul className="plain">{state.passes.map((p: any) => <li key={p.id}><span><strong>{p.name}</strong>: {STATE[p.state]}. {p.trips} pick-up{p.trips === 1 ? "" : "s"}, until {when(p.endsAt)}.</span>{(p.state === "active" || p.state === "not started") && <button className="link" onClick={async () => { await post("/api/pass/end", { id: p.id }); await reload(); }}>End now</button>}</li>)}</ul>
      {state.pickupLog.length > 0 && <ul>{state.pickupLog.map((l: any) => { const t = trips.find((x) => x.id === l.trip); return <li key={l.trip}>{t ? `${t.from}, ${t.leaves}` : l.trip}: {l.status}{l.late ? ` by about ${l.late} minutes` : ""}. {l.who}, {when(l.at)}.</li>; })}</ul>}
      {problem && <p role="alert" className="problem">{problem}</p>}
    </section>
  );
}

/** All a helper ever sees. */
export function HelperView({ state, reload }: Props) {
  const [late, setLate] = useState("10"), [say, setSay] = useState("");
  const tell = async (trip: string, status: string) => { const r = await press("report_pickup", { trip, status, ...(status === "late" ? { minutes_late: Number(late) } : {}) }); setSay(r.ok ? "Saved. The couple can see it." : r.reason); await reload(); };
  return (
    <section className="planning"><h2>{state.subject}, here are your pick-ups</h2><p>{day(state.date)}. Everyone needs to be at {state.venue} by {state.arriveBy}. This page works until {when(state.helper.endsAt)}.</p>
      {state.helper.pickups.map((p: any) => <section key={p.trip} aria-label={`${p.from} ${p.leaves}`}><h3>{p.from}, leaves {p.leaves}</h3><p>{p.passengers} people, {p.step_free} step-free. {p.vehicles.join(" and ")}. Arrives {p.arrives}. <strong>{p.status}{p.minutes_late ? ` by about ${p.minutes_late} minutes` : ""}</strong></p>
        <div className="actions"><button className="quiet" onClick={() => void tell(p.trip, "waiting")}>Waiting for guests</button><button className="quiet" onClick={() => void tell(p.trip, "on_the_way")}>On the way</button><button className="quiet" onClick={() => void tell(p.trip, "arrived")}>Arrived</button><label>Minutes late<input type="number" min={1} max={240} value={late} onChange={(e) => setLate(e.target.value)} /></label><button className="quiet" onClick={() => void tell(p.trip, "late")}>Running late</button></div></section>)}
      {say && <p role="status">{say}</p>}
    </section>
  );
}

/** For the house's own staff. The quote or booking code names the event, as it would at a real desk. */
export function Office() {
  const [f, setF] = useState({ code: "", closes: "21:00" }), [say, setSay] = useState("");
  const save = async (e: FormEvent) => { e.preventDefault(); const r = await post("/api/office/hours", f); setSay(r.ok ? `Closing at ${r.closes} on ${day(r.date)}. ${r.note}` : r.reason); };
  return <section aria-label="For our staff"><h2>For our staff</h2><p>A demonstration of our own desk. It changes the hours for one event only, and tells that event's website with a signed notice.</p>
    <form onSubmit={(e) => void save(e)}><label>Quote or booking code<input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="FH-" required maxLength={20} /></label><label>We close at<input type="time" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} required /></label><div className="actions"><button>Change our hours for this event</button></div></form>{say && <p role="status">{say}</p>}</section>;
}
