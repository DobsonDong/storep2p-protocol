import { ProtocolError } from "./errors.ts";
import { canonicalHash, hashEquals, type HashAlg } from "./hash.ts";
import { assertValid, type JsonSchema } from "./schema.ts";

/**
 * Commitment Object (CO) — the smallest packet of commerce.
 *
 *   CO = ( P, G, W, A, R ; E, V, S, D ) + meta
 *   co_id = H(canonical(body))
 *
 * The body is what `/schemas/commitment.schema.json` validates; `co_id` is
 * derived, never carried inside the body. Two nodes that hold the same body
 * therefore always compute the same id, with no registry in between.
 */

export type Role = "requester" | "provider" | "subcontractor" | "verifier" | "witness";

export interface Money {
  amount: number;
  currency: string;
}

export interface Party {
  did: string;
  role: Role;
  legal_entity_ref?: string;
  liability_cap?: Money;
}

export interface Deliverable {
  schema: string;
  qty: number;
  acceptance_predicate?: string;
}

export interface Window {
  geo?: string;
  start: string;
  deadline: string;
  timezone?: string;
  service_radius_m?: number;
}

export interface Certainty {
  tier: "D0" | "D1" | "D2";
  bond_ref?: string;
  utilization?: number;
}

export interface Liability {
  refund_rules?: string[];
  redo_rules?: string[];
  cap: Money;
  dispute_ref?: string;
}

export type EvidenceType = "photo" | "signature" | "sensor" | "attestation" | "zk_proof" | "document";

export interface EvidenceItem {
  type: EvidenceType;
  schema?: string;
  owner?: string;
  deadline?: string;
}

export interface EvidenceSpec {
  items: EvidenceItem[];
  privacy_level?: "public" | "counterparty" | "attester" | "private";
}

export type VerificationLevel = "L0" | "L1" | "L2" | "L3";

export interface Verification {
  level: VerificationLevel;
  verifier_set?: string[];
  quorum?: number;
  challenge_window_s: number;
  sampling_rate?: number;
  fraud_proof_rules?: string;
}

export interface Split {
  to: string;
  /** basis points; the splits of one commitment must total 10000 */
  bps: number;
}

export interface Settlement {
  psp_ref: string;
  split: Split[];
  milestones?: string[];
  escrow_ref?: string;
}

export type DisputeTier = "auto_rule" | "community_mediation" | "third_party_arbitration" | "judicial";

export interface Dispute {
  tiers: DisputeTier[];
  timeouts_s?: number[];
  default_rule?: string;
}

export interface CommitmentBody {
  protocol_version: string;
  parties: Party[];
  deliverables: Deliverable[];
  window: Window;
  certainty: Certainty;
  liability: Liability;
  evidence_spec: EvidenceSpec;
  verification: Verification;
  settlement: Settlement;
  dispute: Dispute;
  parent_ref?: string;
  supersedes?: string;
  idempotency_key: string;
  nonce: number;
  created_at?: string;
}

export interface Commitment {
  co_id: string;
  body: CommitmentBody;
}

export interface CreateOptions {
  /** `/schemas/commitment.schema.json`; when omitted only invariants are checked */
  schema?: JsonSchema;
  alg?: HashAlg;
}

/** `co_id = H(canonical(body))` */
export function commitmentId(body: CommitmentBody, alg: HashAlg = "sha256"): string {
  return canonicalHash(alg, body);
}

/**
 * Validate, check invariants the schema cannot express, and derive the id.
 *
 * Invariants enforced here (beyond JSON Schema):
 *  - at least one requester and one provider
 *  - settlement splits total exactly 10000 bps
 *  - window.deadline is after window.start
 *  - verification.quorum does not exceed the verifier set size (when both given)
 */
export function createCommitment(body: CommitmentBody, options: CreateOptions = {}): Commitment {
  const alg = options.alg ?? "sha256";
  if (options.schema) assertValid(options.schema, body, "commitment body");
  assertInvariants(body);
  return { co_id: commitmentId(body, alg), body };
}

/** Recompute the id and compare — the one check every receiver must run. */
export function verifyCommitment(commitment: Commitment, alg: HashAlg = "sha256"): boolean {
  return hashEquals(commitmentId(commitment.body, alg), commitment.co_id);
}

/** The same check, for callers that want a failure to be an exception. */
export function assertCommitment(commitment: Commitment, alg: HashAlg = "sha256"): void {
  if (!verifyCommitment(commitment, alg)) {
    throw new ProtocolError(
      "HASH_MISMATCH",
      `co_id ${commitment.co_id} does not match the body (recomputed with ${alg})`,
    );
  }
}

export function assertInvariants(body: CommitmentBody): void {
  const roles = new Set(body.parties.map((p) => p.role));
  if (!roles.has("requester") || !roles.has("provider")) {
    throw new ProtocolError("SCHEMA_INVALID", "A commitment needs at least one requester and one provider");
  }

  const totalBps = body.settlement.split.reduce((sum, s) => sum + s.bps, 0);
  if (totalBps !== 10000) {
    throw new ProtocolError("SCHEMA_INVALID", `Settlement splits total ${totalBps} bps, expected 10000`);
  }

  if (Date.parse(body.window.deadline) <= Date.parse(body.window.start)) {
    throw new ProtocolError("SCHEMA_INVALID", "window.deadline must be after window.start");
  }

  const { verifier_set: set, quorum } = body.verification;
  if (set !== undefined && quorum !== undefined && quorum > set.length) {
    throw new ProtocolError("SCHEMA_INVALID", "verification.quorum exceeds the size of verifier_set");
  }

  if (body.verification.challenge_window_s <= 0) {
    throw new ProtocolError("SCHEMA_INVALID", "verification.challenge_window_s must be positive");
  }
}

/** The role a DID plays in this commitment, if it is a party. */
export function roleOf(commitment: Commitment, did: string): Role | undefined {
  return commitment.body.parties.find((p) => p.did === did)?.role;
}

export function isParty(commitment: Commitment, did: string): boolean {
  return roleOf(commitment, did) !== undefined;
}

/**
 * Maximum exposure a party takes on under this commitment (liability cap).
 *
 * NOTE: the schema has no explicit contract price / total amount field —
 * splits are in basis points, so the total must come from elsewhere. Until an
 * RFC adds one, the kernel uses the liability cap as the value a mandate's
 * `amount_cap` is checked against. See README "Open questions".
 */
export function exposure(commitment: Commitment): Money {
  return commitment.body.liability.cap;
}
