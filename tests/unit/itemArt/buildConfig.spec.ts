import { describe, it, expect } from "vitest"
import { listItemBases, GEAR_THEME_HERO } from "@/data/items.catalog"
import { lookForItem, CHARACTER_IDS, HERO_FACE_LOOK, LOOKS_WITHOUT_FACE } from "@/heroArt/looks"
import { ICON_RIG_SLOTS, ITEM_ART_KEYS } from "@/itemArt/art"
import {
  PACK_FOLDERS,
  BARE_PACK_FOLDER,
  MAGICIAN_PACK_FOLDER,
  HERO_PACK,
  imagePath,
  packOfCharacter,
} from "../../../scripts/hero-art/config.ts"
import {
  ARMOR_ICONS,
  CURRENCY_SOURCES,
  GEM_SOURCES,
  GLOVES_OVERLAP,
  HEAL_SOURCES,
  ICON_PADDING,
  ITEM_ART_BUILD_KEYS,
  ITEM_PACK_FOLDERS,
  JEWELRY_SOURCES,
  LOBBY_BUDGET_BYTES,
  LOBBY_ICON_PX,
  LOOT_TEXTURE_PX,
  MIRRORED_FACE_LOOK,
  MIRRORED_ICON_RIG_SLOTS,
  MIRRORED_LOOKS_WITHOUT_FACE,
  RUN_BUDGET_BYTES,
  RUN_ICON_PADDING,
  SCROLL_RANK_TINT,
  SCROLL_SOURCE,
  WEAPON_ICONS,
  checkItemPackInputs,
} from "../../../scripts/item-art/config.ts"

// Feature 025 (T006; contracts/build-script.md "Pure parts", data-model.md "Build-side entities";
// research R2, R6, R13): the build's tables and its input check. No file is read.

const DIR = "/packs"

function allPaths(): Set<string> {
  const paths = new Set<string>()
  for (const folder of [
    ...Object.values(PACK_FOLDERS),
    BARE_PACK_FOLDER,
    MAGICIAN_PACK_FOLDER,
    ...Object.values(ITEM_PACK_FOLDERS),
  ]) {
    paths.add(`${DIR}/${folder}`)
  }
  for (const source of [
    ...JEWELRY_SOURCES,
    ...GEM_SOURCES,
    ...CURRENCY_SOURCES,
    ...HEAL_SOURCES,
    SCROLL_SOURCE,
  ]) {
    paths.add(`${DIR}/${source.packFolder}/${source.file}`)
  }
  for (const icon of ARMOR_ICONS) {
    for (const rigSlot of ICON_RIG_SLOTS[icon.slot]) {
      const character = rigSlot === "Face" ? MIRRORED_FACE_LOOK[icon.hero] : icon.look
      const image = rigSlot === "Face" ? "Face_01" : rigSlot
      paths.add(imagePath(DIR, character, image))
    }
  }
  return paths
}

describe("build keys", () => {
  it("equal the client's ITEM_ART_KEYS, same set and order", () => {
    expect([...ITEM_ART_BUILD_KEYS]).toEqual([...ITEM_ART_KEYS])
  })
})

describe("ARMOR_ICONS", () => {
  it("has 36 entries, one per look and slot, in the client's order", () => {
    expect(ARMOR_ICONS).toHaveLength(36)
    expect(ARMOR_ICONS.map((icon) => icon.key)).toEqual(ITEM_ART_KEYS.slice(0, 36))
    expect(ARMOR_ICONS.map((icon) => icon.look)).toEqual(
      CHARACTER_IDS.flatMap((look) => [look, look, look, look])
    )
  })

  it("agrees on key, look and slot", () => {
    for (const icon of ARMOR_ICONS) expect(icon.key).toBe(`${icon.look}-${icon.slot}`)
  })

  it("poses each icon with the hero of the look's pack (HERO_PACK)", () => {
    for (const icon of ARMOR_ICONS) {
      expect(HERO_PACK[icon.hero]).toBe(packOfCharacter(icon.look))
    }
  })

  it("poses each catalog base's icons with the hero of its theme (GEAR_THEME_HERO)", () => {
    const icons = new Map(ARMOR_ICONS.map((icon) => [icon.key, icon]))
    for (const base of listItemBases()) {
      if (!base.theme) continue
      for (const rarity of ["common", "rare", "epic"] as const) {
        const icon = icons.get(`${lookForItem(base.baseId, rarity)}-${base.slot}` as never)
        expect(icon?.hero, base.baseId).toBe(GEAR_THEME_HERO[base.theme])
      }
    }
  })
})

describe("mirrored tables", () => {
  it("MIRRORED_ICON_RIG_SLOTS equals ICON_RIG_SLOTS value by value", () => {
    expect(MIRRORED_ICON_RIG_SLOTS).toEqual(ICON_RIG_SLOTS)
  })

  it("MIRRORED_FACE_LOOK equals HERO_FACE_LOOK per hero", () => {
    expect(MIRRORED_FACE_LOOK).toEqual(HERO_FACE_LOOK)
  })

  it("MIRRORED_LOOKS_WITHOUT_FACE equals LOOKS_WITHOUT_FACE", () => {
    expect([...MIRRORED_LOOKS_WITHOUT_FACE].sort()).toEqual([...LOOKS_WITHOUT_FACE].sort())
  })
})

