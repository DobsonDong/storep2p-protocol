# Governance

## Roles

| Role | Responsibility |
|---|---|
| **Contributor** | Issues / RFCs / PRs, joins discussions |
| **Maintainer** | Reviews PRs, maintains SPEC & schemas, runs RFC discussions |
| **Technical Steering Committee (TSC)** | Final decision on major disagreements; owns the roadmap |
| **Community Representatives** | From community operators, verifier nodes and OPC nodes; join RFC review |

## Decision process

1. **Consensus first**: seek consensus during the RFC discussion period.
2. **Tie-break**: if disagreement remains, the TSC votes — **2/3 majority**.
3. **Transparency**: all votes and rationale are recorded in the Issue.
4. **Veto boundary**: proposals that touch the compliance red lines (no touching money, no tokens, no public chain, AI is not a liable subject) may be vetoed by the TSC.

## Protocol versions

| Version | Meaning |
|---|---|
| `0.x` | Draft; fields may change |
| `1.0` | Frozen; backward compatibility guaranteed by versioning rules |

The version is carried in each CO's `protocol_version` field.

## Change levels

See [CONTRIBUTING.md](CONTRIBUTING.md): Editorial / Minor / Major.

## Current governance status

- The repository is in bootstrap; the maintainer list will be set after the first public review.
- Self-nominate as a maintainer or community representative by opening an Issue.
