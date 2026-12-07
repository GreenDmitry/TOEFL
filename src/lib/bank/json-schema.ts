import { z } from "zod";

/**
 * Converts a Zod schema into a JSON Schema accepted by OpenAI Structured
 * Outputs (strict mode): every property required, no additional properties,
 * and no validation keywords (lengths/ranges are enforced in code afterwards).
 */
const DROP = new Set([
  "$schema",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minItems",
  "maxItems",
  "pattern",
  "format",
  "default",
]);

type Json = { [k: string]: unknown };

function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (!node || typeof node !== "object") return node;
  const out: Json = {};
  for (const [k, v] of Object.entries(node as Json)) {
    if (DROP.has(k)) continue;
    if (k === "const") {
      out.enum = [v];
      continue;
    }
    out[k] = clean(v);
  }
  if (out.type === "object" && out.properties && typeof out.properties === "object") {
    out.required = Object.keys(out.properties as Json);
    out.additionalProperties = false;
  }
  return out;
}

export function toStrictJsonSchema(schema: z.ZodType): Json {
  return clean(z.toJSONSchema(schema, { target: "draft-2020-12" })) as Json;
}
