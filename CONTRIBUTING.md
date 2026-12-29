# Contributing

Welcome to co-create StoreP2P! The protocol is a **v0.1 draft** — any field, parameter or algorithm is open for discussion.

## Three ways to participate

### 1. Discuss (Discussions / Issues)
Open an Issue or Discussion about any primitive, field or security-model question.

### 2. Submit an RFC (preferred for protocol changes)
For **semantic** changes (new/modified fields, state machine, parameters, algorithms, message types), use the **RFC issue template**:

1. Title: `RFC: <one-line summary>`
2. Include: Motivation / Current state / Proposal / Compatibility impact / Alternatives / Open questions
3. Discussion period: **at least 14 days**
4. Outcome: consensus → merge into SPEC; disagreement → TSC vote (see GOVERNANCE.md)

### 3. Direct PR (for editorial changes)
Typos, wording, extra examples, JSON Schema fixes — just open a PR.

## Submission rules

- One concern per PR; title says what changed (e.g. `spec: clarify minimum challenge_window_s`)
- When editing `SPEC.md`, check `schemas/` and `examples/` in the same PR
- Example JSON must validate against the corresponding JSON Schema (draft 2020-12)
- Sign off commits with DCO: `git commit -s`
- For larger changes, open an Issue first

## Change levels

| Level | Meaning | Process |
|---|---|---|
| Editorial | Wording, formatting, examples | PR directly |
| Minor | Backward-compatible additions (new optional fields etc.) | PR + 1 maintainer approval |
| Major | Breaking changes (required fields, semantics) | RFC + TSC approval |

## Development environment (reference implementation)

None yet. Contributions welcome:
- Conformance test vectors
- Reference implementation (any language)
- Schema validators / SDKs

Discuss the layout in an Issue before adding new directories.
