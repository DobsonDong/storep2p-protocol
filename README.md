# StoreP2P · The OPC Open Commerce Collaboration Network

> An open protocol that turns a **commercial commitment** into an internet object that is *signable, composable, verifiable and accountable*.

The internet has protocols for messages (SMTP), documents (HTTP) and payments (AP2, Alipay ACT, UnionPay's agent payment framework). What it lacks is a **commercial semantics layer**: who promised what to whom, what evidence counts as done, who is liable on breach, and who is accountable along the agent chain.

StoreP2P is that layer — the **Fulfillment & Liability Layer**.

> 中文版：[README.zh-CN.md](README.zh-CN.md) · [SPEC.zh-CN.md](SPEC.zh-CN.md)

---

## Five protocol primitives

| Primitive | In one sentence | What it solves |
|---|---|---|
| **Commitment Object (CO)** | The smallest unit of commerce: structured, content-addressed, signed | Turns the tuple (P,G,W,A,R) into a machine-checkable object, plus four attachments: E evidence spec, V verification policy, S settlement rule, D dispute path |
| **Commitment Graph (CG)** | Sub-commitments are child nodes with hash pointers; evidence is recursively referenceable | Decomposing commitments across nodes; primary liability never transfers; composable commerce |
| **Verifiable Commercial Log (VCL)** | Merkle log + signed checkpoints + witness co-signing | The base cannot forge — it can only be caught; reputation becomes a recomputable, verifiable computation |
| **Optimistic Proof of Fulfillment (OPoF)** | Presumed valid, falsifiable: challenge window + fraud proofs + bonds | Verification cost is paid only on dispute; verification is itself a commitment |
| **Agent Mandate Chain (AMC)** | Attenuable capability tokens + root signature + liability fields | AI is accountable, never a liable subject; out-of-scope actions cannot form valid signed events |

**One red line**: no touching money (settlement instructions go to licensed PSPs), no tokens, no public chain. We get verifiability from Merkle proofs + signatures + witnesses.

---

## Why now

- OPC (One Person Company) is moving from concept to practice: WAIC 2026 hosted its first OPC zone.
- Agent payment protocols landed in 2026: AP2, x402, ACP/UCP, Alipay ACT, UnionPay's *Agent Payment Open Protocol Framework*, JD A2P2.
- They answer "how is money paid and authorized", but not "is the job done, what proves it, who is liable".
- That is StoreP2P's position: **a complementary layer above payments and messaging — integrate, don't compete**.

---

## Repository layout

```
.
├── README.md / README.zh-CN.md
├── SPEC.md / SPEC.zh-CN.md          # Protocol spec (v0.1 draft) — the main place to co-create
├── ROADMAP.md                       # Protocol evolution
├── GOVERNANCE.md                    # Decision-making process
├── CONTRIBUTING.md                  # RFC / Issue / PR workflow
├── CODE_OF_CONDUCT.md
├── LICENSE                          # Code, schemas, examples: MIT
├── LICENSE-DOCS                     # Spec & docs: CC BY 4.0
├── schemas/
│   ├── commitment.schema.json       # Commitment Object JSON Schema
│   └── event.schema.json            # State-event JSON Schema
├── examples/
│   ├── commitment-coffee-shop.json
│   └── events-coffee-shop.json
├── docs/
│   ├── images/                      # Stack, commitment graph, VCL, OPoF diagrams
│   └── proposal/                    # Proposal deck & document (PDF, Chinese)
└── .github/                         # Issue / PR templates
```

---

## How to co-create

1. **Discuss** — open a Discussion or Issue about any primitive.
2. **Submit an RFC** — use the RFC issue template for semantic changes (fields, state machine, parameters, algorithms).
3. **Edit the docs** — PR fixes to `SPEC.md`, examples and schemas.
4. **Write implementations** — reference implementations, conformance test vectors and SDKs are all welcome.

> Participation implies agreement with [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Commits need DCO sign-off (`git commit -s`).

---

## Status

**v0.1 draft · open for discussion.** Everything marked `TBD` in the spec is intentionally left for the community (see SPEC §14 *Open Questions*):

- Log sharding and cross-shard consistency
- Witness incentives and minimum configuration
- Anti-collusion design of the reputation function f(rep_v1)
- Parameter tiers for challenge windows and bonds
- Dual crypto stack details (SM2/SM3 + Ed25519/SHA-256)
- Field mapping with A2A / Alipay ACT / UnionPay framework / AP2
- Linking arbitration to judicial process

---

## Docs

- [SPEC.md](SPEC.md) — protocol specification v0.1 (draft)
- [ROADMAP.md](ROADMAP.md) — from v0.1 to v1.0
- [docs/proposal/](docs/proposal/) — the proposal (PDF; Chinese document & slide deck)

---

## License

- Code, JSON Schemas, examples: **MIT** (see [LICENSE](LICENSE))
- Protocol spec and docs: **CC BY 4.0** (see [LICENSE-DOCS](LICENSE-DOCS))
