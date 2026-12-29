# StoreP2P Protocol Specification (v0.1 draft)

> Status: **draft · open for discussion**. This document is the main place to co-create.
> Items marked `TBD` are listed in §14 *Open Questions* — propose solutions via RFC issue.

中文版：[SPEC.zh-CN.md](SPEC.zh-CN.md)

## Contents

1. Overview & Design Axioms
2. Terminology
3. L0 Identity & Trust Root
4. L1 Agent Mandate Chain (AMC)
5. L2 Commitment Object (CO)
6. L2 Commitment Graph (CG)
7. State Machine & Events
8. L3 Evidence & Optimistic Proof of Fulfillment (OPoF)
9. L4 Verifiable Commercial Log (VCL)
10. L5 Settlement & Dispute
11. Security Model
12. Privacy & Data Minimization
13. Versioning & Conformance Testing
14. Open Questions

---

## 1. Overview & Design Axioms

StoreP2P is a protocol for the **Fulfillment & Liability Layer**: it defines how a commercial commitment is expressed, signed, decomposed, verified, settled and enforced. The protocol never holds funds, issues tokens, or depends on a public chain.

### Design axioms

| ID | Axiom | Meaning |
|---|---|---|
| A1 | Commitment is the only first-class citizen | Every commercial action is a commitment creation or a state event |
| A2 | Verifiability first | Every claim entering reputation must carry verifiable evidence; unverifiable claims do not count |
| A3 | Presumed valid, challenged on exception | Verification cost is paid only on dispute (optimistic verification) |
| A4 | Liability traces back along the mandate chain | Any AI-initiated action must trace to a named principal's signed authorization |
| A5 | Data minimization | The log stores only hashes and event types; raw payloads stay encrypted at nodes — provable without leaking |
| A6 | Right to exit | A node can export all events and proofs; migrating communities never loses reputation |

### Protocol stack

```
Application   Access / intent gateway / node workbench / community console
L5            Settlement & Dispute
L4            Log & Discovery (VCL, witnesses, federation)
L3            Evidence & Verification (PoF: evidence spec, optimistic verification, challenge, bond)
L2            Commitment (CO, CG, state-machine events)
L1            Agent Mandate (attenuable capability tokens, liability chain, revocation)
L0            Identity & Trust Root (DID, VC, legal-entity binding, key recovery)
```

Cross-cutting: dual crypto stack (SM2/SM3 + Ed25519/SHA-256), privacy (selective disclosure / ZK), conformance testing & governance.

![Protocol stack](docs/images/fig1_stack.png)

---

## 2. Terminology

| Term | Definition |
|---|---|
| CO | Commitment Object: a content-addressed, signed structured commitment |
| CG | Commitment Graph: a DAG of sub-commitments |
| VCL | Verifiable Commercial Log: Merkle log + witnesses |
| OPoF | Optimistic Proof of Fulfillment |
| AMC | Agent Mandate Chain |
| Mandate | An attenuable capability token defining an AI agent's scope and liability |
| Checkpoint | A signed snapshot of the log tree head; the anchor of verification |
| Inclusion proof | Proves an event is included in the log covered by a checkpoint |
| Consistency proof | Proves a new checkpoint extends a previous one |
| Fraud proof | Counter-evidence submitted by a challenger |
| Witness | A third party that co-signs checkpoints and gossips them |
| Attenuable token | A capability token whose derivations can only narrow (macaroon / biscuit style) |
| JCS | JSON Canonicalization Scheme (RFC 8785) |

---

## 3. L0 Identity & Trust Root

- Node identity: DID (`did:opc` method or `did:web`-compatible), bound to a legal-entity / real-name credential (VC).
- Suggested credential types:
  - `OpcNodeCredential`: qualifications, skill catalog, service radius
  - `LegalEntityBinding`: DID ↔ legal entity / sole proprietorship / natural person
  - `VerifierCredential`: professional verifier qualification
- Keys: SM2 and Ed25519 dual stack; key rotation recorded as signed events.
- Key recovery: threshold recovery (community holds recovery shares) `TBD: share count & custody boundaries`.
- Revocation: revocation lists are recorded in the VCL (§9).

---

## 4. L1 Agent Mandate Chain (AMC)

Every AI commercial action carries a verifiable delegation chain: `root (person/legal entity) → agent key → action`.

### 4.1 Mandate token

An attenuable capability token (macaroon / biscuit style), signed by the principal's root key; derivations may only **narrow**:

| Field | Meaning |
|---|---|
| `issuer` | DID of the authorizing principal |
| `agent_key` | Agent public key |
| `scope` | `can_quote` / `can_offer` / `can_sign` (composable, narrowing only) |
| `amount_cap` | Per-transaction / periodic amount cap |
| `counterparty_restriction` | Counterparty restriction (reputation threshold / allowlist) |
| `time_window` | Validity window |
| `evidence_obligations` | Evidence types that must accompany actions |
| `tool_whitelist` | Tools the agent may call |
| `liable_party` | Party that bears liability (the principal) |
| `agent_operator` | Operator of the agent (if third-party operated) |
| `revocation_ref` | Reference to the revocation list |

### 4.2 Verification rules

- Anyone can verify offline that "the action is within the authorized scope": check the signature chain, attenuation monotonicity, time window, amount and counterparty constraints.
- **An out-of-scope action cannot form a valid signed event** — enforced by the protocol, not by policy documents.
- Revocation: revocation events go into the log; any action event after revocation of its mandate is invalid.

---

## 5. L2 Commitment Object (CO)

The Commitment Object is the smallest packet of the protocol. Content addressing: `co_id = H(canonical(body))`.

### 5.1 Structure

```
CO = ( P, G, W, A, R ; E, V, S, D ) + meta
```

| Field | Meaning | Structured essentials |
|---|---|---|
| **P** Parties | Who commits | `parties[]`: DID + role + legal-entity binding ref + liability cap |
| **G** Deliverables & acceptance | What, and what counts as done | `deliverables[]`: content schema (JSON Schema), quantity, `acceptance_predicate` (machine-checkable expression or reference to a human acceptance policy) |
| **W** Window | Where and when | Geofence (H3 cell / fence hash), start/deadline, timezone, service radius |
| **A** Certainty | How certain the commitment is | D0 firm / D1 risk-limited / D2 guaranteed; bond ref, guarantee utilization |
| **R** Breach & remedy | What happens on breach | Refund rules, redo rules, compensation cap, dispute path ref |
| **E** Evidence spec | What proves it | Required evidence list (photo/signature/sensor/attestation/ZK), owner, deadline, privacy level |
| **V** Verification policy | Who verifies, how | Level L0/L1/L2, verifier set & quorum, challenge window, sampling rate, fraud-proof rules |
| **S** Settlement rule | How money moves | Licensed PSP ref, split ratios, milestones, escrow ref (reference only, never custody) |
| **D** Dispute path | What happens on dispute | Tiers (auto rule → community mediation → third-party arbitration → judicial), timeouts, default-judgment rule |
| **meta** | Version & refs | Protocol version, `parent_ref`, `supersedes`, idempotency key, `nonce`, created_at |

JSON Schema: [`schemas/commitment.schema.json`](schemas/commitment.schema.json) · Example: [`examples/commitment-coffee-shop.json`](examples/commitment-coffee-shop.json)

### 5.2 Canonicalization & hashing

- Canonicalization: RFC 8785 (JCS) or deterministic CBOR.
- Hash: SM3 (Chinese national standard) and SHA-256 dual stack.
- Signature: SM2 and Ed25519 dual stack.

---

## 6. L2 Commitment Graph (CG)

Complex demands are decomposed by the primary provider into sub-commitments. A sub-commitment is a child node with a hash pointer:

```
parent_ref = H(CO_parent) ‖ index
```

![Commitment graph](docs/images/fig2_graph.png)

### Four invariants

| ID | Invariant | Meaning |
|---|---|---|
| I1 | Primary liability never transfers | Obligations to the customer stay on the parent commitment; sub-commitments only divide internal work |
| I2 | Evidence is recursively referenceable | Parent evidence may reference accepted child-evidence hashes; verifying up the hash chain to the log checkpoint suffices |
| I3 | Conditional settlement | A child milestone can be bound to "parent milestone paid", executed by the licensed split channel |
| I4 | Graph-level privacy | The graph may expose only a hash skeleton (collaboration-topology proof); details disclosed on demand |

### A2A mapping (transport-agnostic)

| A2A concept | StoreP2P semantics |
|---|---|
| Agent Card | Node capability description |
| Task | Sub-commitment |
| Message | Offer / counter-offer event |

---

## 7. State Machine & Events

State can only advance via signed events. Events are chained by hash; idempotency keys and sequence numbers reject replays and reordering.

### 7.1 Event structure

