import { createHash } from "node:crypto";
import { ProtocolError } from "./errors.ts";
import { canonicalize } from "./jcs.ts";

/**
 * Hashing for content addressing.
 *
 * The spec calls for a dual stack: SM3 (Chinese national standard) alongside
 * SHA-256. This kernel ships SHA-256 only; SM3 plugs in behind the same
 * interface (`HashProvider`) so callers do not change.
 *
 * Hashes are carried on the wire as `<alg>:<hex>`, e.g.
 * `sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08`.
 */
export type HashAlg = "sha256" | "sm3";

export type HashProvider = (alg: HashAlg, data: Uint8Array) => string;

const sha256Provider: HashProvider = (alg, data) => {
  if (alg !== "sha256") {
    throw new ProtocolError(
      "SCHEMA_INVALID",
      `Hash algorithm ${alg} is not available in this build; register an SM3 provider via setHashProvider()`,
    );
  }
  return createHash("sha256").update(data).digest("hex");
};

let provider: HashProvider = sha256Provider;

/** Replace the hashing backend (e.g. to add SM3). */
export function setHashProvider(next: HashProvider): void {
  provider = next;
}

export function hashHex(alg: HashAlg, data: string | Uint8Array): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return provider(alg, bytes);
}

/** `<alg>:<hex>` — the wire format for every hash in the protocol. */
export function prefixedHash(alg: HashAlg, data: string | Uint8Array): string {
  return `${alg}:${hashHex(alg, data)}`;
}

/** Hash of the canonical (JCS) form of a JSON value. */
export function canonicalHash(alg: HashAlg, value: unknown): string {
  return prefixedHash(alg, canonicalize(value));
}

/** Compare two `<alg>:<hex>` strings in constant time. */
export function hashEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
