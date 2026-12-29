import { test } from "node:test";
import assert from "node:assert/strict";
import {
  eventHash,
  eventHashes,
  signingInput,
  signEvent,
  unsigned,
  unsignedCanonical,
  verifyEventHash,
  verifyEventSignature,
  type FromState,
  type State,
} from "../src/events.ts";
import {
  assertTransition,
  findTransition,
  isTerminal,
  nextState,
  transitionsFrom,
} from "../src/stateMachine.ts";
import { EventChain, replayChain, stateOf, verifyChain } from "../src/chain.ts";
import { ProtocolError } from "../src/errors.ts";
import { happyPath, nextEvent, world } from "./helpers.ts";

test("events: hash and signature cover the same canonical body, under different domains", () => {
  const w = world();
  const event = nextEvent(w.commitment, undefined, { type: "create", from: "None", to: "Draft", by: w.requester }, "evt_1");
  const u = unsigned(event);
  assert.equal(signingInput(u), "storep2p/event-sig/v1\u0000" + unsignedCanonical(u));
  assert.match(eventHash(u), /^sha256:[0-9a-f]{64}$/);
  assert.ok(verifyEventHash(u, eventHash(u)));
});

test("events: signature verifies, and fails after any edit", () => {
  const w = world();
  const event = nextEvent(w.commitment, undefined, { type: "create", from: "None", to: "Draft", by: w.requester }, "evt_1");
  assert.ok(verifyEventSignature(event));

  const tampered = structuredClone(event);
  tampered.to_state = "Quoted";
  assert.equal(verifyEventSignature(tampered), false);

  const tampered2 = structuredClone(event);
  tampered2.payload_hash = "sha256:other";
  assert.equal(verifyEventSignature(tampered2), false);
});

test("events: an actor cannot sign with a key that does not match its DID", () => {
  const w = world();
  const impostor = nextEvent(
    w.commitment,
    undefined,
    { type: "create", from: "None", to: "Draft", by: w.requester },
    "evt_1",
  );
  // re-sign the same body with the provider's key while claiming to be the requester
  const { signature: _drop, ...u } = impostor;
  const forged = signEvent(u, w.provider.keys.privateKey);
  assert.equal(verifyEventSignature(forged), false);
});

test("state machine: the happy path is a legal walk", () => {
  let state: FromState = "None";
  const path = [
    ["create", "Draft"], ["quote", "Quoted"], ["confirm", "Confirmed"], ["lock", "Locked"],
    ["start", "InProgress"], ["submit_evidence", "EvidenceSubmitted"], ["auto_accept", "Fulfilled"],
    ["settle_receipt", "Settled"], ["close", "Closed"],
  ] as const;
  for (const [event, to] of path) {
    const next = nextState(state, event);
    assert.equal(next, to);
    state = next as State;
  }
  assert.ok(isTerminal(state as State));
});

test("state machine: illegal transitions are refused", () => {
  assert.equal(nextState("Draft", "settle_receipt"), undefined);
  assert.equal(nextState("Settled", "quote"), undefined);
  assert.throws(() => assertTransition("Draft", "quote", "Quoted", "requester"), ProtocolError);
  assert.throws(() => assertTransition("Draft", "quote", "Confirmed", "provider"), ProtocolError);
});

test("state machine: roles are enforced", () => {
  assert.throws(
    () => assertTransition("Quoted", "confirm", "Confirmed", "provider"),
    (error: unknown) => error instanceof ProtocolError && error.code === "ACTOR_NOT_ALLOWED",
  );
  assert.throws(
    () => assertTransition("Confirmed", "lock", "Locked", "requester"),
    (error: unknown) => error instanceof ProtocolError && error.code === "ACTOR_NOT_ALLOWED",
  );
  assert.equal(assertTransition("Confirmed", "lock", "Locked", "system").to, "Locked");
});

test("state machine: dispute branch", () => {
  assert.equal(nextState("EvidenceSubmitted", "challenge"), "Disputed");
  assert.equal(nextState("Disputed", "adjudicate"), "Compensated");
  assert.equal(nextState("Disputed", "accept"), "Fulfilled");
  assert.equal(nextState("Compensated", "settle_receipt"), "Settled");
  assert.equal(findTransition("EvidenceSubmitted", "accept")?.allowed.includes("requester"), true);
  assert.ok(transitionsFrom("EvidenceSubmitted").length >= 3);
});

