import { type FormEvent, useState } from "react";
import { useAgent } from "./agent.tsx";
import { inspect, post, type State } from "./api.ts";
import { Costs } from "./costs.tsx";
import { Changes, Pickups, Watching } from "./changes.tsx";
import { BudgetSheet, Connections, Tasting } from "./connections.tsx";
import { Agreed, Details, MenuChoices, Money } from "./details.tsx";
import { Logistics } from "./logistics.tsx";
import { Keeping, Memory } from "./memory.tsx";
import { Copy, Dialog, nice, when } from "./parts.tsx";
import { Card, ServiceLink } from "./wedding.tsx";

type Props = { state: State; reload: () => Promise<void> };
const NEED: Record<string, string> = { stay: "Rooms", arrivals: "Travel" };
const STATE: Record<string, string> = { snoozed: "Reminder set", arranged: "Already arranged", external: "Managed elsewhere", delegated: "Handled by", dismissed: "Dismissed" };

export function Planner({ state, reload }: Props) {
  const f = state.logistics.facts;
  const settled = state.needs.filter((n: any) => !["open", "exploring"].includes(n.state));
  return (
    <div id="planning" className="planning">
      <h2 className="plan-title">Planning</h2>
      {state.paused && <p className="notice" role="status">Your website is closed for now. Only you can see it. Open it again under "{state.kept ? "Who has access" : "Keep this wedding"}".</p>}
      <Changes state={state} reload={reload} />
      {state.suggestion && !state.proposal && <Suggest key={state.suggestion.members.join()} state={state} reload={reload} />}
      {state.proposal && <Proposal state={state} reload={reload} />}
      {settled.length > 0 && <ul className="settled">{settled.map((n: any) => <li key={n.key}><span><strong>{NEED[n.key]}</strong>: {STATE[n.state]}{n.owner ? ` ${n.owner}` : ""}{n.snoozeUntil ? ` for ${new Date(n.snoozeUntil).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}` : ""}</span><button className="link" onClick={async () => { await post("/api/suggestion", { keys: [n.key], choice: "reenable" }); await reload(); }}>{n.state === "delegated" ? "Take it back" : "Suggest again"}</button></li>)}</ul>}
      <section className="replies"><h3>Replies</h3><p className="big"><strong>{f.confirmed}</strong> coming, {f.waiting} still to answer, {f.declined} can't make it</p><div className="meter" role="img" aria-label={`${f.confirmed} of ${f.invited} are coming`}><i style={{ width: `${(f.confirmed / f.invited) * 100}%` }} /><b style={{ width: `${(f.declined / f.invited) * 100}%` }} /></div></section>
      {state.internal && <section className="module"><h3>{state.internal.title}</h3><Logistics state={state} helper /><Undo title={state.internal.title} reload={reload} /></section>}
      {state.services.map((s: any) => <div key={s.label}><ServiceLink s={s} /><Undo title={s.title} label={s.label} reload={reload} /></div>)}
      <Pickups state={state} reload={reload} />
      <Details state={state} reload={reload} />
      <Agreed state={state} /><Watching state={state} />
      <Food state={state} reload={reload} />
      <Tasting state={state} reload={reload} />
      <Businesses state={state} reload={reload} />
      <Guests state={state} reload={reload} />
      <Money state={state} reload={reload} /><BudgetSheet state={state} reload={reload} />
      <Connections state={state} reload={reload} />
      <Costs state={state} reload={reload} />
      <Memory state={state} reload={reload} />
      <Keeping state={state} reload={reload} />
    </div>
  );
}

/** Rollback, with one plain question. */
function Undo({ title, label, reload }: { title: string; label?: string; reload: () => Promise<void> }) {
  const [sure, setSure] = useState(false), [problem, setProblem] = useState("");
  return <div className="undo">{sure ? <p>Remove {title}? {label ? "Its website and its guests' links stop working. " : ""}Quotes, bookings and allocations stay. <button onClick={async () => { const r = await post("/api/helper/remove", label ? { label } : {}); if (r.ok) await reload(); else setProblem(r.reason); }}>Remove it</button> <button className="quiet" onClick={() => setSure(false)}>Keep it</button></p> : <button className="link" onClick={() => setSure(true)}>Remove this helper</button>}{problem && <p role="alert" className="problem">{problem}</p>}</div>;
}

