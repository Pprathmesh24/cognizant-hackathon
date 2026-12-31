import { Assistant } from "./agent.tsx";
import type { State } from "./api.ts";
import { Logistics, MyTrip } from "./logistics.tsx";
import { day } from "./parts.tsx";
import { Technical } from "./technical.tsx";

export function Portal({ state, reload }: { state: State; reload: () => Promise<void> }) {
  return (
    <div className="portal">
      <p className="demo-strip">Demonstration. Guests and bookings are invented.</p>
      <header><a href={state.weddingUrl}>{state.couple.a} and {state.couple.b}'s wedding</a><h1>{state.service.title}</h1><p>{day(state.date)}. Be at {state.venue} by {state.arriveBy}. The ceremony starts at {state.ceremony}.</p></header>
      <main>
        {state.logistics ? <section><h2>The whole plan</h2><Logistics state={state} helper /></section> : state.me ? <MyTrip state={state} reload={reload} /> : <section><h2>What this site does</h2><p>{state.service.purpose}</p><ul>{state.service.responsibilities.map((r: string) => <li key={r}>{r}</li>)}</ul><p>Open the link in your invitation to see your own room and pick-up.</p></section>}
        <Technical state={state} />
      </main>
      <Assistant name="travel help" samples={state.me ? ["Which coach am I on, and when does it leave?"] : ["Sort out rooms and pick-ups for everyone.", "Does every trip have enough step-free places?"]} />
    </div>
  );
}
