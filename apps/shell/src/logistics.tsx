import { useState } from "react";
import { useAgent } from "./agent.tsx";
import { press, type State } from "./api.ts";
import { TripTimeline } from "./parts.tsx";

/** The working module. The same component serves the integrated version and the separate portal. */
export function Logistics({ state, helper }: { state: State; helper: boolean }) {
  const a = useAgent();
  const { facts, plan, stay, coach } = state.logistics;
  const allocated = plan.allocated > 0;
  return (
    <div className="logistics">
      <dl className="needs"><div><dt>Need a room</dt><dd>{facts.need_rooms}</dd></div><div><dt>Coming by air</dt><dd>{facts.arrive_air}</dd></div><div><dt>Coming by train</dt><dd>{facts.arrive_train}</dd></div><div><dt>Need step-free access</dt><dd>{facts.step_free}</dd></div></dl>
      {coach && <TripTimeline trips={coach.trips} arriveBy={state.arriveBy} ceremony={state.ceremony} />}
      {stay && <p className="stay-lines">{stay.lines.map((l: any) => `${l.rooms} ${l.kind} at ${l.hotel}${l.miles == null ? "" : `, ${l.miles} miles away`}`).join("; ")}.</p>}
      <ul className="checks">{plan.checks.map((c: any) => <li key={c.name} className={c.ok ? "ok" : c.missing ? "open" : "no"}><strong>{c.name}</strong> {c.detail}</li>)}</ul>
      <ul className="covered" aria-label="Who is covered">{plan.covered.map((l: string) => <li key={l}>{l[0]!.toUpperCase() + l.slice(1)}</li>)}</ul>
      {allocated && <p className="standing">Now: <strong>{plan.standing.outcome}</strong>{plan.standing.not_finished ? `. ${plan.standing.not_finished.join("; ")}` : ""}.</p>}
      {helper && <div className="actions">
        <button disabled={a.busy} onClick={() => void a.send("Sort out rooms and pick-ups for everyone.")}>{allocated ? "Check again after changes" : "Get quotes and allocate everyone"}</button>
        {allocated && plan.ready && (stay?.status !== "booked" || coach?.status !== "booked") && <button className="quiet" disabled={a.busy} onClick={() => void a.send("Please reserve the rooms and coaches we were quoted.")}>Reserve with both businesses</button>}
      </div>}
      {allocated && <p>{plan.allocated} guests have a room or a pick-up. {stay?.status === "booked" && `Rooms reserved, code ${stay.code}. `}{coach?.status === "booked" && `Coaches reserved, code ${coach.code}. `}Bookings are simulated.</p>}
    </div>
  );
}

export function MyTrip({ state, reload }: { state: State; reload: () => Promise<void> }) {
  const { me } = state;
  const [problem, setProblem] = useState("");
  const move = async (trip: string) => { const r = await press("choose_pickup", { trip }); setProblem(r.ok ? "" : r.reason); await reload(); };
  if (!me) return null;
  return (
    <section className="my-trip"><h2>{me.name.split(" ")[0]}, here's your trip</h2>
      {me.room && <p>You are staying at <strong>{me.room}</strong>.</p>}
      {me.trip ? <><p>Your coach leaves {me.trip.from} at <strong>{me.trip.leaves}</strong> and arrives at {me.trip.arrives}.</p><TripTimeline trips={[me.trip, ...me.otherTrips]} arriveBy={state.arriveBy} ceremony={state.ceremony} mine={me.trip.id} />
        {me.otherTrips.map((t: any) => <button key={t.id} className="quiet" onClick={() => void move(t.id)}>Move to the {t.leaves}</button>)}</> : !me.room && <p>Nothing has been arranged for you yet. If your reply says you need a room or a pick-up, it will appear here.</p>}
      {problem && <p role="alert" className="problem">{problem}</p>}
    </section>
  );
}