function Suggest({ state, reload }: Props) {
  const a = useAgent();
  const s = state.suggestion;
  const [step, setStep] = useState<"choices" | "place" | "friend">("choices"), [who, setWho] = useState("Priya"), [invite, setInvite] = useState(""), [problem, setProblem] = useState(""), [only, setOnly] = useState("all");
  const keys = only === "all" ? s.members : [only];
  const exploring = s.state === "exploring" && s.placement;
  const choose = async (choice: string, more: object = {}) => { const r = await post("/api/suggestion", { keys, choice, ...more }); setProblem(r.ok ? "" : r.reason); if (r.invite) setInvite(r.invite); else setStep("choices"); if (!r.invite) await reload(); return r.ok; };
  const design = () => a.send("Please design help for the open need, the way we chose.");
  const rec = s.assessment.placement;
  return (
    <section className="suggest" aria-label="Suggestion">
      <h3>{s.title}</h3><p>{s.body}</p>
      {s.assessment.response !== "specialist" ? <><p>{s.assessment.because}</p><button disabled={a.busy} onClick={async () => { await choose("explore"); await a.send(s.members.includes("stay") ? "Please ask the hotels about rooms for our guests." : "Please ask about travel for our guests."); }}>Ask the coordinator to do it</button></>
        : exploring ? <><p>You chose {s.placement === "internal" ? "to manage this within your wedding website" : "a separate dedicated website"}. Nothing is created until you approve a draft.</p><div className="actions"><button disabled={a.busy} onClick={() => void design()}>Draft it for me</button><button className="quiet" onClick={async () => { const r = await post("/api/draft"); setProblem(r.ok ? "" : r.reason); await reload(); }}>Use the standard draft, no AI</button><button className="link" onClick={() => setStep("place")}>Change my answer</button></div></> : step === "choices" && <p>{s.assessment.because}</p>}
      {step === "place" && rec && <div className="placement"><h4>Would you prefer to manage this within your wedding website or create a separate dedicated website?</h4>
        {(["internal", "external"] as const).map((p) => <button key={p} className={rec.recommended === p ? "" : "quiet"} onClick={() => void choose("explore", { placement: p })}>{p === "internal" ? "Within our wedding website" : "A separate website"}{rec.recommended === p && <small>Suggested</small>}</button>)}<p>{rec.because}</p></div>}
      {step === "friend" && !invite && <form className="inline" onSubmit={(e) => { e.preventDefault(); void choose("delegate", { owner: who.trim() }); }}><label>Who will handle it?<input value={who} onChange={(e) => setWho(e.target.value)} required maxLength={24} /></label><button>Hand it over</button><button type="button" className="link" onClick={() => setStep("choices")}>Back</button></form>}
      {invite && <p>Send {who} this link. It works once. <Copy text={invite} label="Copy link" /> <button className="link" onClick={() => { setInvite(""); setStep("choices"); void reload(); }}>Done</button></p>}
      {!exploring && step === "choices" && s.assessment.response === "specialist" && <>
        {s.members.length > 1 && <label className="only">Decide about<select value={only} onChange={(e) => setOnly(e.target.value)}><option value="all">Rooms and travel together</option><option value="stay">Rooms only</option><option value="arrivals">Travel only</option></select></label>}
        <div className="actions"><button onClick={() => (rec?.ask ? setStep("place") : void choose("explore", { placement: rec?.recommended ?? "internal" }))}>Explore options</button><button className="quiet" onClick={() => setStep("friend")}>Delegate to someone</button><button className="quiet" onClick={() => void choose("arranged")}>Already arranged</button><button className="quiet" onClick={() => void choose("external")}>Managed externally</button><button className="quiet" onClick={() => void choose("later")}>Remind me later</button><button className="link" onClick={() => void choose("dismiss")}>Dismiss</button></div></>}
      {problem && <p role="alert" className="problem">{problem}</p>}
    </section>
  );
}

const LIMIT = (k: string, v: number) => (k.endsWith("budget") ? `Budget £${(v / 100).toLocaleString("en-GB")}` : `${k === "arrive_by" ? "Everyone there by" : "Ceremony at"} ${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`);

