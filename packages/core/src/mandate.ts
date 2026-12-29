import { createHmac, timingSafeEqual } from "node:crypto";
import { ProtocolError } from "./errors.ts";
import { canonicalize } from "./jcs.ts";
import { prefixedHash, hashEquals } from "./hash.ts";
import { getSigner, publicKeyFromDid, type SignatureAlg } from "./keys.ts";
import type { Commitment } from "./commitment.ts";
import type { EventType, UnsignedEvent } from "./events.ts";

/**
 * Agent Mandate Chain (AMC) — SPEC §4.
 *
 * Every AI-initiated commercial action carries a verifiable delegation chain:
 *
 *   root (person / legal entity) → agent key → action
 *
 * A mandate is an *attenuable* capability token. The issuer signs the root
 * mandate; each delegation adds a caveat and chains it with an HMAC over the
 * previous tag, so a holder can only ever **narrow** the token — never widen
 * it. Verification is offline: no registry, no callback to the issuer.
 *
 *   tag_0 = HMAC(root_key, "storep2p/mandate/v1\0" + JCS(mandate))
 *   tag_n = HMAC(tag_{n-1}, JCS(caveat_n))
 *   signature = Sign(issuer, tag_0)
 *
 * Zero-dependency caveat: HMAC chaining is the macaroon construction with a
 * root key derived from the mandate itself; the issuer's Ed25519 signature
 * over `tag_0` is what makes the root unforgeable.
 */

export type MandateScope = "can_quote" | "can_offer" | "can_sign";

export interface Money {
  amount: number;
  currency: string;
}

export interface Mandate {
  /** DID of the authorizing principal */
  issuer: string;
  /** multibase public key of the agent */
  agent_key: string;
  scope: MandateScope[];
  amount_cap?: Money;
  /** reputation threshold or allowlist; interpreted by the verifier */
  counterparty_restriction?: { min_reputation?: number; allowlist?: string[] };
  time_window: { not_before: string; not_after: string };
  evidence_obligations?: string[];
  tool_whitelist?: string[];
  /** party that bears liability — always a legal subject, never the agent */
  liable_party: string;
  /** operator of the agent, if third-party operated */
  agent_operator?: string;
  revocation_ref?: string;
}

export interface Caveat {
  kind: "scope" | "amount_cap" | "counterparty" | "time_window" | "tool" | "evidence" | "note";
  value: unknown;
}

export interface SignedMandate {
  mandate: Mandate;
  caveats: Caveat[];
  /** hex HMAC tags, one per caveat plus the root */
  chain: string[];
  signature: { alg: SignatureAlg; value: string };
}

const MANDATE_DOMAIN = "storep2p/mandate/v1\u0000";

function rootTag(mandate: Mandate): string {
  return createHmac("sha256", Buffer.from(MANDATE_DOMAIN, "utf8"))
    .update(canonicalize(mandate), "utf8")
    .digest("hex");
}

function nextTag(previous: string, caveat: Caveat): string {
  return createHmac("sha256", Buffer.from(previous, "hex"))
    .update(canonicalize(caveat), "utf8")
    .digest("hex");
}

