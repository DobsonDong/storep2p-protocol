# MVP — Minimum Viable Protocol

> **One community, one commitment, one log, one verification.**
> Scope is deliberately narrow: 6 weeks to run 100 real fulfilled orders on a single community — with the protocol fields already shaped for v0.2+.

中文版：[MVP.zh-CN.md](MVP.zh-CN.md)

---

## 1. Scope

### In scope (must)

| Area | MVP delivers |
|---|---|
| Identity | Node DID + Ed25519 keypair; every action signed |
| Commitment | CO creation / quote / confirm / lock |
| State machine | Signed events, hash-chained; idempotency key + sequence reject replays |
| Evidence | Evidence bundle upload → file hashed → hash into the log (raw payload never leaves the node's storage) |
| Log (VCL) | Single-node append-only Merkle log + signed checkpoints + inclusion proofs + **1 witness** |
| Verification | Optimistic PoF, L0 / L1 only; challenge window (24h) |
| Settlement | Settlement instruction event → licensed PSP → receipt event (no custody) |
| UI | Node workbench (web) + consumer H5 |

### Out of scope (v0.3+)

- Commitment Graph (sub-commitments) — MVP is single-layer
- L2 professional verifiers, L3 sampling review
- Zero-knowledge proofs (spatio-temporal, reputation)
- Cross-community federation, multi-witness networks, log sharding, SLA alerts
- Reputation scoring function `rep_v1`
- AI gateway / intent gateway, merchant SaaS

### Principle

> **Store every field the spec defines, even when the feature is not implemented yet.** An unimplemented feature is a null column, not a missing column — so v0.2 never needs a data migration.

---

## 2. Architecture

```
              ┌─────────────────────────────────────────────┐
  Consumer H5 ─┤  Access layer: REST/JSON (MCP later)        │
  OPC workbench┤  identity      DID + keys (local / hosted) │
  Community UI ─┤  commitment    CO validation + state machine│
              │  evidence      hash → object store; hash → log│
              │  log           Merkle tree + checkpoint + witness│
              │  payment       licensed PSP (instruction/receipt)│
              └──────────────────┬──────────────────────────┘
                     Postgres (CO, events, evidence hashes)
                   + object storage (encrypted raw evidence)
                   + witness (separate machine / separate account,
                     co-signing checkpoints)
```

### Key technical decisions

| Decision | MVP choice | Why |
|---|---|---|
| Event chain | `event_hash = H(canonical(event))`, `prev_event_hash` links; every transition validates `from_state`; idempotency key + `seq` reject replay | Detects tampering and reordering without a chain of blocks |
| Log | Append-only Merkle tree; signed checkpoint every N minutes; inclusion + consistency proofs (~50 lines each) | The base cannot forge; it can only be caught |
| Witness | A second instance run by the community operator pulls checkpoints and co-signs; a fork triggers an equivocation proof broadcast | No consensus needed — only two signatures |
| Signature | Ed25519 first (Node `crypto` / libsodium); SM2 optional second stack | Zero dependencies for the MVP |
| Payment | Licensed PSP's delayed-settlement / split capability; the protocol emits **instruction** and **receipt** events only | Compliance red line: never touch funds |
| Storage | SQLite for dev, Postgres for production; raw evidence encrypted at rest | Evidence is off-log by design |

---

## 3. Six-week plan

| Week | Deliverable | Acceptance |
|---|---|---|
| W1–2 | Schema validation + commitment CRUD + state machine + event signing + hash chain | A full commitment lifecycle runs against `examples/` |
| W3 | VCL: Merkle log + checkpoint + inclusion-proof API + witness co-signing | A third party verifies "this event is in the log" via API |
| W4 | Evidence submission + challenge window (scheduled job) + L0/L1 verification | Both paths work: auto-fulfil after 24h, and a manual challenge |
| W5 | Settlement instruction + PSP receipt + minimal workbench / H5 | One real ¥ split receipt lands |
| W6 | 100 real fulfilled orders drill + protocol metrics dashboard (interoperability, consistency-proof success, challenge response time, recompute consistency) | Pilot acceptance |

### Protocol-layer metrics (from day one)

- Conformance / interop pass rate
- Log consistency-proof success rate (target 100%)
- Challenge response time (median < 24h)
- Reputation recompute consistency (target 100%)
- Valid events produced outside a mandate (target 0)

---

## 4. Repository layout

```
.
├── SPEC.md / schemas/ / examples/     # protocol (exists)
├── packages/
│   ├── core/          # protocol kernel: JCS, hash, schema validation, CO, events, state machine, chain, keys
│   └── log/           # Merkle tree, checkpoints, proofs (W3)
├── apps/
│   ├── api/           # commitment / event / log API
│   ├── witness/       # witness instance
│   ├── workbench/     # OPC workbench
│   └── h5/            # consumer H5
└── docs/MVP.md        # this document
```

`packages/core` is **zero-dependency TypeScript** and runs on Node ≥ 20 (uses `node:crypto` for Ed25519 and SHA-256). SM2/SM3 are optional add-ons behind the same `Signer` interface.

```bash
cd packages/core
npm test          # runs node:test suite
npm run vectors   # regenerates deterministic test vectors
```

---

## 5. Data model notes (implementation freedom)

The spec fixes the **wire format**; storage is an implementation choice. Recommended tables:

- `commitments(co_id PK, body JSONB, created_at)`
- `events(event_id PK, co_id FK, seq, type, from_state, to_state, actor_did, timestamp, payload_hash, prev_event_hash, event_hash UNIQUE, signature JSONB)` — unique on `(co_id, seq)` and on `idempotency_key`
- `evidence(evidence_id PK, co_id FK, sha256 UNIQUE, object_uri, privacy_level)`
- `log_entries(log_index PK, leaf_hash, co_id, event_id)` — append-only
- `checkpoints(tree_size PK, root_hash, signature, witness_signatures JSONB, issued_at)`

---

## 6. Open decisions for the MVP

| # | Question | Default proposal |
|---|---|---|
| M1 | Hosting of node private keys | Hosted (encrypted at rest) + export; self-custody later |
| M2 | Did method | `did:opc` with a simple ledger, or `did:web` for zero infra |
| M3 | Challenge window tiering | Flat 24h for MVP; tier by amount in v0.2 |
| M4 | Witness | Community operator's second account; independent auditor in v0.2 |
| M5 | PSP | One licensed channel with delayed settlement / split |
