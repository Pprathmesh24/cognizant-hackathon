export const VOW = "http://vow.localhost:8787", ROOMS = "http://lantern-rooms.localhost:8787", COACHES = "http://meridian-coaches.localhost:8787", JUNIPER = "http://juniper.localhost:8790", VENUE = "http://fennimore-house.localhost:8787", PHOTOS = "http://fox-and-fern.localhost:8787";
export const pack = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");

/** A tiny browser stand-in: keeps cookies per origin and sends Origin like a browser does. */
export class Client {
  readonly base: string;
  cookies: Map<string, string>;
  constructor(base: string, cookies = new Map<string, string>()) { this.base = base; this.cookies = cookies; }
  private headers() { return this.cookies.size ? { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}; }
  private keep(r: Response) { for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(";")[0]!.split(/=(.*)/s) as [string, string]; v ? this.cookies.set(k, v) : this.cookies.delete(k); } }
  async post(path: string, body: unknown = {}, origin = this.base): Promise<any> {
    const r = await fetch(this.base + path, { method: "POST", headers: { "content-type": "application/json", origin, ...this.headers() } as Record<string, string>, body: JSON.stringify(body) });
    this.keep(r);
    return { status: r.status, ...((await r.json()) as object) };
  }
  async get(path: string): Promise<any> { return (await fetch(this.base + path, { headers: this.headers() as Record<string, string> })).json(); }
  /** A read through GET, as the pages do it. */
  async read(door: string, name: string, args = {}, sly_data = {}): Promise<any> {
    const r = await fetch(`${this.base}/api/${door}/${name}`, { headers: { "x-site-action": "1", "x-kitchen": "1", "x-action-args": pack(args), "x-args": pack(args), "x-private-context": pack(sly_data), "x-private": pack(sly_data), ...this.headers() } as Record<string, string> });
    this.keep(r);
    return { status: r.status, ...((await r.json()) as object) };
  }
  review(name: string, args = {}, sly_data = {}) { return this.read("review", name, args, sly_data); }
  raw(name: string, args = {}, sly_data = {}, more = {}) { return this.post(`/api/act/${name}`, { args, sly_data, request_id: crypto.randomUUID(), ...more }); }
  /** What an agent and a person do together: for a write, read the review, agree, then send. */
  async act(name: string, args = {}, sly_data = {}, request_id = crypto.randomUUID() as string): Promise<any> {
    const first = await this.post(`/api/act/${name}`, { args, sly_data, request_id });
    if (first.code !== "needs_review") return first;
    const shown = await this.review(name, args, sly_data);
    return shown.ok ? this.post(`/api/act/${name}`, { args, sly_data, request_id, approval: shown.approval }) : shown;
  }
  /** A person pressing the page's own button. */
  form(name: string, args = {}, sly_data = {}, request_id = crypto.randomUUID() as string) { return this.post(`/api/form/${name}`, { args, sly_data, request_id }); }
  shared(name: string, args = {}, sly_data = {}, request_id = crypto.randomUUID() as string) { return this.post(`/api/shared/${name}`, { args, sly_data, request_id }); }
  state() { return this.get("/api/state"); }
}

export async function newWedding(a = "Asha", b = "Tom") {
  const made = await new Client(VOW).form("start_wedding", { partner_a: a, partner_b: b });
  const url = new URL(made.open);
  const couple = new Client(url.origin);
  const entered = await couple.post("/api/enter", { token: url.hash.replace("#enter=", "") });
  if (!entered.ok) throw new Error(JSON.stringify(entered));
  return { couple, origin: url.origin, token: url.hash.replace("#enter=", "") };
}
export async function open(link: string) { const u = new URL(link); const c = new Client(u.origin); const r = await c.post("/api/enter", { token: u.hash.replace("#enter=", "") }); return { client: c, entered: r }; }
export async function connectCaterer(couple: Client) {
  const { key } = (await (await fetch(`${JUNIPER}/.well-known/partner-key.json`)).json()) as any;
  return couple.post("/api/vendor", { site_url: `${JUNIPER}/`, network: "juniper_and_rye", name: "Juniper & Rye", purpose: "catering", public_key: key });
}
/** The code a couple gives their caterer. A plain address stands for staff who were never given one. */
export const codeOf = async (couple: Client) => (await couple.state()).vendors.find((v: any) => v.key === "caterer")?.clientCode as string;
export async function kitchen(weddings: Array<string | Client>) {
  const c = new Client(JUNIPER); await c.post("/api/staff/enter");
  for (const w of weddings) await c.post("/api/staff/clients", { peer_url: `${typeof w === "string" ? w : w.base}/wedding`, name: "Asha and Tom", code: typeof w === "string" ? "" : await codeOf(w) });
  const clients = (await c.get("/api/staff/state")).clients as any[];
  const proof = async (w: string) => (await c.post("/api/staff/proof", { client: clients.find((x) => x.origin === w)!.id })).proof as string;
  return { c, proof };
}
