import { test } from "node:test";
import assert from "node:assert/strict";
import {
  didFromPublicKey,
  generateKeyPair,
  publicKeyFromDid,
  rawPublicKey,
  signString,
  verifyString,
} from "../src/keys.ts";
import { ProtocolError } from "../src/errors.ts";

test("keys: a generated keypair round-trips through sign/verify", () => {
  const { publicKey, privateKey, alg } = generateKeyPair();
  assert.equal(alg, "Ed25519");
  const signature = signString(alg, privateKey, "hello");
  assert.ok(verifyString(alg, publicKey, "hello", signature));
  assert.ok(!verifyString(alg, publicKey, "hellp", signature), "a different message must not verify");
});

test("keys: a different keypair cannot verify a signature", () => {
  const a = generateKeyPair();
  const b = generateKeyPair();
  const signature = signString("Ed25519", a.privateKey, "x");
  assert.ok(!verifyString("Ed25519", b.publicKey, "x", signature));
});

test("keys: signatures are deterministic for Ed25519", () => {
  const { privateKey, alg } = generateKeyPair();
  assert.equal(signString(alg, privateKey, "same"), signString(alg, privateKey, "same"));
});

test("keys: public key is multibase base58btc with the Ed25519 multicodec prefix", () => {
  const { publicKey } = generateKeyPair();
  assert.match(publicKey, /^z[1-9A-HJ-NP-Za-km-z]+$/);
  const raw = rawPublicKey(publicKey);
  assert.equal(raw.length, 32);
});

test("keys: malformed keys verify as false rather than throwing", () => {
  assert.equal(verifyString("Ed25519", "not-a-key", "x", "AAAA"), false);
  assert.equal(verifyString("Ed25519", "z11111", "x", "AAAA"), false);
});

test("keys: did:opc is derived from the public key and reversible", () => {
  const { publicKey } = generateKeyPair();
  const did = didFromPublicKey(publicKey);
  assert.equal(did, `did:opc:${publicKey}`);
  assert.equal(publicKeyFromDid(did), publicKey);
  assert.throws(() => publicKeyFromDid("did:web:example.com"), ProtocolError);
});

test("keys: two keypairs are distinct", () => {
  const a = generateKeyPair();
  const b = generateKeyPair();
  assert.notEqual(a.publicKey, b.publicKey);
  assert.notEqual(a.privateKey, b.privateKey);
});