```json
{
  "event_id": "evt_01HZX...",
  "co_id": "sha256:...",
  "type": "quote",
  "from_state": "Draft",
  "to_state": "Quoted",
  "actor_did": "did:opc:...",
  "timestamp": "2026-12-29T08:00:00Z",
  "payload_hash": "sha256:...",
  "prev_event_hash": "sha256:...",
  "seq": 2,
  "signature": { "alg": "Ed25519", "value": "base64..." }
}
```

JSON Schema: [`schemas/event.schema.json`](schemas/event.schema.json)

### 7.2 State transition table

| State | Trigger event | Allowed actor | Precondition | Timeout / exception |
|---|---|---|---|---|
| Draft | `create` | Requester / gateway | Fields complete | No quote in 7 days → Expired |
| Quoted | `quote` | Node | Within G/W | Not confirmed in 24h → invalid |
| Confirmed | `confirm` | Requester | Quote valid | — |
| Locked | `lock` | System (quota freeze / escrow) | Confirmed + funds or quota available | Failure → Cancelled |
| InProgress | `start` | Node | Locked | Past deadline → breach branch |
| EvidenceSubmitted | `submit_evidence` | Node | Evidence matches E | Window closes without challenge → auto Fulfilled |
| Fulfilled | `accept` / `auto` | Requester / auto rule | No challenge or challenge lost | — |
| Settled | `settle_receipt` | Licensed PSP receipt | Fulfilled | Failure → retry → manual |
| Disputed | `challenge` | Any entitled party (posts bond) | Within challenge window | Timeout → default judgment |
| Compensated | `adjudicate` | Arbitrator | Ruling effective | — |
| Cancelled | `cancel` | Mutual / timeout | Not yet in execution | — |
| Closed | `close` | System | Terminal state | — |

---

## 8. L3 Evidence & Optimistic Proof of Fulfillment (OPoF)

PoF is a **falsifiable claim**: posting evidence asserts fulfillment; if no fraud proof is submitted within the challenge window, the claim stands; if challenged, it goes to adjudication.

![Optimistic PoF](docs/images/fig3_pof.png)

### 8.1 Flow

1. The provider submits an evidence bundle conforming to E within the window; its hash enters the log;
2. Challenge window T opens (tiered by amount, see 8.3);
3. A challenger posts a bond and submits a fraud proof (e.g. trajectory conflicts with attendance, metadata contradiction, counterparty denies signature);
4. Adjudication: auto rule → community arbitration → third-party arbitration; the loser's bond is slashed, part of it rewards the challenger (bounty);
5. On passing, a settlement instruction is issued and executed by the licensed channel.

### 8.2 Verification levels

| Level | Method |
|---|---|
| L0 | Both parties sign off (self-service) |
| L1 | Light verification: consumer confirmation + spatio-temporal signature / sensor attestation |
| L2 | Heavy verification: a professional verifier visits on site — **verification is itself a sub-commitment with a liability cap** |
| L3 | Sampling review: audit nodes re-inspect randomly |

### 8.3 Challenge windows & bonds `TBD: parameter tiers`

| Amount tier | Challenge window T |
|---|---|
| ≤ ¥200 | 24 hours |
| ¥200–2000 | 72 hours |
| > ¥2000 | 7 days + sampling review |

Economic constraint: `expected fraud gain ≤ bond × probability of being challenged + reputation loss`; `verification cost < expected dispute loss`.

### 8.4 Incentives

- A verification budget (suggested 1%–3%) is carved out of the transaction service fee.
- Reward evidence quality, timeliness and "catching fraud" — never reward "positive reviews" themselves.

---

## 9. L4 Verifiable Commercial Log (VCL)

![Verifiable Commercial Log](docs/images/fig4_log.png)

### 9.1 Records & structure

- An append-only Merkle log, shardable by community.
- Each record holds only: commitment hash, event type, time, minimal metadata. Raw payloads stay encrypted at nodes.
- Signed checkpoints: tree heads published every N minutes.

### 9.2 Proofs

- **Inclusion proof**: an event is in the log covered by a checkpoint.
- **Consistency proof**: a new checkpoint extends a previous one.

### 9.3 Witnesses

- Community operators, verifier nodes, auditors — even competing platforms — may act as witnesses.
- They co-sign checkpoints and gossip them; a fork triggers an equivocation proof broadcast.
- Conclusion: the base cannot forge, tamper with, or selectively delete history; it can only withhold — and withholding is detected by response-time SLAs and witness timeout alerts.

