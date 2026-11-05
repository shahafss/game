import type { Item } from "@/types/item"

/** An item's name for a run list, with " +N" after it for an upgraded drop (feature 026, FR-016). */
export const itemNameWithLevel = (item: Pick<Item, "baseId" | "level">): string => {
  const name = item.baseId.replace(/_/g, " ")
  return item.level > 0 ? `${name} +${item.level}` : name
}
