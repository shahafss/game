import { describe, it, expect } from "vitest"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"
import { ITEM_ART_KEYS } from "@/itemArt/art"

// Feature 025 (T008, FR-008, FR-024, SC-007): the committed item pictures stay within budget.
// Run `HERO_PACKS_DIR=~/Downloads npm run item-art:build` to produce them.
//
// The default test environment is used (not "node"): tests/setup.ts needs a window.

const ITEMS_DIR = join(import.meta.dirname, "../../../src/assets/items")
const ICONS_DIR = join(ITEMS_DIR, "icons")
const LOBBY_BUDGET_BYTES = 614_400
const RUN_BUDGET_BYTES = 153_600

describe("item assets budget", () => {
  it("has exactly one <key>.webp per art key in icons/ and nothing else", () => {
    expect(existsSync(ICONS_DIR)).toBe(true)
    expect(readdirSync(ICONS_DIR).sort()).toEqual(ITEM_ART_KEYS.map((key) => `${key}.webp`).sort())
  })

  it("keeps the lobby icons within 614 400 bytes in total", () => {
    const total = readdirSync(ICONS_DIR).reduce(
      (sum, fileName) => sum + statSync(join(ICONS_DIR, fileName)).size,
      0
    )
    console.log(`lobby icons: ${total} of ${LOBBY_BUDGET_BYTES} bytes`)
    expect(total).toBeLessThanOrEqual(LOBBY_BUDGET_BYTES)
  })

  it("has the 54 keys as loot atlas frames, each with sourceSize 56 x 56", () => {
    const atlas = JSON.parse(readFileSync(join(ITEMS_DIR, "loot-atlas.json"), "utf8")) as {
      frames: Record<string, { sourceSize: { w: number; h: number } }>
    }
    expect(Object.keys(atlas.frames).sort()).toEqual([...ITEM_ART_KEYS].sort())
    for (const key of ITEM_ART_KEYS) {
      expect(atlas.frames[key].sourceSize, key).toEqual({ w: 56, h: 56 })
    }
  })

  it("keeps the loot atlas (WebP + gzipped JSON) within 153 600 bytes", () => {
    const webp = statSync(join(ITEMS_DIR, "loot-atlas.webp")).size
    const json = gzipSync(readFileSync(join(ITEMS_DIR, "loot-atlas.json"))).length
    console.log(`loot atlas: ${webp + json} of ${RUN_BUDGET_BYTES} bytes`)
    expect(webp + json).toBeLessThanOrEqual(RUN_BUDGET_BYTES)
  })
})
