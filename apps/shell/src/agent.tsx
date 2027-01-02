import { createContext, type FormEvent, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { priceOf } from "../../../packages/genesis/src/providers.ts";
import { type Budgets, withBudget, Workflow } from "../../../packages/genesis/src/budget.ts";
import { type Handed, Handover } from "../../../packages/genesis/src/handover.ts";
import { claimsMore, type Entry, Ledger, type Outcome } from "../../../packages/genesis/src/outcome.ts";
import { Progress } from "../../../packages/genesis/src/progress.ts";
import { foldTurns } from "../../../packages/genesis/src/context.ts";
import { explain } from "../../../packages/genesis/src/failures.ts";
import { understand } from "../../../packages/vow/src/answers.ts";
import { byok, getReview, runtime } from "./api.ts";
import { Dialog } from "./parts.tsx";
import { Settings } from "./settings.tsx";
import { visit } from "./visit.ts";

export interface Turn { who: "you" | "agent" | "problem"; text: string; ms?: number; path?: string[]; /** Answered from the details, with no model. */ asked?: string; /** The message that failed, to send again. */ again?: string; /** What really happened, from the receipts. Never the assistant's words. */ record?: string[] }
interface Consent { kind: "consent"; label: string; host: string; request: string; attached: Record<string, any>; done: (a: string) => void }
/** One write waiting for a person. `sly` is what the agents would send with it; the server picks out what the action may read. */
interface Confirm { kind: "confirm"; action: string; args: any; final: boolean; shown: { ok: true; title: string; lines: string[]; approval: string } | { ok: false; reason: string }; done: (a: Answer) => void }
type Answer = { approval?: string; reason?: string };
interface Window_ { kind: "window"; label: string; host: string; url: string; opened: (w: Window) => void; stop: () => void }
interface Agent { turns: Turn[]; busy: boolean; open: boolean; setOpen: (o: boolean) => void; send: (text: string, model?: boolean) => Promise<void>; /** Sends the failed message again. */ retry: () => void; /** What is known so far: the words that have arrived, and what is being done. */ live: { words: string; doing: string }; /** A question is open, so the work waits for the person. */ asking: boolean; model: string; events: any[]; spent: (ReturnType<Workflow["report"]> & { outcome: Outcome | null; handovers: Handed[];  first_words_ms: number | null; answer_began_ms: number | null; whole_ms: number | null }) | null; ready: boolean; restart: () => void }

const Ctx = createContext<Agent>(null as never);
export const useAgent = () => useContext(Ctx);

/** With a visitor's own key and a known price, one message may cost at most this much. Provisional, like the token limits. */
const MOST_USD = 0.5;

/** The brief that must be read first, what in it says a draft is due, and the one tool whose arguments are that draft. */
const DRAFTS: Record<string, [string, string]> = { website_get_expansion_brief: ["valid_start", "website_propose_capability"], website_get_service_brief: ["service_id", "website_propose_service_helper"] };
function draftDue(messages: any[]): string | null {
  const last = messages.at(-1), rule = last?.role === "tool" ? DRAFTS[last.name] : undefined; if (!rule) return null;
  let v = last.content; for (let i = 0; i < 3 && typeof v === "string"; i++) { try { v = JSON.parse(v); } catch { return null; } }
  const brief = v?.result && typeof v.result === "object" ? v.result : v; return brief?.ok && brief[rule[0]] ? rule[1] : null;
}

export function AgentProvider({ version, eventRef, budgets, paid, details, children }: { version: string; eventRef: string; budgets: Budgets; /** The smaller limits that hold when the couple pays for this person. With the visitor's own key they do not. */ paid?: Budgets; /** This site keeps a wedding's details, so everyday questions need no model. */ details?: boolean; children: ReactNode }) {
  const engine = useRef<any>(null);
  const attached = useRef<Record<string, any>>({});
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [model, setModel] = useState("");
  const [events, setEvents] = useState<any[]>([]);
  // Questions wait their turn. Two can be asked at once, and each must get its own answer or the turn never ends.
  const [asks, setAsks] = useState<Array<Consent | Confirm | Window_>>([]), ask = asks[0] ?? null;
  const put = <T extends Consent | Confirm | Window_>(q: T) => setAsks((all) => [...all, q]), drop = (q: unknown) => setAsks((all) => all.filter((x) => x !== q));
  const [setup, setSetup] = useState(0);
  const loading = useRef<Promise<void> | null>(null);
  /** Answers already given to the runtime's own question, waiting for the action to run. */
  const answered = useRef(new Map<string, Answer>());
  const turn = useRef<any>(null);
  /** One budget for each message. Its helpers, retries and every partner's agents share it. */
  const flow = useRef<Workflow | null>(null);
  /** What one assistant passed on to another in this message, and what came of every action. Both are kept by fixed code. */
  const ledger = useRef(new Ledger()), handover = useRef(new Handover());
  /** The price of the visitor's own model, when it is a published one. */
  const ceiling = useRef<{ price: ReturnType<typeof priceOf>; usd: number }>({ price: null, usd: MOST_USD });
  const [spent, setSpent] = useState<Agent["spent"]>(null);
  const effects = useRef<(tool: string) => string | undefined>(() => undefined);
  const limits = useRef(budgets), [live, setLive] = useState({ words: "", doing: "" });
  /** When the person pressed Send, and when the first words of any kind and of the answer itself came up. */
  const clock = useRef({ from: 0, first: 0, answer: 0 });
  const working = useRef({
    words: (words: string) => { const c = clock.current, now = performance.now(); if (!words) c.answer = 0; else { c.first ||= now; c.answer ||= now; } setLive((l) => ({ ...l, words })); },
    again: () => setLive((l) => ({ ...l, doing: "The AI service is slow to answer. Trying again" })),
  });
  /** What the person agreed to in this message, by action, and which of it was carried out. Nothing in it may be done twice. */
  const agreed = useRef(new Map<string, string>()), did = useRef<string[]>([]), failed = useRef<{ text: string; at: number; clean: boolean } | null>(null);

  useEffect(() => {
    let current = true;
    const load = async () => {
      const [{ Engine, TraceBus }, keys, transport] = await Promise.all([runtime(), byok(), import(/* @vite-ignore */ "/runtime/action-transport.js" as string) as Promise<any>]);
      const saved = keys.loadTabByokSetup(keys.getSelectedByokProfile());
      limits.current = saved.key ? budgets : paid ?? budgets;
      ceiling.current = { price: saved.key ? priceOf(saved.router, saved.model) : null, usd: MOST_USD };
      const next = new Engine({ originUrl: location.origin, trace: new TraceBus(), byokKey: saved.key, routerOverride: saved.router, modelOverride: saved.model });
      const progress = new Progress(location.host); next.trace.addEventListener("event", (ev: any) => { const text = progress.take(ev.detail); if (text !== null) setLive((l) => ({ ...l, doing: text })); });
      effects.current = (tool) => { const name = tool.replace(/^website_/, ""); return tool === name ? undefined : [...next.actions.entries.values()].find((e: any) => e.name === name)?.effect; };
      next.onConsent = (info: any) => new Promise((done) => { const q: Consent = { kind: "consent", label: info.peerLabel, host: info.peerOrigin, request: info.requestText, attached: { ...attached.current }, done: (a) => { drop(q); done(a); } }; put(q); });
      // The server's own account of a write comes first. An ordinary write that it refuses goes back to the assistant and nobody is asked.
      // Anything irreversible is always put to a person, as the specification requires (section 3.1), even when it cannot go ahead.
      const show = async (action: string, args: any, sly: any, final: boolean, signal?: AbortSignal): Promise<Answer> => { const shown = await getReview(action, args, sly); return shown.ok || final ? question(action, args, shown, final, signal) : { reason: shown.reason }; };
      const question = (action: string, args: any, shown: Confirm["shown"], final: boolean, signal?: AbortSignal) => new Promise<Answer>((resolve) => {
        if (signal?.aborted) return resolve({});
        const done = (a: Answer) => { signal?.removeEventListener("abort", stop); drop(q); if (a.approval && shown.ok) agreed.current.set(action, shown.title); resolve(a); }, stop = () => done({});
        const q: Confirm = { kind: "confirm", action, args, shown, final, done };
        signal?.addEventListener("abort", stop, { once: true }); put(q);
      });
      // The runtime asks before anything irreversible. The answer is kept for when the action runs.
      next.onActionConfirm = async (items: any[]) => {
        for (const i of items) {
          const name = String(i.action).split("/").at(-1)!.replace(/^website_/, "");
          const a = await show(name, i.arguments, { event_ref: eventRef, ...attached.current }, true);
          if (!a.approval && !a.reason) return false;
          answered.current.set(JSON.stringify([name, i.arguments]), a);
        }
        return true;
      };
      // Other writes are asked about here, with the runtime's clock stopped while the person reads.
      const make = next._makeCtx?.bind(next);
      if (!make) throw new Error("this version of the runtime cannot be given a budget");
      next._makeCtx = (o: any) => {
        if (o?.composition) turn.current = o.composition;
        const front = o.isTop ? String(o.network.getAgentSpec(o.network.findFrontMan())?.instructions ?? "").trim() : "";
        return make({ ...o, llm: withBudget(o.llm, (flow.current ??= new Workflow(limits.current, ceiling.current)), (r) => !o.isTop ? "partner" : r.tools?.some((t) => /^website_propose_(capability|service_helper)$/.test(t.function.name)) ? "draft" : front && String(r.messages[0]?.content).startsWith(front) ? "chat" : "tool", (r) => (o.isTop ? draftDue(r.messages) : null), working.current, handover.current) });
      };
      approve.current = ({ definition, args, sly, signal, resolve }) => {
        const key = JSON.stringify([definition.name, args]), before = answered.current.get(key);
        if (before) { answered.current.delete(key); return resolve(before); }
        void next.askVisitor(() => show(definition.name, args, sly, definition.effect === "irreversible", signal), turn.current).then(resolve);
      };
      // A partner's booking is confirmed in the partner's own window, opened by the visitor's click.
      transport.setActionWindowPrompt(({ url, origin, brand, signal }: any) => new Promise((resolve, reject) => {
        const stop = () => { drop(q); reject(new Error("Action window cancelled; action not started.")); };
        signal?.addEventListener("abort", stop, { once: true });
        const opened = (w: Window) => { did.current.push(`A booking window for ${q.label} was opened. Look up what came of it`); signal?.removeEventListener("abort", stop); drop(q); resolve(w); };
        const q: Window_ = { kind: "window", label: brand || new URL(origin).host, host: new URL(origin).host, url, opened, stop }; put(q);
      }));
      await next.loadTop();
      if (!current) return;
      next.history = engine.current?.history ?? [];
      engine.current = next;
      setModel(saved.key || saved.model ? saved.model || "your own model" : String(next.top.network.config.llm_config?.model_name ?? ""));
      (window as any).__vow = { engine: next };
    };
    loading.current = load().catch((e) => { setTurns((t) => [...t, { who: "problem", text: "The assistant could not start. Check your connection, then reload the page. Everything else on the page still works." }]); console.error(e); });
    return () => { current = false; };
  }, [version, setup, JSON.stringify(budgets), JSON.stringify(paid)]);

  const approve = useRef<((d: any) => void) | null>(null);
  useEffect(() => {
    const wanted = (e: Event) => { if (!approve.current) return; e.preventDefault(); approve.current((e as CustomEvent).detail); };
    addEventListener("approval-needed", wanted);
    return () => removeEventListener("approval-needed", wanted);
  }, []);

  useEffect(() => {
    const go = (e: Event) => { e.preventDefault(); const { visit: v, resolve } = (e as CustomEvent).detail; void visit(v).then(resolve, () => resolve({ ok: false, reason: "That did not finish." })); };
    addEventListener("visit-agreed", go);
    return () => removeEventListener("visit-agreed", go);
  }, []);

  useEffect(() => {
    const note = (e: Event) => { for (const [k, v] of Object.entries((e as CustomEvent).detail ?? {})) if (/_(request|receipt)$/.test(k)) attached.current[k] = v; };
    addEventListener("private-context", note);
    return () => removeEventListener("private-context", note);
  }, []);

  useEffect(() => {
    const note = (e: Event) => { const { name, ok } = (e as CustomEvent).detail ?? {}; if (ok === false || !name) return; const what = agreed.current.get(name)?.replace(/\?$/, "") ?? name.replaceAll("_", " ").replace(/^./, (c: string) => c.toUpperCase()); did.current.push(ok ? what : `${what}, which may have gone through. Check before asking again`); };
    addEventListener("site-changed", note);
    return () => removeEventListener("site-changed", note);
  }, []);

  const said = useRef(0);
  const send = useCallback(async (text: string, model = false, again = false) => {
    setOpen(true); setBusy(true); setLive({ words: "", doing: "" }); attached.current = {}; answered.current.clear(); agreed.current.clear(); did.current = []; clock.current = { from: performance.now(), first: 0, answer: 0 };
    // Sent again, the message stays where it is, and what went wrong makes way for the new answer.
    setTurns((t) => (again ? t.slice(0, t.findLastIndex((x) => x.who === "you") + 1) : [...t, { who: "you", text }]));
    if (details && !model) {
      const known = understand(text, !said.current++);
      // The page sends which facts it wants, never the question. Details come from the server, so an old page cannot give an old answer.
      const asked = fetch(`/api/answer?about=${known ? known.topics.join(",") : "none"}${known?.moment ? `&moment=${known.moment}` : ""}`).then((r) => r.json() as Promise<any>).catch(() => null);
      const found = known ? await asked : null;
      if (found?.ok) {
        // A later question can build on this one.
        engine.current?.history.push({ role: "user", content: text }, { role: "assistant", content: found.text });
        setTurns((t) => [...t, { who: "agent", text: found.text, asked: text }]); setBusy(false); return;
      }
    }
    // The page may start loading a newer network while an older one is still arriving. A question must meet the newest.
    for (let seen: unknown = null; seen !== loading.current; ) { seen = loading.current; await loading.current; await new Promise((r) => setTimeout(r)); }
    const e = engine.current;
    if (!e) { failed.current = { text, at: -2, clean: true }; setTurns((t) => [...t, { who: "problem", text: "The assistant has not started, so this was not sent. Check your connection, then try again.", again: text }]); setSetup((n) => n + 1); return setBusy(false); }
    // A page that now has other limits, such as an allowance that began or ended, uses them from this message on.
    const budget = (flow.current = new Workflow(limits.current, ceiling.current)), book = (ledger.current = new Ledger()); handover.current = new Handover(book, (t) => effects.current(t));
    // If nothing came of the first try, the assistant need not read about it. Otherwise it must know what is already done.
    if (again && failed.current?.clean && e.history.length === failed.current.at + 2) e.history = e.history.slice(0, failed.current.at); failed.current = null;
    e.history = foldTurns(e.history, limits.current.tasks.chat.input);
    const from = e.trace.events.length, started = performance.now();
    try {
      const result = await e.runTurn(text, { slyData: { event_ref: eventRef } });
      const path = [...new Set(e.trace.events.slice(from).filter((x: any) => x.kind === "agent" && x.phase === "end").map((x: any) => String(x.agent ?? x.name)))] as string[];
      setTurns((t) => [...t, { who: "agent", text: result.text, ms: performance.now() - started, path, record: recordOf(book, result.text, agreed.current) }, ...(budget.stopped || budget.failure ? [{ who: "problem" as const, text: `One step did not finish: ${budget.stopped ?? budget.failure!.what} That step saved nothing.` }] : [])]);
    } catch (error) {
      const f = budget.stopped ? { what: `I had to stop. ${budget.stopped}`, todo: "Nothing more was done." } : explain(error), done = [...new Set(did.current)];
      const so = done.length ? `Already done, and it stays: ${done.join("; ")}.` : "Nothing was changed or booked.";
      // The runtime forgets a message that failed. The person should not have to repeat it, and nothing that was done may be done again.
      failed.current = { text, at: e.history.length, clean: !done.length };
      e.history.push({ role: "user", content: text }, { role: "assistant", content: done.length ? `(This message was not finished. Already done, and not to be done again: ${done.join("; ")}. Look up how things stand before going on.)` : "(This message was not finished. Nothing was changed.)" });
      setTurns((t) => [...t, { who: "problem", text: [f.what, so, f.todo].filter(Boolean).join(" "), again: text }]);
    }
    const c = clock.current, after = (t: number) => (t ? Math.round(t - c.from) : null), report = { ...budget.report(), outcome: book.outcome(), handovers: handover.current.log, first_words_ms: after(c.first), answer_began_ms: after(c.answer), whole_ms: after(performance.now()) };
    setSpent(report); if ((window as any).__vow) (window as any).__vow.spent = report; setLive({ words: "", doing: "" });
    setEvents(e.trace.events.slice(from));
    setBusy(false);
    dispatchEvent(new CustomEvent("turn-finished"));
  }, [eventRef, details]);
  const retry = () => { const f = failed.current; if (f && !busy) void send(f.text, true, true); };

  return (
    <Ctx.Provider value={{ turns, busy, open, setOpen, send, retry, live, asking: !!ask, model, events, spent, ready: !!model, restart: () => setSetup((n) => n + 1) }}>
      {children}
      {ask?.kind === "consent" && (
        <Dialog title={`Contact ${ask.label}?`} onClose={() => ask.done("decline")}>
          <p>Your assistant wants to ask <strong>{ask.host}</strong>:</p>
          <blockquote>{ask.request}</blockquote>
          <Attached value={ask.attached} />
          <div className="actions">
            <button onClick={() => ask.done("allow")}>Contact them</button>
            <button className="quiet" onClick={() => ask.done("decline")}>Don't contact them</button>
          </div>
        </Dialog>
      )}
      {ask?.kind === "window" && <OpenWindow ask={ask} />}
      {ask?.kind === "confirm" && <Review key={ask.action + JSON.stringify(ask.args)} ask={ask} />}
    </Ctx.Provider>
  );
}

const STATE: Record<Entry["state"], string> = { done: "Done", waiting: "Waiting for your yes", refused: "Not done", declined: "Not done, as you chose", not_started: "Not done, because the window was closed before anything was sent", unknown: "Not certain. Check before asking again", failed: "Not done", answered: "Answered" };
/** One line for each thing this message tried to change, and a plain correction when the assistant claims more than happened. */
function recordOf(book: Ledger, answer: string, agreed: Map<string, string>): string[] {
  const title = (tool: string) => { const name = tool.replace(/^website_/, ""); return agreed.get(name)?.replace(/\?$/, "") ?? name.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase()); };
  const lines = book.entries().filter((e) => e.state !== "answered").map((e) => `${STATE[e.state]}: ${e.kind === "partner" ? `asking ${title(e.tool)}` : title(e.tool)}${e.why ? `. ${e.why}` : ""}`);
  return [...new Set(claimsMore(answer, book) ? [...lines, "Nothing was booked, saved or changed in this message."] : lines)];
}

