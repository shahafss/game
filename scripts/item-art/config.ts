// Build configuration of the item art (feature 025, contracts/build-script.md, data-model.md
// "Build-side entities"). Plain constants only. Relative imports only: the scripts cannot use the
// "@/" alias, so the tables shared with src/itemArt/art.ts and src/heroArt/looks.ts are mirrored
// here and compared value by value in tests/unit/itemArt/buildConfig.spec.ts.

import type {
  CharacterId,
  GearCharacterId,
  HeroId,
  PackId,
  RigSlot,
} from "../../src/types/heroArt.ts"
import {
  BARE_PACK_FOLDER,
  CHARACTER_IDS,
  MAGICIAN_PACK_FOLDER,
  PACK_FOLDERS,
  imagePath,
  packOfCharacter,
} from "../hero-art/config.ts"

export type ArmorSlot = "helmet" | "armor" | "gloves" | "boots"
export type ScrollMaterial = "scroll_low" | "scroll_medium" | "scroll_high" | "scroll_highest"

export const ARMOR_SLOTS: readonly ArmorSlot[] = ["helmet", "armor", "gloves", "boots"]

// ---------------------------------------------------------------- mirrored tables

// Mirror of ICON_RIG_SLOTS in src/itemArt/art.ts.
export const MIRRORED_ICON_RIG_SLOTS: Readonly<Record<ArmorSlot, readonly RigSlot[]>> = {
  armor: ["Body", "Left_Arm", "Right_Arm"],
  helmet: ["Head", "Face"],
  gloves: ["Left_Hand", "Right_Hand"],
  boots: ["Left_Leg", "Right_Leg"],
}

// Mirror of HERO_FACE_LOOK in src/heroArt/looks.ts.
export const MIRRORED_FACE_LOOK: Readonly<Record<HeroId, CharacterId>> = {
  warrior: "barbarian",
  archer: "archerGuy",
  mage: "magician2",
}

// Mirror of LOOKS_WITHOUT_FACE in src/heroArt/looks.ts.
export const MIRRORED_LOOKS_WITHOUT_FACE: ReadonlySet<CharacterId> = new Set<CharacterId>([
  "knight3",
])

// ---------------------------------------------------------------- the pictures

// The hero whose rig poses a pack's parts (the theme's hero: plate, leather, cloth).
const HERO_OF_PACK: Readonly<Record<PackId, HeroId>> = {
  knight: "warrior",
  archer: "archer",
  shaman: "mage",
}

export interface ArmorIcon {
  key: string
  look: GearCharacterId
  slot: ArmorSlot
  // The hero whose Idle frame 0 poses the parts
  hero: HeroId
}

// The 36 armor-like pictures, by look then slot (the order of ITEM_ART_KEYS).
export const ARMOR_ICONS: readonly ArmorIcon[] = CHARACTER_IDS.flatMap((look) =>
  ARMOR_SLOTS.map(
    (slot): ArmorIcon => ({
      key: `${look}-${slot}`,
      look,
      slot,
      hero: HERO_OF_PACK[packOfCharacter(look)],
    })
  )
)

export interface WeaponIcon {
  key: string
  // Relative to the project root
  file: string
}

export const WEAPON_ICONS: readonly WeaponIcon[] = [
  { key: "dex_sword", file: "src/assets/items/dex_sword.png" },
  { key: "dex_bow", file: "src/assets/items/dex_bow.png" },
  { key: "dex_staff", file: "src/assets/items/dex_staff.png" },
]

// The four new CraftPix packs (folder names inside HERO_PACKS_DIR).
export const ITEM_PACK_FOLDERS = {
  jewelry: "craftpix-net-991553-50-rpg-jewelry-icons",
  gems: "craftpix-net-668473-rpg-gems-icons-pack",
  scrolls: "craftpix-net-435936-scroll-rpg-icons",
  coins: "craftpix-net-606038-100-rpg-game-icons",
} as const

export interface PackPicture {
  key: string
  packFolder: string
  // Relative to the pack folder
  file: string
}

// The user's choice (research R5, T005): rings and amulets in catalog order.
const jewelry = (key: string, fileNumber: number): PackPicture => ({
  key,
  packFolder: ITEM_PACK_FOLDERS.jewelry,
  file: `PNG/without background/${fileNumber}.png`,
})

export const JEWELRY_SOURCES: readonly PackPicture[] = [
  jewelry("dex_ring", 6),
  jewelry("might_ring", 10),
  jewelry("reach_ring", 11),
  jewelry("dex_amulet", 21),
  jewelry("vitality_amulet", 27),
  jewelry("fury_amulet", 32),
]

export const GEM_SOURCES: readonly PackPicture[] = [
  { key: "enhancement_stone", packFolder: ITEM_PACK_FOLDERS.gems, file: "PNG/16.png" },
  { key: "purity_stone", packFolder: ITEM_PACK_FOLDERS.gems, file: "PNG/27.png" },
]

// The gold pile and the diamond of a chest's pieces (feature 037, research R8).
export const CURRENCY_SOURCES: readonly PackPicture[] = [
  {
    key: "gold_pile",
    packFolder: ITEM_PACK_FOLDERS.coins,
    file: "PNG/without background/4.png",
  },
  { key: "diamond", packFolder: ITEM_PACK_FOLDERS.gems, file: "PNG/3.png" },
]

