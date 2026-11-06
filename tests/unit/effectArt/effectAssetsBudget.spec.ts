import { describe, it, expect } from "vitest"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"

// Feature 018 (T005, spec FR-022, SC-006): the shipped effects assets stay under 256 KB (WebP
// bytes plus the gzipped size of the JSON file, as the hero budget counts them).
//
// The default test environment is used (not "node"): tests/setup.ts needs a window.

// feature 027: 512 KB (was 256 KB) for voidBlast, groundHit and earthSpike
const BUDGET_BYTES = 524_288
const ASSET_DIR = join(import.meta.dirname, "../../../src/assets/effects")
const EXPECTED_FILES = ["effects-atlas.webp", "effects-atlas.json"]

function transferBytes(fileName: string): number {
  const path = join(ASSET_DIR, fileName)
  return fileName.endsWith(".json") ? gzipSync(readFileSync(path)).length : statSync(path).size
}

describe("effects assets budget", () => {
  it("ships the 2 expected files", () => {
    for (const fileName of EXPECTED_FILES) {
      expect(existsSync(join(ASSET_DIR, fileName)), fileName).toBe(true)
    }
  })

  it("has no WebP or JSON file besides the expected ones", () => {
    const shipped = readdirSync(ASSET_DIR).filter((file) => /\.(webp|json)$/.test(file))
    expect(shipped.sort()).toEqual([...EXPECTED_FILES].sort())
  })

  it("stays at or under 512 KB (WebP bytes + gzipped JSON)", () => {
    const total = EXPECTED_FILES.reduce((sum, fileName) => sum + transferBytes(fileName), 0)
    expect(total).toBeLessThanOrEqual(BUDGET_BYTES)
  })

  // feature 019: the atlas also holds the arrow and the blood splash; feature 023: the fire slash
  it("lists exactly the 69 frames (lightning, arrow, blood, slash and feature 027 effects) and points at the WebP", () => {
    const atlas = JSON.parse(readFileSync(join(ASSET_DIR, "effects-atlas.json"), "utf8")) as {
      frames: Record<string, unknown>
      meta: { image: string }
    }
    const expectedFrames = [
      ...[0, 1, 2, 3, 4, 5].map((index) => `lightning/${index}`),
      "arrow/0",
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((index) => `blood/${index}`),
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((index) => `slash/${index}`),
      // feature 027
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((index) => `voidBlast/${index}`),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((index) => `groundHit/${index}`),
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((index) => `earthSpike/${index}`),
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((index) => `manaShield/${index}`),
    ]
    expect(expectedFrames).toHaveLength(69)
    expect(Object.keys(atlas.frames).sort()).toEqual(expectedFrames.sort())
    expect(atlas.meta.image).toBe("effects-atlas.webp")
  })
})
