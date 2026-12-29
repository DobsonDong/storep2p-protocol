import { ProtocolError } from "./errors.ts";
import { hashEquals, type HashAlg } from "./hash.ts";
import type { Commitment, Role } from "./commitment.ts";
import { roleOf } from "./commitment.ts";
import {
  eventHash,
  unsigned,
  verifyEventSignature,
  type FromState,
  type SignedEvent,
  type State,
} from "./events.ts";
import { assertTransition, isTerminal, type ActorRole } from "./stateMachine.ts";
import { checkEventAgainstMandate, mandateRef, type SignedMandate } from "./mandate.ts";

/**
 * An append-only, hash-chained sequence of signed events for one commitment.
 *
 * The chain is the commitment's history and its state: replaying it yields
 * the current state, and any tampering with a past event breaks every
 * `prev_event_hash` after it.
 *
 *   seq 1:  prev = co_id
 *   seq n:  prev = event_hash(n-1)
 */

export type RoleResolver = (event: SignedEvent) => ActorRole;

export interface EventChainOptions {
  alg?: HashAlg;
  /**
   * Decides which role an actor plays. The default: the actor's role as a
   * party to the commitment, or "system" for anyone else (PSP callbacks,
   * timed jobs). Supply `mandateRoleResolver` to let an agent act as its
   * principal.
   */
  roleResolver?: RoleResolver;
}

export class EventChain {
  private readonly events: SignedEvent[] = [];
  private readonly alg: HashAlg;
  private readonly commitment: Commitment | undefined;
  private readonly roleResolver: RoleResolver | undefined;

  constructor(commitment?: Commitment, options: EventChainOptions | HashAlg = {}) {
    const opts: EventChainOptions = typeof options === "string" ? { alg: options } : options;
    this.commitment = commitment;
    this.alg = opts.alg ?? "sha256";
    this.roleResolver = opts.roleResolver;
  }

  get coId(): string {
    return this.events[0]?.co_id ?? this.commitment?.co_id ?? "";
  }

  get length(): number {
    return this.events.length;
  }

  get state(): FromState {
    return this.events.at(-1)?.to_state ?? "None";
  }

  get terminal(): boolean {
    const state = this.state;
    return state !== "None" && isTerminal(state);
  }

  /** The events, oldest first. Returned as a copy — the chain is append-only. */
  toArray(): SignedEvent[] {
    return [...this.events];
  }

  last(): SignedEvent | undefined {
    return this.events.at(-1);
  }

  /**
   * Append a signed event. Rejects anything that does not continue the chain:
   * wrong commitment, wrong sequence, broken hash link, bad signature, an
   * illegal transition, or an actor who may not trigger it.
   *
   * A replay (identical `event_id`, or same idempotency key) is refused with
   * REPLAY rather than silently dropped — the caller decides what to do.
   */
  append(event: SignedEvent): void {
    this.validateNext(event);
    this.events.push(event);
  }

  /** True if this event could be appended; never throws. */
  canAppend(event: SignedEvent): boolean {
    return this.checkNext(event) === undefined;
  }

  /**
   * Check an event against the current chain state without appending it.
   * Returns the error that would be thrown, or undefined if the event is fine.
   */
  checkNext(event: SignedEvent): ProtocolError | undefined {
    try {
      this.validateNext(event);
      return undefined;
    } catch (error) {
      return error instanceof ProtocolError ? error : new ProtocolError("CHAIN_BROKEN", String(error));
    }
  }

