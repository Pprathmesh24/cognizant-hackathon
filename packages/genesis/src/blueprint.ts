import * as z from "zod";
import { canonical, sha256 } from "./util.ts";

const id = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);
const line = (max: number) => z.string().trim().min(3).max(max);

/**
 * The only thing an AI model may write. It is data: no code, HTML, URLs or raw instructions.
 * Every string is length-limited and screened by policy.ts before use.
 */
export const BlueprintSchema = z.strictObject({
  schema: z.literal("genesis.blueprint/1"),
  slug: z.string().regex(/^[a-z][a-z0-9-]{2,24}$/),
  title: line(60),
  purpose: line(200),
  placement: z.enum(["internal", "external"]),
  responsibilities: z.array(line(160)).min(1).max(6),
  agents: z.array(z.strictObject({
    name: id,
    duty: line(200),
    capabilities: z.array(id).max(8),
    handsOffTo: z.array(id).max(4),
  })).min(1).max(5),
  partners: z.array(id).max(4),
  constraints: z.array(z.strictObject({ key: id, value: z.number().int() })).max(12),
  evidence: z.strictObject({ signal: id, facts: z.record(id, z.number().int().min(0)) }),
  rationale: line(500),
});

export type Blueprint = z.infer<typeof BlueprintSchema>;

export const blueprintHash = (blueprint: Blueprint) => sha256(canonical(blueprint));
