import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assertCommitment,
  assertInvariants,
  commitmentId,
  createCommitment,
  isParty,
  roleOf,
  verifyCommitment,
} from "../src/commitment.ts";
import { commitmentSchema, exampleCommitment } from "../src/fixtures.ts";
import { ProtocolError } from "../src/errors.ts";
import { world } from "./helpers.ts";

test("commitment: the repository example validates against the repository schema", () => {
  const body = exampleCommitment();
  const commitment = createCommitment(body, { schema: commitmentSchema() });
  assert.match(commitment.co_id, /^sha256:[0-9a-f]{64}$/);
  assert.ok(verifyCommitment(commitment));
});

test("commitment: co_id is H(canonical(body)) — stable across key order", () => {
  const body = exampleCommitment();
  const reordered = Object.fromEntries(Object.entries(body).reverse()) as typeof body;
  assert.equal(commitmentId(body), commitmentId(reordered));
});

test("commitment: any change to the body changes the id", () => {
  const body = exampleCommitment();
  const id = commitmentId(body);
  const changed = structuredClone(body);
  changed.liability.cap.amount += 1;
  assert.notEqual(commitmentId(changed), id);
});

test("commitment: verifyCommitment detects a tampered body", () => {
  const commitment = createCommitment(exampleCommitment());
  commitment.body.liability.cap.amount = 1;
  assert.equal(verifyCommitment(commitment), false);
});

test("commitment: assertCommitment throws HASH_MISMATCH on a tampered body", () => {
  const commitment = createCommitment(exampleCommitment());
  assert.doesNotThrow(() => assertCommitment(commitment));
  commitment.body.liability.cap.amount = 1;
  assert.throws(
    () => assertCommitment(commitment),
    (error: unknown) => error instanceof ProtocolError && error.code === "HASH_MISMATCH",
  );
});

test("commitment: splits must total 10000 bps", () => {
  const body = exampleCommitment();
  assert.equal(body.settlement.split.reduce((sum, s) => sum + s.bps, 0), 10000);

  const bad = structuredClone(body);
  bad.settlement.split[0]!.bps = 7999;
  assert.throws(() => assertInvariants(bad), ProtocolError);
});

test("commitment: a requester and a provider are both required", () => {
  const body = exampleCommitment();
  const noProvider = structuredClone(body);
  noProvider.parties = noProvider.parties.filter((p) => p.role !== "provider");
  assert.throws(() => assertInvariants(noProvider), /requester and one provider/);
});

test("commitment: deadline must be after start", () => {
  const body = exampleCommitment();
  const bad = structuredClone(body);
  bad.window.deadline = bad.window.start;
  assert.throws(() => assertInvariants(bad), /deadline/);
});

test("commitment: quorum may not exceed the verifier set", () => {
  const body = exampleCommitment();
  const bad = structuredClone(body);
  bad.verification.verifier_set = ["did:opc:z1", "did:opc:z2"];
  bad.verification.quorum = 3;
  assert.throws(() => assertInvariants(bad), /quorum/);
});

test("commitment: schema violations are rejected before invariants", () => {
  const body = exampleCommitment();
  const bad = structuredClone(body);
  bad.certainty.tier = "D9" as "D0";
  assert.throws(() => createCommitment(bad, { schema: commitmentSchema() }), /schema validation/);
});

test("commitment: roleOf and isParty", () => {
  const w = world();
  assert.equal(roleOf(w.commitment, w.requester.did), "requester");
  assert.equal(roleOf(w.commitment, w.provider.did), "provider");
  assert.equal(roleOf(w.commitment, w.psp.did), undefined);
  assert.ok(isParty(w.commitment, w.provider.did));
  assert.ok(!isParty(w.commitment, w.psp.did));
});
