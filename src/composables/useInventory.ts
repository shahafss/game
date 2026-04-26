import { computed, ref } from "vue";
import type { Item, EquipSlot } from "@/types/item";
import { useGameState } from "@/composables/useGameState";

export type InventoryFilter = "all" | "weapon" | "armor" | "jewelry";
export type InventorySort = "power" | "level";

/**
 * Power score: sum of absolute stat values scaled by enhancement level.
 * Formula: Σ|baseStats| × (1 + level × 0.1)
 */
export const computeItemPower = (item: Item): number => {
  const statSum = Object.values(item.baseStats).reduce(
    (acc, v) => acc + Math.abs(v ?? 0),
    0,
  );
  return statSum * (1 + item.level * 0.1);
};

const slotMatchesFilter = (slot: EquipSlot, filter: InventoryFilter): boolean => {
  switch (filter) {
    case "weapon":
      return slot === "weapon";
    case "armor":
      return slot === "armor";
    case "jewelry":
      return slot === "amulet" || slot === "ring";
    default:
      return true;
  }
};

/**
 * Local-scoped composable: each call creates independent filter/sort state.
 * Reads items from the global useGameState singleton.
 */
export const useInventory = () => {
  const { state } = useGameState();

  const filter = ref<InventoryFilter>("all");
  const sort = ref<InventorySort>("power");

  const filteredItems = computed<Item[]>(() =>
    (state.inventory as Item[]).filter((item) =>
      slotMatchesFilter(item.slot, filter.value),
    ),
  );

  const sortedItems = computed<Item[]>(() => {
    const items = [...filteredItems.value];
    if (sort.value === "power") {
      return items.sort((a, b) => computeItemPower(b) - computeItemPower(a));
    }
    return items.sort((a, b) => b.level - a.level);
  });

  /** Returns items belonging to a single EquipSlot, sorted by power desc. */
  const itemsForSlot = (slot: EquipSlot): Item[] =>
    (state.inventory as Item[])
      .filter((item) => item.slot === slot)
      .sort((a, b) => computeItemPower(b) - computeItemPower(a));

  const setFilter = (f: InventoryFilter): void => {
    filter.value = f;
  };

  const setSort = (s: InventorySort): void => {
    sort.value = s;
  };

  return { filter, sort, filteredItems, sortedItems, itemsForSlot, setFilter, setSort };
};

export type UseInventoryApi = ReturnType<typeof useInventory>;
