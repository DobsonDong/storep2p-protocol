import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildVectors, type Vectors } from "../scripts/build-vectors.ts";
import { createCommitment, verifyCommitment } from "../src/commitment.ts";
import { eventHash, unsigned, verifyEventSignature } from "../src/events.ts";
import { EventChain } from "../src/chain.ts";
import { verifyMandate } from "../src/mandate.ts";
import { commitmentSchema, eventSchema } from "../src/fixtures.ts";
import { assertValid } from "../src/schema.ts";

/**
 * Conformance vectors: the committed file must equal what the kernel builds
 * from fixed seeds, and the recorded values must verify. A change in
 * canonicalization, hashing, key encoding or signing shows up here first —
 * which is exactly what a third-party implementation needs to detect.
 *
 * Regenerate with `npm run vectors`; if this test fails after a change, the
 * change is a protocol change and needs an RFC.
 */
const file = join(dirname(fileURLToPath(import.meta.url)), "vectors", "vectors.v0.json");
const stored = JSON.parse(readFileSync(file, "utf8")) as Vectors;

test("vectors: the committed file matches a fresh build from the seeds", () => {
  assert.deepEqual(buildVectors(), stored);
});

test("vectors: the commitment id verifies and the body matches the schema", () => {
  const commitment = createCommitment(stored.commitment.body, { schema: commitmentSchema() });
  assert.equal(commitment.co_id, stored.commitment.co_id);
  assert.ok(verifyCommitment(commitment));
});

test("vectors: every event matches the event schema, hashes as recorded, and its signature verifies", () => {
  for (const event of stored.events) {
    const { event_hash, ...signed } = event;
    assertValid(eventSchema(), signed, `event ${signed.event_id}`);
    assert.equal(eventHash(unsigned(signed)), event_hash);
    assert.ok(verifyEventSignature(signed), `signature of ${signed.event_id}`);
  }
});

test("vectors: the event chain replays to Settled", () => {
  const commitment = createCommitment(stored.commitment.body);
  const chain = new EventChain(commitment, {
    roleResolver: (event) => {
      if (event.mandate_ref !== undefined) return "provider"; // the agent acts for its principal
      if (event.actor_did === stored.keys.requester.did) return "requester";
      if (event.actor_did === stored.keys.provider.did) return "provider";
      return "system";
    },
  });
  for (const { event_hash: _hash, ...signed } of stored.events) chain.append(signed);
  assert.equal(chain.length, 8);
  assert.equal(chain.state, "Settled");
});

test("vectors: the mandate verifies, and attenuation keeps it verifiable", () => {
  assert.ok(verifyMandate(stored.mandate.signed));
  assert.ok(verifyMandate(stored.mandate.attenuated));
  assert.equal(stored.mandate.ref, stored.events[1]?.mandate_ref, "the quote event cites this mandate");
});
