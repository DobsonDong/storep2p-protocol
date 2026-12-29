/**
 * @storep2p/core — the StoreP2P protocol kernel.
 *
 * Zero runtime dependencies. Runs on Node >= 20 (Ed25519 and SHA-256 come
 * from `node:crypto`). SM2 / SM3 plug in behind the same interfaces.
 *
 * Layers, bottom up:
 *   jcs        canonical JSON (RFC 8785)
 *   hash       content addressing (sha256 now, sm3 pluggable)
 *   schema     small JSON Schema validator for /schemas
 *   keys       Ed25519 keypairs, signatures, did:opc key DIDs
 *   commitment Commitment Object: validate, derive co_id, verify
 *   events     signed, hash-chained state events
 *   stateMachine  the transitions of SPEC §7.2
 *   chain      EventChain: append-only history + state, replay-protected
 *   mandate    Agent Mandate Chain: attenuable capability tokens
 */

export { ProtocolError, type ProtocolErrorCode } from "./errors.ts";
export { canonicalize } from "./jcs.ts";
export {
  canonicalHash,
  hashEquals,
  hashHex,
  prefixedHash,
  setHashProvider,
  type HashAlg,
  type HashProvider,
} from "./hash.ts";
export {
  assertValid,
  validate,
  type JsonSchema,
  type ValidationIssue,
  type ValidationResult,
} from "./schema.ts";
export {
  didFromPublicKey,
  generateKeyPair,
  getSigner,
  publicKeyFromDid,
  rawPublicKey,
  registerSigner,
  signString,
  verifyString,
  type KeyPair,
  type SignatureAlg,
  type Signer,
} from "./keys.ts";
export {
  assertCommitment,
  assertInvariants,
  commitmentId,
  createCommitment,
  exposure,
  isParty,
  roleOf,
  verifyCommitment,
  type Certainty,
  type Commitment,
  type CommitmentBody,
  type CreateOptions,
  type Deliverable,
  type Dispute,
  type DisputeTier,
  type EvidenceItem,
  type EvidenceSpec,
  type EvidenceType,
  type Liability,
  type Money,
  type Party,
  type Role,
  type Settlement,
  type Split,
  type Verification,
  type VerificationLevel,
  type Window,
} from "./commitment.ts";
export {
  EVENT_HASH_DOMAIN,
  EVENT_SIGN_DOMAIN,
  eventHash,
  eventHashes,
  signingInput,
  signEvent,
  unsigned,
  unsignedCanonical,
  verifyEventHash,
  verifyEventSignature,
  type EventHashes,
  type EventSignature,
  type EventType,
  type FromState,
  type SignedEvent,
  type State,
  type UnsignedEvent,
} from "./events.ts";
export {
  assertTransition,
  findTransition,
  isTerminal,
  nextState,
  transitionsFrom,
  TRANSITIONS,
  type ActorRole,
  type Transition,
} from "./stateMachine.ts";
export {
  EventChain,
  mandateRoleResolver,
  replayChain,
  stateOf,
  verifyChain,
  type ChainIssue,
  type EventChainOptions,
  type RoleResolver,
} from "./chain.ts";
export {
  assertMandateAuthorises,
  attenuate,
  checkEventAgainstMandate,
  effectiveMandate,
  isRevoked,
  issueMandate,
  mandateRef,
  requiredScope,
  scopeGranted,
  verifyMandate,
  type Caveat,
  type Mandate,
  type MandateCheck,
  type MandateScope,
  type SignedMandate,
} from "./mandate.ts";
