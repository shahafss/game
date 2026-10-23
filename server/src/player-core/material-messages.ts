import { MATERIALS } from "@/data/materials.config"
import type { MaterialId } from "@/types/material"

/** "Medium" for `scroll_medium`; scrolls only, the stones have no rank. */
export function scrollRankName(material: MaterialId): string {
  const rank = MATERIALS.find((definition) => definition.id === material)?.rank ?? "low"
  return rank.charAt(0).toUpperCase() + rank.slice(1)
}

/** The refusal text for a short scroll rank, e.g. "You need 2 Medium scrolls." (research R3). */
export function notEnoughScrollsMessage(material: MaterialId, needed: number): string {
  return `You need ${needed} ${scrollRankName(material)} scroll${needed === 1 ? "" : "s"}.`
}
