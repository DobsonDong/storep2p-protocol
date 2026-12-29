# Roadmap

## Protocol evolution

| Version | Goal | Key deliverables |
|---|---|---|
| **v0.1 draft (current)** | Shape the five primitives; open discussion | SPEC.md, CO/Event JSON Schemas, examples, proposal |
| **v0.2** | Close priority open questions (Q1–Q10) | Reputation `rep_v1` draft, challenge-window parameter table, field-mapping table (A2A / ACT / UnionPay / AP2) |
| **v0.3** | Conformance | Test vectors v0, validator, reference implementation (community-led) |
| **v0.5** | Validated in a single-community pilot | Revisions from pilot feedback, SDK |
| **v1.0** | Frozen | Backward-compatibility guarantees, certification process |

## Mapping to pilot stages

| Pilot stage | Time | Protocol counterpart |
|---|---|---|
| Stage 0 · Protocol freeze | Month 0–1 | v0.1 → freeze gate (no pilot entry without passing conformance) |
| Stage 1 · Single-community loop | Month 1–3 | v0.2; VCL single node + 1 witness; L0/L1 verification |
| Stage 2 · Collaboration & verification | Month 4–6 | v0.3–v0.5; commitment graph, optimistic PoF, L2 verification, cross-community reputation recomputation |
| Stage 3 · Federation & openness | Month 7–12 | v1.0 frozen; federation discovery, witness network, third-party access |

## Community priorities (claim one!)

- [ ] Reputation function `rep_v1` (with anti-collusion)
- [ ] Challenge-window / bond parameter tiers
- [ ] Field mapping with A2A, Alipay ACT, UnionPay framework, AP2
- [ ] Conformance test vectors and validator scripts
- [ ] Reference implementation (TS / Python / Go)
- [ ] Circuit drafts for ZK spatio-temporal / reputation proofs
- [ ] Chinese version of SPEC (exists: SPEC.zh-CN.md — keep in sync!)
