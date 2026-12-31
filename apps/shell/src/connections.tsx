import { type FormEvent, useEffect, useRef, useState } from "react";
import { useAgent } from "./agent.tsx";
import { post, type State } from "./api.ts";
import { Copy, day as longDay, Dialog, when } from "./parts.tsx";
import { postReading, visit } from "./visit.ts";

type Props = { state: State; reload: () => Promise<void> };
const STATUS: Record<string, string> = { found: "Not in use yet", waiting: "Waiting for your approval", active: "Connected", review: "Paused, because it changed", pending: "Sign-in not finished", unfinished: "Sign-in not finished", broken: "Needs reconnecting" };
const what = (e: any) => (e instanceof Error ? e.message : String(e));

/** The plus button and everything connected. A status here is always one the server has checked. */
export function Connections({ state, reload }: Props) {
  const [open, setOpen] = useState(false), [note, setNote] = useState("");
  useEffect(() => {
    const m = /^#connect=(.*)$/.exec(location.hash);
    if (m) { const t = decodeURIComponent(m[1]!); setNote(t === "ok" ? "Connected." : t); history.replaceState(null, "", location.pathname); }
  }, []);
  const g = state.google, act = async (path: string, body: object, good = "") => { const r = await postReading(path, body as Record<string, unknown>); setNote(r.ok ? (r.note ?? r.answered ?? good) : r.reason); await reload(); return r; };
  return (
    <section className="connections" aria-label="Connected services"><h3>Connected services</h3>
      <button onClick={() => setOpen(true)} aria-haspopup="dialog"><span aria-hidden="true">+ </span>Connect a service</button>
      {note && <p role="status">{note}</p>}
      <ul className="plain">
        {g.services.flatMap((s: any) => s.connections.map((c: any) => <li key={c.id}><span><strong>{s.name}</strong>{s.service === "calendar" && c.person ? `, ${c.person}'s` : ""}: {STATUS[c.status]}. {c.problem} {g.mode === "standin" && <em>A practice stand-in on this computer, not Google. </em>}{c.checkedAt && <small>Last worked {when(c.checkedAt)}.</small>}{c.link && <> <a href={c.link} target="_blank" rel="noreferrer">Open</a></>}
          <details><summary>What it may do</summary><ul>{s.permissions.map((p: string) => <li key={p}>{p}</li>)}</ul></details></span>
          <span className="actions">{c.status === "active" ? <button className="link" onClick={() => void act("/api/google/check", { id: c.id })}>Test</button> : c.mine && <Google service={s.service} label="Reconnect" onProblem={setNote} />}<button className="link" onClick={() => void act("/api/google/remove", { id: c.id })}>Disconnect</button></span></li>))}
        {state.outside.map((s: any) => <li key={s.id + s.status} className="outside"><Outside s={s} act={act} state={state} reload={reload} /></li>)}
      </ul>
      {state.outside.length === 0 && g.services.every((s: any) => !s.connections.length) && <p>Nothing is connected.</p>}
      {state.outside.filter((s: any) => s.status === "active").map((s: any) => <ServiceModule key={s.id} s={s} />)}
      <Files state={state} reload={reload} /><Assistants state={state} reload={reload} />
      {open && <Dialog title="Connect a service" onClose={() => setOpen(false)} wide><Add state={state} reload={reload} close={() => setOpen(false)} say={setNote} /></Dialog>}
    </section>
  );
}

function Google({ service, label, onProblem }: { service: string; label: string; onProblem: (t: string) => void }) {
  return <button className={label === "Reconnect" ? "link" : "quiet"} onClick={async () => { const r = await post("/api/google/start", { service }); if (r.ok) location.assign(r.url); else onProblem(r.reason); }}>{label}</button>;
}

