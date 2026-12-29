import { createCommitment, type Commitment, type CommitmentBody } from "../src/commitment.ts";
import { commitmentSchema, exampleCommitment } from "../src/fixtures.ts";
import { didFromPublicKey, generateKeyPair, type KeyPair } from "../src/keys.ts";
import { eventHash, signEvent, unsigned, type EventType, type FromState, type SignedEvent, type State } from "../src/events.ts";

/**
 * Test helpers: real keys, a real commitment, a real chain — no mocks.
 * Every fixture is derived from `/examples/commitment-coffee-shop.json` with
 * the placeholder DIDs swapped for key-derived ones.
 */

export interface Actor {
  keys: KeyPair;
  did: string;
}

export function actor(): Actor {
  const keys = generateKeyPair();
  return { keys, did: didFromPublicKey(keys.publicKey) };
}

export interface World {
  commitment: Commitment;
  requester: Actor;
  provider: Actor;
  psp: Actor;
  /** system actor: timed jobs, auto-accept */
  protocol: Actor;
}

export function world(): World {
  const requester = actor();
  const provider = actor();
  const psp = actor();
  const protocol = actor();

  const body = structuredClone(exampleCommitment());
  body.parties[0]!.did = requester.did;
  body.parties[1]!.did = provider.did;
  body.settlement.split[0]!.to = provider.did;
  body.settlement.split[1]!.to = `${provider.did}#sub1`;

  return {
    commitment: createCommitment(body, { schema: commitmentSchema() }),
    requester,
    provider,
    psp,
    protocol,
  };
}

export interface DraftEvent {
  type: EventType;
  from: FromState;
  to: State;
  by: Actor;
  mandate_ref?: string;
  idempotency_key?: string;
}

/**
 * Build and sign the next event of a chain: sequence number and
 * `prev_event_hash` are filled in from `previous` (or the commitment id).
 */
export function nextEvent(
  commitment: Commitment,
  previous: SignedEvent | undefined,
  draft: DraftEvent,
  eventId: string,
): SignedEvent {
  return signEvent(
    {
      event_id: eventId,
      co_id: commitment.co_id,
      type: draft.type,
      from_state: draft.from,
      to_state: draft.to,
      actor_did: draft.by.did,
      timestamp: "2026-12-29T10:00:00.000Z",
      payload_hash: `sha256:${eventId}`,
      prev_event_hash: previous ? eventHash(unsigned(previous)) : commitment.co_id,
      seq: previous ? previous.seq + 1 : 1,
      ...(draft.mandate_ref !== undefined ? { mandate_ref: draft.mandate_ref } : {}),
      ...(draft.idempotency_key !== undefined ? { idempotency_key: draft.idempotency_key } : {}),
    },
    draft.by.keys.privateKey,
  );
}

/** The happy path: create → quote → confirm → lock → start → evidence → auto-accept → settle. */
export function happyPath(w: World): SignedEvent[] {
  const steps: DraftEvent[] = [
    { type: "create", from: "None", to: "Draft", by: w.requester },
    { type: "quote", from: "Draft", to: "Quoted", by: w.provider },
    { type: "confirm", from: "Quoted", to: "Confirmed", by: w.requester },
    { type: "lock", from: "Confirmed", to: "Locked", by: w.psp },
    { type: "start", from: "Locked", to: "InProgress", by: w.provider },
    { type: "submit_evidence", from: "InProgress", to: "EvidenceSubmitted", by: w.provider },
    { type: "auto_accept", from: "EvidenceSubmitted", to: "Fulfilled", by: w.protocol },
    { type: "settle_receipt", from: "Fulfilled", to: "Settled", by: w.psp },
  ];

  const events: SignedEvent[] = [];
  for (const [index, step] of steps.entries()) {
    const event = nextEvent(w.commitment, events.at(-1), step, `evt_${index + 1}`);
    events.push(event);
  }
  return events;
}

export type { CommitmentBody };
