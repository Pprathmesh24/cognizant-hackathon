import { type FormEvent, useState } from "react";
import { post, type State } from "./api.ts";
import { when } from "./parts.tsx";

const WHO: Record<string, string> = { couple: "You two", delegate: "Friends with a task", guest: "Guests" };

/** Who pays for the assistant. Everyone may use their own key; the couple may also offer a fixed amount for others. */
export function Costs({ state, reload }: { state: State; reload: () => Promise<void> }) {
  const a = state.ai, [usd, setUsd] = useState(String(a.budget || 1)), [roles, setRoles] = useState<string[]>(a.roles ?? ["guest"]), [days, setDays] = useState("30"), [say, setSay] = useState("");
  const send = async (body: object, good: string) => { const r = await post("/api/ai", body); setSay(r.ok ? good : r.reason); await reload(); };
  return (
    <section className="costs" aria-label="Assistant costs"><h3>Assistant costs</h3>
      <p>Everyday questions, such as the date or when to arrive, are answered from your details and cost nothing. For the rest, each person can use their own key, which stays in their browser.</p>
      {a.questions.fromDetails + a.questions.toModel > 0 && <p>{a.questions.fromDetails} of {a.questions.fromDetails + a.questions.toModel} questions needed no model. That saved about {a.questions.fromDetails * 2} model calls, an estimate from our own test runs.</p>}
      {!a.available ? <p>Paying for your guests' questions: {a.why}</p> : <>
        {a.practice && <p><em>Practice on this computer: a scripted assistant and pretend prices. No money is spent.</em></p>}
        <p role="status">{a.on ? `On until ${when(a.expiresAt)}, for ${a.roles.map((r: string) => WHO[r]!.toLowerCase()).join(" and ")}.` : "Off."} {a.budget > 0 && <>${a.spent.toFixed(2)} of ${a.budget.toFixed(2)} used.</>}</p>
        {a.budget > 0 && <div className="meter" role="img" aria-label={`${a.percent}% of the allowance used`}><i style={{ width: `${Math.min(100, a.percent)}%` }} /></div>}
        {a.percent >= 50 && <p role="alert">{a.percent >= 100 ? "It is used up, so nothing more is spent." : `${a.percent}% is used. It stops by itself at the limit.`}</p>}
        {a.used.length > 0 && <details><summary>What it went on</summary><ul>{a.used.map((u: any) => <li key={u.role}>{WHO[u.role]}: {u.calls} calls, ${u.cost.toFixed(4)}{u.refused > 0 && `, ${u.refused} refused`}</li>)}</ul><p>Counts only. Questions and answers are not kept.</p></details>}
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void send({ on: true, budget_usd: Number(usd), roles, days: Number(days) }, "Saved."); }}>
          <label>The most to spend, in dollars<input type="number" min="0.01" max={a.most} step="0.01" value={usd} onChange={(e) => setUsd(e.target.value)} required /></label>
          <label>For how many days<input type="number" min="1" max="90" value={days} onChange={(e) => setDays(e.target.value)} required /></label>
          <fieldset><legend>Who may use it</legend>{Object.entries(WHO).map(([k, t]) => <label className="check" key={k}><input type="checkbox" checked={roles.includes(k)} onChange={(e) => setRoles(e.target.checked ? [...roles, k] : roles.filter((r) => r !== k))} /> {t}</label>)}</fieldset>
          <p>All of your websites share this one amount.</p>
          <button disabled={!roles.length}>{a.on ? "Save" : "Offer this"}</button> {a.on && <button type="button" className="quiet" onClick={() => void send({ on: false }, "Off. Nothing more is spent.")}>Stop paying now</button>}
        </form></>}
      {say && <p role="status">{say}</p>}
    </section>
  );
}
