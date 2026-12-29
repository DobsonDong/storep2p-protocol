/**
 * Errors thrown by the protocol kernel.
 *
 * Every error carries a stable `code` so that implementations can map it to
 * transport-level error codes and clients can branch on it without parsing
 * messages.
 */
export type ProtocolErrorCode =
  | "SCHEMA_INVALID"
  | "HASH_MISMATCH"
  | "SIGNATURE_INVALID"
  | "TRANSITION_INVALID"
  | "ACTOR_NOT_ALLOWED"
  | "CHAIN_BROKEN"
  | "REPLAY"
  | "MANDATE_INVALID"
  | "MANDATE_OUT_OF_SCOPE";

export class ProtocolError extends Error {
  readonly code: ProtocolErrorCode;
  readonly details: unknown;

  constructor(code: ProtocolErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "ProtocolError";
    this.code = code;
    this.details = details;
  }
}
