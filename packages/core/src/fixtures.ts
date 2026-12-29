import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { JsonSchema } from "./schema.ts";
import type { CommitmentBody } from "./commitment.ts";

/**
 * Loaders for the canonical schemas and examples that live at the repository
 * root. The kernel never embeds a copy: what it validates against is exactly
 * what `/schemas` says, so a schema change is picked up by the next test run.
 */
const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(here, "..", "..", "..");

function readJson<T>(...segments: string[]): T {
  return JSON.parse(readFileSync(join(REPO_ROOT, ...segments), "utf8")) as T;
}

export function commitmentSchema(): JsonSchema {
  return readJson<JsonSchema>("schemas", "commitment.schema.json");
}

export function eventSchema(): JsonSchema {
  return readJson<JsonSchema>("schemas", "event.schema.json");
}

export function exampleCommitment(): CommitmentBody {
  return readJson<CommitmentBody>("examples", "commitment-coffee-shop.json");
}

export function exampleEvents(): unknown[] {
  return readJson<unknown[]>("examples", "events-coffee-shop.json");
}
