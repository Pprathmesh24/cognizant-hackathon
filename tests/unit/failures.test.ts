import { expect, it } from "vitest";
import { explain, Interrupted, passing } from "../../packages/genesis/src/index.ts";
// @ts-expect-error plain JavaScript
import { ProviderHttpError } from "../../vendor/agentic-web/skills/agentify-website/runtime/provider-http-error.js";

const http = (status: number, body: object | string = "") => ProviderHttpError.fromReply(status, typeof body === "string" ? body : JSON.stringify(body), "https://api.example.com/v1", "");
/** What providers send, from their published error pages. */
it.each([
  ["Anthropic, wrong key", http(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }), "key_refused"],
  ["Anthropic, too busy", http(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }), "down"],
  ["Anthropic, no credit", http(400, { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }), "credit"],
  ["Anthropic, too long", http(400, { type: "error", error: { type: "invalid_request_error", message: "prompt is too long: 1200000 tokens > 1000000 maximum" } }), "too_long"],
  ["OpenAI, quota", http(429, { error: { code: "insufficient_quota", message: "You exceeded your current quota, please check your plan and billing details." } }), "credit"],
  ["OpenAI, rate", http(429, { error: { code: "rate_limit_exceeded", message: "Rate limit reached" } }), "busy"],
  ["OpenAI, too long", http(400, { error: { code: "context_length_exceeded", message: "This model's maximum context length is 8192 tokens." } }), "too_long"],
  ["OpenAI, no such model", http(404, { error: { code: "model_not_found", message: "The model does not exist" } }), "model_missing"],
  ["OpenRouter, no credit", http(402, { error: { message: "Insufficient credits" } }), "credit"],
  ["a gateway page", http(502, "<html>Bad gateway</html>"), "down"],
  ["no network", new TypeError("Failed to fetch"), "down"], ["a cut stream", new Interrupted("Overloaded"), "interrupted"], ["our own clock", new DOMException("The agents did not finish within the 90 seconds each message gets.", "TimeoutError"), "slow"],
  ["no key", new Error("An AI provider key is required for api.example.com. Open settings."), "key_missing"], ["something unknown", new Error("x is undefined"), "other"], ["nothing at all", undefined, "other"],
])("explains %s", (_, error, kind) => { const f = explain(error); expect(f.kind).toBe(kind); expect(f.what).toMatch(/^[A-Z].*\.$/); expect(f.todo).toMatch(/^[A-Z].*\.$/); expect(`${f.what} ${f.todo}`).not.toMatch(/HTTP|\b[45]\d\d\b|api\.|token|quota|CORS|undefined|[{}<>_]/i); expect(passing(f)).toBe(["busy", "down", "interrupted"].includes(kind)); });
