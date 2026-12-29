# @storep2p/core

The StoreP2P protocol kernel: **zero runtime dependencies**, TypeScript, Node ≥ 20.

It implements the parts of [SPEC §5–§7, §4](../../SPEC.md) that every participant must agree on — how a commitment is addressed, how events are signed and chained, who may advance a state, and what an AI agent may do. It does **not** implement storage, HTTP, the Merkle log or payment adapters; those live in `apps/` and `packages/log`.

```bash
npm install      # dev dependencies only (tsx, typescript, @types/node)
npm test         # 71 tests
npm run typecheck
npm run vectors  # regenerate test/vectors/vectors.v0.json
npm run demo     # end-to-end walk-through with fresh keys
```

---

## What is in the box

| Module | Responsibility |
|---|---|
| `jcs` | Canonical JSON (RFC 8785) — the byte-for-byte agreement everything else rests on |
| `hash` | `sha256:<hex>` content addressing; SM3 plugs in via `setHashProvider` |
| `schema` | A strict JSON Schema (draft 2020-12) subset validator for `/schemas`; unknown keywords throw rather than pass |
| `keys` | Ed25519 keypairs, signatures, `did:opc:z…` key DIDs; SM2 plugs in via `registerSigner` |
| `commitment` | `CO`: validate → check invariants → derive `co_id = H(canonical(body))` → verify |
| `events` | Signed, hash-chained state events with domain separation |
| `stateMachine` | The transitions of SPEC §7.2 and who may trigger each |
| `chain` | `EventChain`: append-only history that is also the state; replay and reordering protection |
| `mandate` | Agent Mandate Chain: attenuable capability tokens, offline scope checks |

---

## Three rules that hold everywhere

1. **Derived fields are never carried in the signed body.** `co_id` is derived from the body; `event_hash` is derived from the unsigned event. They are computed, compared, and never signed — so a verifier cannot be told a different value.
2. **State is a function of the event log.** `chain.state` is the last event's `to_state`. There is no separate mutable status to drift out of sync.
3. **An agent acts as its principal, or not at all.** An event carrying `mandate_ref` is checked against the mandate offline; the agent inherits the liable party's role for that event, and anything outside the mandate is refused before it can enter the chain.

---

## Quick start

```ts
import {
  EventChain, createCommitment, didFromPublicKey, generateKeyPair,
  issueMandate, mandateRef, mandateRoleResolver, signEvent, unsigned, eventHash,
} from "@storep2p/core";

const requester = generateKeyPair();
const provider = generateKeyPair();
const requesterDid = didFromPublicKey(requester.publicKey);
const providerDid = didFromPublicKey(provider.publicKey);

const commitment = createCommitment({
  protocol_version: "0.1",
  parties: [
    { did: requesterDid, role: "requester" },
    { did: providerDid, role: "provider" },
  ],
  deliverables: [{ schema: "image/jpeg", qty: 12, acceptance_predicate: "pred:count(photo)>=12" }],
  window: { start: "2026-12-30T09:00:00Z", deadline: "2026-12-31T18:00:00Z" },
  certainty: { tier: "D0" },
  liability: { cap: { amount: 2000, currency: "CNY" } },
  evidence_spec: { items: [{ type: "photo" }] },
  verification: { level: "L0", challenge_window_s: 86400 },
  settlement: { psp_ref: "psp:channel-a", split: [{ to: providerDid, bps: 10000 }] },
  dispute: { tiers: ["auto_rule", "community_mediation"] },
  idempotency_key: "demo-001",
  nonce: 1,
});

const chain = new EventChain(commitment);

const create = signEvent({
  event_id: "evt_1", co_id: commitment.co_id, type: "create",
  from_state: "None", to_state: "Draft", actor_did: requesterDid,
  timestamp: new Date().toISOString(), payload_hash: "sha256:…",
  prev_event_hash: commitment.co_id, seq: 1,
}, requester.privateKey);

chain.append(create);
console.log(chain.state); // "Draft"
```

For an agent to act, issue a mandate and hand the chain a role resolver:

```ts
const mandate = issueMandate({
  issuer: providerDid,
  agent_key: agentKeypair.publicKey,
  scope: ["can_quote"],
  time_window: { not_before: "2026-12-01T00:00:00Z", not_after: "2027-01-31T00:00:00Z" },
  liable_party: providerDid,
}, provider.privateKey);

const chain = new EventChain(commitment, {
  roleResolver: mandateRoleResolver(commitment, (ref) =>
    ref === mandateRef(mandate) ? mandate : undefined),
});
```

`npm run demo` prints this whole flow, including an over-reaching agent being refused.

---

## Error codes

Every failure is a `ProtocolError` with a stable `code`:

| Code | Meaning |
|---|---|
| `SCHEMA_INVALID` | Object does not match the schema, or violates an invariant |
| `HASH_MISMATCH` | A derived id does not match its body |
| `SIGNATURE_INVALID` | Signature or key does not verify |
| `TRANSITION_INVALID` | The event is not legal from the current state |
| `ACTOR_NOT_ALLOWED` | The actor's role may not trigger this event |
| `CHAIN_BROKEN` | Wrong commitment, sequence gap, or hash link mismatch |
| `REPLAY` | `event_id` or idempotency key already used |
| `MANDATE_INVALID` | Mandate does not verify, is missing, or is malformed |
| `MANDATE_OUT_OF_SCOPE` | The agent's action is outside its mandate |

---

## Conformance test vectors

`test/vectors/vectors.v0.json` is built from fixed seeds, so any implementation that follows the spec must produce the same keys, DIDs, commitment id, event hashes and signatures. `test/vectors.test.ts` rebuilds the vectors in memory and fails if the committed file differs — a canonicalization, hashing or signing change is caught here first.

---

## Open questions (RFC candidates found while building this)

These are places where the spec is silent or the wire format needs one more field. Each is a good first RFC:

1. **No explicit contract amount.** The schema has liability caps and split ratios but no total price. The kernel checks a mandate's `amount_cap` against `liability.cap` as a proxy; a `total_amount` field on the CO would be more honest.
2. **No principal on the event.** An agent's event names only the agent (`actor_did`) and cites `mandate_ref`; the principal is recoverable only by resolving the mandate. An `on_behalf_of` field would make the record self-contained.
3. **Event `idempotency_key` is not in `event.schema.json`.** The kernel supports it as an optional field (and the hash chain commits to it), but the schema — which forbids additional properties — would reject it. Needs a schema change.
4. **`evidence_spec.owner` is typed as a string** with a "DID or role" description; role values are not enumerated anywhere.
5. **Hash domain separation.** `co_id = H(canonical(body))` has no domain prefix (as specified), while events do. If a commitment body could ever equal an unsigned event, the ids would collide. Low probability, but a `storep2p/co/v1` prefix would close it.
6. **System actors.** PSP callbacks and timed jobs are not parties to the commitment, so the chain treats them as "system" — a role any non-party DID can occupy. Production needs a registry of authorised system actors.
