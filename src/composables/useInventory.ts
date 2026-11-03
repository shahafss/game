import { computed, ref } from "vue"
import type { Item, EquipSlot } from "@/types/item"
import type { Rarity } from "@/types/item"
import type { MaterialStack } from "@/types/material"
import { useGameState } from "@/composables/useGameState"
import { toMaterialStacks } from "@/data/materials.rules"

/** The two inventory tabs (feature 012 FR-010; they replace the slot filter). */
export type InventoryTab = "gear" | "materials"
export type InventorySort = "power" | "level"

const RARITY_RANK: Record<Rarity, number> = {
  legendary: 4,
  epic: 3,
  rare: 2,
  uncommon: 1,
  common: 0,
}

/**
 * Power score: sum of absolute stat values scaled by upgrade level.
 * Formula: Σ|baseStats| × (1 + level × 0.1)
 */
export const computeItemPower = (item: Item): number => {
  const statSum = Object.values(item.baseStats).reduce((acc, v) => acc + Math.abs(v ?? 0), 0)
  return statSum * (1 + item.level * 0.1)
}

/**
 * Local-scoped composable: each call creates independent tab/sort state.
 * Reads items from the global useGameState singleton.
 */
export const useInventory = () => {
  const { state } = useGameState()

  const tab = ref<InventoryTab>("gear")
  const sort = ref<InventorySort>("power")

  // Depends only on the inventory and sort — NOT on heroEquipment.
  // Removing the "equipped items float to top" sort criterion was intentional:
  // that criterion read state.heroEquipment[selectedHeroId] on every evaluation,
  // which invalidated sortedItems on every equip/unequip action and produced a
  // new array reference each time. InventoryGrid received a new `items` prop
  // reference on every equip, causing all 64 tiles to be considered "new" by
  // Vue's VDOM differ. Equipped status is already visible via the ✓ badge.
  const sortedItems = computed<Item[]>(() => {
    return (state.inventory as Item[]).slice().sort((a, b) => {
      const scoreA = sort.value === "power" ? computeItemPower(a) : a.level
      const scoreB = sort.value === "power" ? computeItemPower(b) : b.level
      const scoreDiff = scoreB - scoreA
      if (scoreDiff !== 0) return scoreDiff
      const rarityDiff = RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity]
      if (rarityDiff !== 0) return rarityDiff
      return a.baseId.localeCompare(b.baseId)
    })
  })

  /** Returns items belonging to a single EquipSlot, sorted by power desc. */
  const itemsForSlot = (slot: EquipSlot): Item[] =>
    (state.inventory as Item[])
      .filter((item) => item.slot === slot)
      .sort((a, b) => computeItemPower(b) - computeItemPower(a))

  const setTab = (next: InventoryTab): void => {
    tab.value = next
  }

  // Recomputes only when a material count changes: the stacks are tiles of the Materials tab.
  const materialStacks = computed<MaterialStack[]>(() => toMaterialStacks(state.materials))

  const setSort = (s: InventorySort): void => {
    sort.value = s
  }

  return { tab, sort, sortedItems, materialStacks, itemsForSlot, setTab, setSort }
}

export type UseInventoryApi = ReturnType<typeof useInventory>
