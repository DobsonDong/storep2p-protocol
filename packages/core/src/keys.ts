import { createPublicKey, createPrivateKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { ProtocolError } from "./errors.ts";

/**
 * Keys and signatures.
 *
 * MVP stack: Ed25519 via `node:crypto` (no dependencies). The spec's dual
 * stack (SM2 + Ed25519) is accommodated by the `SignatureAlg` type and the
 * `Signer` interface; an SM2 provider registers through `registerSigner`.
 *
 * Public keys travel as multibase base58btc with a one-byte multicodec
 * prefix (0xed, 0x01 for Ed25519) — the same encoding `did:key` uses, so a
 * node DID can be derived from a public key with no registry at all.
 */

export type SignatureAlg = "Ed25519" | "SM2";

export interface KeyPair {
  alg: SignatureAlg;
  /** multibase base58btc, multicodec-prefixed */
  publicKey: string;
  /** PKCS#8 DER, base64url — never leaves the node */
  privateKey: string;
}

export interface Signer {
  alg: SignatureAlg;
  /** `seed` (32 bytes for Ed25519) makes the keypair reproducible — test vectors only */
  generate(seed?: Uint8Array): KeyPair;
  sign(privateKey: string, message: Uint8Array): string;
  verify(publicKey: string, message: Uint8Array, signature: string): boolean;
}

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58Encode(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  const digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      carry += (digits[i] as number) << 8;
      digits[i] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "";
  for (const byte of bytes) {
    if (byte !== 0) break;
    out += "1"; // leading zero bytes are preserved as "1"
  }
  for (let i = digits.length - 1; i >= 0; i--) out += BASE58[digits[i] as number];
  return out;
}

function base58Decode(text: string): Uint8Array {
  if (text.length === 0) return new Uint8Array(0);
  const bytes = [0];
  for (const char of text) {
    const value = BASE58.indexOf(char);
    if (value === -1) throw new ProtocolError("SIGNATURE_INVALID", `Invalid base58 character "${char}"`);
    let carry = value;
    for (let i = 0; i < bytes.length; i++) {
      carry += (bytes[i] as number) * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  let leadingZeros = 0;
  for (const char of text) {
    if (char !== "1") break;
    leadingZeros++;
  }
  return Uint8Array.from([...new Array<number>(leadingZeros).fill(0), ...bytes.reverse()]);
}

const ED25519_MULTICODEC = Uint8Array.from([0xed, 0x01]);

const ed25519: Signer = {
  alg: "Ed25519",

  generate(seed?: Uint8Array): KeyPair {
    let privateKey: KeyObject;
    if (seed !== undefined) {
      if (seed.length !== 32) {
        throw new ProtocolError("SIGNATURE_INVALID", `An Ed25519 seed is 32 bytes, got ${seed.length}`);
      }
      // PKCS#8 wrapper for a raw Ed25519 seed: SEQUENCE { 0, SEQUENCE { OID 1.3.101.112 }, OCTET STRING { OCTET STRING seed } }
      privateKey = createPrivateKey({
        key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(seed)]),
        format: "der",
        type: "pkcs8",
      });
    } else {
      privateKey = generateKeyPairSync("ed25519").privateKey;
    }
    const publicKey = createPublicKey(privateKey);
    const raw = publicKey.export({ type: "spki", format: "der" }).subarray(-32);
    return {
      alg: "Ed25519",
      publicKey: `z${base58Encode(concat(ED25519_MULTICODEC, raw))}`,
      privateKey: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url"),
    };
  },

  sign(privateKey: string, message: Uint8Array): string {
    const key = createPrivateKey({ key: Buffer.from(privateKey, "base64url"), format: "der", type: "pkcs8" });
    return sign(null, message, key).toString("base64url");
  },

  verify(publicKey: string, message: Uint8Array, signature: string): boolean {
    try {
      const raw = decodePublicKey(publicKey);
      // SPKI DER prefix for Ed25519: SEQUENCE { SEQUENCE { OID 1.3.101.112 }, BIT STRING }
      const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(raw)]);
      const key = createPublicKey({ key: spki, format: "der", type: "spki" });
      return verify(null, message, key, Buffer.from(signature, "base64url"));
    } catch {
      return false; // a malformed key or signature is simply "not valid"
    }
  },
};

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function decodePublicKey(multibase: string): Uint8Array {
  if (!multibase.startsWith("z")) {
    throw new ProtocolError("SIGNATURE_INVALID", "Public key must be multibase base58btc (prefix \"z\")");
  }
  const decoded = base58Decode(multibase.slice(1));
  if (decoded.length !== 34 || decoded[0] !== 0xed || decoded[1] !== 0x01) {
    throw new ProtocolError("SIGNATURE_INVALID", "Public key is not a multicodec Ed25519 key");
  }
  return decoded.subarray(2);
}

const signers = new Map<SignatureAlg, Signer>([["Ed25519", ed25519]]);

/** Register an additional algorithm (e.g. SM2) behind the same interface. */
export function registerSigner(signer: Signer): void {
  signers.set(signer.alg, signer);
}

export function getSigner(alg: SignatureAlg): Signer {
  const signer = signers.get(alg);
  if (!signer) throw new ProtocolError("SIGNATURE_INVALID", `No signer registered for ${alg}`);
  return signer;
}

/** Generate a keypair. Pass a 32-byte `seed` only for reproducible test vectors. */
export function generateKeyPair(alg: SignatureAlg = "Ed25519", seed?: Uint8Array): KeyPair {
  return getSigner(alg).generate(seed);
}

/** Sign a UTF-8 string, returning the base64url signature. */
export function signString(alg: SignatureAlg, privateKey: string, message: string): string {
  return getSigner(alg).sign(privateKey, new TextEncoder().encode(message));
}

export function verifyString(alg: SignatureAlg, publicKey: string, message: string, signature: string): boolean {
  return getSigner(alg).verify(publicKey, new TextEncoder().encode(message), signature);
}

/**
 * A node DID derived from its public key: `did:opc:z<multibase>`.
 * No registry, no ledger — the key is the identity. Legal-entity binding is a
 * separate verifiable credential (see SPEC §3).
 */
export function didFromPublicKey(publicKey: string): string {
  return `did:opc:${publicKey}`;
}

export function publicKeyFromDid(did: string): string {
  const prefix = "did:opc:";
  if (!did.startsWith(prefix)) throw new ProtocolError("SIGNATURE_INVALID", `Unsupported DID method: ${did}`);
  return did.slice(prefix.length);
}

/** Test-only helper: the raw 32-byte key behind a multibase public key. */
export function rawPublicKey(publicKey: string): Uint8Array {
  return decodePublicKey(publicKey);
}
