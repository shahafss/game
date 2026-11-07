import { describe, it, expect } from "vitest"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"

// Feature 028 (T010, spec FR-023, SC-006): the shipped skills atlas stays under 512 KB (WebP bytes
// plus the gzipped size of the JSON file, as the effects budget counts them).
//
// The default test environment is used (not "node"): tests/setup.ts needs a window.

const BUDGET_BYTES = 524_288
const ASSET_DIR = join(import.meta.dirname, "../../../src/assets/skills")
const EXPECTED_FILES = ["skills-atlas.webp", "skills-atlas.json"]

function transferBytes(fileName: string): number {
  const path = join(ASSET_DIR, fileName)
  return fileName.endsWith(".json") ? gzipSync(readFileSync(path)).length : statSync(path).size
}

function frameRange(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_unused, index) => `${prefix}/${index}`)
}

describe("skills assets budget", () => {
  it("ships the 2 expected files", () => {
    for (const fileName of EXPECTED_FILES) {
      expect(existsSync(join(ASSET_DIR, fileName)), fileName).toBe(true)
    }
  })

  it("has nothing in the folder besides the 2 files and SOURCES.md", () => {
    expect(readdirSync(ASSET_DIR).sort()).toEqual([...EXPECTED_FILES, "SOURCES.md"].sort())
  })

  it("stays at or under 512 KB (WebP bytes + gzipped JSON)", () => {
    const total = EXPECTED_FILES.reduce((sum, fileName) => sum + transferBytes(fileName), 0)
    expect(total).toBeLessThanOrEqual(BUDGET_BYTES)
  })

  it("lists exactly the 94 frames and points at the WebP", () => {
    const atlas = JSON.parse(readFileSync(join(ASSET_DIR, "skills-atlas.json"), "utf8")) as {
      frames: Record<string, unknown>
      meta: { image: string }
    }
    const expectedFrames = [
      "dagger/0",
      "daggerMega/0",
      ...frameRange("fireball", 8),
      ...frameRange("fireExplosion", 12),
      ...frameRange("fireballBurst", 14),
      ...frameRange("meteor", 12),
      "shuriken/0",
      "shurikenMega/0",
      "toxic/0",
      "toxicMega/0",
      ...frameRange("wind", 18),
      ...frameRange("typhoon", 12),
      ...frameRange("haloOrb", 12),
    ]
    expect(expectedFrames).toHaveLength(94)
    expect(Object.keys(atlas.frames).sort()).toEqual(expectedFrames.sort())
    expect(atlas.meta.image).toBe("skills-atlas.webp")
  })
})