function Add({ state, reload, close, say }: Props & { close: () => void; say: (t: string) => void }) {
  const [url, setUrl] = useState(""), [agree, setAgree] = useState(false), [problem, setProblem] = useState(""), [busy, setBusy] = useState(false), [kind, setKind] = useState<"discover" | "site">("discover"), g = state.google;
  const find = async (e: FormEvent) => { e.preventDefault(); setProblem(""); setBusy(true); const r = await postReading(`/api/service/${kind}`, { url, consent: agree }); setBusy(false); if (!r.ok) return setProblem(r.reason); await reload(); say(`${r.service} answered. Look at what it offers before you decide.`); close(); };
  return (
    <>
      {g.services.map((s: any) => { const mine = s.connections.find((c: any) => c.status === "active" && (c.mine || s.service !== "calendar")); return (
        <section key={s.service}><h3>{s.name}</h3><ul>{s.permissions.map((p: string) => <li key={p}>{p}</li>)}</ul>
          {mine ? <p>Connected.</p> : g.mode === "off" ? <p>Not available yet. The owner of this site has to set up Google sign-in first.</p> : !g.ready ? <p>Keep this wedding with an account first. A disposable demo can't hold access to Google.</p> : <><Google service={s.service} label={`Connect ${s.name}`} onProblem={setProblem} />{g.mode === "standin" && <p>This opens a practice stand-in on this computer. It is not Google.</p>}</>}</section>); })}
      <section><h3>Another service, by its address</h3>
        <form onSubmit={(e) => void find(e)}><label>What is at this address?<select value={kind} onChange={(e) => setKind(e.target.value as "site")}><option value="discover">An MCP service</option><option value="site">An agentic website that shares tools</option></select></label><label>Address<input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={kind === "site" ? "https://example.com/" : "https://example.com/mcp"} required /></label>
          <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required /> Vow's server{kind === "site" && " and this browser"} may contact this address and read what it offers. Nothing about your wedding is sent.</label>
          <button disabled={busy}>{busy ? "Looking" : "See what it offers"}</button></form></section>
      <section><h3>A business with its own agentic website</h3><p>Add it by address under <a href="#businesses" onClick={close}>Businesses</a>. Its assistant and yours can then talk to each other.</p></section>
      {problem && <p role="alert" className="problem">{problem}</p>}<button className="quiet" onClick={close}>Close</button>
    </>
  );
}

/** One outside service: what it says it can do, the draft, the approval, and what changed. */
function Outside({ s, act, state, reload }: { s: any; act: (p: string, b: object, good?: string) => Promise<any>; state: State; reload: () => Promise<void> }) {
  const a = useAgent(), [use, setUse] = useState<string[]>(s.tools.filter((t: any) => !s.repair.length || s.keeps.includes(t.remote) || s.repair.some((r: any) => r.remote === t.remote)).map((t: any) => t.name)), [diff, setDiff] = useState<any>(null), choosing = s.status === "found" || s.status === "review"; void state; void reload;
  return (
    <div>
      <p><strong>{s.name}</strong> ({s.host}): {STATUS[s.status]}. {s.problem} {s.checkedAt && <small>Last read {when(s.checkedAt)}.</small>}</p>
      {s.heldUntil && <p role="status" className="problem">It keeps failing, so we stopped asking it until {when(s.heldUntil)}. Then one request may try again. Everything else still works.</p>}
      {s.repair.length > 0 && <><p>What we think happened. Check it before you agree:</p><ul>{s.repair.map((r: any) => <li key={r.remote}>“{r.was}” is now “{r.now}”.</li>)}</ul></>}
      {s.changes.length > 0 && <><p>What changed since you approved it:</p><ul>{s.changes.map((c: string) => <li key={c}>{c}</li>)}</ul></>}
      {choosing && <fieldset><legend>What may your assistant use?</legend><p>These words come from the service. We have not checked them.</p>{s.tools.map((t: any) => <label className="check" key={t.name}><input type="checkbox" checked={use.includes(t.name)} onChange={(e) => setUse(e.target.checked ? [...use, t.name] : use.filter((u) => u !== t.name))} /> <span><strong>{t.title}</strong>. {t.about} <em>{t.readOnly ? "It says it only reads." : "It can change something, so you are asked each time."}</em></span></label>)}</fieldset>}
      {s.refused.length > 0 && <details><summary>{s.refused.length} not usable</summary><ul>{s.refused.map((r: any, i: number) => <li key={i}>{r.tool}: {r.why}.</li>)}</ul></details>}
      {s.status === "waiting" && <div className="draft"><h4>{s.blueprint.title}</h4><p>{s.blueprint.purpose}. It lives in your planning page, because only you use it, so it needs no website of its own.</p>
        <ul><li>It can use: {s.tools.filter((t: any) => t.allowed).map((t: any) => t.title).join(", ")}</li><li>It sends {s.host} only what you type or ask for. No guest details.</li><li>Cost: nothing extra from us. Questions you ask it use your assistant's model.</li>{s.via === "site" && <li>Your browser asks {s.host} directly. You see exactly what is sent, and agree, each time.</li>}<li>You can disconnect it at any time.</li></ul></div>}
      <div className="actions">
        {choosing && <button disabled={!use.length} onClick={() => void act("/api/service/draft", { id: s.id, tools: use }, "Drafted. Nothing is switched on yet.")}>Draft a helper</button>}
        {choosing && <button className="quiet" disabled={a.busy} onClick={() => void a.send("Please design a helper for the service we just added.")}>Ask the assistant to draft it</button>}
        {s.status === "waiting" && <button onClick={() => void act("/api/service/approve", { id: s.id, hash: s.approval }, "Switched on.")}>Approve and switch on</button>}
        {s.status === "active" && <button className="link" onClick={() => void act("/api/service/check", { id: s.id })}>Test</button>}
        {s.blueprint && <button className="link" onClick={async () => setDiff(await (await fetch(`/api/service/compare?id=${s.id}`)).json())}>See the network before and after</button>}
        <button className="link" onClick={() => void act("/api/service/remove", { id: s.id }, "Disconnected.")}>{s.status === "active" ? "Disconnect" : "Remove"}</button></div>
      {diff?.ok && <Dialog title="Agent network, before and after" onClose={() => setDiff(null)} wide><div className="tech-grid">{(["before", "after"] as const).map((k) => <div key={k}><h3>{k === "before" ? "Without this service" : "With it"}</h3><p>{diff[k]?.tools.filter((t: any) => t.instructions).map((t: any) => t.name).join(", ")}</p><Copy text={JSON.stringify(diff[k], null, 1)} label="Copy JSON" /><pre tabIndex={0}>{JSON.stringify(diff[k], null, 1)}</pre></div>)}</div><button onClick={() => setDiff(null)}>Close</button></Dialog>}
    </div>
  );
}

/** A working form for any approved tool, drawn only from its fields. */
export function ServiceModule({ s }: { s: any }) {
  const tools = s.tools.filter((t: any) => t.allowed), [pick, setPick] = useState(tools[0]?.name), t = tools.find((x: any) => x.name === pick) ?? tools[0];
  if (!t) return null;
  return <section className="module" aria-label={s.name}><h4>{s.name}</h4>{tools.length > 1 && <label>What would you like?<select value={t.name} onChange={(e) => setPick(e.target.value)}>{tools.map((x: any) => <option key={x.name} value={x.name}>{x.title}</option>)}</select></label>}<ToolForm key={t.name} t={t} from={s.name} asks={s.via === "site"} /></section>;
}
function ToolForm({ t, from, asks }: { t: any; from: string; asks: boolean }) {
  const [answer, setAnswer] = useState<any>(null), [ask, setAsk] = useState<any>(null), [busy, setBusy] = useState(false);
  const run = async (args: object, approval?: string) => { setBusy(true); setAsk(null); const r = await post(`/api/act/${t.name}`, { args, approval, request_id: crypto.randomUUID() }); setAnswer(r.visit ? await visit(r.visit) : r); setBusy(false); };
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget), args: Record<string, unknown> = {};
    for (const x of t.fields) {
      const v = String(f.get(x.name) ?? "").trim();
      if (x.kind === "yesno") { if (x.required || f.has(x.name)) args[x.name] = f.has(x.name); } else if (x.kind === "list") { const l = x.options ? f.getAll(x.name).map(String) : v.split(",").map((i) => i.trim()).filter(Boolean); if (l.length || x.required) args[x.name] = l; } else if (v) args[x.name] = x.kind === "number" ? Number(v) : v;
    }
    if (t.readOnly && !asks) return run(args);
    const { getReview } = await import("./api.ts"); const shown = await getReview(t.name, args, {}); if (shown.ok) setAsk({ ...shown, args }); else setAnswer(shown);
  };
  return (
    <form onSubmit={(e) => void submit(e).catch((x) => setAnswer({ ok: false, reason: what(x) }))}>
      {t.about && <p>{t.about}</p>}
      {t.fields.map((x: any) => x.kind === "yesno" ? <label className="check" key={x.name}><input type="checkbox" name={x.name} /> {x.label}. {x.help}</label>
        : x.kind === "list" && x.options ? <fieldset key={x.name}><legend>{x.label}</legend>{x.options.map((o: string) => <label className="check" key={o}><input type="checkbox" name={x.name} value={o} /> {o}</label>)}</fieldset>
        : <label key={x.name}>{x.label}{!x.required && ", if you like"}{x.help && <small> {x.help}</small>}{x.kind === "choice" ? <select name={x.name} required={x.required}>{!x.required && <option value="" />}{x.options.map((o: string) => <option key={o}>{o}</option>)}</select> : <input name={x.name} type={x.kind === "number" ? "number" : x.kind === "date" ? "date" : "text"} min={x.min} max={x.max} step={x.step ?? (x.kind === "number" ? "any" : undefined)} maxLength={x.maxLength} required={x.required} />}</label>)}
      <button disabled={busy}>{busy ? "Asking" : `Ask ${from}`}</button>
      {ask && <Dialog title={ask.title} onClose={() => setAsk(null)}><ul>{ask.lines.map((l: string, i: number) => <li key={i}>{l}</li>)}</ul><button onClick={() => void run(ask.args, ask.approval)}>Yes, send this</button> <button className="quiet" type="button" onClick={() => setAsk(null)}>Don't do this</button></Dialog>}
      {answer && <div role="status">{answer.ok ? <><p>{answer.from} answered. This comes from them, and we have not checked it. Don't rely on it alone where someone's health is at stake.</p><Value v={answer.answer} /></> : <p className="problem">{answer.reason}</p>}</div>}
    </form>
  );
}
/** Plain text and tables only: nothing from outside is ever treated as markup. */
function Value({ v, depth = 0 }: { v: any; depth?: number }) {
  if (v === null || typeof v !== "object") return <>{typeof v === "boolean" ? (v ? "yes" : "no") : String(v ?? "")}</>;
  if (depth > 3) return <>{JSON.stringify(v)}</>;
  if (Array.isArray(v)) return <ul>{v.slice(0, 40).map((x, i) => <li key={i}><Value v={x} depth={depth + 1} /></li>)}</ul>;
  return <dl>{Object.entries(v).slice(0, 40).map(([k, x]) => <div key={k}><dt>{k.replaceAll("_", " ")}</dt><dd><Value v={x} depth={depth + 1} /></dd></div>)}</dl>;
}

function Files({ state, reload }: Props) {
  const c = state.google.services.find((s: any) => s.service === "drive").connections.find((x: any) => x.status === "active"), [name, setName] = useState(`${state.brand ?? "Our"} wedding`.slice(0, 60)), [kind, setKind] = useState("contract"), [say, setSay] = useState(""), file = useRef<HTMLInputElement>(null), last = useRef({ key: "", id: "" });
  if (!c) return null;
  const b64 = (t: string) => btoa(String.fromCharCode(...new TextEncoder().encode(t))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  const send = async (e: FormEvent) => {
    e.preventDefault(); const f = file.current?.files?.[0]; if (!f) return;
    const key = `${kind}:${f.name}:${f.size}:${f.lastModified}`; if (last.current.key !== key) last.current = { key, id: crypto.randomUUID() }; // the same file sent again is the same request
    setSay("Sending"); const r = await fetch("/api/drive/upload", { method: "POST", headers: { "content-type": "application/octet-stream", "x-file-kind": kind, "x-file-name": b64(f.name), "x-request-id": last.current.id }, body: f }).then((x) => x.json() as Promise<any>, () => ({ ok: false, reason: "It did not arrive. Trying again is safe." }));
    setSay(r.ok ? `${r.name} is in ${r.folder ?? "your folder"}.` : r.reason); await reload();
  };
  return (
    <section aria-label="Wedding files"><h4>Wedding files in Google Drive</h4>
      {!c.folder ? <form className="inline" onSubmit={async (e) => { e.preventDefault(); const r = await post("/api/drive/folder", { name }); setSay(r.ok ? "" : r.reason); await reload(); }}><label>Name for a new folder<input value={name} onChange={(e) => setName(e.target.value)} required minLength={3} maxLength={60} /></label><button>Make this folder</button></form>
        : <><form className="inline" onSubmit={(e) => void send(e)}><label>File<input ref={file} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" required /></label><label>It is a<select value={kind} onChange={(e) => setKind(e.target.value)}><option value="contract">contract</option><option value="invitation">invitation card</option><option value="photo">photo</option></select></label><button>Add to "{c.folder}"</button></form><ul>{c.files.map((f: any) => <li key={f.at}>{f.link ? <a href={f.link} target="_blank" rel="noreferrer">{f.name}</a> : f.name}, {f.kind}</li>)}</ul></>}
      {say && <p role="status">{say}</p>}
    </section>
  );
}

export function BudgetSheet({ state, reload }: Props) {
  const c = state.google.services.find((s: any) => s.service === "sheets").connections.find((x: any) => x.status === "active"), [p, setP] = useState<any>(null), [pick, setPick] = useState<Record<string, string>>({}), [say, setSay] = useState("");
  if (!c) return null;
  const look = async () => { const r = await post("/api/budget/preview"); setPick({}); setP(r.ok ? r : null); setSay(r.ok ? "" : r.reason); };
  const go = async () => { const r = await post("/api/budget/sync", { hash: p.hash, choices: pick }); if (r.ok) { setP(null); setSay(`Both match. ${r.from_sheet} came from the spreadsheet, ${r.to_sheet} went to it.`); } else { setSay(r.reason); if (r.code === "changed") await look(); } await reload(); };
  return (
    <div className="sheet"><p>Budget spreadsheet: {c.syncedAt ? `last matched ${when(c.syncedAt)}` : "not made yet"}. {c.link && <a href={c.link} target="_blank" rel="noreferrer">Open it</a>}</p>
      {!p && <button className="quiet" onClick={() => void look()}>{c.syncedAt ? "Compare with the spreadsheet" : "Make the budget spreadsheet"}</button>}
      {p && <div className="draft"><h4>{p.first ? "Make a spreadsheet with this budget?" : "What will change"}</h4>
        {!p.first && !p.take.length && !p.send.length && !p.conflicts.length && <p>Both already match.</p>}
        {p.take.length > 0 && <><p>From the spreadsheet to here</p><ul>{p.take.map((x: any) => <li key={x.key}>{x.label}: {x.here} becomes {x.there}</li>)}</ul></>}
        {p.send.length > 0 && <><p>From here to the spreadsheet</p><ul>{p.send.map((x: any) => <li key={x.key}>{x.label}: {x.there ? `${x.there} becomes ` : ""}{x.here}</li>)}</ul></>}
        {p.conflicts.map((x: any) => <fieldset key={x.key}><legend>{x.label}: which one is right?</legend><p>{x.why}</p><label className="check"><input type="radio" name={x.key} onChange={() => setPick({ ...pick, [x.key]: "here" })} /> Here: {x.here}</label>{x.readable && <label className="check"><input type="radio" name={x.key} onChange={() => setPick({ ...pick, [x.key]: "there" })} /> Spreadsheet: {x.there}</label>}</fieldset>)}
        {p.extra.length > 0 && <p>Rows that are only in the spreadsheet stay there: {p.extra.join(", ")}.</p>}
        <div className="actions"><button onClick={() => void go()}>{p.first ? "Make it" : "Make both match"}</button><button className="quiet" onClick={() => setP(null)}>Cancel</button></div></div>}
      {say && <p role="status">{say}</p>}</div>
  );
}

export function Tasting({ state, reload }: Props) {
  const a = useAgent(), t = state.tasting, [free, setFree] = useState<any>(null), [ask, setAsk] = useState<any>(null), [say, setSay] = useState("");
  const cal = async (body: object) => { const r = await post("/api/tasting/calendars", body); if (r.review) { setAsk(r); setSay(""); } else { setAsk(r.code === "edited" ? { edited: true, hash: (body as any).hash } : null); setSay(r.results ? `${r.results.map((x: any) => `${x.who}'s calendar: ${x.what}`).join(". ")}. ${r.reason ?? ""}` : r.reason); } };
  return (
    <section aria-label="Menu tasting"><h3>Menu tasting</h3>
      {t.booked ? <p>Booked with {t.vendor} on {longDay(t.booked.day)} at {t.booked.slot}. Code {t.booked.code}. A simulated booking.</p> : <p>No tasting is booked.</p>}
      <div className="actions"><button className="quiet" disabled={a.busy} onClick={() => { setFree(null); void a.send("Which menu tasting times does our caterer have?").then(reload); }}>Ask for tasting times</button>
        {t.offered.length > 0 && <button className="quiet" onClick={async () => { const r = await post("/api/tasting/match"); setFree(r.ok ? r : null); setSay(r.ok ? "" : r.reason); }}>Find times that suit us both</button>}
        {t.booked && <button className="quiet" onClick={() => void cal({})}>Add it to our calendars</button>}</div>
      {t.offered.length > 0 && !free && <p>{t.vendor} offered {t.offered.length} times. {state.google.ready ? "" : "Comparing calendars needs a kept wedding."}</p>}
      {free && <><p>{free.free.length ? `${free.people.join(" and ")} are both free at these times:` : "None of these times suits you both."}</p><ul className="plain">{free.free.slice(0, 12).map((s: any) => <li key={s.day + s.slot}>{longDay(s.day)} at {s.slot} <button className="link" disabled={a.busy} onClick={() => void a.send(`Please book a menu tasting on ${s.day} at ${s.slot} for 2 people.`).then(() => { setFree(null); return reload(); })}>Ask to book this</button></li>)}</ul></>}
      {ask?.review && <Dialog title={ask.review.title} onClose={() => setAsk(null)}><ul>{ask.review.lines.map((l: string) => <li key={l}>{l}</li>)}</ul><button onClick={() => void cal({ hash: ask.hash })}>Yes, add it</button> <button className="quiet" onClick={() => setAsk(null)}>Not now</button></Dialog>}
      {ask?.edited && <button className="quiet" onClick={() => void cal({ hash: ask.hash, replace: true })}>Replace the edited event</button>}
      {say && <p role="status">{say}</p>}
    </section>
  );
}

function Assistants({ state, reload }: Props) {
  return (
    <section aria-label="Assistants that can read this wedding"><h4>Use your own assistant</h4>
      <p>An assistant such as Claude can read this wedding's plans, if you allow it. The address alone gives no access. <code>{state.mcpUrl}</code> <Copy text={state.mcpUrl} label="Copy address" /></p>
      {/^http:/.test(state.mcpUrl) && <p>Claude can only reach a public https address, so this one works with test programs on this computer.</p>}
      <ul className="plain">{state.assistants.map((x: any) => { const over = x.revokedAt || Date.parse(x.expiresAt) < Date.now(); return <li key={x.id}><span><strong>{x.name}</strong> ({x.from}): {over ? "Access has ended" : "Can read"}. {!over && <small>Until {longDay(x.expiresAt)}. {x.lastUsedAt ? `Last used ${when(x.lastUsedAt)}.` : "Not used yet."}</small>}{!over && <details><summary>What it can read</summary><ul>{x.scopes.map((s: string) => <li key={s}>{s}</li>)}</ul></details>}</span>{!over && <button className="link" onClick={async () => { await post("/api/assistant/end", { id: x.id }); await reload(); }}>End access</button>}</li>; })}</ul>
    </section>
  );
}
