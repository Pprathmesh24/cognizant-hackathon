import type { JsonSchema } from "./compiler.ts";

/** Checks arguments against the same small JSON Schema subset the browser runtime supports. Returns the first problem. */
export function invalid(schema: JsonSchema, value: unknown, path = "input"): string | null {
  const s = schema as Record<string, any>;
  if (s.enum && !s.enum.includes(value)) return `${path} must be one of ${s.enum.join(", ")}`;
  switch (s.type) {
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return `${path} must be an object`;
      const v = value as Record<string, unknown>;
      for (const key of s.required ?? []) if (!Object.hasOwn(v, key)) return `${path}.${key} is missing`;
      for (const [key, item] of Object.entries(v)) {
        if (!Object.hasOwn(s.properties, key)) return `${path}.${key} is not expected`;
        const problem = invalid(s.properties[key], item, `${path}.${key}`);
        if (problem) return problem;
      }
      return null;
    }
    case "array": {
      if (!Array.isArray(value) || value.length < (s.minItems ?? 0) || value.length > (s.maxItems ?? 1000)) return `${path} has the wrong number of items`;
      for (const [i, item] of value.entries()) { const problem = invalid(s.items, item, `${path}[${i}]`); if (problem) return problem; }
      return null;
    }
    case "integer": case "number":
      return typeof value !== "number" || !Number.isFinite(value) || (s.type === "integer" && !Number.isInteger(value)) || value < (s.minimum ?? -Infinity) || value > (s.maximum ?? Infinity) ? `${path} is out of range` : null;
    case "boolean": return typeof value === "boolean" ? null : `${path} must be true or false`;
    default:
      if (typeof value !== "string" || value.length > (s.maxLength ?? 65_536)) return `${path} must be shorter text`;
      return s.format === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${path} must be a date` : null;
  }
}
