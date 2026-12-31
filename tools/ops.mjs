// The operations side, on this computer. AWS is never needed.
//   node tools/ops.mjs cost              what a run would cost on AWS, usual and worst, from published prices
//   node tools/ops.mjs analyse <file>    the same analysis Lambda would do
//   node tools/ops.mjs send --account <id> --name <name> --live     one invented batch to our bucket, one start of our function, one answer
//   node tools/ops.mjs stop --account <id> --live     the kill switch: stops our one function and removes our one timer
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { analyse } from "../packages/ops/analyse.mjs";
import { makeBatch, readBatch } from "../packages/ops/allow.mjs";
const root = new URL("../", import.meta.url).pathname, load = (f) => JSON.parse(readFileSync(`${root}infra/aws/${f}`, "utf8"));

export function cost(limits = load("limits.json"), p = load("prices.json")) {
  const of = ({ runs, seconds, bytes, logKB, tries }) => {
    const gbs = runs * tries * seconds * (limits.memory_mb / 1024), puts = runs * (3 + (tries - 1) * limits.batches_per_day), gb = (runs * 2 * bytes) / 1e9, logs = (runs * tries * logKB) / 1e6;
    const lines = { lambda_requests: runs * tries * p.lambda_request, lambda_time: gbs * p.lambda_gb_second_arm, s3_requests: puts * p.s3_put + runs * tries * p.s3_get, s3_storage: gb * p.s3_gb_month, logs: logs * (p.log_gb_in + p.log_gb_month) };
    return { work: { function_starts: runs * tries, gb_seconds: gbs, bucket_writes: puts, bucket_reads: runs * tries, log_kb: runs * tries * logKB }, lines, total: Object.values(lines).reduce((a, b) => a + b, 0) };
  };
  const usual = { seconds: 0.5, bytes: 4000, logKB: 2, tries: 1 }, worst = { seconds: limits.timeout_seconds, bytes: limits.max_batch_bytes, logKB: 20, tries: 1 }, fixed = limits.metrics.length * p.metric_month + limits.alarms * p.alarm_month;
  const month = (o, times) => of({ ...o, runs: 31 * limits.batches_per_day, tries: times });
  return {
    prices_read_on: p.read_on, region: p.region,
    one_run: { usual: of({ ...usual, runs: 1 }), worst_configured: of({ ...worst, runs: 1 }) },
    // Someone could still start it by hand many times a day. Every start after the first stops at the daily limit, but is billed as a start.
    one_month: { usual: month(usual, 1), worst_configured: month(worst, 1), started_100_times_a_day_by_mistake: month(worst, 100) },
    metrics_and_alarms_a_month: { inside_the_free_allowance: 0, if_other_projects_used_the_allowance: fixed },
    credits: "Not counted here. On a new account they may cover all of it; they do not make it free.", not_free: p.not_free,
  };
}