// The elixir of a heal pickup (feature 043, research R10). The meat has no source file: the build
// draws it from an inline SVG.
export const HEAL_SOURCES: readonly PackPicture[] = [
  {
    key: "elixir",
    packFolder: ITEM_PACK_FOLDERS.coins,
    file: "PNG/without background/62.png",
  },
]

// The one scroll picture; each rank is it tinted (research R6).
export const SCROLL_SOURCE = {
  packFolder: ITEM_PACK_FOLDERS.scrolls,
  file: "PNG/shadow/10.png",
} as const

export const SCROLL_RANK_TINT: Readonly<Record<ScrollMaterial, string | null>> = {
  scroll_low: null,
  scroll_medium: "#5b92c4",
  scroll_high: "#a876d8",
  scroll_highest: "#e8a23a",
}

export const SCROLL_MATERIALS: readonly ScrollMaterial[] = [
  "scroll_low",
  "scroll_medium",
  "scroll_high",
  "scroll_highest",
]

// Every key the build writes, in the order of ITEM_ART_KEYS in src/itemArt/art.ts (compared by a
// test; the script cannot import it).
export const ITEM_ART_BUILD_KEYS: readonly string[] = [
  ...ARMOR_ICONS.map((icon) => icon.key),
  ...WEAPON_ICONS.map((icon) => icon.key),
  ...JEWELRY_SOURCES.map((source) => source.key),
  ...SCROLL_MATERIALS,
  ...GEM_SOURCES.map((source) => source.key),
  ...CURRENCY_SOURCES.map((source) => source.key),
  "meat",
  ...HEAL_SOURCES.map((source) => source.key),
  "fallback",
]

// ---------------------------------------------------------------- sizes and budgets

export const LOBBY_ICON_PX = 128
export const LOOT_TEXTURE_PX = 56
// Empty margin on each side of a lobby icon, a fraction of the cell. The run atlas has none.
export const ICON_PADDING = 0.06
export const RUN_ICON_PADDING = 0
// Share of the narrower hand's width the two gloves overlap
export const GLOVES_OVERLAP = 0.15
export const LOBBY_BUDGET_BYTES = 614_400
export const RUN_BUDGET_BYTES = 153_600

export const ICONS_DIR = "src/assets/items/icons"
export const LOOT_ATLAS_NAME = "loot-atlas"
export const ITEMS_DIR = "src/assets/items"

// ---------------------------------------------------------------- input check

export type ItemPackInputCheck = { ok: true; packsDir: string } | { ok: false; error: string }

// Pure: `exists` is injected so the check is unit-tested without touching the disk. Checks the
// pack folders (each missing one once), the chosen jewelry, gem and scroll files, and every hero
// part image an icon draws.
export function checkItemPackInputs(
  env: Record<string, string | undefined>,
  exists: (path: string) => boolean
): ItemPackInputCheck {
  const packsDir = env.HERO_PACKS_DIR
  const heroFolders = [...Object.values(PACK_FOLDERS), BARE_PACK_FOLDER, MAGICIAN_PACK_FOLDER]
  const itemFolders = Object.values(ITEM_PACK_FOLDERS)
  if (!packsDir) {
    return {
      ok: false,
      error: [
        "HERO_PACKS_DIR is not set. Point it at the folder that holds the CraftPix packs:",
        ...[...heroFolders, ...itemFolders].map((folder) => `  ${folder}/`),
        "Example: HERO_PACKS_DIR=~/Downloads npm run item-art:build",
      ].join("\n"),
    }
  }
  const problems: string[] = []
  const missingFolders = new Set<string>()
  for (const folder of [...heroFolders, ...itemFolders]) {
    if (!exists(`${packsDir}/${folder}`)) {
      missingFolders.add(folder)
      problems.push(`Missing pack folder: ${packsDir}/${folder}`)
    }
  }
  // A file of a missing pack is not reported again: its folder already is
  for (const source of [...JEWELRY_SOURCES, ...GEM_SOURCES, ...CURRENCY_SOURCES, SCROLL_SOURCE]) {
    if (missingFolders.has(source.packFolder)) continue
    const path = `${packsDir}/${source.packFolder}/${source.file}`
    if (!exists(path)) problems.push(`Missing picture: ${path}`)
  }
  const reported = new Set<string>()
  for (const icon of ARMOR_ICONS) {
    for (const rigSlot of MIRRORED_ICON_RIG_SLOTS[icon.slot]) {
      const isFace = rigSlot === "Face"
      const character = isFace ? MIRRORED_FACE_LOOK[icon.hero] : icon.look
      const path = imagePath(packsDir, character, isFace ? "Face_01" : rigSlot)
      if (reported.has(path)) continue
      reported.add(path)
      if (!exists(path) && !isPackMissing(path, packsDir, missingFolders)) {
        problems.push(`Missing part image: ${path}`)
      }
    }
  }
  if (problems.length > 0) return { ok: false, error: problems.join("\n") }
  return { ok: true, packsDir }
}

function isPackMissing(path: string, packsDir: string, missing: ReadonlySet<string>): boolean {
  for (const folder of missing) if (path.startsWith(`${packsDir}/${folder}/`)) return true
  return false
}
