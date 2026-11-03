import type { Rarity } from "@/types/item"
import type { MaterialId, ScrollRank } from "@/types/material"

// Material table (feature 012, research R1). One table drives the tooltip, the anvil's "needs"
// line, the server's checks and the run results list.

export interface MaterialDefinition {
  id: MaterialId
  kind: "scroll" | "stone"
  /** Scrolls only. */
  rank?: ScrollRank
  name: string
  icon: string
  description: string
  /** The "Used for" line of the tooltip. */
  uses: string
  /** The "Drops from" line of the tooltip. */
  sources: string
}

const SCROLL_USES = "upgrading items of this rank (1 per attempt at +1–5, 2 at +6–10, 3 at +11–15)"
const SCROLL_SOURCES =
  "any enemy (rare) and boss chests; more on later stages, less far below your best stage"
const STONE_SOURCES =
  "any enemy (rare) and boss chests; more on later stages, less far below your best stage"

/** Display order (FR-010): Low, Medium, High, Highest, Enhancement Stone, Purity Stone. */
export const MATERIALS: readonly MaterialDefinition[] = [
  {
    id: "scroll_low",
    kind: "scroll",
    rank: "low",
    name: "Low Upgrade Scroll",
    icon: "📜",
    description: "A plain scroll that strengthens common and uncommon items.",
    uses: `Used for: ${SCROLL_USES.replace("this rank", "common and uncommon items")}`,
    sources: `Drops from: ${SCROLL_SOURCES}`,
  },
  {
    id: "scroll_medium",
    kind: "scroll",
    rank: "medium",
    name: "Medium Upgrade Scroll",
    icon: "📜",
    description: "A fine scroll that strengthens rare items.",
    uses: `Used for: ${SCROLL_USES.replace("this rank", "rare items")}`,
    sources: `Drops from: ${SCROLL_SOURCES}`,
  },
  {
    id: "scroll_high",
    kind: "scroll",
    rank: "high",
    name: "High Upgrade Scroll",
    icon: "📜",
    description: "A powerful scroll that strengthens epic items.",
    uses: `Used for: ${SCROLL_USES.replace("this rank", "epic items")}`,
    sources: `Drops from: ${SCROLL_SOURCES}`,
  },
  {
    id: "scroll_highest",
    kind: "scroll",
    rank: "highest",
    name: "Highest Upgrade Scroll",
    icon: "📜",
    description: "A legendary scroll that strengthens legendary items.",
    uses: `Used for: ${SCROLL_USES.replace("this rank", "legendary items")}`,
    sources: `Drops from: ${SCROLL_SOURCES}`,
  },
  {
    id: "enhancement_stone",
    kind: "stone",
    name: "Enhancement Stone",
    icon: "💎",
    description: "A stone that awakens hidden power in gear.",
    uses: "Used for: giving gear 1–3 random options",
    sources: `Drops from: ${STONE_SOURCES}`,
  },
  {
    id: "purity_stone",
    kind: "stone",
    name: "Purity Stone",
    icon: "🔮",
    description: "A clear stone that wipes an item clean.",
    uses: "Used for: removing an item's options",
    sources: `Drops from: ${STONE_SOURCES}`,
  },
]

export const MATERIAL_IDS: readonly MaterialId[] = MATERIALS.map((material) => material.id)

/** Which scroll rank an item of each rarity needs (FR-001). */
export const SCROLL_RANK_BY_RARITY: Readonly<Record<Rarity, ScrollRank>> = {
  common: "low",
  uncommon: "low",
  rare: "medium",
  epic: "high",
  legendary: "highest",
}

/** How many of one material fit in one inventory tile (FR-009). */
export const MATERIAL_STACK_SIZE = 5
