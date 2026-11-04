import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  PACK_FOLDERS,
  BARE_PACK_FOLDER,
  MAGICIAN_PACK_FOLDER,
} from "../../../scripts/hero-art/config.ts"
import { ITEM_PACK_FOLDERS, WEAPON_ICONS } from "../../../scripts/item-art/config.ts"

// Feature 025 (T009, FR-009): the hand-written source record names every pack and the weapons.
const text = readFileSync(join(import.meta.dirname, "../../../src/assets/items/SOURCES.md"), "utf8")

describe("src/assets/items/SOURCES.md", () => {
  it("names every pack folder the item build reads", () => {
    const folders = [
      ...Object.values(PACK_FOLDERS),
      BARE_PACK_FOLDER,
      MAGICIAN_PACK_FOLDER,
      ...Object.values(ITEM_PACK_FOLDERS),
    ]
    for (const folder of folders) expect(text, folder).toContain(folder)
  })

  it('marks each weapon file "source unknown, to be replaced"', () => {
    for (const weapon of WEAPON_ICONS) {
      const fileName = weapon.file.split("/").pop() as string
      const row = text.split("\n").find((line) => line.includes(`\`${fileName}\``))
      expect(row, fileName).toBeDefined()
      expect(row).toContain("source unknown, to be replaced")
    }
  })
})
