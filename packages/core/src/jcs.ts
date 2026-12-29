import { ProtocolError } from "./errors.ts";

/**
 * RFC 8785 — JSON Canonicalization Scheme (JCS).
 *
 * Content addressing only works if every implementation serializes the same
 * object to the same bytes. JCS gives us that: object keys sorted by UTF-16
 * code unit, no insignificant whitespace, ES6 number formatting, and the
 * minimal string escaping rules of `JSON.stringify`.
 *
 * Two honest limits of this implementation:
 *  - `undefined` properties are dropped (matching `JSON.stringify`); inside
 *    arrays they become `null`. Reject anything that is not JSON data.
 *  - Key sorting uses JavaScript's default string sort, which compares UTF-16
 *    code units — exactly what RFC 8785 §3.2.3 asks for.
 */
export function canonicalize(value: unknown): string {
  return encode(value, "$");
}

function encode(value: unknown, path: string): string {
  if (value === null) return "null";

  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";

    case "number":
      if (!Number.isFinite(value)) {
        throw new ProtocolError("SCHEMA_INVALID", `Non-finite number at ${path} cannot be canonicalized`);
      }
      // JSON.stringify uses ES6 Number-to-String, which is what JCS mandates
      // (so 1.0 -> "1", -0 -> "0", 1e21 -> "1e+21").
      return JSON.stringify(value);

    case "string":
      return JSON.stringify(value);

    case "object":
      if (Array.isArray(value)) {
        const items = value.map((item, index) => encode(item === undefined ? null : item, `${path}[${index}]`));
        return `[${items.join(",")}]`;
      }
      return encodeObject(value as Record<string, unknown>, path);

    default:
      throw new ProtocolError("SCHEMA_INVALID", `Value of type ${typeof value} at ${path} is not JSON data`);
  }
}

function encodeObject(value: Record<string, unknown>, path: string): string {
  const keys = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort(); // default sort = UTF-16 code unit order, per JCS
  const members = keys.map((key) => `${JSON.stringify(key)}:${encode(value[key], `${path}.${key}`)}`);
  return `{${members.join(",")}}`;
}
