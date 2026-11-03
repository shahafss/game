import { describe, it, expect } from "vitest"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"

// Feature 022 (T002; FR-013, SC-003; research R9): the Sunlit Meadow's four built files are never
// rebuilt by slice C. The SHA-256 of each committed file was recorded before anything else
// changed; a rebuild (or a different encoder) would change the hash. The default test environment
// is used (not "node"): tests/setup.ts needs a window.

const MEADOW_DIR = join(import.meta.dirname, "../../../src/assets/stages/sunlitMeadow")

const MEADOW_FILE_HASHES: Readonly<Record<string, string>> = {
  "ground.webp": "593c74b2003e39677e85d9b7e436a583067c3c2392d4ede80c8fcc3765b67565",
  "edge.webp": "7f112c2859bf841cbb22fe49d55105bd329a4d3794958a5200e9781c5129fd6e",
  "props-atlas.webp": "6be14666f5b2de9e0ba019684980cb5d1465b53161b4dd99153425ac25cc6eab",
  "props-atlas.json": "8700e3a200a78610444294cc30ae8b8ec9203bceca3a5ed43954de6d38bab71b",
}

describe("the Sunlit Meadow's built files", () => {
  it.each(Object.entries(MEADOW_FILE_HASHES))("keep the committed bytes of %s", (name, hash) => {
    const bytes = readFileSync(join(MEADOW_DIR, name))
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(hash)
  })
})
