import { type FormEvent, useState } from "react";
import { useAgent } from "./agent.tsx";
import { post, type State } from "./api.ts";
import { nice } from "./parts.tsx";

type Props = { state: State; reload: () => Promise<void> };
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const KIND: Record<string, string> = { venue: "Venue", photography: "Photography", meals: "Dinner", rooms: "Rooms", travel: "Coaches" };

/** Sends only what was changed, with the version each value was read at. */
async function saveDetails(state: State, next: Record<string, unknown>, reason: string) {
  const changes = Object.entries(next).filter(([k, v]) => JSON.stringify(state.details[k]?.value) !== JSON.stringify(v)).map(([key, value]) => ({ key, value, version: state.details[key]?.version ?? 0 }));
  return changes.length ? post("/api/details", { changes, reason }) : { ok: true, changed: [] };
}

export function Details({ state, reload }: Props) {
  const [open, setOpen] = useState(false), [note, setNote] = useState("");
  const saved = (text: string) => { setNote(text); setOpen(false); };
  return (
    <section className="details" aria-label="Wedding details"><h3>Wedding details</h3>
      {!open ? <button className="quiet" onClick={() => { setNote(""); setOpen(true); }}>Edit details</button> : <Edit key={JSON.stringify(state.details)} state={state} reload={reload} saved={saved} cancel={() => setOpen(false)} />}
      {note && <p role="status">{note}</p>}
    </section>
  );
}

function Edit({ state, reload, saved, cancel }: Props & { saved: (t: string) => void; cancel: () => void }) {
  const v = (k: string) => state.details[k].value;
  const [f, setF] = useState({ partnerA: v("partnerA"), partnerB: v("partnerB"), date: v("date"), venue: v("venue"), place: v("place"), address: v("address"), dressCode: v("dressCode"), arriveBy: hhmm(v("arriveBy")), ceremonyAt: hhmm(v("ceremonyAt")), endsAt: hhmm(v("endsAt")), story: (v("story") as string[]).join("\n\n") });
  const [day, setDay] = useState<Array<{ at: string; what: string; where: string }>>((v("schedule") as any[]).map((s) => ({ ...s, at: hhmm(s.at) })));
  const [reason, setReason] = useState(""), [problem, setProblem] = useState(""), [busy, setBusy] = useState(false);
  const field = (k: keyof typeof f, label: string, type = "text", needed = true) => <label>{label}<input type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} required={needed} maxLength={80} pattern={type === "text" && k === "endsAt" ? "([01]\\d|2[0-4]):[0-5]\\d" : undefined} /></label>;
  const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const row = (i: number, k: "at" | "what" | "where", value: string) => setDay(day.map((d, n) => (n === i ? { ...d, [k]: value } : d)));
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    const r = await saveDetails(state, {
      partnerA: f.partnerA.trim(), partnerB: f.partnerB.trim(), date: f.date, venue: f.venue.trim(), place: f.place.trim(), address: f.address.trim(), dressCode: f.dressCode.trim(), arriveBy: min(f.arriveBy), ceremonyAt: min(f.ceremonyAt), endsAt: min(f.endsAt),
      story: f.story.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean), schedule: day.map((d) => ({ ...d, at: min(d.at) })).sort((a, b) => a.at - b.at),
    }, reason);
    setBusy(false);
    if (!r.ok) { setProblem(r.reason); if (r.code === "conflict") await reload(); return; }
    saved(r.changed.length ? `Saved. ${r.no_longer_fits?.length ? "Some things you agreed no longer fit. They are listed under Agreed with businesses." : ""}` : "Nothing was different."); await reload();
  };
  return (
    <form className="edit" onSubmit={save}>
      <div className="grid">{field("partnerA", "First partner")}{field("partnerB", "Second partner")}{field("date", "Date", "date")}{field("venue", "Venue")}{field("place", "Place")}{field("address", "Venue address, if you want it shown", "text", false)}{field("dressCode", "Dress code, if there is one", "text", false)}{field("arriveBy", "Guests arrive by", "time")}{field("ceremonyAt", "Ceremony", "time")}{field("endsAt", "The day ends (24:00 is midnight)")}</div>
      <label>Your story. Leave an empty line between paragraphs<textarea rows={6} value={f.story} onChange={(e) => setF({ ...f, story: e.target.value })} /></label>
      <fieldset><legend>The day</legend>{day.map((d, i) => <div className="moment" key={i}><label><span className="sr">Time {i + 1}</span><input value={d.at} onChange={(e) => row(i, "at", e.target.value)} pattern="([01]\d|2[0-4]):[0-5]\d" required /></label><label><span className="sr">What happens {i + 1}</span><input value={d.what} onChange={(e) => row(i, "what", e.target.value)} required maxLength={60} /></label><label><span className="sr">Where {i + 1}</span><input value={d.where} onChange={(e) => row(i, "where", e.target.value)} required maxLength={60} /></label><button type="button" className="link" onClick={() => setDay(day.filter((_, n) => n !== i))}>Remove</button></div>)}
        {day.length < 14 && <button type="button" className="quiet small" onClick={() => setDay([...day, { at: "18:00", what: "", where: "" }])}>Add a moment</button>}</fieldset>
      <label>Why, if you want to remember<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></label>
      <div className="actions"><button disabled={busy}>Save details</button><button type="button" className="quiet" onClick={cancel}>Cancel</button></div>
      {problem && <p role="alert" className="problem">{problem}</p>}
    </form>
  );
}

