import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/instrument-sans/standard.css";
import "@fontsource/pinyon-script/400.css";
import "./style.css";
import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AgentProvider } from "./agent.tsx";
import { getState, post, type State, visitorRef } from "./api.ts";
import { PartnerPage } from "./partner.tsx";
import { Portal } from "./portal.tsx";
import { VowPage } from "./vow.tsx";
import { WeddingPage } from "./wedding.tsx";

function App() {
  const [state, setState] = useState<State | null>(null);
  const [notice, setNotice] = useState("");
  const reload = useCallback(async () => setState(await getState()), []);
  useEffect(() => {
    void (async () => {
      const token = /^#enter=([\w-]+)$/.exec(location.hash)?.[1];
      if (token) {
        // Out of the address first, so the link is not left in history or shared by accident.
        history.replaceState(null, "", location.pathname);
        const r = await post("/api/enter", { token });
        if (!r.ok) setNotice(r.reason);
      }
      await reload();
    })();
    for (const e of ["site-changed", "turn-finished"]) addEventListener(e, reload);
    return () => { for (const e of ["site-changed", "turn-finished"]) removeEventListener(e, reload); };
  }, [reload]);
  useEffect(() => {
    if (!state) return;
    document.documentElement.dataset.look = state.kind === "vow" ? "vow" : state.kind === "partner" ? state.partner : state.kind === "service" ? "portal" : state.style;
    document.title = state.kind === "vow" ? "Vow, a wedding website that grows" : state.kind === "partner" ? state.brand : state.kind === "service" ? `${state.service.title}, ${state.couple.a} and ${state.couple.b}` : `${state.couple.a} and ${state.couple.b}`;
  }, [state]);
  if (!state) return <p className="loading">Opening…</p>;
  if (!state.kind) return <main className="lost"><h1>There is nothing at this address</h1><p>Demo weddings are deleted after 21 days.</p></main>;
  if (state.kind === "paused") return <main className="lost"><h1>This website is closed for now</h1><p>The couple can open it again. Your link still works when they do.</p></main>;
  const props = { state, reload };
  const version = `${state.role ?? ""}${state.internal?.hash ?? ""}${(state.services ?? []).map((s: any) => s.label).join()}${(state.vendors ?? []).map((v: any) => v.key + v.siteUrl).join()}${(state.outside ?? []).map((x: any) => x.id + x.status).join()}${(state.passes ?? []).some((p: any) => p.state === "active")}`;
  return (
    <AgentProvider version={version} eventRef={state.eventRef ?? visitorRef()} budgets={state.budgets} paid={state.paidBudgets} details={state.kind === "wedding"}>
      {notice && <p className="notice" role="alert">{notice} <button className="link" onClick={() => setNotice("")}>Close</button></p>}
      {state.kind === "vow" ? <VowPage {...props} /> : state.kind === "partner" ? <PartnerPage {...props} /> : state.kind === "service" ? <Portal {...props} /> : <WeddingPage {...props} />}
    </AgentProvider>
  );
}
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
