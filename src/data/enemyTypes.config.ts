import type { SpecialArchetype } from "@/data/enemies.config"

// Feature 016 T003 (research R1; contracts/rules.md): behaviour and placement constants of the
// special enemy types. All named here so the Phase D play-test retunes only this file.

// Shaman: keeps its distance and fires bolts (FR-005).
/** The shaman walks toward the hero until it is this close. */
export const SHAMAN_KEEP_DISTANCE_PX = 260
/** Closer than this, the shaman backs away. */
export const SHAMAN_RETREAT_PX = 200
/** The shaman fires only inside this distance. */
export const SHAMAN_FIRE_RANGE_PX = 320
export const SHAMAN_FIRE_INTERVAL_MS = 2_500

// Enemy bolts. Reach = speed x life = 480 px, which covers the fire range plus the hit radii.
export const ENEMY_BOLT_SPEED_PX_S = 160
export const ENEMY_BOLT_LIFE_MS = 3_000
export const ENEMY_BOLT_RADIUS_PX = 6
export const ENEMY_BOLT_POOL_SIZE = 200

// Bomber: runs at the hero, flashes, then blasts (FR-006).
/** The bomber starts its flash this close to the hero. */
export const BOMBER_PRIME_DISTANCE_PX = 60
export const BOMBER_FLASH_MS = 800
export const BOMBER_BLAST_RADIUS_PX = 80
/** The flash tint toggles on and off this often while the bomber primes. */
export const BOMBER_FLASH_TOGGLE_MS = 100
/** Tint shown on the "on" beats of the bomber flash. */
export const BOMBER_FLASH_TINT = 0xfff3b0

// Shieldbearer: a front arc that blocks projectiles and turns slowly (FR-007).
export const SHIELD_TURN_RAD_PER_S = Math.PI / 2
/** Half of the 120 degree front arc. */
export const SHIELD_HALF_ARC_RAD = Math.PI / 3

// Splitter: splits into copies on death (FR-008).
export const SPLITTER_COPIES = 3
export const SPLITTER_COPY_HP_SHARE = 0.3
export const SPLITTER_COPY_OFFSET_PX = 24

// Pools of the effect images (research R15).
export const SHIELD_ARC_POOL_SIZE = 300
export const BLAST_RING_POOL_SIZE = 16
export const BLOCK_SPARK_POOL_SIZE = 16

// Swarmer: spawns in groups (FR-004).
export const SWARMER_GROUP_MIN = 8
export const SWARMER_GROUP_MAX = 12
/** Mean group size, used by the material budget (a swarmer draw fills this many slots). */
export const MEAN_SWARMER_GROUP = 10
export const SWARMER_GROUP_RADIUS_PX = 40

// Placement of the featured types on a stage (research R4).
export const FEATURED_SLOTS = 3
export const ENTRY_MINUTE_DEBUT = 6
export const ENTRY_MINUTE_FLOOR = 2
/** Draw weight of a featured type in the stream (tuned in Phase D). */
export const FEATURED_WEIGHT: Readonly<Record<SpecialArchetype, number>> = {
  swarmer: 1.5,
  shaman: 8,
  bomber: 8,
  shieldbearer: 6,
  splitter: 6,
}
