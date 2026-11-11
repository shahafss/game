import { describe, it, expect } from "vitest"
import { existsSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import sharp from "sharp"
import {
  CARD_ICON_CELL_PX,
  CARD_ICON_COLUMNS,
  CARD_ICON_GUTTER_PX,
  CARD_ICON_KEYS,
  CARD_ICON_ROWS,
} from "@/assets/cardIcons/layout"
import { SKILL_DEFINITIONS } from "@/data/skills.catalog"

// Feature 030 (T003, spec FR-023, SC-004): the shipped card icon sheet and its key list.
//
// The default test environment is used (not "node"): tests/setup.ts needs a window.

const ASSET_DIR = join(import.meta.dirname, "../../../src/assets/cardIcons")
const SHEET = join(ASSET_DIR, "card-icons.webp")
const BUDGET_BYTES = 102_400

describe("card icon sheet", () => {
  it("exists and stays within the byte budget", () => {
    expect(existsSync(SHEET)).toBe(true)
    expect(statSync(SHEET).size).toBeLessThanOrEqual(BUDGET_BYTES)
  })

  it("is 920 x 392 px (7 x 3 cells of 128 px with a 4 px gutter)", async () => {
    const meta = await sharp(SHEET).metadata()
    expect(meta.width).toBe(920)
    expect(meta.height).toBe(392)
    const step = CARD_ICON_CELL_PX + CARD_ICON_GUTTER_PX
    expect(CARD_ICON_COLUMNS * step - CARD_ICON_GUTTER_PX).toBe(meta.width)
    expect(CARD_ICON_ROWS * step - CARD_ICON_GUTTER_PX).toBe(meta.height)
  })

  it("has a SOURCES.md next to it", () => {
    expect(existsSync(join(ASSET_DIR, "SOURCES.md"))).toBe(true)
  })

  it("fills the grid exactly", () => {
    expect(CARD_ICON_KEYS).toHaveLength(CARD_ICON_COLUMNS * CARD_ICON_ROWS)
  })
})

describe("CARD_ICON_KEYS", () => {
  it("has an icon for every active, its Mega, every passive and both fallbacks", () => {
    const actives = SKILL_DEFINITIONS.filter((definition) => definition.kind === "active")
    const passives = SKILL_DEFINITIONS.filter((definition) => definition.kind === "passive")
    expect(actives).toHaveLength(6)
    expect(passives).toHaveLength(7)
    const expected = [
      ...actives.map((definition) => definition.cardKey),
      ...actives.map((definition) => `${definition.cardKey}_mega`),
      ...passives.map((definition) => definition.cardKey),
      "fallback_heal",
      "fallback_gold",
    ]
    expect([...CARD_ICON_KEYS]).toEqual(expected)
  })

  it("has no duplicate", () => {
    expect(new Set(CARD_ICON_KEYS).size).toBe(CARD_ICON_KEYS.length)
  })
})

describe("src/assets/cardIcons folder", () => {
  it("holds exactly the sheet, layout.ts, index.ts and SOURCES.md", () => {
    expect(readdirSync(ASSET_DIR).sort()).toEqual([
      "SOURCES.md",
      "card-icons.webp",
      "index.ts",
      "layout.ts",
    ])
  })

  it("index.ts exports only CARD_ICON_SHEET_URL", async () => {
    const module = await import("@/assets/cardIcons")
    expect(Object.keys(module)).toEqual(["CARD_ICON_SHEET_URL"])
    expect(typeof module.CARD_ICON_SHEET_URL).toBe("string")
  })
})
