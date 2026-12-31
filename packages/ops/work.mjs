// The one job, kept apart from where it runs: locally with files, or in AWS with a bucket.
export async function work(event, { env, now, get, putOnce, readBatch, analyse, log }) {
  const key = String(event?.key ?? ""), day = now.toISOString().slice(0, 10), stop = (why) => { log(JSON.stringify({ done: false, why })); return { done: false, why }; };
  if (env.PAUSED === "true") return stop("paused");
  if (!env.CUTOFF || now >= new Date(`${env.CUTOFF}T00:00:00Z`)) return stop("past its end date");
  if (!/^inbox\/[a-z0-9-]{1,40}\.json$/.test(key)) return stop("not a batch name we accept");
  let mine = false; for (let n = 1; n <= Number(env.PER_DAY) && !mine; n++) mine = await putOnce(`claims/${day}-${n}.json`, "{}");
  if (!mine) return stop("today's allowance is used");
  const read = readBatch(await get(key)); if (!read.ok) return stop(read.why);
  const result = analyse(read.batch); await putOnce(`results/${day}-${key.slice(6, -5)}.json`, JSON.stringify(result));
  // CloudWatch turns this one line into three fixed numbers. No labels, so the count can never grow.
  log(JSON.stringify({ _aws: { Timestamp: now.getTime(), CloudWatchMetrics: [{ Namespace: "VowOps", Dimensions: [[]], Metrics: [{ Name: "Incidents", Unit: "Count" }, { Name: "CallsAnalysed", Unit: "Count" }, { Name: "FailedCalls", Unit: "Count" }] }] }, Incidents: result.incidents.length, CallsAnalysed: result.calls, FailedCalls: result.failed }));
  return { done: true, incidents: result.incidents.length };
}
