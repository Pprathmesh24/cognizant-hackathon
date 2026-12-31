// How this site's own pages reach its actions. Reads use GET with their input in headers, so
// nothing private is in an address. Everything else is a POST from this origin.
const pack = (value) => { let s = ""; for (const b of new TextEncoder().encode(JSON.stringify(value ?? {}))) s += String.fromCharCode(b); return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""); };
const url = (door, name) => new URL(`api/${door}/${name}`, import.meta.url);
const answer = (r) => r.json().catch(() => ({ ok: false, status: "unknown", reason: "The site did not answer. It may or may not have happened, so check the page." }));

export const read = async (door, name, args, sly, options = {}) => answer(await fetch(url(door, name), { ...options, headers: { "x-site-action": "1", "x-action-args": pack(args), "x-private-context": pack(sly) } }));
export const send = async (door, name, body, options = {}) => answer(await fetch(url(door, name), { ...options, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
export const DECLINED = { ok: false, status: "declined", reason: "The visitor said no. Nothing was changed." };
