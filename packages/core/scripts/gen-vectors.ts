/**
 * Regenerate the conformance test vectors.
 *
 *   npm run vectors
 *
 * The output is deterministic: re-running on any machine with the same Node
 * major version must produce a byte-identical file (Ed25519 signatures are
 * deterministic, and every seed and timestamp is fixed).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildVectors } from "./build-vectors.ts";

const here = dirname(fileURLToPath(import.meta.url));
const target = join(here, "..", "test", "vectors", "vectors.v0.json");
mkdirSync(dirname(target), { recursive: true });

const json = `${JSON.stringify(buildVectors(), null, 2)}\n`;

let previous: string | undefined;
try {
  previous = readFileSync(target, "utf8");
} catch {
  // first run
}

writeFileSync(target, json);
console.log(previous === json ? `unchanged: ${target}` : `written:   ${target}`);
