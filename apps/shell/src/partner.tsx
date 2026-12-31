import { type FormEvent, useEffect, useState } from "react";
import { Assistant } from "./agent.tsx";
import { press, type State, visitorRef } from "./api.ts";
import { nice } from "./parts.tsx";
import { Office } from "./changes.tsx";
import { Technical } from "./technical.tsx";

const run = (name: string, args: unknown = {}) => press(name, args, { event_ref: visitorRef() });

const HIDE = ["ok", "quote_id", "based_on", "valid_until", "holds_nothing_yet", "sly_data", "total"];

function useQuote(quote: string, reserve: string) {
  const [q, setQ] = useState<any>(null), [booking, setBooking] = useState<any>(null), [busy, setBusy] = useState(false);
  return {
    q, booking, busy,
    ask: async (args: unknown) => { setBusy(true); setBooking(null); setQ(await run(quote, args)); setBusy(false); },
    book: async () => { setBusy(true); setBooking(await run(reserve, { quote_id: q.quote_id })); setBusy(false); },
  };
}
function Answer({ x }: { x: ReturnType<typeof useQuote> }) {
  const { q, booking } = x;
  if (!q) return null;
  if (!q.ok) return <p role="alert" className="problem">{q.reason}</p>;
  return (
    <div className="quote" role="status">
      <h3>{q.total}</h3><p>Quote {q.quote_id}, valid until {q.valid_until}. Nothing is held yet.</p>
      <ul>{(q.hotels ?? q.trips ?? Object.entries(q).filter(([k]) => !HIDE.includes(k)).map(([k, v]) => `${nice(k)}: ${Array.isArray(v) ? v.join("; ") : v}`)).map((l: string) => <li key={l}>{l}</li>)}</ul>
      {booking ? <p className={booking.ok ? "" : "problem"} role="alert">{booking.ok ? `Reserved in this demonstration. Your code is ${booking.code}.` : booking.reason}</p> : <button disabled={x.busy} onClick={() => void x.book()}>Reserve this quote</button>}
    </div>
  );
}

export function PartnerPage({ state }: { state: State }) {
  if (state.partner === "rooms") return <Rooms state={state} />;
  if (state.partner === "coaches") return <Coaches state={state} />;
  return <DayDesk key={state.partner} state={state} d={state.partner === "venue" ? VENUE : PHOTOS} />;
}

function Rooms({ state }: { state: State }) {
  const [hotels, setHotels] = useState<any[]>([]), x = useQuote("quote_group_rooms", "reserve_rooms");
  const [f, setF] = useState({ check_in: "2027-06-12", nights: 1, doubles: 8, singles: 0, step_free: 1 });
  useEffect(() => { void run("list_hotels").then((r) => setHotels(r.hotels ?? [])); }, []);
  const n = (k: keyof typeof f, label: string, max: number) => <label>{label}<input type="number" min={k === "nights" ? 1 : 0} max={max} value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} /></label>;
  return (
    <div className="lantern-rooms">
      <p className="demo-strip">Demonstration business. The hotels, prices and bookings are invented.</p>
      <header><p className="mark">Lantern Rooms</p><h1>Three small hotels that keep a light on.</h1><p>We hold blocks of rooms for weddings within seven miles of Fennimore House, in Oxfordshire.</p></header>
      <main>
        <section className="hotels"><h2>The houses</h2>{hotels.map((h, i) => <article key={h.name}><svg viewBox="0 0 90 130" aria-hidden="true"><path d="M22 4h46l18 26v88a8 8 0 0 1-8 8H12a8 8 0 0 1-8-8V30z" /><circle cx="45" cy="24" r="7" /><text x="45" y="92">{i + 1}</text></svg><div><h3>{h.name}</h3><p>{h.about}</p><dl><div><dt>From the venue</dt><dd>{h.miles} miles</dd></div><div><dt>Doubles</dt><dd>{h.doubles}</dd></div><div><dt>Singles</dt><dd>{h.singles}</dd></div><div><dt>Step-free</dt><dd>{h.step_free}</dd></div></dl></div></article>)}</section>
        <section className="ask-price"><h2>Price a group</h2>
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); void x.ask(f); }}><label className="full">First night<input type="date" value={f.check_in} onChange={(e) => setF({ ...f, check_in: e.target.value })} required /></label>{n("nights", "Nights", 7)}{n("doubles", "Doubles", 60)}{n("singles", "Singles", 30)}{n("step_free", "Step-free rooms", 20)}<button disabled={x.busy}>Get a price</button></form><Answer x={x} />
        </section>
        <Technical state={state} />
      </main>
      <Assistant name="the booking desk" samples={["Which hotels have step-free rooms?", "Quote 12 doubles for 12 June 2027.", "What if we need to cancel?"]} />
    </div>
  );
}

