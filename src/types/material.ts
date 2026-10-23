// Materials: upgrade scrolls by rank and the two stones (feature 012). The ids are plain strings
// shared by the client, the server, the database and the ledger.

export type ScrollRank = "low" | "medium" | "high" | "highest"

export type MaterialId =
  | "scroll_low"
  | "scroll_medium"
  | "scroll_high"
  | "scroll_highest"
  | "enhancement_stone"
  | "purity_stone"

/** Counts per material. A missing key means 0. Signed in ledger deltas, never negative elsewhere. */
export type MaterialCounts = Partial<Record<MaterialId, number>>

/** One inventory tile: up to MATERIAL_STACK_SIZE of one material. */
export interface MaterialStack {
  material: MaterialId
  count: number
  /** `${material}#${position}`, stable for list rendering. */
  key: string
}

/** The drop kinds of the stage-based model (feature 012, research R7). A scroll's rank is drawn separately. */
export type DropMaterialKind = "scroll" | "stone" | "purity"

/** Per-kind chance scale of one run, built once from the stage, difficulty and below-frontier factor. */
export type MaterialDropScales = Record<DropMaterialKind, number>
