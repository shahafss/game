import { computed, ref } from "vue"
import type { Item, EquipSlot } from "@/types/item"
import type { Rarity } from "@/types/item"
import { useGameState } from "@/composables/useGameState"

export type InventoryFilter = "all" | "weapon" | "armor" | "jewelry"
export type InventorySort = "power" | "level"

const RARITY_RANK: Record<Rarity, number> = {
  legendary: 4,
  epic: 3,
  rare: 2,
  uncommon: 1,
  common: 0,
}

/**
 * Power score: sum of absolute stat values scaled by enhancement level.
 * Formula: Σ|baseStats| × (1 + level × 0.1)
 */
export const computeItemPower = (item: Item): number => {
  const statSum = Object.values(item.baseStats).reduce((acc, v) => acc + Math.abs(v ?? 0), 0)
  return statSum * (1 + item.level * 0.1)
}

const slotMatchesFilter = (slot: EquipSlot, filter: InventoryFilter): boolean => {
  switch (filter) {
    case "weapon":
      return slot === "weapon"
    case "armor":
      return slot === "armor"
    case "jewelry":
      return slot === "amulet" || slot === "ring"
    default:
      return true
  }
}

/**
 * Local-scoped composable: each call creates independent filter/sort state.
 * Reads items from the global useGameState singleton.
 */
export const useInventory = () => {
  const { state } = useGameState()

  const filter = ref<InventoryFilter>("all")
  const sort = ref<InventorySort>("power")

  const filteredItems = computed<Item[]>(() =>
    (state.inventory as Item[]).filter((item) => slotMatchesFilter(item.slot, filter.value))
  )

  const sortedItems = computed<Item[]>(() => {
    const heroEquipped = state.heroEquipment[state.selectedHeroId] ?? {}
    const equippedIds = new Set(Object.values(heroEquipped).filter(Boolean))

    // Pre-compute the secondary sort score outside the comparator (O(n) vs O(n log n)).
    const scored = filteredItems.value.map((item) => ({
      item,
      isEquipped: equippedIds.has(item.id),
      score: sort.value === "power" ? computeItemPower(item) : item.level,
    }))

    scored.sort((a, b) => {
      if (a.isEquipped !== b.isEquipped) return a.isEquipped ? -1 : 1
      const scoreDiff = b.score - a.score
      if (scoreDiff !== 0) return scoreDiff
      const rarityDiff = RARITY_RANK[b.item.rarity] - RARITY_RANK[a.item.rarity]
      if (rarityDiff !== 0) return rarityDiff
      return a.item.baseId.localeCompare(b.item.baseId)
    })

    return scored.map((s) => s.item)
  })

  /** Returns items belonging to a single EquipSlot, sorted by power desc. */
  const itemsForSlot = (slot: EquipSlot): Item[] =>
    (state.inventory as Item[])
      .filter((item) => item.slot === slot)
      .sort((a, b) => computeItemPower(b) - computeItemPower(a))

  const setFilter = (f: InventoryFilter): void => {
    filter.value = f
  }

  const setSort = (s: InventorySort): void => {
    sort.value = s
  }

  return { filter, sort, filteredItems, sortedItems, itemsForSlot, setFilter, setSort }
}

export type UseInventoryApi = ReturnType<typeof useInventory>
