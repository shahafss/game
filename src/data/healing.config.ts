import { FALLBACK_HEAL_SHARE } from "@/data/fallbackCards.config"
import type { HealEntry } from "@/types/healing"

// Feature 043 (data-model.md "Constants"): healing pickups. Start values for the play test.

/** Share of max HP a meat restores; the same share as the heal fallback card (FR-001, FR-003). */
export const MEAT_HEAL_SHARE = FALLBACK_HEAL_SHARE

/** The default heal schedule of every stage (FR-004). */
export const DEFAULT_HEAL_SCHEDULE: readonly HealEntry[] = Object.freeze([
  Object.freeze({ atMs: 120_000, kind: "meat" as const }),
  Object.freeze({ atMs: 240_000, kind: "meat" as const }),
  Object.freeze({ atMs: 420_000, kind: "meat" as const }),
  Object.freeze({ atMs: 540_000, kind: "meat" as const }),
  Object.freeze({ atMs: 720_000, kind: "meat" as const }),
  Object.freeze({ atMs: 840_000, kind: "meat" as const }),
])

/** No healing before 2:00 (FR-005). */
export const HEAL_SCHEDULE_START_MS = 120_000
/**
 * No entry in the 20 s before a boss or at it (FR-006). A literal on purpose: `timeline.rules.ts`
 * imports `stages.config.ts`, which imports this file; a test asserts it equals `MINI_BOSS_QUIET_MS`.
 */
export const HEAL_BOSS_QUIET_MS = 20_000
/** A meat is skipped while this many meats wait on the ground (FR-009). */
export const MAX_WAITING_MEAT = 3
/** Scheduled elixirs a stage may carry; keeps every pickup within the fixed slots. */
export const MAX_SCHEDULED_ELIXIRS = 3
/** 3 meats + 2 boss elixirs + 3 scheduled elixirs. */
export const HEAL_PICKUP_SLOTS = 8
/** Pickup half size for the touch test. */
export const HEAL_TOUCH_RADIUS_PX = 12
/** A meat never lands closer than this to the hero. */
export const HEAL_MIN_HERO_DIST_PX = 100
/** Keeps spots off the field edge. */
export const HEAL_FIELD_PAD_PX = 48
/** Hero body plus margin around obstacles. */
export const HEAL_OBSTACLE_CLEARANCE_PX = 28
/** Distance from other objects on the ground. */
export const HEAL_OBJECT_CLEARANCE_PX = 40
/** Rejection tries per meat. */
export const HEAL_PLACEMENT_TRIES = 64
/** An elixir stands at boss x minus this (the skill chest is at x plus 48). */
export const ELIXIR_OFFSET_PX = 48
/** An elixir spot this close to the hero is skipped for the next candidate. */
export const ELIXIR_HERO_CLEARANCE_PX = 60
/** Object points `collectObjects` may write; objects past it are not avoided. */
export const HEAL_OBJECT_CAPACITY = 160

// Revision 3 (FR-032, contracts/rules.md "healArrow.rules.ts"): the edge arrow of an off-screen pickup.
// Screen-space pixels; start values for the play test.

/** Space between the screen's left and right edges and the arrow. */
export const HEAL_ARROW_SIDE_MARGIN_PX = 28
/** Space between the bottom edge and the arrow. */
export const HEAL_ARROW_BOTTOM_MARGIN_PX = 28
/** Space between the top edge and the arrow; clears the top HUD bar on a 390 x 844 phone. */
export const HEAL_ARROW_TOP_MARGIN_PX = 120
/** The icon centre sits this far back from the arrow, towards the hero. */
export const HEAL_ARROW_ICON_GAP_PX = 26
/** Display size of the pickup icon beside the arrow. */
export const HEAL_ARROW_ICON_PX = 28
/** Display size of the arrow triangle. */
export const HEAL_ARROW_SIZE_PX = 18
/** Arrow tint for a meat (warm orange). */
export const HEAL_ARROW_MEAT_TINT = 0xffa040
/** Arrow tint for an elixir (light blue). */
export const HEAL_ARROW_ELIXIR_TINT = 0x7fd8ff