function Proposal({ state, reload }: Props) {
  const { proposal: p } = state, b = p.blueprint;
  const [status, setStatus] = useState(""), [busy, setBusy] = useState(false);
  const { model } = useAgent();
  const approve = async () => {
    setBusy(true); setStatus("Creating it");
    const r = await post("/api/proposal/approve", { id: p.id, hash: p.hash });
    if (!r.ok) { setStatus(r.reason); setBusy(false); return; }
    if (r.staged) {
      setStatus("Checking the new site from here, as another website would");
      let passed = false;
      try { const seen = await inspect(`${r.url}/`); passed = seen.errors.length === 0 && seen.network === r.network; } catch { /* reported by the server's answer below */ }
      const done = await post("/api/site/activate", { label: r.label, passed });
      if (!done.ok) { setStatus(done.reason); setBusy(false); return; }
    }
    await reload();
  };
  return (
    <section className="proposal" aria-label="Draft to review">
      <h3>{b.title}</h3><p>{b.purpose}</p><p className="muted">{b.placement === "internal" ? "Will be part of this website." : "Will be its own website, linked to this one."} Drafted by {p.author === "rules" ? "fixed rules, without AI" : model === "scripted-fixture" ? "the scripted test fixture, not an AI model" : `the assistant (${model})`}.</p>
      <div className="cols"><div><h4>It will</h4><ul>{b.responsibilities.map((r: string) => <li key={r}>{r}</li>)}</ul></div>
        <div><h4>Agents</h4><ul>{b.agents.map((a: any) => <li key={a.name}><strong>{nice(a.name)}</strong><br />{a.duty}</li>)}</ul></div>
        <div><h4>Limits it cannot change</h4><ul>{b.constraints.map((c: any) => <li key={c.key}>{LIMIT(c.key, c.value)}</li>)}</ul><h4>May contact</h4><ul>{b.partners.map((x: string) => <li key={x}>{x === "rooms" ? "Lantern Rooms" : "Meridian Coaches"}, asking you each time</li>)}</ul></div></div>
      <p>{b.rationale}</p>
      {p.corrections.length > 0 && <p className="muted">Corrected from your records: {p.corrections.join("; ")}</p>}
      <div className="actions"><button disabled={busy} onClick={() => void approve()}>Approve this draft</button><button className="quiet" disabled={busy} onClick={async () => { await post("/api/proposal/decline", { id: p.id }); await reload(); }}>Decline</button><span className="muted">Version {p.hash.slice(0, 8)}</span></div>
      {status && <p role="status">{status}</p>}
    </section>
  );
}