  private validateNext(event: SignedEvent): void {
    const last = this.last();

    // --- identity of the chain
    const expectedCoId = this.coId;
    if (expectedCoId !== "" && event.co_id !== expectedCoId) {
      throw new ProtocolError("CHAIN_BROKEN", `Event belongs to ${event.co_id}, chain is ${expectedCoId}`);
    }

    // --- replay (before the sequence check: a resubmitted event is a replay,
    //     not a sequence error — the caller needs to tell them apart)
    if (this.events.some((e) => e.event_id === event.event_id)) {
      throw new ProtocolError("REPLAY", `Event ${event.event_id} is already in the chain`);
    }
    if (
      event.idempotency_key !== undefined &&
      this.events.some((e) => e.idempotency_key === event.idempotency_key)
    ) {
      throw new ProtocolError("REPLAY", `Idempotency key ${event.idempotency_key} was already used`);
    }

    // --- sequence and hash link
    const expectedSeq = this.events.length + 1;
    if (event.seq !== expectedSeq) {
      throw new ProtocolError("CHAIN_BROKEN", `Expected seq ${expectedSeq}, got ${event.seq}`);
    }
    const expectedPrev = last ? eventHash(unsigned(last), this.alg) : event.co_id;
    if (!hashEquals(event.prev_event_hash, expectedPrev)) {
      throw new ProtocolError("CHAIN_BROKEN", "prev_event_hash does not match the previous event");
    }

    // --- signature
    if (!verifyEventSignature(event)) {
      throw new ProtocolError("SIGNATURE_INVALID", "Event signature does not verify");
    }

    // --- state machine
    const from = (last?.to_state ?? "None") as FromState;
    if (event.from_state !== from) {
      throw new ProtocolError(
        "TRANSITION_INVALID",
        `Event declares from_state "${event.from_state}" but the chain is in "${from}"`,
      );
    }
    assertTransition(from, event.type, event.to_state, this.actorRole(event));
  }

  private actorRole(event: SignedEvent): ActorRole {
    if (this.roleResolver) return this.roleResolver(event);
    if (!this.commitment) return "system"; // no commitment in hand: only the machine can be checked
    return roleOf(this.commitment, event.actor_did) ?? "system";
  }
}

/**
 * A role resolver that lets an AI agent act *as its principal*.
 *
 * The agent's DID is not a party to the commitment — its principal is. When
 * an event carries `mandate_ref`, this resolver looks the mandate up, checks
 * it offline, and returns the **liable party's** role. An event outside the
 * mandate is refused (MANDATE_OUT_OF_SCOPE), so an over-reaching agent can
 * never extend the chain.
 *
 * NOTE: the wire schema has no field linking an event to the principal it was
 * signed for; the link is `mandate_ref` → `mandate.liable_party`. See the
 * package README "Open questions" (RFC candidate: `on_behalf_of`).
 */
export function mandateRoleResolver(
  commitment: Commitment,
  resolveMandate: (ref: string) => SignedMandate | undefined,
  at: () => Date = () => new Date(),
): RoleResolver {
  return (event) => {
    if (event.mandate_ref === undefined) {
      return roleOf(commitment, event.actor_did) ?? "system";
    }
    const mandate = resolveMandate(event.mandate_ref);
    if (!mandate) {
      throw new ProtocolError("MANDATE_INVALID", `Mandate ${event.mandate_ref} not found`);
    }
    if (mandateRef(mandate) !== event.mandate_ref) {
      throw new ProtocolError("MANDATE_INVALID", `Mandate reference ${event.mandate_ref} does not match the mandate`);
    }
    const check = checkEventAgainstMandate(mandate, unsigned(event), commitment, at());
    if (!check.ok) {
      throw new ProtocolError("MANDATE_OUT_OF_SCOPE", `Mandate does not authorise this event: ${check.reason}`, check);
    }
    return roleOf(commitment, check.liable_party) ?? "system";
  };
}

/**
 * Rebuild a chain from stored events, verifying every link.
 * Throws on the first invalid event — use `verifyChain` to collect issues.
 */
export function replayChain(
  commitment: Commitment,
  events: SignedEvent[],
  options: EventChainOptions | HashAlg = {},
): EventChain {
  const chain = new EventChain(commitment, options);
  for (const event of events) chain.append(event);
  return chain;
}

export interface ChainIssue {
  index: number;
  event_id: string;
  error: ProtocolError;
}

/** Verify a whole event list and report every problem instead of throwing. */
export function verifyChain(
  commitment: Commitment,
  events: SignedEvent[],
  options: EventChainOptions | HashAlg = {},
): ChainIssue[] {
  const chain = new EventChain(commitment, options);
  const issues: ChainIssue[] = [];
  events.forEach((event, index) => {
    const error = chain.checkNext(event);
    if (error) issues.push({ index, event_id: event.event_id, error });
    else chain.append(event);
  });
  return issues;
}

/** Convenience: the state a verified event list ends in. */
export function stateOf(
  commitment: Commitment,
  events: SignedEvent[],
  options: EventChainOptions | HashAlg = {},
): State | "None" {
  return replayChain(commitment, events, options).state;
}

export type { Role };
