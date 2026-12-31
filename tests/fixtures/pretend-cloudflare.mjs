// A PRETEND CLOUDFLARE for rehearsing releases. It answers the few Wrangler commands we use and keeps everything in memory. Nothing real is contacted.
export function pretendCloudflare({ existing = [], failOn = () => false } = {}) {
  const workers = new Map(existing.filter((n) => !n.startsWith("db:")).map((n) => [n, { current: "theirs", versions: ["theirs"], secrets: [] }])), databases = new Map(existing.filter((n) => n.startsWith("db:")).map((n) => [n.slice(3), "theirs"])), log = [];
  let n = 0; const ok = (out = "") => ({ code: 0, out: typeof out === "string" ? out : JSON.stringify(out), err: "" }), no = (err) => ({ code: 1, out: "", err }), after = (a, f) => a[a.indexOf(f) + 1];
  const run = async (args, input) => {
    log.push({ command: args.join(" "), input: input ? Object.keys(JSON.parse(input)) : undefined });
    if (failOn(args)) return no("pretend failure");
    const [a, b, c] = args;
    if (a === "d1" && b === "list") return ok([...databases].map(([name, uuid]) => ({ name, uuid })));
    if (a === "d1" && b === "create") { databases.set(c, `id-${++n}`); return ok("created"); }
    if (a === "d1" && b === "delete") return databases.delete(c) ? ok() : no("no such database");
    if (a === "d1" && b === "time-travel") return ok({ bookmark: `mark-${++n}` });
    if (a === "d1" && b === "migrations") return databases.has(args[3]) ? ok() : no("no such database");
    if (a === "deployments") { const w = workers.get(after(args, "--name")); return w ? ok({ versions: [{ version_id: w.current, percentage: 100 }] }) : no("no such Worker"); }
    if (a === "deploy") { const name = after(args, "--config").split("/").at(-1).replace(".jsonc", ""), w = workers.get(name) ?? { versions: [], secrets: [] }; w.current = `v${++n}`; w.versions.push(w.current); workers.set(name, w); return ok("deployed"); }
    if (a === "secret") { const w = workers.get(after(args, "--name")); w.secrets = Object.keys(JSON.parse(input)); w.current = `v${++n}`; w.versions.push(w.current); return ok(); }
    if (a === "rollback") { const w = workers.get(after(args, "--name")); if (!w?.versions.includes(b)) return no("no such version"); w.current = b; return ok(); }
    if (a === "delete") return workers.delete(b) ? ok() : no("no such Worker");
    return no(`the pretend Cloudflare does not know: ${args.join(" ")}`);
  };
  return { run, workers, databases, log };
}