function Food({ state, reload }: Props) {
  const a = useAgent();
  const c = state.vendors.find((v: any) => v.key === "caterer");
  const grant = state.grants.find((g: any) => g.vendor === "caterer" && !g.revokedAt && new Date(g.expiresAt) > new Date());
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const connect = async () => { setBusy(true); try { const s = await inspect(`${state.catererUrl}/`); const r = await post("/api/vendor", { site_url: `${state.catererUrl}/`, network: s.network, name: s.brand, purpose: "catering", public_key: s.key }); setProblem(r.ok ? "" : r.reason); } catch (e) { setProblem((e as Error).message); } setBusy(false); await reload(); };
  const m = state.meals, stale = state.mealQuote && state.mealQuote.meals !== m.confirmed_meals;
  return (
    <section className="food"><h3>Dinner</h3>
      <p className="big"><strong>{m.confirmed_meals}</strong> meals: {Object.entries(m.by_menu).map(([k, n]) => `${n} ${k}`).join(", ")}</p>
      <MenuChoices state={state} reload={reload} />
      {!c ? <><p>No caterer is connected. Juniper & Rye is an independent demo caterer whose site was built without Vow.</p><button disabled={busy} onClick={() => void connect()}>{busy ? "Checking their site" : "Check and connect Juniper & Rye"}</button></>
        : <><p><strong>{c.name}</strong> is connected. {state.mealQuote ? `${state.mealQuote.status === "booked" ? `Dinner is booked, code ${state.mealQuote.code}: ` : "Their last quote to you was "}${state.mealQuote.total} for ${state.mealQuote.meals} meals.${stale ? ` You now have ${m.confirmed_meals}.` : ""}` : "You have no quote yet."}</p>
          <div className="actions"><button disabled={a.busy} onClick={() => void a.send("Ask our caterer for a quote for everyone who has confirmed.")}>Ask them for a quote</button>{state.mealQuote?.status === "quote" && !stale && <button className="quiet" disabled={a.busy} onClick={() => void a.send(`Please reserve dinner with the caterer, quote ${state.mealQuote.id}.`)}>Reserve dinner</button>}<a className="btn quiet" target="_blank" rel="noreferrer" href={`${state.catererUrl}/kitchen?wedding=${encodeURIComponent(state.peerUrl)}&name=${encodeURIComponent(`${state.couple.a} and ${state.couple.b}`)}`}>Open the caterer's own desk</a></div>
          <p>Their staff need your code as well as your address: <code>{c.clientCode}</code> <Copy text={c.clientCode} label="Copy code" />{c.siteUrl.startsWith(state.catererUrl) && <> <a href={`${state.catererUrl.replace(/\/$/, "")}/kitchen?wedding=${encodeURIComponent(state.peerUrl)}&name=${encodeURIComponent(`${state.couple.a} and ${state.couple.b}`)}#code=${c.clientCode}`} target="_blank" rel="noreferrer">Open their kitchen desk, as demo staff</a></>}</p>
          <div className="sharing"><h4>Let {c.name} check your numbers</h4>
            {grant ? <><p>They can read the confirmed total, the count for each menu, and when those last changed, until {new Date(grant.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}. {grant.lastUsedAt ? `Last read ${when(grant.lastUsedAt)}.` : "Not read yet."}</p><p>Their assistant uses <code>{state.peerUrl}</code> <Copy text={state.peerUrl} label="Copy address" /></p><button className="quiet" onClick={async () => { await post("/api/grant/revoke", { id: grant.id }); await reload(); }}>Stop sharing</button></>
              : <><p>Their site could then read three things when it needs them: the confirmed total, the count for each menu, and when those last changed. Never names, contact details, dietary needs, notes or budget. You can stop at any time.</p><button onClick={async () => { const r = await post("/api/grant", { vendor_key: "caterer", days: 30 }); setProblem(r.ok ? "" : r.reason); await reload(); }}>Share meal totals for 30 days</button></>}</div></>}
      {problem && <p role="alert" className="problem">{problem}</p>}
    </section>
  );
}

function Businesses({ state, reload }: Props) {
  const [url, setUrl] = useState(""), [seen, setSeen] = useState<any>(null), [purpose, setPurpose] = useState("photography"), [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const look = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setSeen(null); setProblem(""); try { setSeen(await inspect(url.trim())); } catch (x) { setProblem(`That site could not be loaded as an agentic site: ${(x as Error).message}`); } setBusy(false); };
  const connect = async () => { const r = await post("/api/vendor", { site_url: url.trim(), network: seen.network, name: seen.brand, purpose, public_key: seen.key }); if (r.ok) { setSeen(null); setUrl(""); await reload(); } else setProblem(r.reason); };
  return (
    <section id="businesses" className="connected"><h3>Businesses</h3>
      <ul>{state.vendors.map((v: any) => <li key={v.key}><a href={v.siteUrl} target="_blank" rel="noreferrer">{v.name}</a><span>{v.purpose}{v.contact ? `, ${v.contact}` : ""}</span>{!["rooms", "coaches", "venue", "photography"].includes(v.key) && <button className="link" onClick={async () => { await post("/api/vendor/remove", { key: v.key }); await reload(); }}>Remove</button>}</li>)}</ul>
      <form className="inline" onSubmit={look}><label>Connect another business that has an agentic website<input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://their-site.example/" /></label><button className="quiet" disabled={busy}>{busy ? "Checking" : "Check this site"}</button></form>
      {seen && <Dialog title={seen.brand} onClose={() => setSeen(null)} wide><p>Loaded from {new URL(url).host}. {seen.errors.length ? `It has problems: ${seen.errors.join("; ")}` : "Its network file is valid."}</p><p>{seen.agents.length} agents. <strong>{nice(seen.front)}</strong> would answer you.</p><ul>{seen.actions.map((x: any) => <li key={x.name}>{nice(x.name)}{x.effect !== "read" && ", asks first"}</li>)}</ul><p>{seen.key ? "It can prove who it is, so you could share totals with it." : "It publishes no key, so it can only see your public details."}</p>
        <label>What is it for?<select value={purpose} onChange={(e) => setPurpose(e.target.value)}>{["catering", "photography", "venue", "rooms", "travel", "other"].map((x) => <option key={x}>{x}</option>)}</select></label><div className="actions"><button disabled={!!seen.errors.length} onClick={() => void connect()}>Connect</button><button className="quiet" onClick={() => setSeen(null)}>Cancel</button></div></Dialog>}
      {problem && <p role="alert" className="problem">{problem}</p>}
    </section>
  );
}

function Guests({ state, reload }: Props) {
  const [q, setQ] = useState(""), [all, setAll] = useState(false), [pick, setPick] = useState<any>(state.guests[0]), [link, setLink] = useState("");
  const found = state.guests.filter((g: any) => g.name.toLowerCase().includes(q.toLowerCase()));
  const shown = all ? found : found.slice(0, 8);
  return (
    <section className="guests"><h3>Guests and invitations</h3>
      <div className="invite"><div><Card a={state.couple.a} b={state.couple.b} guest={pick.name} state={state} /></div><div>
        <fieldset><legend>Look of the invitation and website</legend>{["dusk", "meadow", "ink"].map((s) => <label key={s} className={`look ${s}`}><input type="radio" checked={state.style === s} onChange={async () => { await post("/api/details", { changes: [{ key: "style", value: s, version: state.details.style.version }] }); await reload(); }} />{s}</label>)}</fieldset>
        <p>{pick.name}'s link opens their own invitation and reply.</p><div className="actions"><button onClick={async () => { const r = await post("/api/invite", { guest: pick.id }); if (r.ok) setLink(r.link); }}>Make {pick.name.split(" ")[0]}'s link</button>{link && <Copy text={link} label="Copy link" />}</div><p className="muted">This demo never sends messages.</p></div></div>
      <label className="search">Find a guest<input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <div className="scroll"><table><thead><tr><th>Name</th><th>Reply</th><th>Dinner</th><th>Travel</th><th>Room</th><th>Pick-up</th></tr></thead><tbody>{shown.map((g: any) => <tr key={g.id}><td><button className="link" onClick={() => { setPick(g); setLink(""); }}>{g.name}</button></td><td>{g.status === "yes" ? "Coming" : g.status === "no" ? "Can't come" : "Waiting"}</td><td>{g.menu}{g.diet ? `, ${nice(g.diet)}` : ""}</td><td>{g.travel}{g.stepFree ? ", step-free" : ""}</td><td>{g.room ?? (g.needsRoom ? "Wants one" : "")}</td><td>{state.logistics.coach?.trips.filter((t: any) => t.id === g.trip).map((t: any) => `${t.leaves}, ${t.from}`)[0] ?? ""}</td></tr>)}</tbody></table></div>
      {found.length > 8 && <button className="link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${found.length}`}</button>}
    </section>
  );
}

export function Delegate({ state, reload }: Props) {
  const [note, setNote] = useState("");
  if (!state.handling?.length) return <section><h2>Hello {state.subject}</h2><p>The couple has not asked you to handle anything yet.</p></section>;
  const helper = state.services.length > 0;
  const start = async (placement: string) => { const a = await post("/api/suggestion", { keys: state.handling, choice: "explore", placement }); const r = a.ok ? await post("/api/draft") : a; setNote(r.ok ? "Sent to the couple. Nothing is created until they approve it." : r.reason); await reload(); };
  return <section className="planning"><h2>{state.subject}, you're handling {state.handling.map((k: string) => NEED[k]!.toLowerCase()).join(" and ")}</h2><p>You can see counts and plans, but not the guest list or the budget for anything else. The site will not suggest or change anything here without you.</p><Logistics state={state} helper={false} />{!helper && <div className="actions"><button className="quiet" onClick={() => void start("internal")}>Suggest a helper to the couple</button></div>}{note && <p role="status">{note}</p>}{state.services.map((s: any) => <ServiceLink key={s.label} s={s} />)}</section>;
}

export function VendorView({ state }: { state: State }) {
  const v = state.vendor;
  return <section className="planning"><h2>{v.name}</h2>{v.meals ? <><p className="big"><strong>{v.meals.confirmed_meals}</strong> meals: {Object.entries(v.meals.by_menu).map(([k, n]) => `${n} ${k}`).join(", ")}</p><p>Version {v.meals.version}, last changed {when(v.meals.as_of)}. Shared with you until {new Date(v.sharedUntil).toLocaleDateString("en-GB")}.</p><p>Your own assistant can read this at <code>{v.peerUrl}</code> <Copy text={v.peerUrl} /></p></> : <p>The couple is not sharing any numbers with you at the moment.</p>}</section>;
}
