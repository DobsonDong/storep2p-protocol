import { test } from "node:test";
import assert from "node:assert/strict";
import {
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
  type Mandate,
} from "../src/mandate.ts";
import { EventChain, mandateRoleResolver } from "../src/chain.ts";
import { unsigned, type SignedEvent } from "../src/events.ts";
import { ProtocolError } from "../src/errors.ts";
import { actor, nextEvent, world, type Actor, type World } from "./helpers.ts";

const AT = new Date("2026-12-29T12:00:00Z");

function baseMandate(principal: Actor, agent: Actor): Mandate {
  return {
    issuer: principal.did,
    agent_key: agent.keys.publicKey,
    scope: ["can_quote", "can_offer", "can_sign"],
    amount_cap: { amount: 5000, currency: "CNY" },
    time_window: { not_before: "2026-12-01T00:00:00Z", not_after: "2027-01-31T00:00:00Z" },
    liable_party: principal.did,
    agent_operator: "did:opc:zOperator",
  };
}

interface Fixture {
  w: World;
  agent: Actor;
  mandate: ReturnType<typeof issueMandate>;
}

function fixture(): Fixture {
  const w = world();
  const agent = actor();
  return { w, agent, mandate: issueMandate(baseMandate(w.provider, agent), w.provider.keys.privateKey) };
}

/** A quote signed by the agent, linked to the mandate (the mandate check does not need the chain). */
function agentQuote(f: Fixture, ref = mandateRef(f.mandate)): SignedEvent {
  return nextEvent(
    f.w.commitment,
    undefined,
    { type: "quote", from: "Draft", to: "Quoted", by: f.agent, mandate_ref: ref },
    "evt_2",
  );
}

test("mandate: issue → verify round trip", () => {
  const f = fixture();
  assert.ok(verifyMandate(f.mandate));
  assert.equal(f.mandate.chain.length, 1);
  assert.equal(f.mandate.signature.alg, "Ed25519");
});

test("mandate: a mandate signed by someone else does not verify", () => {
  const w = world();
  const agent = actor();
  const m = baseMandate(w.provider, agent);
  const forged = issueMandate(m, w.requester.keys.privateKey);
  assert.equal(verifyMandate(forged), false);
});

test("mandate: editing the mandate after signing breaks verification", () => {
  const f = fixture();
  const edited = structuredClone(f.mandate);
  edited.mandate.scope = ["can_sign"];
  assert.equal(verifyMandate(edited), false);
});

test("mandate: a caveat added without the chain key breaks verification", () => {
  const f = fixture();
  const forged = structuredClone(f.mandate);
  forged.caveats = [{ kind: "scope", value: ["can_quote"] }];
  forged.chain = [...forged.chain, "00".repeat(32)];
  assert.equal(verifyMandate(forged), false);
});

test("mandate: attenuation keeps the chain verifiable and narrows the scope", () => {
  const f = fixture();
  const narrowed = attenuate(f.mandate, { kind: "scope", value: ["can_quote"] });
  assert.ok(verifyMandate(narrowed));
  assert.equal(narrowed.signature.value, f.mandate.signature.value, "the root signature is unchanged");
  assert.deepEqual(effectiveMandate(narrowed).scope, ["can_quote"]);
});

test("mandate: caveats only narrow — amount cap cannot be raised, window cannot be widened", () => {
  const f = fixture();
  const capped = attenuate(f.mandate, { kind: "amount_cap", value: { amount: 100, currency: "CNY" } });
  assert.equal(effectiveMandate(capped).amount_cap?.amount, 100);

  const raised = attenuate(f.mandate, { kind: "amount_cap", value: { amount: 99999, currency: "CNY" } });
  assert.equal(effectiveMandate(raised).amount_cap?.amount, 5000, "a wider cap is ignored");

  const narrowed = attenuate(f.mandate, { kind: "time_window", value: { not_before: "2026-12-20T00:00:00Z", not_after: "2027-01-10T00:00:00Z" } });
  const window = effectiveMandate(narrowed).time_window;
  assert.equal(window.not_before, "2026-12-20T00:00:00Z");
  assert.equal(window.not_after, "2027-01-10T00:00:00Z");

  const widened = attenuate(f.mandate, { kind: "time_window", value: { not_before: "2026-11-01T00:00:00Z", not_after: "2027-03-01T00:00:00Z" } });
  assert.equal(effectiveMandate(widened).time_window.not_before, "2026-12-01T00:00:00Z");
  assert.equal(effectiveMandate(widened).time_window.not_after, "2027-01-31T00:00:00Z");
});

