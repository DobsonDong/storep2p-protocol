import { ProtocolError } from "./errors.ts";
import type { Role } from "./commitment.ts";
import type { EventType, FromState, State } from "./events.ts";

/**
 * The commitment state machine (SPEC §7.2).
 *
 *   Draft → Quoted → Confirmed → Locked → InProgress → EvidenceSubmitted
 *         → Fulfilled → Settled
 *   with Disputed / Compensated / Cancelled / Expired / Closed branches.
 *
 * Each transition names the roles allowed to trigger it. "system" covers
 * timed jobs (auto-accept after the challenge window, expiry) and PSP callbacks.
 */

export type ActorRole = Role | "system";

export interface Transition {
  from: FromState;
  event: EventType;
  to: State;
  allowed: ActorRole[];
}

export const TRANSITIONS: readonly Transition[] = [
  { from: "None", event: "create", to: "Draft", allowed: ["requester", "system"] },
  { from: "Draft", event: "quote", to: "Quoted", allowed: ["provider"] },
  { from: "Quoted", event: "confirm", to: "Confirmed", allowed: ["requester"] },
  { from: "Confirmed", event: "lock", to: "Locked", allowed: ["system"] },
  { from: "Locked", event: "start", to: "InProgress", allowed: ["provider"] },
  { from: "InProgress", event: "submit_evidence", to: "EvidenceSubmitted", allowed: ["provider"] },
  { from: "EvidenceSubmitted", event: "accept", to: "Fulfilled", allowed: ["requester"] },
  { from: "EvidenceSubmitted", event: "auto_accept", to: "Fulfilled", allowed: ["system"] },
  { from: "Fulfilled", event: "settle_receipt", to: "Settled", allowed: ["system"] },

  // dispute branch
  { from: "EvidenceSubmitted", event: "challenge", to: "Disputed", allowed: ["requester", "provider", "verifier", "witness"] },
  { from: "Disputed", event: "adjudicate", to: "Compensated", allowed: ["verifier", "system"] },
  { from: "Disputed", event: "accept", to: "Fulfilled", allowed: ["requester", "verifier", "system"] },
  { from: "Compensated", event: "settle_receipt", to: "Settled", allowed: ["system"] },

  // cancellation and expiry
  { from: "Draft", event: "cancel", to: "Cancelled", allowed: ["requester", "provider"] },
  { from: "Quoted", event: "cancel", to: "Cancelled", allowed: ["requester", "provider"] },
  { from: "Confirmed", event: "cancel", to: "Cancelled", allowed: ["requester", "provider"] },
  { from: "Draft", event: "expire", to: "Expired", allowed: ["system"] },
  { from: "Quoted", event: "expire", to: "Expired", allowed: ["system"] },

  // terminal
  { from: "Settled", event: "close", to: "Closed", allowed: ["system"] },
  { from: "Cancelled", event: "close", to: "Closed", allowed: ["system"] },
  { from: "Expired", event: "close", to: "Closed", allowed: ["system"] },
];

const TERMINAL: ReadonlySet<State> = new Set<State>(["Closed"]);

export function isTerminal(state: State): boolean {
  return TERMINAL.has(state);
}

export function transitionsFrom(state: FromState): Transition[] {
  return TRANSITIONS.filter((t) => t.from === state);
}

export function findTransition(from: FromState, event: EventType): Transition | undefined {
  return TRANSITIONS.find((t) => t.from === stateKey(from) && t.event === event);
}

/**
 * Assert that `event` moves the commitment from `from` to `to` and that the
 * actor's role may trigger it. Throws TRANSITION_INVALID or ACTOR_NOT_ALLOWED.
 */
export function assertTransition(
  from: FromState,
  event: EventType,
  to: State,
  actorRole: ActorRole,
): Transition {
  const transition = findTransition(from, event);
  if (!transition) {
    throw new ProtocolError("TRANSITION_INVALID", `No transition for event "${event}" from state "${from}"`);
  }
  if (transition.to !== to) {
    throw new ProtocolError(
      "TRANSITION_INVALID",
      `Event "${event}" from "${from}" leads to "${transition.to}", not "${to}"`,
    );
  }
  if (!transition.allowed.includes(actorRole)) {
    throw new ProtocolError(
      "ACTOR_NOT_ALLOWED",
      `Role "${actorRole}" may not trigger "${event}" from "${from}" (allowed: ${transition.allowed.join(", ")})`,
    );
  }
  return transition;
}

/** The state reached by applying `event` to `from`, or undefined if illegal. */
export function nextState(from: FromState, event: EventType): State | undefined {
  return findTransition(from, event)?.to;
}

// "None" is not a real state, but it is the `from` of the first event; keep
// the lookup key identical to the stored value.
function stateKey(state: FromState): FromState {
  return state;
}
