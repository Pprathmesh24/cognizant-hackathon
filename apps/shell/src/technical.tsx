import { useEffect, useState } from "react";
import { useAgent } from "./agent.tsx";
import type { State } from "./api.ts";
import { Copy, nice, when } from "./parts.tsx";

const WORDS: Record<string, string> = {
  created: "Website created", simulated_replies: "Demo replies arrived", reply_saved: "A guest replied", suggestion: "The couple decided", proposal: "A helper was drafted", staged: "New site staged, not yet linked", activated: "Helper switched on",
  activation_failed: "New site removed, it failed its check", partner_read: "A partner read shared totals", partner_refused: "A partner was refused", partner_answer: "A partner's signed answer was saved", plan_saved: "Guests were allocated",
  connected: "A business was connected", disconnected: "A business was removed", access_given: "Access was given", access_ended: "Access was ended", profile_saved: "Details were changed",
  ai_on: "The couple offered to pay for questions", ai_off: "Paying for questions was stopped", ai_level: "Part of the allowance is used", website_closed: "The website was closed for now", website_opened: "The website was opened again", kept: "The wedding was kept", partner_joined: "The second partner joined", partner_removed: "The second partner was removed", helper_removed: "A helper was removed", assistant_allowed: "An outside assistant was allowed to read", assistant_read: "An outside assistant read something", assistant_refused: "An outside assistant was refused", assistant_ended: "An outside assistant's access ended",
  business_changed: "A business changed something", change_decided: "The couple decided about a change", helper_invited: "Someone was asked to help for a limited time", helper_ended: "A helper's access ended", pickup_reported: "A pick-up was reported",
  service_read: "An outside service was read", service_changed: "An outside service changed and was paused", service_used: "An outside service was asked", service_held: "An outside service kept failing and was left alone", service_back: "An outside service works again", service_removed: "A service was disconnected", service_connected: "A service was connected", service_ended: "Access to a service ended", tasting_offered: "The caterer offered tasting times", tasting_booked: "A tasting was booked", calendar_saved: "Calendars were updated", file_saved: "A file was saved", budget_synced: "The budget and spreadsheet were matched",
};

