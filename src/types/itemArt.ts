// Item art types (feature 025, specs/025-item-art/data-model.md). Type-only.
import type { CurrencyKind } from "@/types/currency"
import type { GearCharacterId } from "@/types/heroArt"
import type { Rarity } from "@/types/item"
import type { MaterialId } from "@/types/material"

// The four equip slots that are drawn from a hero pack's pieces.
export type ArmorLikeSlot = "helmet" | "armor" | "gloves" | "boots"

// One of the 36 armor-like pictures, e.g. "knight2-helmet".
export type ArmorIconKey = `${GearCharacterId}-${ArmorLikeSlot}`

// Every picture the game has: 36 armor-like, 3 weapons, 6 jewelry, 6 materials, the gold pile and
// the diamond of a chest (feature 037), the meat and the elixir of a heal pickup (feature 043)
// and a fallback.
export type ItemArtKey =
  | ArmorIconKey
  | "dex_sword"
  | "dex_bow"
  | "dex_staff"
  | "dex_ring"
  | "might_ring"
  | "reach_ring"
  | "dex_amulet"
  | "vitality_amulet"
  | "fury_amulet"
  | MaterialId
  | "gold_pile"
  | "diamond"
  | "meat"
  | "elixir"
  | "fallback"

// The currency a chest's gold pile or diamond holds on the ground (feature 037).
export type DropCurrency = CurrencyKind

// What a ground drop shows; sent to Vue with the tooltip.
export type GroundDropArt =
  | { kind: "item"; baseId: string; rarity: Rarity; level: number }
  | { kind: "material"; material: MaterialId }
  | { kind: "currency"; currency: DropCurrency; amount: number }
