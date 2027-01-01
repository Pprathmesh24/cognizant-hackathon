// The owner's own model keys, for evaluations they have approved. Only the tools that make a paid call read them, and only
// then. A key is never printed, never put in this process's environment (so no child process or Worker inherits it),
// never written anywhere and never used for a visitor.
import { existsSync, readFileSync, statSync } from "node:fs";
import { PROVIDERS } from "../packages/genesis/src/providers.ts";

const FILE = new URL("../.env.local", import.meta.url).pathname;
export const KEY_NAMES = { anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", openrouter: "OPENROUTER_API_KEY" };
export function parse(text) {
  const out = {}; for (const line of text.split(/\r?\n/)) { const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line); if (m) out[m[1]] = /^(["']).*\1$/.test(m[2]) ? m[2].slice(1, -1) : m[2].replace(/(^|\s+)#.*$/, ""); } return out;
}
const values = (file = FILE) => (existsSync(file) ? parse(readFileSync(file, "utf8")) : {});
export const keyFor = (provider, file) => values(file)[KEY_NAMES[provider]] || null;
/** Every key that is set, for checking that none has ended up where it should not be. Callers must never print them. */
export const allKeys = (file) => Object.values(KEY_NAMES).map((n) => values(file)[n]).filter((v) => v?.length > 10);
/** What is set, and nothing about what it is. */
export function readiness(file = FILE) {
  const v = values(file), chosen = v.VOW_DEFAULT_PROVIDER || null;
  return { file: existsSync(file), private: existsSync(file) ? (statSync(file).mode & 0o077) === 0 : null, default_provider: Object.hasOwn(PROVIDERS, chosen ?? "") ? chosen : null, unknown_default: !!chosen && !Object.hasOwn(PROVIDERS, chosen), keys: Object.fromEntries(Object.entries(KEY_NAMES).map(([p, n]) => [p, v[n] ? "set" : "empty"])) };
}
/** Takes a key out of any text before it is shown. */
export const hide = (text, key) => (key ? String(text).split(key).join("[key removed]") : String(text));
