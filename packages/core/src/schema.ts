import { ProtocolError } from "./errors.ts";

/**
 * A deliberately small JSON Schema validator (draft 2020-12 subset).
 *
 * The kernel validates protocol objects against the schemas in `/schemas`.
 * A full JSON Schema implementation would be a dependency; this covers exactly
 * the keywords those schemas use, and fails loudly on anything it does not
 * understand — so a schema can never silently validate less than it says.
 *
 * Supported keywords:
 *   type (string | number | integer | boolean | object | array | null, or an array of them)
 *   enum, const
 *   required, properties, additionalProperties
 *   items, minItems, maxItems
 *   minimum, maximum, minLength, maxLength, pattern
 *   format: "date-time" only
 *
 * Unknown keywords throw SCHEMA_INVALID rather than being ignored.
 */

export type JsonSchema = Record<string, unknown>;

const SUPPORTED = new Set([
  "$schema", "$id", "title", "description", "default", "examples",
  "type", "enum", "const",
  "required", "properties", "additionalProperties",
  "items", "minItems", "maxItems",
  "minimum", "maximum", "minLength", "maxLength", "pattern",
  "format",
]);

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

export function validate(schema: JsonSchema, value: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];
  check(schema, value, "$", issues);
  return { valid: issues.length === 0, issues };
}

/** Validate and throw a ProtocolError listing every issue. */
export function assertValid(schema: JsonSchema, value: unknown, label = "value"): void {
  const result = validate(schema, value);
  if (!result.valid) {
    const detail = result.issues.map((i) => `${i.path}: ${i.message}`).join("; ");
    throw new ProtocolError("SCHEMA_INVALID", `${label} failed schema validation: ${detail}`, result.issues);
  }
}

function check(schema: JsonSchema, value: unknown, path: string, issues: ValidationIssue[]): void {
  for (const keyword of Object.keys(schema)) {
    if (!SUPPORTED.has(keyword)) {
      throw new ProtocolError(
        "SCHEMA_INVALID",
        `Schema at ${path} uses unsupported keyword "${keyword}"; extend the validator or the schema`,
      );
    }
  }

  if ("type" in schema && !matchesType(schema["type"], value)) {
    issues.push({ path, message: `expected type ${JSON.stringify(schema["type"])}` });
    return; // further keywords would only produce noise
  }

  if ("const" in schema && canonicalEquals(schema["const"], value) === false) {
    issues.push({ path, message: `expected constant ${JSON.stringify(schema["const"])}` });
  }

  if (Array.isArray(schema["enum"]) && !schema["enum"].some((item) => canonicalEquals(item, value))) {
    issues.push({ path, message: `expected one of ${JSON.stringify(schema["enum"])}` });
  }

  if (typeof value === "string") checkString(schema, value, path, issues);
  if (typeof value === "number") checkNumber(schema, value, path, issues);
  if (Array.isArray(value)) checkArray(schema, value, path, issues);
  if (isPlainObject(value)) checkObject(schema, value, path, issues);
}

function matchesType(type: unknown, value: unknown): boolean {
  if (Array.isArray(type)) return type.some((t) => matchesType(t, value));
  switch (type) {
    case "string": return typeof value === "string";
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "integer": return typeof value === "number" && Number.isInteger(value);
    case "boolean": return typeof value === "boolean";
    case "null": return value === null;
    case "array": return Array.isArray(value);
    case "object": return isPlainObject(value);
    default:
      throw new ProtocolError("SCHEMA_INVALID", `Unsupported schema type ${JSON.stringify(type)}`);
  }
}

function checkString(schema: JsonSchema, value: string, path: string, issues: ValidationIssue[]): void {
  if (typeof schema["minLength"] === "number" && value.length < schema["minLength"]) {
    issues.push({ path, message: `string shorter than minLength ${schema["minLength"]}` });
  }
  if (typeof schema["maxLength"] === "number" && value.length > schema["maxLength"]) {
    issues.push({ path, message: `string longer than maxLength ${schema["maxLength"]}` });
  }
  if (typeof schema["pattern"] === "string" && !new RegExp(schema["pattern"]).test(value)) {
    issues.push({ path, message: `string does not match pattern ${schema["pattern"]}` });
  }
  if (schema["format"] === "date-time" && !isRfc3339(value)) {
    issues.push({ path, message: "string is not an RFC 3339 date-time" });
  }
}

function checkNumber(schema: JsonSchema, value: number, path: string, issues: ValidationIssue[]): void {
  if (typeof schema["minimum"] === "number" && value < schema["minimum"]) {
    issues.push({ path, message: `number below minimum ${schema["minimum"]}` });
  }
  if (typeof schema["maximum"] === "number" && value > schema["maximum"]) {
    issues.push({ path, message: `number above maximum ${schema["maximum"]}` });
  }
}

function checkArray(schema: JsonSchema, value: unknown[], path: string, issues: ValidationIssue[]): void {
  if (typeof schema["minItems"] === "number" && value.length < schema["minItems"]) {
    issues.push({ path, message: `array has fewer than minItems ${schema["minItems"]}` });
  }
  if (typeof schema["maxItems"] === "number" && value.length > schema["maxItems"]) {
    issues.push({ path, message: `array has more than maxItems ${schema["maxItems"]}` });
  }
  if (schema["items"] !== undefined) {
    value.forEach((item, index) => check(schema["items"] as JsonSchema, item, `${path}[${index}]`, issues));
  }
}

function checkObject(
  schema: JsonSchema,
  value: Record<string, unknown>,
  path: string,
  issues: ValidationIssue[],
): void {
  const required = Array.isArray(schema["required"]) ? (schema["required"] as string[]) : [];
  for (const key of required) {
    if (!(key in value)) issues.push({ path: `${path}.${key}`, message: "required property is missing" });
  }

  const properties = isPlainObject(schema["properties"]) ? (schema["properties"] as Record<string, JsonSchema>) : {};
  for (const [key, child] of Object.entries(value)) {
    const childSchema = properties[key];
    if (childSchema !== undefined) {
      check(childSchema, child, `${path}.${key}`, issues);
    } else if (schema["additionalProperties"] === false) {
      issues.push({ path: `${path}.${key}`, message: "additional property is not allowed" });
    }
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** RFC 3339 date-time with an explicit offset (`Z` or ±HH:MM). */
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;

function isRfc3339(value: string): boolean {
  if (!RFC3339.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}

function canonicalEquals(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