function hmacEquals(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Issue a root mandate, signed by the principal's key. */
export function issueMandate(mandate: Mandate, issuerPrivateKey: string, alg: SignatureAlg = "Ed25519"): SignedMandate {
  assertMandateInvariants(mandate);
  const tag = rootTag(mandate);
  const value = getSigner(alg).sign(issuerPrivateKey, new TextEncoder().encode(tag));
  return { mandate, caveats: [], chain: [tag], signature: { alg, value } };
}

/**
 * Derive a narrower mandate. The result keeps the issuer's original signature
 * (the root tag is unchanged) and appends one HMAC-linked caveat.
 */
export function attenuate(signed: SignedMandate, caveat: Caveat): SignedMandate {
  const previous = signed.chain.at(-1);
  if (previous === undefined) throw new ProtocolError("MANDATE_INVALID", "Mandate chain is empty");
  return {
    mandate: signed.mandate,
    caveats: [...signed.caveats, caveat],
    chain: [...signed.chain, nextTag(previous, caveat)],
    signature: signed.signature,
  };
}

/** Recompute the whole tag chain and check the issuer's signature over its root. */
export function verifyMandate(signed: SignedMandate): boolean {
  const { mandate, caveats, chain } = signed;
  if (chain.length !== caveats.length + 1) return false;

  let tag = rootTag(mandate);
  if (!hmacEquals(tag, chain[0] as string)) return false;
  for (let i = 0; i < caveats.length; i++) {
    tag = nextTag(tag, caveats[i] as Caveat);
    if (!hmacEquals(tag, chain[i + 1] as string)) return false;
  }

  try {
    const publicKey = publicKeyFromDid(mandate.issuer);
    return getSigner(signed.signature.alg).verify(
      publicKey,
      new TextEncoder().encode(chain[0] as string),
      signed.signature.value,
    );
  } catch {
    return false;
  }
}

/** The effective mandate after applying every caveat (caveats may only narrow). */
export function effectiveMandate(signed: SignedMandate): Mandate {
  const effective: Mandate = structuredClone(signed.mandate);
  for (const caveat of signed.caveats) applyCaveat(effective, caveat);
  return effective;
}

function applyCaveat(mandate: Mandate, caveat: Caveat): void {
  switch (caveat.kind) {
    case "scope": {
      const allowed = caveat.value as MandateScope[];
      mandate.scope = mandate.scope.filter((s) => allowed.includes(s));
      break;
    }
    case "amount_cap": {
      const cap = caveat.value as Money;
      if (!mandate.amount_cap || cap.amount < mandate.amount_cap.amount) mandate.amount_cap = cap;
      break;
    }
    case "counterparty":
      mandate.counterparty_restriction = caveat.value as Mandate["counterparty_restriction"];
      break;
    case "time_window": {
      const window = caveat.value as Mandate["time_window"];
      if (Date.parse(window.not_before) > Date.parse(mandate.time_window.not_before)) {
        mandate.time_window.not_before = window.not_before;
      }
      if (Date.parse(window.not_after) < Date.parse(mandate.time_window.not_after)) {
        mandate.time_window.not_after = window.not_after;
      }
      break;
    }
    case "tool":
      mandate.tool_whitelist = caveat.value as string[];
      break;
    case "evidence":
      mandate.evidence_obligations = caveat.value as string[];
      break;
    case "note":
      break; // free text; carries no authority
    default:
      throw new ProtocolError("MANDATE_INVALID", `Unknown caveat kind "${String(caveat.kind)}"`);
  }
}

/** Events an agent may produce, and the scope each one needs. */
const EVENT_SCOPE: Partial<Record<EventType, MandateScope>> = {
  quote: "can_quote",
  create: "can_sign",
  confirm: "can_sign",
  accept: "can_sign",
  cancel: "can_sign",
};

export function requiredScope(eventType: EventType): MandateScope | undefined {
  return EVENT_SCOPE[eventType];
}

/**
 * Scope implication: can_offer implies can_quote; can_sign implies both.
 * Scopes are ordered, so "a wider scope grants the narrower ones" is a
 * single comparison rather than a table.
 */
const SCOPE_RANK: Record<MandateScope, number> = { can_quote: 0, can_offer: 1, can_sign: 2 };

export function scopeGranted(granted: readonly MandateScope[], needed: MandateScope): boolean {
  return granted.some((scope) => SCOPE_RANK[scope] >= SCOPE_RANK[needed]);
}

export interface MandateCheck {
  ok: boolean;
  reason?: string;
  liable_party: string;
  /** hex tag that authorises this action — record it with the event */
  authorization_tag: string;
}

/**
 * Offline check: is this event within the mandate's scope?
 *
 * Checks the tag chain, issuer signature, agent key, event type → scope,
 * time window, amount cap (against the commitment's liability cap) and
 * counterparty allowlist. `at` is the evaluation time (defaults to now).
 */
export function checkEventAgainstMandate(
  signed: SignedMandate,
  event: UnsignedEvent,
  commitment: Commitment | undefined,
  at: Date = new Date(),
): MandateCheck {
  const fail = (reason: string): MandateCheck => ({
    ok: false,
    reason,
    liable_party: signed.mandate.liable_party,
    authorization_tag: signed.chain.at(-1) ?? "",
  });

  if (!verifyMandate(signed)) return fail("mandate signature or caveat chain does not verify");

  const mandate = effectiveMandate(signed);
  const agentDid = `did:opc:${mandate.agent_key}`;
  if (event.actor_did !== agentDid) return fail("event actor is not the agent named in the mandate");

  // Liability may sit with another legal subject, never with the agent itself.
  if (mandate.liable_party === agentDid) return fail("liable_party may not be the agent itself");

  const scope = requiredScope(event.type);
  if (scope === undefined) return fail(`event type "${event.type}" may not be produced by an agent`);
  if (!scopeGranted(mandate.scope, scope)) return fail(`mandate does not grant "${scope}"`);

  const time = at.getTime();
  if (time < Date.parse(mandate.time_window.not_before)) return fail("mandate is not yet valid");
  if (time > Date.parse(mandate.time_window.not_after)) return fail("mandate has expired");

  if (commitment && mandate.amount_cap) {
    const cap = commitment.body.liability.cap;
    if (cap.currency === mandate.amount_cap.currency && cap.amount > mandate.amount_cap.amount) {
      return fail(`commitment liability cap ${cap.amount} exceeds mandate amount_cap ${mandate.amount_cap.amount}`);
    }
  }

  if (commitment && mandate.counterparty_restriction?.allowlist) {
    const allowlist = mandate.counterparty_restriction.allowlist;
    // The agent's own principal is not a counterparty of its agent.
    const counterparties = commitment.body.parties
      .map((p) => p.did)
      .filter((did) => did !== agentDid && did !== mandate.liable_party);
    if (counterparties.some((did) => !allowlist.includes(did))) {
      return fail("counterparty is not on the mandate allowlist");
    }
  }

  return { ok: true, liable_party: mandate.liable_party, authorization_tag: signed.chain.at(-1) ?? "" };
}

/** Throw if the event is outside the mandate. */
export function assertMandateAuthorises(
  signed: SignedMandate,
  event: UnsignedEvent,
  commitment: Commitment | undefined,
  at: Date = new Date(),
): MandateCheck {
  const check = checkEventAgainstMandate(signed, event, commitment, at);
  if (!check.ok) {
    throw new ProtocolError("MANDATE_OUT_OF_SCOPE", `Mandate does not authorise this event: ${check.reason}`, check);
  }
  return check;
}

/** Stable identifier of a mandate (hash of root tag + signature). */
export function mandateRef(signed: SignedMandate): string {
  return prefixedHash("sha256", `${signed.chain[0] ?? ""}.${signed.signature.value}`);
}

/** Is a mandate still unrevoked according to a revocation list of refs? */
export function isRevoked(signed: SignedMandate, revokedRefs: Iterable<string>): boolean {
  const ref = mandateRef(signed);
  for (const item of revokedRefs) if (hashEquals(item, ref)) return true;
  return false;
}

function assertMandateInvariants(mandate: Mandate): void {
  if (mandate.scope.length === 0) {
    throw new ProtocolError("MANDATE_INVALID", "A mandate must grant at least one scope");
  }
  if (mandate.liable_party === `did:opc:${mandate.agent_key}`) {
    throw new ProtocolError("MANDATE_INVALID", "liable_party may not be the agent itself");
  }
  if (Date.parse(mandate.time_window.not_after) <= Date.parse(mandate.time_window.not_before)) {
    throw new ProtocolError("MANDATE_INVALID", "time_window.not_after must be after not_before");
  }
}
