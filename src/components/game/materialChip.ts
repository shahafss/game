import { MATERIALS } from "@/data/materials.config"
import { scrollRankLabel, scrollRankRarity } from "@/data/materials.rules"
import { rarityPalette, stoneChipColor } from "@/styles/tokens"
import type { MaterialCounts, MaterialId } from "@/types/material"

/** One chip of the run's loot: a scroll of a rank or a stone, with its count. */
export interface MaterialChipLine {
  id: MaterialId
  kind: "scroll" | "stone"
  label: string
  color: string
  icon: string
  count: number
}

const SCROLL_ICON = "📜"
const STONE_ICON = "⬢"

/**
 * The chips for the materials with a count above 0, scrolls first by rank, then the stones (the
 * order of `MATERIALS`). Shared by the run result and the pause overlay.
 */
export const materialChipLinesOf = (counts: Readonly<MaterialCounts>): MaterialChipLine[] =>
  MATERIALS.filter((material) => (counts[material.id] ?? 0) > 0).map((material) => {
    const count = counts[material.id] ?? 0
    if (material.kind === "scroll") {
      return {
        id: material.id,
        kind: "scroll",
        label: `${scrollRankLabel(material.id)} scroll`,
        color: rarityPalette[scrollRankRarity(material.id)].fg,
        icon: SCROLL_ICON,
        count,
      }
    }
    const stoneId = material.id === "purity_stone" ? "purity_stone" : "enhancement_stone"
    return {
      id: material.id,
      kind: "stone",
      label: material.name,
      color: stoneChipColor[stoneId],
      icon: STONE_ICON,
      count,
    }
  })