/** Venue and photography, and anything agreed that no longer fits. */
export function Agreed({ state }: { state: State }) {
  const a = useAgent();
  const ASK: Record<string, string> = { venue: "Ask the venue for a quote for our day.", photography: "Ask the photographers for a quote for our day." };
  return (
    <section className="agreed" aria-label="Agreed with businesses"><h3>Agreed with businesses</h3>
      {state.conflicts.length > 0 && <div role="alert"><h4>These no longer fit</h4><ul>{state.conflicts.map((c: any, i: number) => <li key={i} className="problem"><strong>{KIND[c.about]}</strong>: {c.what}</li>)}</ul></div>}
      {state.agreed.map(({ kind, answer }: any) => <div key={kind} className="answer"><h4>{KIND[kind]}</h4>
        {answer ? <><p>{answer.status === "booked" ? `Booked, code ${answer.code}. A simulated booking.` : "Quoted, not booked."} <strong>{answer.total}</strong></p><details><summary>Details</summary><p>{answer.lines.join(". ")}</p></details></> : <p>No quote yet.</p>}
        <div className="actions"><button className="quiet" disabled={a.busy} onClick={() => void a.send(ASK[kind]!)}>{answer ? "Ask again" : "Ask for a quote"}</button>
          {answer?.status === "quote" && <button className="quiet" disabled={a.busy} onClick={() => void a.send(`Please reserve the ${kind === "venue" ? "venue" : "photographers"} with quote ${answer.id}.`)}>Reserve</button>}</div></div>)}
    </section>
  );
}

const EXTRAS = [["welcome_canapes", "Welcome canapes"], ["cheese_course", "A cheese board"], ["late_supper", "A late supper"]] as const;
/** Sent to the caterer with the next quote request. */
export function MenuChoices({ state, reload }: Props) {
  const now: string[] = state.details.menuExtras.value, [problem, setProblem] = useState("");
  const set = async (id: string, on: boolean) => { const r = await saveDetails(state, { menuExtras: EXTRAS.map(([k]) => k).filter((k) => (k === id ? on : now.includes(k))) }, ""); setProblem(r.ok ? "" : r.reason); await reload(); };
  const diets = Object.entries(state.byDiet);
  return (
    <><p>{diets.length ? `Dietary needs: ${diets.map(([k, n]) => `${n} ${nice(k)}`).join(", ")}.` : "No dietary needs so far."}</p>
      <fieldset><legend>Add to the menu</legend>{EXTRAS.map(([id, name]) => <label key={id} className="check"><input type="checkbox" checked={now.includes(id)} onChange={(e) => void set(id, e.target.checked)} />{name}</label>)}</fieldset>
      {problem && <p role="alert" className="problem">{problem}</p>}</>
  );
}

export function Money({ state, reload }: Props) {
  const [edit, setEdit] = useState<any>(null), [value, setValue] = useState(""), [reason, setReason] = useState(""), [problem, setProblem] = useState("");
  const top = Math.max(1, ...state.budget.map((b: any) => b.planned));
  const sum = (k: string) => `£${(state.budget.reduce((n: number, b: any) => n + b[k], 0) / 100).toLocaleString("en-GB")}`;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const r = await post("/api/budget", { id: edit.id, field: "planned", was: edit.planned, value: Math.round(Number(value) * 100), reason });
    setProblem(r.ok ? "" : r.reason); if (r.ok) setEdit(null); await reload();
  };
  return (
    <section className="budget" aria-label="Budget"><h3>Budget</h3><p className="big"><strong>{sum("spent")}</strong> paid of {sum("planned")} planned</p>
      <ul>{state.budget.map((b: any) => <li key={b.id}><button className="link" onClick={() => { setEdit(b); setValue(String(b.planned / 100)); setProblem(""); }}><span className="sr">Change </span>{b.label}</button><i><b style={{ width: `${(b.planned / top) * 100}%` }}><em style={{ width: `${b.planned ? Math.min(100, (b.spent / b.planned) * 100) : 0}%` }} /></b></i><span>{b.spentText} of {b.plannedText}</span></li>)}</ul>
      {edit && <form className="inline" onSubmit={save}><label>{edit.id === "travel" ? "Limit for guest rooms and travel" : `Planned for ${edit.label.toLowerCase()}`}, in pounds<input type="number" min={0} max={1_000_000} step="0.01" value={value} onChange={(e) => setValue(e.target.value)} required /></label><label>Why, if you want to remember<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></label><button>Save</button><button type="button" className="quiet" onClick={() => setEdit(null)}>Cancel</button></form>}
      {problem && <p role="alert" className="problem">{problem}</p>}
    </section>
  );
}
