// The hook an Enemy or a Boss calls when the hero hits it (feature 011, research R4). It carries
// numbers and references only, so a hit allocates nothing.

// The freeze length is the shared rule; re-exported so existing imports keep working.
export { FREEZE_DURATION_MS } from "@/data/itemOptions.config"

/** The tint of a frozen enemy; it survives the red hit flash. */
export const ICY_TINT = 0x9fd8ff

/** What a hit landed on: a regular enemy can freeze, a boss never does (FR-012). */
export type HitTarget = { readonly freezable: false } | { readonly freezable: true; freeze(): void }

/** Called with the damage actually dealt (never more than the hp the target had left). */
export type HitListener = (target: HitTarget, damageDealt: number) => void