test("mandate: scope implication is ordered", () => {
  assert.ok(scopeGranted(["can_sign"], "can_quote"));
  assert.ok(scopeGranted(["can_offer"], "can_quote"));
  assert.ok(!scopeGranted(["can_quote"], "can_offer"));
  assert.ok(!scopeGranted(["can_offer"], "can_sign"));
  assert.equal(requiredScope("quote"), "can_quote");
  assert.equal(requiredScope("confirm"), "can_sign");
  assert.equal(requiredScope("lock"), undefined, "an agent may not lock funds");
  assert.equal(requiredScope("settle_receipt"), undefined, "an agent may not settle");
});

test("mandate: an in-scope agent event is authorised, and names the liable party", () => {
  const f = fixture();
  const event = agentQuote(f);
  const check = checkEventAgainstMandate(f.mandate, unsigned(event), f.w.commitment, AT);
  assert.ok(check.ok, check.reason);
  assert.equal(check.liable_party, f.w.provider.did);
  assert.equal(check.authorization_tag, f.mandate.chain.at(-1));
});

test("mandate: an agent cannot sign as someone else", () => {
  const f = fixture();
  const other = actor();
  const event = nextEvent(f.w.commitment, undefined, { type: "quote", from: "Draft", to: "Quoted", by: other, mandate_ref: mandateRef(f.mandate) }, "evt_x");
  const check = checkEventAgainstMandate(f.mandate, unsigned(event), f.w.commitment, AT);
  assert.equal(check.ok, false);
  assert.match(check.reason ?? "", /not the agent named/);
});

test("mandate: out-of-scope, expired and over-cap events are refused", () => {
  const f = fixture();
  const quote = agentQuote(f);

  const quoteOnly = attenuate(f.mandate, { kind: "scope", value: ["can_quote"] });
  const confirm = nextEvent(f.w.commitment, undefined, { type: "confirm", from: "Quoted", to: "Confirmed", by: f.agent, mandate_ref: mandateRef(f.mandate) }, "evt_c");
  assert.match(checkEventAgainstMandate(quoteOnly, unsigned(confirm), f.w.commitment, AT).reason ?? "", /can_sign/);

  const expired = checkEventAgainstMandate(f.mandate, unsigned(quote), f.w.commitment, new Date("2027-02-01T00:00:00Z"));
  assert.equal(expired.ok, false);
  assert.match(expired.reason ?? "", /expired/);

  const early = checkEventAgainstMandate(f.mandate, unsigned(quote), f.w.commitment, new Date("2026-11-01T00:00:00Z"));
  assert.match(early.reason ?? "", /not yet valid/);

  const tight = attenuate(f.mandate, { kind: "amount_cap", value: { amount: 100, currency: "CNY" } });
  const overCap = checkEventAgainstMandate(tight, unsigned(quote), f.w.commitment, AT);
  assert.equal(overCap.ok, false);
  assert.match(overCap.reason ?? "", /exceeds mandate amount_cap/);
});

test("mandate: counterparty allowlist is enforced", () => {
  const f = fixture();
  const quote = agentQuote(f);
  const restricted = attenuate(f.mandate, { kind: "counterparty", value: { allowlist: ["did:opc:zSomeoneElse"] } });
  const check = checkEventAgainstMandate(restricted, unsigned(quote), f.w.commitment, AT);
  assert.equal(check.ok, false);
  assert.match(check.reason ?? "", /allowlist/);

  const allowed = attenuate(f.mandate, { kind: "counterparty", value: { allowlist: [f.w.requester.did, f.agent.did] } });
  assert.ok(checkEventAgainstMandate(allowed, unsigned(quote), f.w.commitment, AT).ok);
});