function Coaches({ state }: { state: State }) {
  const [vehicles, setVehicles] = useState<any[]>([]), x = useQuote("quote_group_travel", "reserve_vehicles");
  const [f, setF] = useState({ date: "2027-06-12", arrive_by: "13:30", place: "airport", ready_at: "10:05", passengers: 30, step_free: 1 });
  useEffect(() => { void run("list_vehicles").then((r) => setVehicles(r.vehicles ?? [])); }, []);
  return (
    <div className="meridian">
      <p className="demo-strip">Demonstration business. The fleet, prices and bookings are invented.</p>
      <header><p className="mark">Meridian Coaches</p><h1>Everyone there by half past one.</h1>
        <svg className="route" viewBox="0 0 1200 190" role="img" aria-label="Routes: Birmingham Airport and Kingham station to Fennimore House"><path d="M60 50 C360 50 420 130 700 130 H1120" /><path d="M420 170 H640 C680 170 690 130 740 130" /><circle cx="60" cy="50" r="13" /><circle cx="420" cy="170" r="13" /><circle cx="1120" cy="130" r="17" className="end" /><text x="60" y="26">Birmingham Airport</text><text x="396" y="150" textAnchor="end">Kingham station</text><text x="1120" y="98" textAnchor="end">Fennimore House</text></svg>
      </header>
      <main>
        <section><h2>Price a pick-up</h2>
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); void x.ask({ date: f.date, arrive_by: f.arrive_by, pickups: [{ place: f.place, ready_at: f.ready_at, passengers: f.passengers, step_free: f.step_free }] }); }}>
            <label>Date<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></label>
            <label>From<select value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })}><option value="airport">Birmingham Airport</option><option value="station">Kingham station</option></select></label>
            <label>Ready at<input type="time" value={f.ready_at} onChange={(e) => setF({ ...f, ready_at: e.target.value })} required /></label>
            <label>Arrive by<input type="time" value={f.arrive_by} onChange={(e) => setF({ ...f, arrive_by: e.target.value })} required /></label>
            <label>Passengers<input type="number" min={1} max={98} value={f.passengers} onChange={(e) => setF({ ...f, passengers: Number(e.target.value) })} /></label>
            <label>Step-free places<input type="number" min={0} max={12} value={f.step_free} onChange={(e) => setF({ ...f, step_free: Number(e.target.value) })} /></label>
            <button disabled={x.busy}>Get a price</button></form><Answer x={x} />
        </section>
        <section><h2>The fleet</h2><div className="scroll"><table><thead><tr><th>Vehicle</th><th>Seats</th><th>Step-free places</th><th>In the yard</th><th>Price</th></tr></thead><tbody>{vehicles.map((v) => <tr key={v.name}><td>{v.name}</td><td>{v.seats}</td><td>{v.step_free_places}</td><td>{v.in_fleet}</td><td>{v.price}</td></tr>)}</tbody></table></div></section>
        <Technical state={state} />
      </main>
      <Assistant name="the travel desk" samples={["Which vehicles have step-free places?", "How do you combine pick-ups?"]} />
    </div>
  );
}

