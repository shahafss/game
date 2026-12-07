// Aura colour and label of a ground drop (feature 025, contracts/item-art-module.md "aura.ts";
// FR-013, FR-017). Pure: shared by Phaser (the glow) and Vue (the label).

import { getItemBase } from "@/data/items.catalog"
import { MATERIALS } from "@/data/materials.config"
import { currencyArtKey, itemArtKey, materialArtKey } from "./art"
import { scrollRankRarity } from "@/data/materials.rules"
import { currencyAuraColor, materialPalette, rarityPalette } from "@/styles/tokens"
import type { Rarity } from "@/types/item"
import type { DropCurrency, GroundDropArt, ItemArtKey } from "@/types/itemArt"
import type { MaterialId } from "@/types/material"

const COMMON_LABEL_COLOR = rarityPalette.common.fg

const RARITY_AURA: Readonly<Record<Rarity, string | null>> = {
  common: null,
  uncommon: rarityPalette.uncommon.fg,
  rare: rarityPalette.rare.fg,
  epic: rarityPalette.epic.fg,
  legendary: rarityPalette.legendary.fg,
}

// The aura of every material, built once at module load.
const MATERIAL_AURA: Readonly<Record<string, string | null>> = (() => {
  const table: Record<string, string | null> = {}
  for (const material of MATERIALS) {
    if (material.kind === "scroll") table[material.id] = RARITY_AURA[scrollRankRarity(material.id)]
  }
  table.enhancement_stone = materialPalette.enhancement_stone.fg
  table.purity_stone = materialPalette.purity_stone.fg
  return table
})()

const toColorNumber = (hex: string): number => parseInt(hex.slice(1), 16)

const RARITY_AURA_NUMBER: Readonly<Record<Rarity, number | null>> = {
  common: null,
  uncommon: toColorNumber(rarityPalette.uncommon.fg),
  rare: toColorNumber(rarityPalette.rare.fg),
  epic: toColorNumber(rarityPalette.epic.fg),
  legendary: toColorNumber(rarityPalette.legendary.fg),
}

const MATERIAL_AURA_NUMBER: Readonly<Record<string, number | null>> = Object.fromEntries(
  Object.entries(MATERIAL_AURA).map(([id, color]) => [
    id,
    color === null ? null : toColorNumber(color),
  ])
)

const MATERIAL_NAMES: ReadonlyMap<MaterialId, string> = new Map(
  MATERIALS.map((material) => [material.id, material.name])
)

const CURRENCY_AURA_NUMBER: Readonly<Record<DropCurrency, number>> = {
  gold: toColorNumber(currencyAuraColor.gold),
  diamonds: toColorNumber(currencyAuraColor.diamonds),
}

const CURRENCY_NAMES: Readonly<Record<DropCurrency, string>> = {
  gold: "Gold",
  diamonds: "Diamonds",
}

export function groundArtKey(art: GroundDropArt): ItemArtKey {
  if (art.kind === "item") return itemArtKey(art.baseId, art.rarity)
  if (art.kind === "currency") return currencyArtKey(art.currency)
  return materialArtKey(art.material)
}

export function auraColorOf(art: GroundDropArt): string | null {
  if (art.kind === "item") return RARITY_AURA[art.rarity]
  if (art.kind === "currency") return currencyAuraColor[art.currency]
  return MATERIAL_AURA[art.material] ?? null
}

export function auraColorNumberOf(art: GroundDropArt): number | null {
  if (art.kind === "item") return RARITY_AURA_NUMBER[art.rarity]
  if (art.kind === "currency") return CURRENCY_AURA_NUMBER[art.currency]
  return MATERIAL_AURA_NUMBER[art.material] ?? null
}

export function groundLabelColor(art: GroundDropArt): string {
  return auraColorOf(art) ?? COMMON_LABEL_COLOR
}

export function groundLabelName(art: GroundDropArt): string {
  if (art.kind === "item") {
    const name = getItemBase(art.baseId)?.displayName ?? art.baseId
    // Feature 026 (FR-016): an upgraded drop reads "<name> +N".
    return art.level > 0 ? `${name} +${art.level}` : name
  }
  if (art.kind === "currency") return `${CURRENCY_NAMES[art.currency]} ×${art.amount}`
  return MATERIAL_NAMES.get(art.material) ?? art.material
}