test("mandate: liability may never sit with the agent itself", () => {
  const w = world();
  const agent = actor();
  const m = baseMandate(w.provider, agent);
  m.liable_party = agent.did;
  assert.throws(() => issueMandate(m, w.provider.keys.privateKey), ProtocolError);
});

test("mandate: a mandate with no scope is refused", () => {
  const w = world();
  const agent = actor();
  const m = baseMandate(w.provider, agent);
  m.scope = [];
  assert.throws(() => issueMandate(m, w.provider.keys.privateKey), /at least one scope/);
});

test("mandate: assertMandateAuthorises throws for an out-of-scope event", () => {
  const f = fixture();
  const quoteOnly = attenuate(f.mandate, { kind: "scope", value: ["can_quote"] });
  const confirm = nextEvent(f.w.commitment, undefined, { type: "confirm", from: "Quoted", to: "Confirmed", by: f.agent, mandate_ref: mandateRef(f.mandate) }, "evt_c");
  assert.throws(
    () => assertMandateAuthorises(quoteOnly, unsigned(confirm), f.w.commitment, AT),
    (error: unknown) => error instanceof ProtocolError && error.code === "MANDATE_OUT_OF_SCOPE",
  );
});

test("mandate: revocation is checked by reference", () => {
  const f = fixture();
  const ref = mandateRef(f.mandate);
  assert.equal(isRevoked(f.mandate, []), false);
  assert.equal(isRevoked(f.mandate, [ref]), true);
  assert.equal(mandateRef(attenuate(f.mandate, { kind: "note", value: "x" })), ref, "attenuation does not change the mandate's identity");
});

test("chain: an agent's in-scope event extends the chain as its principal", () => {
  const f = fixture();
  const ref = mandateRef(f.mandate);
  const resolve = (r: string) => (r === ref ? f.mandate : undefined);
  const chain = new EventChain(f.w.commitment, { roleResolver: mandateRoleResolver(f.w.commitment, resolve, () => AT) });

  const create = nextEvent(f.w.commitment, undefined, { type: "create", from: "None", to: "Draft", by: f.w.requester }, "evt_1");
  chain.append(create);
  const quote = nextEvent(f.w.commitment, create, { type: "quote", from: "Draft", to: "Quoted", by: f.agent, mandate_ref: ref }, "evt_2");
  chain.append(quote);
  assert.equal(chain.state, "Quoted");
});

test("chain: an over-reaching agent cannot extend the chain", () => {
  const f = fixture();
  const narrowed = attenuate(f.mandate, { kind: "scope", value: ["can_quote"] });
  const ref = mandateRef(narrowed);
  const resolve = (r: string) => (r === ref ? narrowed : undefined);
  const chain = new EventChain(f.w.commitment, { roleResolver: mandateRoleResolver(f.w.commitment, resolve, () => AT) });

  const create = nextEvent(f.w.commitment, undefined, { type: "create", from: "None", to: "Draft", by: f.w.requester }, "evt_1");
  chain.append(create);
  const quote = nextEvent(f.w.commitment, create, { type: "quote", from: "Draft", to: "Quoted", by: f.agent, mandate_ref: ref }, "evt_2");
  chain.append(quote);

  // the agent tries to confirm on behalf of the requester — outside its mandate
  const confirm = nextEvent(f.w.commitment, quote, { type: "confirm", from: "Quoted", to: "Confirmed", by: f.agent, mandate_ref: ref }, "evt_3");
  const error = chain.checkNext(confirm);
  assert.equal(error?.code, "MANDATE_OUT_OF_SCOPE");
});

test("chain: an unknown or mismatched mandate reference is refused", () => {
  const f = fixture();
  const chain = new EventChain(f.w.commitment, {
    roleResolver: mandateRoleResolver(f.w.commitment, () => undefined, () => AT),
  });
  const event = nextEvent(f.w.commitment, undefined, { type: "create", from: "None", to: "Draft", by: f.w.requester, mandate_ref: "sha256:nope" }, "evt_1");
  assert.equal(chain.checkNext(event)?.code, "MANDATE_INVALID");
});