test("chain: the full happy path replays to Settled", () => {
  const w = world();
  const events = happyPath(w);
  const chain = replayChain(w.commitment, events);
  assert.equal(chain.length, 8);
  assert.equal(chain.state, "Settled");
  assert.deepEqual(verifyChain(w.commitment, events), []);
});

test("chain: first event links to the commitment id, later events to the previous hash", () => {
  const w = world();
  const events = happyPath(w);
  assert.equal(events[0]!.prev_event_hash, w.commitment.co_id);
  for (let i = 1; i < events.length; i++) {
    assert.equal(events[i]!.prev_event_hash, eventHash(unsigned(events[i - 1]!)));
    assert.equal(events[i]!.seq, i + 1);
  }
});

test("chain: a gap in the sequence is rejected", () => {
  const w = world();
  const events = happyPath(w);
  const chain = new EventChain(w.commitment);
  chain.append(events[0]!);
  const error = chain.checkNext(events[2]!);
  assert.equal(error?.code, "CHAIN_BROKEN");
  assert.match(error?.message ?? "", /Expected seq 2, got 3/);
});

test("chain: tampering with a past event breaks the next link", () => {
  const w = world();
  const events = happyPath(w);
  const tampered = structuredClone(events);
  tampered[1]!.payload_hash = "sha256:tampered";
  const issues = verifyChain(w.commitment, tampered);
  assert.ok(issues.length >= 1);
  assert.equal(issues[0]?.index, 1);
  assert.ok(issues.some((i) => i.error.code === "CHAIN_BROKEN"));
});

test("chain: an event for another commitment is rejected", () => {
  const w1 = world();
  const w2 = world();
  const events = happyPath(w1);
  const chain = new EventChain(w2.commitment);
  assert.equal(chain.checkNext(events[0]!)?.code, "CHAIN_BROKEN");
});

test("chain: replay of the same event is refused", () => {
  const w = world();
  const events = happyPath(w);
  const chain = replayChain(w.commitment, events.slice(0, 2));
  const error = chain.checkNext(events[1]!);
  assert.equal(error?.code, "REPLAY");
});

test("chain: a reused idempotency key is refused", () => {
  const w = world();
  const create = nextEvent(
    w.commitment,
    undefined,
    { type: "create", from: "None", to: "Draft", by: w.requester, idempotency_key: "k1" },
    "evt_1",
  );
  const chain = new EventChain(w.commitment);
  chain.append(create);

  const quote = nextEvent(w.commitment, create, { type: "quote", from: "Draft", to: "Quoted", by: w.provider, idempotency_key: "k2" }, "evt_2");
  chain.append(quote);

  // a second quote that reuses k1: its sequence is right, its link is right, but the key is spent
  const again = nextEvent(w.commitment, quote, { type: "cancel", from: "Quoted", to: "Cancelled", by: w.provider, idempotency_key: "k1" }, "evt_3");
  assert.equal(chain.checkNext(again)?.code, "REPLAY");
});

test("chain: a transition that skips a state is refused", () => {
  const w = world();
  const chain = new EventChain(w.commitment);
  const skip = nextEvent(w.commitment, undefined, { type: "quote", from: "None", to: "Quoted", by: w.provider }, "evt_1");
  assert.equal(chain.checkNext(skip)?.code, "TRANSITION_INVALID");
});

test("chain: a party may not act outside its role", () => {
  const w = world();
  const create = nextEvent(w.commitment, undefined, { type: "create", from: "None", to: "Draft", by: w.requester }, "evt_1");
  const chain = new EventChain(w.commitment);
  chain.append(create);

  const wrongActor = nextEvent(w.commitment, create, { type: "quote", from: "Draft", to: "Quoted", by: w.requester }, "evt_2");
  assert.equal(chain.checkNext(wrongActor)?.code, "ACTOR_NOT_ALLOWED");
});

test("chain: stateOf returns None for an empty list", () => {
  assert.equal(stateOf(world().commitment, []), "None");
});

test("chain: eventHashes exposes both the hash and the signing input", () => {
  const w = world();
  const event = nextEvent(w.commitment, undefined, { type: "create", from: "None", to: "Draft", by: w.requester }, "evt_1");
  const { event_hash, signing_input } = eventHashes(unsigned(event));
  assert.equal(event_hash, eventHash(unsigned(event)));
  assert.ok(signing_input.startsWith("storep2p/event-sig/v1"));
});