/** For judges and developers: what the network is, how it changed, and what each call did. */
export function Technical({ state }: { state: State }) {
  const { events, spent } = useAgent();
  const [open, setOpen] = useState(false), [net, setNet] = useState<any>(null), [manifest, setManifest] = useState<any>(null);
  const version = JSON.stringify([state.internal?.hash, state.services, state.vendors, state.outside]);
  useEffect(() => { if (open) void Promise.all([fetch(`/${state.network}.network.json`).then((r) => r.json()), fetch("/agent-manifest.json").then((r) => r.json())]).then(([n, m]) => { setNet(n); setManifest(m); }); }, [open, version, state.network]);
  const grown = new Set<string>([...(state.internal?.agents ?? []), ...(state.outside ?? []).filter((s: any) => s.status === "active").flatMap((s: any) => s.blueprint.agents.map((a: any) => a.name))]);
  const agents = (net?.tools ?? []).filter((t: any) => t.instructions);
  const spans = events.filter((e) => e.phase === "end" && ["agent", "model_call", "tool", "remote_call"].includes(e.kind) || (e.phase === "note" && ["consent", "sly_data_written", "sly_data_accepted", "composition_limit"].includes(e.kind)));
  const models = events.filter((e) => e.kind === "model_call" && e.phase === "end");
  return (
    <section className="technical" id="technical">
      <h2><button aria-expanded={open} onClick={() => setOpen(!open)}>How this works{open ? "" : ", for developers and judges"}</button></h2>
      {open && net && <div className="tech-grid">
        <div><h3>Agent network now</h3><p>{agents.length} agents. The first answers visitors and other sites.</p>
          <ul className="agents">{agents.map((a: any) => <li key={a.name} className={grown.has(a.name) ? "grown" : ""}><strong>{a.name}</strong>{grown.has(a.name) && <em> added by an approved proposal</em>}<p>{a.function?.description}</p><p className="tools">{(a.tools ?? []).map((t: any) => { const s = typeof t === "string" ? t : t.url ?? t.name ?? ""; return <code key={s} className={s.startsWith("http") ? "peer" : s.startsWith("website_") ? "tool" : "agent"}>{s.replace(/^website_/, "")}</code>; })}</p></li>)}</ul>
          <p>Address for other agentic sites: <code>{location.origin}/{state.network}</code> <Copy text={`${location.origin}/${state.network}`} /></p>
          <p className="files">{["agent-manifest.json", `${state.network}.network.json`, "links.json", "bridge/actions.json"].map((f) => <a key={f} href={`/${f}`} target="_blank" rel="noreferrer">{f}</a>)}</p>
          <p>Official runtime, unmodified. Peer mode: {manifest?.peer_policy?.mode ?? "listed peers only"}.</p>
        </div>
        {state.events && <div><h3>What changed and why</h3><ol className="log">{state.events.map((e: any) => <li key={e.seq}><time>{when(e.at)}</time> <strong>{WORDS[e.kind] ?? nice(e.kind)}</strong> <span>{Object.entries(e.detail).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${nice(k)}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(", ")}</span></li>)}</ol>
          {state.suggestion && <><h3>Options considered</h3><ul>{state.suggestion.assessment.rejected.map((r: any) => <li key={r.response}>Not "{nice(r.response)}": {r.because}</li>)}<li>Chosen "{nice(state.suggestion.assessment.response)}": {state.suggestion.assessment.because}</li></ul></>}</div>}
        {(state.proposal || state.internal) && <div><h3>Blueprint</h3><p>Data only. The same tested code runs every helper.</p><pre>{JSON.stringify(state.proposal?.blueprint ?? state.internal.blueprint, null, 1)}</pre></div>}
        <div><h3>Last conversation</h3>{spans.length === 0 ? <p>Ask the assistant something to see each step.</p> : <><p>{models.length} model calls. Private values are replaced with their names.</p>{spent && spent.handovers.length > 0 && <><h4>What was passed on</h4><ul>{spent.handovers.map((h, n) => <li key={n}><code>{h.to}</code>, {h.outside ? "another site" : "on this site"}: {h.conditions} condition{h.conditions === 1 ? "" : "s"} in its form{h.added.length ? `, and added word for word: ${h.added.map((a) => `"${a}"`).join(" ")}` : ""}{h.untold.length ? `. Said by you and not sent: ${h.untold.map((a) => `"${a}"`).join(" ")}` : ""}</li>)}</ul></>}{spent && <p>Budget: {spent.calls} of {spent.limits.workflow.calls} calls and {spent.measured_calls === spent.calls ? "" : "about "}{spent.tokens.toLocaleString("en-GB")} of {spent.limits.workflow.tokens.toLocaleString("en-GB")} tokens, with every helper, retry and partner site counted.{spent.stopped && ` Stopped: ${spent.stopped}`}{spent.first_words_ms !== null && ` First words after ${(spent.first_words_ms / 1000).toFixed(1)} s, all of it after ${(spent.whole_ms! / 1000).toFixed(1)} s.`}</p>}<ol className="log">{spans.map((e, i) => <li key={i}><strong>{nice(e.kind)}</strong> <span>{e.agent ?? e.name ?? e.tool ?? e.action ?? e.target ?? ""} {e.origin && `on ${e.origin}`} {e.decision} {e.keys && `(${e.keys.join(", ")})`} {e.durationMs !== undefined && `${Math.round(e.durationMs)} ms`} {e.error}</span></li>)}</ol><Copy label="Copy the full trace" text={JSON.stringify(events, null, 1)} /></>}</div>
      </div>}
    </section>
  );
}
