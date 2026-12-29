/**
 * End-to-end walk-through of the kernel with fresh keys:
 * identity → commitment → event chain → an AI agent acting under a mandate →
 * an over-reaching agent being refused by the mandate itself.
 *
 *   npm run demo
 */
import {
  EventChain,
  attenuate,
  createCommitment,
  didFromPublicKey,
  eventHash,
  generateKeyPair,
  hashHex,
  issueMandate,
  mandateRef,
  mandateRoleResolver,
  signEvent,
  unsigned,
  type EventType,
  type FromState,
  type KeyPair,
  type SignedEvent,
  type State,
} from "../src/index.ts";
import { commitmentSchema, exampleCommitment } from "../src/fixtures.ts";

interface Actor {
  name: string;
  keys: KeyPair;
  did: string;
}

const key = (name: string): Actor => {
  const keys = generateKeyPair();
  return { name, keys, did: didFromPublicKey(keys.publicKey) };
};

const requester = key("requester (coffee shop)");
const provider = key("provider (OPC)");
const psp = key("licensed PSP");
const protocol = key("protocol (timed job)");
const agent = key("provider's AI agent");

const body = structuredClone(exampleCommitment());
body.parties[0]!.did = requester.did;
body.parties[1]!.did = provider.did;
body.settlement.split[0]!.to = provider.did;
body.settlement.split[1]!.to = `${provider.did}#sub1`;
const commitment = createCommitment(body, { schema: commitmentSchema() });
console.log(`commitment  ${commitment.co_id}`);

// The provider authorises its agent to quote only — not to sign for anyone.
const root = issueMandate(
  {
    issuer: provider.did,
    agent_key: agent.keys.publicKey,
    scope: ["can_quote", "can_offer", "can_sign"],
    amount_cap: { amount: 5000, currency: "CNY" },
    time_window: { not_before: "2026-12-01T00:00:00Z", not_after: "2027-01-31T00:00:00Z" },
    liable_party: provider.did,
    agent_operator: "did:opc:zOperatorExample",
  },
  provider.keys.privateKey,
);
const mandate = attenuate(root, { kind: "scope", value: ["can_quote"] });
const ref = mandateRef(mandate);
console.log(`mandate     ${ref}`);
console.log(`            agent ${agent.did.slice(0, 24)}… may QUOTE ONLY for ${provider.did.slice(0, 24)}…\n`);

let counter = 0;

function draft(
  chain: EventChain,
  type: EventType,
  from: FromState,
  to: State,
  by: Actor,
  mandateRefValue?: string,
): SignedEvent {
  const previous = chain.last();
  counter += 1;
  return signEvent(
    {
      event_id: `evt_${counter}`,
      co_id: commitment.co_id,
      type,
      from_state: from,
      to_state: to,
      actor_did: by.did,
      timestamp: new Date(Date.parse("2026-12-29T10:00:00Z") + counter * 60_000).toISOString(),
      payload_hash: `sha256:${hashHex("sha256", `payload/${type}/${counter}`)}`,
      prev_event_hash: previous ? eventHash(unsigned(previous)) : commitment.co_id,
      seq: chain.length + 1,
      ...(mandateRefValue !== undefined ? { mandate_ref: mandateRefValue } : {}),
    },
    by.keys.privateKey,
  );
}

function newChain(): EventChain {
  return new EventChain(commitment, {
    roleResolver: mandateRoleResolver(commitment, (r) => (r === ref ? mandate : undefined), () => new Date("2026-12-29T12:00:00Z")),
  });
}

// ---------------------------------------------------------------- happy path
console.log("1. The full lifecycle, with the agent quoting on the provider's behalf");
const chain = newChain();
const accept = (event: SignedEvent) => {
  chain.append(event);
  console.log(`   ✓ ${event.type.padEnd(15)} ${event.from_state.padEnd(17)} → ${event.to_state.padEnd(17)} ${event.actor_did.slice(0, 20)}…`);
};
accept(draft(chain, "create", "None", "Draft", requester));
accept(draft(chain, "quote", "Draft", "Quoted", agent, ref));
accept(draft(chain, "confirm", "Quoted", "Confirmed", requester));
accept(draft(chain, "lock", "Confirmed", "Locked", psp));
accept(draft(chain, "start", "Locked", "InProgress", provider));
accept(draft(chain, "submit_evidence", "InProgress", "EvidenceSubmitted", provider));
accept(draft(chain, "auto_accept", "EvidenceSubmitted", "Fulfilled", protocol));
accept(draft(chain, "settle_receipt", "Fulfilled", "Settled", psp));
console.log(`   final state: ${chain.state}\n`);

// ------------------------------------------------------------- over-reach
console.log("2. The agent tries to confirm the quote — i.e. sign for the requester");
const second = newChain();
second.append(draft(second, "create", "None", "Draft", requester));
second.append(draft(second, "quote", "Draft", "Quoted", agent, ref));
const overreach = draft(second, "confirm", "Quoted", "Confirmed", agent, ref);
const error = second.checkNext(overreach);
console.log(`   ✗ ${error?.code}: ${error?.message}`);
console.log(`   chain stays in "${second.state}" — the event never becomes part of the record`);