/** Shows the server's own account of a write. Only that account can be approved. */
function Review({ ask }: { ask: Confirm }) {
  const given = Object.entries(ask.args ?? {}), shown = ask.shown;
  return (
    <Dialog title={shown.ok ? shown.title : `${ask.action.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase())}?`} onClose={() => ask.done({})}>
      {shown.ok ? <ul className="review">{shown.lines.map((l) => <li key={l}>{l}</li>)}</ul> : <p role="alert" className="problem">{shown.reason}</p>}
      {given.length > 0 && <details open={!shown.ok}><summary>What the assistant asked for</summary><dl>{given.map(([k, v]) => <div key={k}><dt>{k.replaceAll("_", " ")}</dt><dd>{typeof v === "string" ? v : JSON.stringify(v)}</dd></div>)}</dl></details>}
      {ask.final && <p>This can't be undone from here.</p>}
      <div className="actions">
        {shown.ok && <button onClick={() => ask.done({ approval: shown.approval })}>Go ahead</button>}
        <button className="quiet" onClick={() => ask.done(shown.ok ? {} : { reason: shown.reason })}>{shown.ok ? "Don't do this" : "Close"}</button>
      </div>
    </Dialog>
  );
}

function OpenWindow({ ask }: { ask: Window_ }) {
  const [blocked, setBlocked] = useState(false);
  const open = () => { const w = window.open(ask.url, "_blank", "popup,width=700,height=650"); if (w) ask.opened(w); else setBlocked(true); };
  return (
    <Dialog title={`Confirm with ${ask.label}`} onClose={ask.stop}>
      <p>{ask.label} will show you exactly what is being booked, in its own window on {ask.host}. Nothing is booked until you confirm there.</p>
      {blocked && <p role="alert" className="problem">Your browser blocked the window. Allow pop-ups for this page, then try again.</p>}
      <div className="actions"><button onClick={open}>Open {ask.label}</button><button className="quiet" onClick={ask.stop}>Don't book</button></div>
    </Dialog>
  );
}

const many = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What would go with a request to another business, in plain words. */
function Attached({ value }: { value: Record<string, any> }) {
  const lines: string[] = [];
  const m = value.meal_request, r = value.room_request, t = value.travel_request, e = value.event_request;
  if (m) lines.push(`${m.confirmed_meals} meals: ${Object.entries(m.by_menu).map(([k, n]) => `${n} ${k}`).join(", ")}`, ...(Object.keys(m.by_diet ?? {}).length ? [`Dietary needs, as counts: ${Object.entries(m.by_diet).map(([k, n]) => `${n} ${k.replaceAll("_", " ")}`).join(", ")}`] : []), ...(m.extras?.length ? [`Extras: ${m.extras.join(", ").replaceAll("_", " ")}`] : []));
  if (e) lines.push(`Your day: ${e.date}, ${e.guests} guests, ${clock(e.starts)} to ${clock(e.ends)}`);
  if (r) lines.push(`Rooms for ${r.guests} guests: ${[many(r.doubles, "double"), many(r.singles, "single"), `${r.step_free} step-free`].join(", ")}, ${many(r.nights, "night")} from ${r.check_in}${r.prefer === "nearest" ? ", as near as possible" : ""}`);
  if (t) lines.push(`${t.pickups.reduce((n: number, p: any) => n + p.passengers, 0)} passengers at ${t.pickups.length} pick-up times, ${t.pickups.reduce((n: number, p: any) => n + p.step_free, 0)} step-free`);
  return lines.length ? <div className="attached"><p>Can be sent privately with it, as counts only:</p><ul>{lines.map((l) => <li key={l}>{l}</li>)}</ul><p>No names, contact details or notes.</p></div> : <p className="muted">Nothing else is sent with it.</p>;
}
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function Assistant({ name, samples }: { name: string; samples: string[] }) {
  const a = useAgent();
  const [text, setText] = useState("");
  const [settings, setSettings] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [a.turns, a.busy, a.live]);
  const submit = (e: FormEvent) => { e.preventDefault(); const t = text.trim(); if (!t || a.busy) return; setText(""); void a.send(t); };
  if (!a.open) return <button className="ask-open" onClick={() => a.setOpen(true)}>Ask {name}</button>;
  return (
    <aside className="assistant" aria-label={`Ask ${name}`}>
      <header><h2>{name}</h2><div><button className="link" onClick={() => setSettings(!settings)} aria-expanded={settings}>Model settings</button><button className="link" onClick={() => a.setOpen(false)}>Close</button></div></header>
      {settings && <Settings onDone={() => setSettings(false)} restart={a.restart} />}
      <p className="model-note">{a.model === "scripted-fixture" ? "Replies here come from a scripted test fixture, not an AI model." : a.model ? `Model: ${a.model}` : "Starting…"}</p>
      <div className="turns" role="log">
        {a.turns.length === 0 && <div className="samples">{samples.map((s) => <button key={s} onClick={() => void a.send(s)}>{s}</button>)}</div>}
        {a.turns.map((t, i) => <div key={i} className={`turn ${t.who}`}><p>{t.text}</p>{t.record && t.record.length > 0 && <ul className="record" aria-label="What really happened">{t.record.map((l) => <li key={l}>{l}</li>)}</ul>}{t.path && t.path.length > 0 && <small>{t.path.map((p) => p.replaceAll("_", " ")).join(", ")} in {(t.ms! / 1000).toFixed(1)} s</small>}{t.asked && <small>From the wedding details. No model was used. {i === a.turns.length - 1 && !a.busy && <button className="link" onClick={() => void a.send(t.asked!, true)}>Ask the assistant instead</button>}</small>}{t.again && i === a.turns.length - 1 && !a.busy && <button className="link" onClick={a.retry}>Try again</button>}</div>)}
        {a.busy && <div className="turn agent">{/* Shown as it arrives, and read out once, when it is whole. */}{a.live.words.trim() && <div className="arriving" aria-hidden="true">{a.live.words}</div>}<p className="working">{a.asking ? "Waiting for your answer" : a.live.doing || "Working on it"}</p></div>}
        <div ref={end} />
      </div>
      <form onSubmit={submit}>
        <label className="sr" htmlFor="ask-box">Message</label>
        <textarea id="ask-box" data-agent-check="input" rows={2} value={text} placeholder="Ask a question" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) submit(e); }} />
        <button data-agent-check="send" disabled={a.busy || !text.trim()}>Send</button>
      </form>
    </aside>
  );
}
