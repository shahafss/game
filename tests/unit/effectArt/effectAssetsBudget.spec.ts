import { describe, it, expect } from "vitest"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"

// Feature 018 (T005, spec FR-022, SC-006): the shipped effects assets stay under 256 KB (WebP
// bytes plus the gzipped size of the JSON file, as the hero budget counts them).
//
// The default test environment is used (not "node"): tests/setup.ts needs a window.

const BUDGET_BYTES = 262_144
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

  it("stays at or under 256 KB (WebP bytes + gzipped JSON)", () => {
    const total = EXPECTED_FILES.reduce((sum, fileName) => sum + transferBytes(fileName), 0)
    expect(total).toBeLessThanOrEqual(BUDGET_BYTES)
  })

  it("lists the frames lightning/0 to lightning/5 and points at the WebP", () => {
    const atlas = JSON.parse(readFileSync(join(ASSET_DIR, "effects-atlas.json"), "utf8")) as {
      frames: Record<string, unknown>
      meta: { image: string }
    }
    expect(Object.keys(atlas.frames).sort()).toEqual(
      [0, 1, 2, 3, 4, 5].map((index) => `lightning/${index}`)
    )
    expect(atlas.meta.image).toBe("effects-atlas.webp")
  })
})
