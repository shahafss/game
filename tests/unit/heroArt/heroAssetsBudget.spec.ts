import { describe, it, expect } from "vitest"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"

// Feature 017 (T009, research R14, FR-032): the shipped hero assets stay under 1 MB (WebP bytes
// plus the gzipped size of every JSON file, as a server would send them).
//
// The default test environment is used (not "node"): tests/setup.ts needs a window.

const BUDGET_BYTES = 1_048_576
const ASSET_DIR = join(import.meta.dirname, "../../../src/assets/heroes")
const EXPECTED_FILES = [
  "warrior.rig.json",
  "archer.rig.json",
  "mage.rig.json",
  "parts.json",
  "run-atlas.webp",
  "run-atlas.json",
  "lobby-atlas.webp",
  "lobby-atlas.json",
]

function transferBytes(fileName: string): number {
  const path = join(ASSET_DIR, fileName)
  return fileName.endsWith(".json") ? gzipSync(readFileSync(path)).length : statSync(path).size
}

describe("hero assets budget", () => {
  it("ships the 8 expected files (feature 017: art source change adds parts.json, R19.8b)", () => {
    for (const fileName of EXPECTED_FILES) {
      expect(existsSync(join(ASSET_DIR, fileName)), fileName).toBe(true)
    }
  })

  it("has no WebP or JSON file besides the expected ones", () => {
    const shipped = readdirSync(ASSET_DIR).filter((file) => /\.(webp|json)$/.test(file))
    expect(shipped.sort()).toEqual([...EXPECTED_FILES].sort())
  })

  it("stays under 1 MB (WebP bytes + gzipped JSON)", () => {
    const sizes = EXPECTED_FILES.map((fileName) => ({ fileName, bytes: transferBytes(fileName) }))
    const total = sizes.reduce((sum, entry) => sum + entry.bytes, 0)
    const lines = sizes.map(
      (entry) =>
        `${entry.fileName}: ${entry.bytes} bytes (${((entry.bytes / total) * 100).toFixed(1)}%)`
    )
    console.log(`${lines.join("\n")}\ntotal: ${total} of ${BUDGET_BYTES} bytes`)
    expect(total).toBeLessThanOrEqual(BUDGET_BYTES)
  })

  // feature 027: the skill clips are in the right heroes' rigs only
  it("ships JumpStart and JumpLoop in the warrior rig, Throwing in the archer rig, none in the mage rig", () => {
    const clipsOfFile = (fileName: string): Record<string, { loop: boolean }> =>
      (
        JSON.parse(readFileSync(join(ASSET_DIR, fileName), "utf8")) as {
          clips: Record<string, { loop: boolean }>
        }
      ).clips
    const warrior = clipsOfFile("warrior.rig.json")
    expect(warrior.JumpStart?.loop).toBe(false)
    expect(warrior.JumpLoop?.loop).toBe(true)
    expect(warrior.Throwing).toBeUndefined()
    const archer = clipsOfFile("archer.rig.json")
    expect(archer.Throwing?.loop).toBe(false)
    expect(archer.JumpStart).toBeUndefined()
    expect(archer.JumpLoop).toBeUndefined()
    const mage = clipsOfFile("mage.rig.json")
    expect(mage.Throwing).toBeUndefined()
    expect(mage.JumpStart).toBeUndefined()
    expect(mage.JumpLoop).toBeUndefined()
  })
})
