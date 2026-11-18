import { nanoid } from "nanoid"
import { createItem } from "@/data/itemFactory"
import { applyGoldBonus } from "@/data/itemOptions.rules"
import type { ChestPiece } from "@/data/loot.rules"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { MaterialId } from "@/types/material"

/**
 * What one chest piece on the ground holds (feature 037, research R4): a gear piece as a real item
 * (its own display id), one material unit, or the gold pile or diamond with its amount. A gold
 * pile's amount already has the hero's gold bonus, so the picture, the pickup report and the
 * server's grant name the same number.
 */
export type ChestPieceContent =
  | { kind: "gear"; item: Item }
  | { kind: "material"; material: MaterialId }
  | { kind: "gold"; amount: number }
  | { kind: "diamonds"; amount: number }

/**
 * Turns one piece of the shared chest rule (`chestPieces`) into what the ground drop holds: a gear
 * roll becomes an item with a new display id (`nanoid(10)`, as the chest opening always did; the
 * server grants its own copy), a gold pile gets `applyGoldBonus(amount, goldBonus)`, a material
 * and the diamonds stay as they are. Used by the opening and by the resume, so both show the same.
 */
export const chestPieceContent = (piece: ChestPiece, goldBonus: number): ChestPieceContent => {
  if (piece.kind === "gear") {
    const { baseId, rarity, level, dropOptions } = piece.item
    return {
      kind: "gear",
      item: createItem({ id: toItemId(nanoid(10)), baseId, rarity, level, dropOptions }),
    }
  }
  if (piece.kind === "gold")
    return { kind: "gold", amount: applyGoldBonus(piece.amount, goldBonus) }
  return piece
}