### 9.4 Verifiable reputation

- The scoring function `f` (e.g. `rep_v1`) is open-source and versioned.
- Anyone can recompute a DID's reputation from its event set + Merkle proofs.
- Cross-community reputation = weighted `f` outputs, with published weights.
- `TBD`: anti-collusion design of `f` (common-neighbor penalty, collusion-ring detection).

### 9.5 Difference from a public chain

No tokens, no mining, no fund flows; just verifiable data structures + signatures; deployable privately or as a consortium.

---

## 10. L5 Settlement & Dispute

### 10.1 Settlement

- The protocol only emits a **settlement instruction event** (referencing `co_id`, the S rule, and the acceptance event hash).
- A licensed PSP executes it and writes back a **settlement receipt event**.
- No fund custody, no "second clearing"; split ratios are pre-frozen at the PSP; milestone splits, parent-child conditional splits and dispute freezes are supported.

### 10.2 Dispute

| Tier | Method | Timeout |
|---|---|---|
| 1 | Auto-rule adjudication | TBD |
| 2 | Community mediation | TBD |
| 3 | Third-party arbitration | TBD |
| 4 | Judicial process | per law |

The default-judgment rule is declared in the CO's D field.

---

## 11. Security Model

| Threat | Manifestation | Countermeasure |
|---|---|---|
| Sybil & fake orders | Multi-account self-dealing to farm reputation | Real-name/legal binding · bonds · sampling review · collusion-ring graph analysis · anti-collusion reputation |
| Verifier collusion/bribery | Fake verification | Random draw · verifier bonds · fraud bounty · rotation |
| Log operator misbehavior | Forks, hiding, split views | Witness co-signing · gossip · consistency proofs · SLA timeout alerts |
| Key loss/theft | Most common for micro-businesses | Threshold recovery · device binding · rotation events · emergency freeze |
| Replay & reordering | Double settlement, corrupted state | nonce · idempotency key · monotonic sequence · event hash chain |
| Prompt-injection escalation | External content steering the AI | Mandate hard boundary: out-of-scope actions cannot form valid signed events |
| Privacy leakage | Location, contact, evidence leaks | Hashes on log · encrypted payloads · selective disclosure · retention limits |
| Platform shutdown | No access to listings or history | Node-side export · witness-held replicas · open export |
| Listing poisoning | Fake capabilities or locations | Signed events · challenge period · community takedown |

---

## 12. Privacy & Data Minimization

- **Evidence commitments**: the log stores hashes only; raw data stays encrypted at nodes.
- **Selective disclosure**: SD-JWT VC-style credentials disclose fields on demand.
- **Zero-knowledge spatio-temporal proofs**: prove "inside the fence, within the window" without exposing exact location.
- **Zero-knowledge reputation proofs**: e.g. "≥5 completions in 90 days, 0 disputes" without exposing counterparties.
- **Data classification & retention**: location, contact info and raw evidence are managed by tier.

---

## 13. Versioning & Conformance Testing

- Semantic versioning; extension fields use namespaces; backward-compatibility rules `TBD`.
- Conformance: reference implementation + test vectors + interoperability suite.
- A third-party implementation may claim "StoreP2P compatible" only after passing the suite.
- Governance: protocol changes follow the RFC process (see [GOVERNANCE.md](GOVERNANCE.md)).

---

## 14. Open Questions

These are **intentionally left open** — RFCs welcome:

| # | Question | Status |
|---|---|---|
| Q1 | Log sharding & cross-shard consistency: how do shard checkpoints recognize each other? | Open |
| Q2 | Witness incentives: how do witnesses share revenue? What is the minimum configuration? | Open |
| Q3 | Reputation function `rep_v1`: formula, decay, anti-collusion (common-neighbor penalty) | Open |
| Q4 | Challenge-window and bond tiers (by amount / category / level) | Open |
| Q5 | Dual crypto stack: encoding and algorithm negotiation for SM2/SM3 + international algorithms | Open |
| Q6 | Field mapping with A2A / Alipay ACT / UnionPay framework / AP2 | Open |
| Q7 | Linking dispute tiers to judicial process; default-judgment rules | Open |
| Q8 | ZK spatio-temporal / reputation proofs: circuits and performance budget | Open |
| Q9 | The machine-checkable expression language for `acceptance_predicate` (DSL) | Open |
| Q10 | Off-log evidence storage, availability and withdrawal (right to erasure) | Open |
