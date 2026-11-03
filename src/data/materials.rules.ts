import { MATERIAL_STACK_SIZE, MATERIALS, SCROLL_RANK_BY_RARITY } from "@/data/materials.config"
import type { Rarity } from "@/types/item"
import type { MaterialCounts, MaterialId, MaterialStack } from "@/types/material"

// Pure material rules (feature 012, research R1, R2). No Vue, Phaser or DOM.

/** The scroll material an item of this rarity needs for an upgrade. */
export const scrollMaterialFor = (rarity: Rarity): MaterialId =>
  `scroll_${SCROLL_RANK_BY_RARITY[rarity]}`

/**
 * Inventory tiles for a set of counts: per material in MATERIALS order, full stacks of
 * MATERIAL_STACK_SIZE and then one partial stack if anything is left over.
 */
export const toMaterialStacks = (counts: MaterialCounts): MaterialStack[] => {
  const stacks: MaterialStack[] = []
  for (const definition of MATERIALS) {
    const owned = counts[definition.id] ?? 0
    if (owned <= 0) continue
    const fullStacks = Math.floor(owned / MATERIAL_STACK_SIZE)
    const remainder = owned % MATERIAL_STACK_SIZE
    let position = 0
    for (let stack = 0; stack < fullStacks; stack++) {
      stacks.push({
        material: definition.id,
        count: MATERIAL_STACK_SIZE,
        key: `${definition.id}#${position++}`,
      })
    }
    if (remainder > 0) {
      stacks.push({
        material: definition.id,
        count: remainder,
        key: `${definition.id}#${position}`,
      })
    }
  }
  return stacks
}

/** Sum of two count sets; keys that end at 0 are dropped. */
export const addMaterials = (first: MaterialCounts, second: MaterialCounts): MaterialCounts => {
  const sum: MaterialCounts = {}
  for (const definition of MATERIALS) {
    const total = (first[definition.id] ?? 0) + (second[definition.id] ?? 0)
    if (total !== 0) sum[definition.id] = total
  }
  return sum
}

/** "Medium" for `scroll_medium`; "" for a stone, which has no rank. */
export const scrollRankLabel = (material: MaterialId): string => {
  const rank = MATERIALS.find((definition) => definition.id === material)?.rank
  return rank ? rank.charAt(0).toUpperCase() + rank.slice(1) : ""
}

/** The rarity whose colour a scroll rank wears: Low = common, Medium = rare, High = epic, Highest = legendary. */
export const scrollRankRarity = (material: MaterialId): Rarity => {
  switch (MATERIALS.find((definition) => definition.id === material)?.rank) {
    case "medium":
      return "rare"
    case "high":
      return "epic"
    case "highest":
      return "legendary"
    default:
      return "common"
  }
}
