export type State = Record<string, any>;
export async function post(path: string, body: unknown = {}): Promise<any> {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return r.json().catch(() => ({ ok: false, reason: "The site did not answer." }));
}
/** A person pressing this page's own button. An agent has no way to use this door. */
export const press = (name: string, args: unknown = {}, sly_data: unknown = {}) => post(`/api/form/${name}`, { args, sly_data, request_id: crypto.randomUUID() });
export const getState = async (): Promise<State> => (await fetch("/api/state")).json();
export const runtime = () => import(/* @vite-ignore */ "/runtime/index.js" as string) as Promise<any>;
export const byok = () => import(/* @vite-ignore */ "/runtime/byok.js" as string) as Promise<any>;

/** What the server says a write would do, for a person to read. Changes nothing. */
export async function getReview(name: string, args: unknown, sly: unknown): Promise<any> {
  const { read } = (await import(/* @vite-ignore */ "/call.js" as string)) as any;
  return read("review", name, args, sly).catch(() => ({ ok: false, reason: "The details could not be loaded, so nothing can be approved." }));
}

/** Loads another site exactly as a peer would: manifest, network and shared actions, across origins. */
export async function inspect(url: string) {
  const { Engine } = await runtime();
  const base = new URL(url);
  const engine = new Engine({ originUrl: base.href.replace(/\/$/, "") });
  const { network, manifest, validation } = await Promise.race([
    engine.loadTop(), new Promise<never>((_, no) => setTimeout(() => no(new Error("The site took too long to load.")), 15_000)),
  ]);
  const key = await fetch(new URL("/.well-known/partner-key.json", base), { credentials: "omit" }).then((r) => (r.ok ? (r.json() as Promise<any>) : null)).then((k: any) => k?.key ?? null).catch(() => null);
  return {
    brand: String(manifest.brand ?? base.host), network: String(network.name), front: String(network.findFrontMan()), errors: validation?.errors ?? [], warnings: validation?.warnings ?? [],
    agents: (network.config.tools ?? []).filter((t: any) => t.instructions).map((t: any) => t.name) as string[],
    actions: engine.actions.catalog({ base: engine.top.base, network: network.name }).map((a: any) => ({ name: a.name, effect: a.effect })) as Array<{ name: string; effect: string }>, key,
  };
}
export const visitorRef = () => {
  let id = sessionStorage.getItem("visitor");
  if (!id) { id = `https://visitor-${crypto.randomUUID().slice(0, 12)}.example`; sessionStorage.setItem("visitor", id); }
  return id;
};
