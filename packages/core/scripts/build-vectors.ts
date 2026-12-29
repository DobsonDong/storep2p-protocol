/**
 * Deterministic conformance test vectors (v0).
 *
 * Everything here is derived from fixed seeds, so any implementation in any
 * language that follows the spec must produce byte-identical results:
 * key → DID → commitment id → event hashes → signatures.
 *
 * `npm run vectors` writes `test/vectors/vectors.v0.json`;
 * `test/vectors.test.ts` rebuilds the same structure in memory and compares.
 */
import { hashHex } from "../src/hash.ts";
import { createCommitment, type Commitment, type CommitmentBody } from "../src/commitment.ts";
import { didFromPublicKey, generateKeyPair, type KeyPair } from "../src/keys.ts";
import { eventHash, signEvent, unsigned, type EventType, type FromState, type SignedEvent, type State } from "../src/events.ts";
import { issueMandate, attenuate, mandateRef, type Mandate, type SignedMandate } from "../src/mandate.ts";
import { commitmentSchema, exampleCommitment } from "../src/fixtures.ts";
import { EventChain } from "../src/chain.ts";

export interface VectorKey {
  seed_hex: string;
  public_key: string;
  did: string;
}

export interface VectorEvent extends SignedEvent {
  event_hash: string;
}

export interface Vectors {
  version: string;
  note: string;
  keys: Record<"requester" | "provider" | "psp" | "protocol" | "agent", VectorKey>;
  commitment: { co_id: string; body: CommitmentBody };
  events: VectorEvent[];
  mandate: { signed: SignedMandate; ref: string; attenuated: SignedMandate };
}

function seededKey(label: string): { keys: KeyPair; vector: VectorKey } {
  const seedHex = hashHex("sha256", `storep2p/test-vector/${label}`);
  const seed = Uint8Array.from(Buffer.from(seedHex, "hex"));
  const keys = generateKeyPair("Ed25519", seed);
  return { keys, vector: { seed_hex: seedHex, public_key: keys.publicKey, did: didFromPublicKey(keys.publicKey) } };
}

const T0 = Date.parse("2026-12-29T10:00:00.000Z");
const step = (n: number) => new Date(T0 + n * 60_000).toISOString();

export function buildVectors(): Vectors {
  const requester = seededKey("requester");
  const provider = seededKey("provider");
  const psp = seededKey("psp");
  const protocol = seededKey("protocol");
  const agent = seededKey("agent");

  const body = structuredClone(exampleCommitment());
  body.parties[0]!.did = requester.vector.did;
  body.parties[1]!.did = provider.vector.did;
  body.settlement.split[0]!.to = provider.vector.did;
  body.settlement.split[1]!.to = `${provider.vector.did}#sub1`;
  const commitment: Commitment = createCommitment(body, { schema: commitmentSchema() });

  const mandateBody: Mandate = {
    issuer: provider.vector.did,
    agent_key: agent.keys.publicKey,
    scope: ["can_quote", "can_offer", "can_sign"],
    amount_cap: { amount: 5000, currency: "CNY" },
    time_window: { not_before: "2026-12-01T00:00:00.000Z", not_after: "2027-01-31T00:00:00.000Z" },
    liable_party: provider.vector.did,
    agent_operator: "did:opc:zOperatorExample",
  };
  const signed = issueMandate(mandateBody, provider.keys.privateKey);
  const ref = mandateRef(signed);
  const attenuated = attenuate(signed, { kind: "scope", value: ["can_quote"] });

  const plan: Array<{ type: EventType; from: FromState; to: State; by: KeyPair; did: string; mandate_ref?: string }> = [
    { type: "create", from: "None", to: "Draft", by: requester.keys, did: requester.vector.did },
    { type: "quote", from: "Draft", to: "Quoted", by: agent.keys, did: agent.vector.did, mandate_ref: ref },
    { type: "confirm", from: "Quoted", to: "Confirmed", by: requester.keys, did: requester.vector.did },
    { type: "lock", from: "Confirmed", to: "Locked", by: psp.keys, did: psp.vector.did },
    { type: "start", from: "Locked", to: "InProgress", by: provider.keys, did: provider.vector.did },
    { type: "submit_evidence", from: "InProgress", to: "EvidenceSubmitted", by: provider.keys, did: provider.vector.did },
    { type: "auto_accept", from: "EvidenceSubmitted", to: "Fulfilled", by: protocol.keys, did: protocol.vector.did },
    { type: "settle_receipt", from: "Fulfilled", to: "Settled", by: psp.keys, did: psp.vector.did },
  ];

  const chain = new EventChain(commitment, {
    roleResolver: (event) => {
      // The agent acts as its principal; everyone else is a party or the system.
      if (event.mandate_ref !== undefined) return "provider";
      if (event.actor_did === requester.vector.did) return "requester";
      if (event.actor_did === provider.vector.did) return "provider";
      return "system";
    },
  });

  const events: VectorEvent[] = plan.map((p, i) => {
    const previous = chain.last();
    const event = signEvent(
      {
        event_id: `evt_${String(i + 1).padStart(4, "0")}`,
        co_id: commitment.co_id,
        type: p.type,
        from_state: p.from,
        to_state: p.to,
        actor_did: p.did,
        timestamp: step(i),
        payload_hash: `sha256:${hashHex("sha256", `payload/${p.type}/${i + 1}`)}`,
        prev_event_hash: previous ? eventHash(unsigned(previous)) : commitment.co_id,
        seq: i + 1,
        ...(p.mandate_ref !== undefined ? { mandate_ref: p.mandate_ref } : {}),
      },
      p.by.privateKey,
    );
    chain.append(event); // throws if the vector itself is invalid
    return { ...event, event_hash: eventHash(unsigned(event)) };
  });

  return {
    version: "v0",
    note: "Deterministic StoreP2P conformance vectors. Seeds are sha256('storep2p/test-vector/<label>'). Timestamps are 2026-12-29T10:00:00Z + n minutes.",
    keys: {
      requester: requester.vector,
      provider: provider.vector,
      psp: psp.vector,
      protocol: protocol.vector,
      agent: agent.vector,
    },
    commitment: { co_id: commitment.co_id, body: commitment.body },
    events,
    mandate: { signed, ref, attenuated },
  };
}
