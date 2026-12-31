// Analyses one small batch from our private bucket, at most a set number of times a day. It can reach nothing else.
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { readBatch } from "./allow.mjs";
import { analyse } from "./analyse.mjs";
import { work } from "./work.mjs";
const s3 = new S3Client({ maxAttempts: 2 }), Bucket = process.env.BUCKET;
export const handler = (event) => work(event, {
  env: process.env, now: new Date(), readBatch, analyse, log: (line) => console.log(line),
  get: async (Key) => { const o = await s3.send(new GetObjectCommand({ Bucket, Key })); if (o.ContentLength > Number(process.env.MAX_BYTES)) { o.Body.destroy(); throw new Error("The batch is too big."); } return o.Body.transformToString(); },
  // Writes only if nothing is there yet. This is how the daily limit is kept.
  putOnce: async (Key, Body) => { try { await s3.send(new PutObjectCommand({ Bucket, Key, Body, ContentType: "application/json", IfNoneMatch: "*" })); return true; } catch (e) { if (e.name === "PreconditionFailed" || e.$metadata?.httpStatusCode === 412) return false; throw e; } },
});