interface Desk { title: string; about: string; heading: string; list: string; rows: (r: any) => Array<[string, string]>; quote: string; reserve: string; check: string; free: (r: any) => string; facts: string; assistant: string; samples: string[]; options?: Array<[string, string]> }
const VENUE: Desk = {
  title: "A house, a walled garden and a long barn.", about: "One wedding a day at Fennimore House, near Bibury in Oxfordshire.", heading: "The spaces", list: "list_spaces",
  rows: (r) => r.spaces.map((s: any) => [s.name, `Seats ${s.seats}. ${s.use}. ${s.price}`]), quote: "quote_venue", reserve: "reserve_venue", check: "check_venue_date",
  free: (r) => (r.free ? `Free. We close at ${r.closes} that day, and music stops at ${r.music_ends}.` : `Taken. The next free Saturdays are ${r.free_saturdays.join(", ")}.`), facts: "get_house_rules", assistant: "the house manager",
  samples: ["Are you free on 12 June 2027?", "What time does the music have to stop?"],
};
const PHOTOS: Desk = {
  title: "Two of us, and every picture edited by hand.", about: "Ines and Marlow photograph weddings across Oxfordshire, alone or together.", heading: "Packages", list: "list_photo_packages",
  rows: (r) => r.packages.map((p: any) => [p.name, `${p.hours} hours. ${p.includes}. ${p.price}`]), quote: "quote_photography", reserve: "reserve_photographer", check: "check_photographers",
  free: (r) => `${r.free} of ${r.of} photographers free.`, facts: "get_photo_terms", assistant: "the studio desk", samples: ["What does the whole day package include?", "Is anyone free on 12 June 2027?"],
  options: [["full", "The whole day"], ["film", "Whole day with film"], ["short", "The ceremony"]],
};

/** The venue and the photographers price a date, a guest count and hours, so they share one desk. */
function DayDesk({ state, d }: { state: State; d: Desk }) {
  const [rows, setRows] = useState<Array<[string, string]>>([]), [facts, setFacts] = useState<Array<[string, unknown]>>([]), [free, setFree] = useState(""), x = useQuote(d.quote, d.reserve);
  const [f, setF] = useState<any>({ date: "2027-06-12", guests: 120, starts: "13:30", ends: "23:00", ...(d.options ? { package: "full" } : {}) });
  useEffect(() => { void run(d.list).then((r) => setRows(d.rows(r))); void run(d.facts).then((r) => setFacts(Object.entries(r).filter(([k]) => k !== "ok"))); }, [d]);
  const field = (k: string, label: string, type: string) => <label>{label}<input type={type} value={f[k]} min={type === "number" ? 2 : undefined} max={type === "number" ? 300 : undefined} onChange={(e) => setF({ ...f, [k]: type === "number" ? Number(e.target.value) : e.target.value })} required /></label>;
  return (
    <div className="day-desk">
      <p className="demo-strip">Demonstration business. The dates, prices and bookings are invented.</p>
      <header><p className="mark">{state.brand}</p><h1>{d.title}</h1><p>{d.about}</p></header>
      <main>
        <section><h2>{d.heading}</h2><dl>{rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl></section>
        <section className="ask-price"><h2>Price your day</h2>
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); void x.ask(f); }}>{field("date", "Date", "date")}{field("guests", "Guests", "number")}{field("starts", "Guests arrive", "time")}{field("ends", "The day ends", "time")}
            {d.options && <label>Package<select value={f.package} onChange={(e) => setF({ ...f, package: e.target.value })}>{d.options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>}
            <div className="actions"><button disabled={x.busy}>Get a price</button><button type="button" className="quiet" onClick={() => void run(d.check, { date: f.date }).then((r) => setFree(r.ok ? d.free(r) : r.reason))}>Check this date</button></div></form>
          {free && <p role="status">{free}</p>}<Answer x={x} />
        </section>
        <section><h2>Good to know</h2><dl>{facts.map(([k, v]) => <div key={k}><dt>{nice(k)}</dt><dd>{String(v)}</dd></div>)}</dl></section>
        {state.partner === "venue" && <Office />}
        <Technical state={state} />
      </main>
      <Assistant name={d.assistant} samples={d.samples} />
    </div>
  );
}
