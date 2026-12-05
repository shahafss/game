// Item art keys (feature 025, contracts/item-art-module.md "art.ts"; research R1, R2). Pure: shared
// by Phaser (ground drops) and Vue (tiles). Called when a drop spawns or a tile's item changes,
// never per frame.

import { getItemBase } from "@/data/items.catalog"
import { MATERIAL_IDS } from "@/data/materials.config"
import { CHARACTER_IDS, lookForItem } from "@/heroArt/looks"
import type { RigSlot } from "@/types/heroArt"
import type { Rarity } from "@/types/item"
import type { ArmorIconKey, ArmorLikeSlot, DropCurrency, ItemArtKey } from "@/types/itemArt"
import type { MaterialId } from "@/types/material"

const ARMOR_LIKE_SLOTS: readonly ArmorLikeSlot[] = ["helmet", "armor", "gloves", "boots"]

// The parts an armor-like icon is drawn from (research R2). Apart from the helmet's Face, each list
// is the set of rig slots the hero's look of that equip slot fills (checked by a test); the build
// mirrors this table in scripts/item-art/config.ts.
export const ICON_RIG_SLOTS: Readonly<Record<ArmorLikeSlot, readonly RigSlot[]>> = {
  armor: ["Body", "Left_Arm", "Right_Arm"],
  helmet: ["Head", "Face"],
  gloves: ["Left_Hand", "Right_Hand"],
  boots: ["Left_Leg", "Right_Leg"],
}

const WEAPON_KEYS: readonly ItemArtKey[] = ["dex_sword", "dex_bow", "dex_staff"]
const JEWELRY_KEYS: readonly ItemArtKey[] = [
  "dex_ring",
  "might_ring",
  "reach_ring",
  "dex_amulet",
  "vitality_amulet",
  "fury_amulet",
]

// All 56 keys in a fixed order: the armor-like ones by look then slot, the weapons, the jewelry,
// the materials, the gold pile and the diamond, the meat and the elixir of a heal pickup, the fallback. It is the build's output list.
export const ITEM_ART_KEYS: readonly ItemArtKey[] = [
  ...CHARACTER_IDS.flatMap((look) =>
    ARMOR_LIKE_SLOTS.map((slot): ArmorIconKey => `${look}-${slot}`)
  ),
  ...WEAPON_KEYS,
  ...JEWELRY_KEYS,
  ...MATERIAL_IDS,
  "gold_pile",
  "diamond",
  "meat",
  "elixir",
  "fallback",
]

const KNOWN_KEYS: ReadonlySet<string> = new Set<string>(ITEM_ART_KEYS)
const NON_ARMOR_KEYS: ReadonlySet<string> = new Set<string>([...WEAPON_KEYS, ...JEWELRY_KEYS])

export function isItemArtKey(value: string): value is ItemArtKey {
  return KNOWN_KEYS.has(value)
}

// The picture of an item: the look the hero shows with it equipped, joined with its slot, for
// armor-like gear; the base id for a weapon, ring or amulet; "fallback" for anything else.
export function itemArtKey(baseId: string, rarity: Rarity): ItemArtKey {
  const base = getItemBase(baseId)
  if (!base) return "fallback"
  if (base.slot === "weapon" || base.slot === "ring" || base.slot === "amulet") {
    return NON_ARMOR_KEYS.has(baseId) ? (baseId as ItemArtKey) : "fallback"
  }
  const look = lookForItem(baseId, rarity)
  if (look === null) return "fallback"
  const key = `${look}-${base.slot}`
  return isItemArtKey(key) ? key : "fallback"
}

export function materialArtKey(material: MaterialId): ItemArtKey {
  return material
}

// The picture of a chest's gold pile or diamond (feature 037).
export function currencyArtKey(currency: DropCurrency): ItemArtKey {
  return currency === "gold" ? "gold_pile" : "diamond"
}