/** Stops only what carries our name. It never touches the account, its budgets or any other project. */
export async function stop({ account, run, log = console.log }) {
  const who = await run(["sts", "get-caller-identity", "--output", "json"]); if (who.code) throw new Error("Not signed in to AWS.");
  if (JSON.parse(who.out).Account !== account) throw new Error("Signed in to a different account. Nothing was changed.");
  const done = [];
  for (const [what, args] of [["function stopped", ["lambda", "put-function-concurrency", "--function-name", "vow-ops-analyse", "--reserved-concurrent-executions", "0"]], ["timer removed", ["scheduler", "delete-schedule", "--name", "vow-ops-daily"]]]) {
    const r = await run([...args, "--region", load("limits.json").region]), absent = r.code && /ResourceNotFound/.test(r.err); if (r.code && !absent) throw new Error(`${what} failed: ${r.err.slice(-200)}`);
    done.push(absent ? `${what.split(" ")[0]}: not there` : what); log(done.at(-1));
  }
  return done;
}
/** An invented day: one service fails after its tools changed. */
export const invented = (now = new Date()) => { const h = (b) => new Date(now.getTime() - b * 3_600_000).toISOString().slice(0, 13), row = (o) => ({ name: "connector_call", slot: "a", release: "one", schema: "one", outcome: "ok", count: 20, ms: 2000, ...o }); return makeBatch([...[1, 2, 3, 4, 5, 6].flatMap((b) => [row({ hour: h(b) }), row({ hour: h(b), slot: "b" })]), row({ hour: h(0), slot: "b" }), row({ hour: h(0), schema: "two", outcome: "bad_answer", count: 12 })], "synthetic").text; };
/** One batch, one start, one answer. A refusal by the function is the answer, not something to try again. */
export async function send({ account, name, run, text = invented(), write = writeFileSync, read = (f) => readFileSync(f, "utf8"), folder = `${root}reports` }) {
  if (!/^[0-9]{12}$/.test(account ?? "") || !/^[a-z0-9-]{1,40}$/.test(name ?? "")) throw new Error("Give the account number and a short name.");
  const ok = readBatch(text); if (!ok.ok) throw new Error(ok.why);
  const must = async (args) => { const r = await run([...args, "--region", load("limits.json").region]); if (r.code) throw new Error(`aws ${args.slice(0, 2).join(" ")} failed: ${r.err.slice(-200)}`); return r.out; };
  if (JSON.parse(await must(["sts", "get-caller-identity", "--output", "json"])).Account !== account) throw new Error("Signed in to a different account. Nothing was sent.");
  const batch = `${folder}/aws-batch.json`, answer = `${folder}/aws-answer.json`, key = `inbox/${name}.json`; write(batch, text);
  await must(["s3api", "put-object", "--bucket", `vow-ops-${account}`, "--key", key, "--body", batch, "--content-type", "application/json"]);
  await must(["lambda", "invoke", "--function-name", "vow-ops-analyse", "--cli-binary-format", "raw-in-base64-out", "--payload", JSON.stringify({ key }), answer]);
  return JSON.parse(read(answer));
}
const aws = (args) => new Promise((done) => { const c = spawn("aws", args, { env: { ...process.env, AWS_PAGER: "" } }); let out = "", err = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (err += d)); c.on("error", (e) => done({ code: 1, out: "", err: e.message })); c.on("close", (code) => done({ code, out, err })); });

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [what, file] = process.argv.slice(2), i = process.argv.indexOf("--account");
  if (what === "cost") { const c = cost(); mkdirSync(`${root}reports`, { recursive: true }); writeFileSync(`${root}reports/aws-cost.json`, JSON.stringify(c, null, 2)); for (const [k, v] of [["one run, usual", c.one_run.usual.total], ["one run, worst the settings allow", c.one_run.worst_configured.total], ["a month, usual", c.one_month.usual.total], ["a month, worst the settings allow", c.one_month.worst_configured.total], ["a month, if started 100 times a day by mistake", c.one_month.started_100_times_a_day_by_mistake.total], ["metrics and alarms, only if the free allowance is already used", c.metrics_and_alarms_a_month.if_other_projects_used_the_allowance]]) console.log(`$${v.toFixed(7)}  ${k}`); console.log("Before free allowances and credits. Prices from AWS's public list for London."); }
  else if (what === "analyse") { const r = readBatch(readFileSync(file, "utf8")); console.log(r.ok ? JSON.stringify(analyse(r.batch), null, 2) : r.why); process.exit(r.ok ? 0 : 1); }
  else if (what === "send") { if (!process.argv.includes("--live")) { console.log("This would send one invented batch to AWS. Add --live to do it. Nothing was contacted."); process.exit(0); } try { mkdirSync(`${root}reports`, { recursive: true }); const r = await send({ account: process.argv[i + 1], name: process.argv[process.argv.indexOf("--name") + 1], run: aws }); console.log(r); process.exit(r.done ? 0 : 1); } catch (e) { console.error(e.message); process.exit(1); } }
  else if (what === "stop") { if (!process.argv.includes("--live")) { console.log("This would stop the function vow-ops-analyse and remove the timer vow-ops-daily. Add --live to do it. Nothing was contacted."); process.exit(0); } try { await stop({ account: process.argv[i + 1], run: aws }); } catch (e) { console.error(e.message); process.exit(1); } }
  else { console.error("Choose cost, analyse, send or stop."); process.exit(1); }
}
