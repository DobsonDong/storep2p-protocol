import { ProtocolError } from "./errors.ts";
import { canonicalize } from "./jcs.ts";
import { prefixedHash, hashEquals, type HashAlg } from "./hash.ts";
import { getSigner, publicKeyFromDid, type SignatureAlg } from "./keys.ts";

/**
 * Commitment state events.
 *
 * State advances only through signed events, and events are chained by hash:
 *
 *   event_hash      = H( "storep2p/event/v1\0"     + JCS(unsignedEvent) )
 *   signature       = Sign( "storep2p/event-sig/v1\0" + JCS(unsignedEvent) )
 *   prev_event_hash = co_id for the first event, else the previous event_hash
 *
 * The domain-separation prefixes keep an event hash from ever colliding with a
 * commitment id or a signature preimage, even if the same bytes were fed to
 * two of them. (The spec fixes `co_id = H(canonical(body))` without a prefix;
 * that is kept as-is.)
 *
 * `event_hash` is derived, so it is not part of the signed body and is not in
 * the JSON Schema — the same rule as `co_id`.
 */

export type EventType =
  | "create" | "quote" | "confirm" | "lock" | "start" | "submit_evidence"
  | "accept" | "auto_accept" | "challenge" | "adjudicate" | "settle_receipt"
  | "compensate" | "cancel" | "expire" | "close";

export type State =
  | "Draft" | "Quoted" | "Confirmed" | "Locked" | "InProgress" | "EvidenceSubmitted"
  | "Fulfilled" | "Settled" | "Disputed" | "Compensated" | "Cancelled" | "Expired" | "Closed";

/** The pseudo-state before the first event. */
export type FromState = State | "None";

export interface EventSignature {
  alg: SignatureAlg;
  /** base64url */
  value: string;
}

export interface UnsignedEvent {
  event_id: string;
  co_id: string;
  type: EventType;
  from_state: FromState;
  to_state: State;
  actor_did: string;
  timestamp: string;
  payload_hash: string;
  prev_event_hash: string;
  seq: number;
  /** present when an AI agent produced the event (see mandate.ts) */
  mandate_ref?: string;
  /** optional; lets a retried submission be recognised as the same event */
  idempotency_key?: string;
}

export interface SignedEvent extends UnsignedEvent {
  signature: EventSignature;
}

export interface EventHashes {
  event_hash: string;
  /** what the signature covers */
  signing_input: string;
}

export const EVENT_HASH_DOMAIN = "storep2p/event/v1\u0000";
export const EVENT_SIGN_DOMAIN = "storep2p/event-sig/v1\u0000";

/** Canonical bytes an event hash and its signature are computed over. */
export function unsignedCanonical(event: UnsignedEvent): string {
  return canonicalize(event);
}

export function signingInput(event: UnsignedEvent): string {
  return EVENT_SIGN_DOMAIN + unsignedCanonical(event);
}

export function eventHash(event: UnsignedEvent, alg: HashAlg = "sha256"): string {
  return prefixedHash(alg, EVENT_HASH_DOMAIN + unsignedCanonical(event));
}

export function eventHashes(event: UnsignedEvent, alg: HashAlg = "sha256"): EventHashes {
  return { event_hash: eventHash(event, alg), signing_input: signingInput(event) };
}

/**
 * Sign an event. The actor's DID must be derived from the signing key —
 * `did:opc:z<multibase>` — so the signature both proves authorship and names
 * the actor, with no directory lookup.
 */
export function signEvent(
  event: UnsignedEvent,
  privateKey: string,
  alg: SignatureAlg = "Ed25519",
): SignedEvent {
  // Rejects any DID that is not `did:opc:<multibase key>` (publicKeyFromDid throws).
  publicKeyFromDid(event.actor_did);
  const value = getSigner(alg).sign(privateKey, new TextEncoder().encode(signingInput(event)));
  return { ...event, signature: { alg, value } };
}

/** Verify the signature and that the actor DID matches the signing key. */
export function verifyEventSignature(event: SignedEvent): boolean {
  const { signature, ...unsigned } = event;
  const publicKey = publicKeyFromDid(unsigned.actor_did);
  return getSigner(signature.alg).verify(
    publicKey,
    new TextEncoder().encode(signingInput(unsigned)),
    signature.value,
  );
}

/** Recompute an event's hash and compare with an expected value. */
export function verifyEventHash(event: UnsignedEvent, expected: string, alg: HashAlg = "sha256"): boolean {
  return hashEquals(eventHash(event, alg), expected);
}

/** Strip the signature — useful when re-hashing a stored event. */
export function unsigned(event: SignedEvent): UnsignedEvent {
  const { signature: _signature, ...rest } = event;
  return rest;
}
