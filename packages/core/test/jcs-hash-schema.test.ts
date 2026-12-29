import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalize } from "../src/jcs.ts";
import { canonicalHash, hashEquals, prefixedHash } from "../src/hash.ts";
import { ProtocolError } from "../src/errors.ts";
import { assertValid, validate } from "../src/schema.ts";

test("JCS: keys are sorted by UTF-16 code unit, independent of insertion order", () => {
  const a = { b: 1, a: 2, A: 3, "ä": 4, "é": 5 };
  const b = { "é": 5, "ä": 4, A: 3, a: 2, b: 1 };
  assert.equal(canonicalize(a), canonicalize(b));
  assert.equal(canonicalize(a), '{"A":3,"a":2,"b":1,"ä":4,"é":5}');
});

test("JCS: no insignificant whitespace, arrays keep order", () => {
  assert.equal(canonicalize({ x: [1, 2, { y: "z" }] }), '{"x":[1,2,{"y":"z"}]}');
});

test("JCS: ES6 number formatting (1.0 -> 1, -0 -> 0)", () => {
  assert.equal(canonicalize({ n: 1.0 }), '{"n":1}');
  assert.equal(canonicalize({ n: -0 }), '{"n":0}');
  assert.equal(canonicalize({ n: 1e21 }), '{"n":1e+21}');
});

test("JCS: undefined properties are dropped, undefined array items become null", () => {
  assert.equal(canonicalize({ a: 1, b: undefined }), '{"a":1}');
  assert.equal(canonicalize([1, undefined, 3]), "[1,null,3]");
});

test("JCS: rejects values that are not JSON data", () => {
  assert.throws(() => canonicalize({ n: Number.NaN }), ProtocolError);
  assert.throws(() => canonicalize({ n: Infinity }), ProtocolError);
  assert.throws(() => canonicalize({ f: () => 1 }), ProtocolError);
});

test("hash: SHA-256 of the empty string matches the known digest", () => {
  assert.equal(
    prefixedHash("sha256", ""),
    "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  );
});

test("hash: canonical hash is order-independent", () => {
  assert.equal(canonicalHash("sha256", { a: 1, b: 2 }), canonicalHash("sha256", { b: 2, a: 1 }));
});

test("hash: equality is length-aware and constant-time", () => {
  assert.ok(hashEquals("sha256:abc", "sha256:abc"));
  assert.ok(!hashEquals("sha256:abc", "sha256:abd"));
  assert.ok(!hashEquals("sha256:abc", "sha256:ab"));
});

test("schema: valid object passes, additional property fails", () => {
  const schema = {
    type: "object",
    required: ["a"],
    properties: { a: { type: "string", minLength: 2 } },
    additionalProperties: false,
  };
  assert.ok(validate(schema, { a: "ok" }).valid);
  const bad = validate(schema, { a: "ok", extra: 1 });
  assert.ok(!bad.valid);
  assert.equal(bad.issues[0]?.path, "$.extra");
});

test("schema: enum, const, integer, minimum/maximum, minItems, pattern", () => {
  const schema = {
    type: "object",
    properties: {
      tier: { type: "string", enum: ["D0", "D1"] },
      kind: { const: "x" },
      n: { type: "integer", minimum: 1, maximum: 3 },
      list: { type: "array", minItems: 1, items: { type: "number" } },
      code: { type: "string", pattern: "^[a-z]+$" },
    },
  };
  assert.ok(validate(schema, { tier: "D1", kind: "x", n: 2, list: [1], code: "abc" }).valid);
  assert.ok(!validate(schema, { tier: "D2", kind: "x", n: 2, list: [1], code: "abc" }).valid);
  assert.ok(!validate(schema, { tier: "D0", kind: "y", n: 2, list: [1], code: "abc" }).valid);
  assert.ok(!validate(schema, { tier: "D0", kind: "x", n: 2.5, list: [1], code: "abc" }).valid);
  assert.ok(!validate(schema, { tier: "D0", kind: "x", n: 4, list: [1], code: "abc" }).valid);
  assert.ok(!validate(schema, { tier: "D0", kind: "x", n: 1, list: [], code: "abc" }).valid);
  assert.ok(!validate(schema, { tier: "D0", kind: "x", n: 1, list: ["a"], code: "abc" }).valid);
  assert.ok(!validate(schema, { tier: "D0", kind: "x", n: 1, list: [1], code: "AB1" }).valid);
});

test("schema: date-time format requires an explicit offset", () => {
  const schema = { type: "string", format: "date-time" };
  assert.ok(validate(schema, "2026-12-29T10:00:00Z").valid);
  assert.ok(validate(schema, "2026-12-29T10:00:00+08:00").valid);
  assert.ok(!validate(schema, "2026-12-29 10:00:00").valid);
  assert.ok(!validate(schema, "2026-12-29T10:00:00").valid);
});

test("schema: an unsupported keyword is an error, not a silent pass", () => {
  assert.throws(() => validate({ type: "string", not: { const: "x" } }, "y"), ProtocolError);
});

test("schema: assertValid throws with every issue listed", () => {
  const schema = { type: "object", required: ["a", "b"], properties: { a: { type: "string" }, b: { type: "number" } } };
  assert.throws(
    () => assertValid(schema, { a: 1 }, "thing"),
    (error: unknown) => error instanceof ProtocolError && error.code === "SCHEMA_INVALID" && /\$\.a/.test(error.message) && /\$\.b/.test(error.message),
  );
});