describe("sources (T005's answers)", () => {
  const jewelryFolder = "craftpix-net-991553-50-rpg-jewelry-icons"
  const gemsFolder = "craftpix-net-668473-rpg-gems-icons-pack"
  const scrollFolder = "craftpix-net-435936-scroll-rpg-icons"
  const coinsFolder = "craftpix-net-606038-100-rpg-game-icons"

  it("names the four new pack folders", () => {
    expect(ITEM_PACK_FOLDERS).toEqual({
      jewelry: jewelryFolder,
      gems: gemsFolder,
      scrolls: scrollFolder,
      coins: coinsFolder,
    })
  })

  it("holds the six jewelry files", () => {
    expect(JEWELRY_SOURCES).toEqual([
      { key: "dex_ring", packFolder: jewelryFolder, file: "PNG/without background/6.png" },
      { key: "might_ring", packFolder: jewelryFolder, file: "PNG/without background/10.png" },
      { key: "reach_ring", packFolder: jewelryFolder, file: "PNG/without background/11.png" },
      { key: "dex_amulet", packFolder: jewelryFolder, file: "PNG/without background/21.png" },
      { key: "vitality_amulet", packFolder: jewelryFolder, file: "PNG/without background/27.png" },
      { key: "fury_amulet", packFolder: jewelryFolder, file: "PNG/without background/32.png" },
    ])
  })

  it("holds the two gem files", () => {
    expect(GEM_SOURCES).toEqual([
      { key: "enhancement_stone", packFolder: gemsFolder, file: "PNG/16.png" },
      { key: "purity_stone", packFolder: gemsFolder, file: "PNG/27.png" },
    ])
  })

  it("holds the gold pile and diamond files (feature 037)", () => {
    expect(CURRENCY_SOURCES).toEqual([
      { key: "gold_pile", packFolder: coinsFolder, file: "PNG/without background/4.png" },
      { key: "diamond", packFolder: gemsFolder, file: "PNG/3.png" },
    ])
  })

  it("holds the elixir file; the meat has none, the build draws it (feature 043)", () => {
    expect(HEAL_SOURCES).toEqual([
      { key: "elixir", packFolder: coinsFolder, file: "PNG/without background/62.png" },
    ])
  })

  it("holds the one scroll file and the four rank tints, Low without a tint", () => {
    expect(SCROLL_SOURCE).toEqual({ packFolder: scrollFolder, file: "PNG/shadow/10.png" })
    expect(SCROLL_RANK_TINT).toEqual({
      scroll_low: null,
      scroll_medium: "#5b92c4",
      scroll_high: "#a876d8",
      scroll_highest: "#e8a23a",
    })
  })

  it("holds the three weapon files", () => {
    expect(WEAPON_ICONS).toEqual([
      { key: "dex_sword", file: "src/assets/items/dex_sword.png" },
      { key: "dex_bow", file: "src/assets/items/dex_bow.png" },
      { key: "dex_staff", file: "src/assets/items/dex_staff.png" },
    ])
  })
})

describe("sizes and budgets", () => {
  it("match data-model.md", () => {
    expect(LOBBY_ICON_PX).toBe(128)
    expect(LOOT_TEXTURE_PX).toBe(56)
    expect(ICON_PADDING).toBe(0.06)
    expect(RUN_ICON_PADDING).toBe(0)
    expect(GLOVES_OVERLAP).toBe(0.15)
    expect(LOBBY_BUDGET_BYTES).toBe(614_400)
    expect(RUN_BUDGET_BYTES).toBe(153_600)
  })
})

describe("checkItemPackInputs", () => {
  it("fails for an unset or empty HERO_PACKS_DIR, naming the variable and every pack folder", () => {
    for (const env of [{}, { HERO_PACKS_DIR: "" }]) {
      const result = checkItemPackInputs(env, () => true)
      expect(result.ok).toBe(false)
      if (result.ok) return
      expect(result.error).toContain("HERO_PACKS_DIR")
      for (const folder of [
        ...Object.values(PACK_FOLDERS),
        BARE_PACK_FOLDER,
        MAGICIAN_PACK_FOLDER,
        ...Object.values(ITEM_PACK_FOLDERS),
      ]) {
        expect(result.error).toContain(folder)
      }
    }
  })

  it("passes when every folder and file exists", () => {
    const present = allPaths()
    const result = checkItemPackInputs({ HERO_PACKS_DIR: DIR }, (path) => present.has(path))
    expect(result).toEqual({ ok: true, packsDir: DIR })
  })

  it("reports each missing pack folder once, by name", () => {
    for (const folder of Object.values(ITEM_PACK_FOLDERS)) {
      const present = allPaths()
      present.delete(`${DIR}/${folder}`)
      const result = checkItemPackInputs({ HERO_PACKS_DIR: DIR }, (path) => present.has(path))
      expect(result.ok).toBe(false)
      if (result.ok) return
      expect(result.error.split(folder).length - 1).toBe(1)
    }
    const present = allPaths()
    present.delete(`${DIR}/${PACK_FOLDERS.knight}`)
    const result = checkItemPackInputs({ HERO_PACKS_DIR: DIR }, (path) => present.has(path))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.split(PACK_FOLDERS.knight).length - 1).toBe(1)
  })

  it("reports each missing source file", () => {
    const present = allPaths()
    const missing = [JEWELRY_SOURCES[2], GEM_SOURCES[1], SCROLL_SOURCE]
    for (const source of missing) present.delete(`${DIR}/${source.packFolder}/${source.file}`)
    const result = checkItemPackInputs({ HERO_PACKS_DIR: DIR }, (path) => present.has(path))
    expect(result.ok).toBe(false)
    if (result.ok) return
    for (const source of missing) expect(result.error).toContain(source.file)
    expect(result.error).not.toContain(JEWELRY_SOURCES[0].file)
  })

  it("reports a missing hero part image", () => {
    const present = allPaths()
    const missing = imagePath(DIR, "knight2", "Left_Hand")
    present.delete(missing)
    const result = checkItemPackInputs({ HERO_PACKS_DIR: DIR }, (path) => present.has(path))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain(missing)
  })
})
