import type { EnemyArchetype } from "@/data/enemies.config"

// Feature 015 T007 (research R10, R11, R12; FR-024..FR-029, FR-040): the crowd's tuning constants.

/** Most regular enemies alive at once (Phase D play-test: cap raised to 3,000; FR-028). */
export const ENEMY_CAP = 3_000
/** Pool sizes follow the cap (research R11): one enemy slot per cap, two gems per enemy slot. */
export const ENEMY_POOL_CAPACITY = ENEMY_CAP
export const GEM_POOL_CAPACITY = 2 * ENEMY_CAP
export const PROJECTILE_POOL_CAPACITY = Math.max(1_024, ENEMY_CAP)
/**
 * Feature 029 (research R2): a pool builds only this many items when the scene is created and
 * grows in chunks up to its capacity. Tuning values; the capacities above are the caps.
 */
export const ENEMY_POOL_INITIAL = 128
export const GEM_POOL_INITIAL = 256
export const PROJECTILE_POOL_INITIAL = 128
/** Items a pool adds when it has no free item and is below its capacity (feature 029, R2). */
export const POOL_GROWTH_CHUNK = 32
/**
 * Feature 034 (research R2, R3): a killed enemy's death clip plays on a view-only corpse sprite
 * from its own pool. Most death clips playing at once; at the cap the oldest ends early.
 */
export const CORPSE_CAP = 1_024
/** Corpses built at scene create; growth uses `POOL_GROWTH_CHUNK` (feature 034, R3). */
export const CORPSE_POOL_INITIAL = 32
/** Draw depth of a corpse: just under live enemies at 6, above chests and ground pieces at 5. */
export const CORPSE_DEPTH = 5.9
/**
 * Personal space of an enemy as a share of the two bodies' radii added (FR-024): 0 = overlap as
 * before, 1 = full body distance. Play-test range 0.25..0.5.
 */
export const SEPARATION_SPACING = 0.35
/**
 * The most push a full overlap can give, as a share of the enemy's move speed. Above 1, so a push
 * can cancel the inward chase and a crowd comes to rest outside the stop distance.
 */
export const SEPARATION_STRENGTH = 1.2
/** Top of the personal-space range of FR-024 (play-test range 0.25..0.5). */
export const SEPARATION_SPACING_MAX = 0.5
/** Crowd radius of a regular enemy in px (half the sprite size); Enemy.crowdRadius uses it. */
export const CROWD_RADIUS_PX = 20
/** A mini-boss (elite) has this times the crowd radius. */
export const ELITE_CROWD_RADIUS_MULTIPLIER = 1.5
/**
 * Side of a cell of the broad-phase grid, derived so that the 3x3 block of cells around an enemy
 * always covers the personal space of the two biggest bodies (two elites) at the top of the
 * spacing range: 2 x 30 x 0.5 = 30 px. Smaller cells keep a packed crowd's candidate list short.
 */
export const GRID_CELL_PX = Math.ceil(
  2 * CROWD_RADIUS_PX * ELITE_CROWD_RADIUS_MULTIPLIER * SEPARATION_SPACING_MAX
)
/**
 * Bounded neighbour work (FR-027, Phase 11): an enemy stops scanning after this many neighbours
 * inside its personal space, and after this many candidates in the cells around it, whichever
 * comes first. Its own cell is scanned first, so the nearest neighbours are the ones kept.
 */
export const SEPARATION_MAX_NEIGHBOURS = 10
export const SEPARATION_MAX_CANDIDATES = 24
/**
 * Feature 015 Phase D: the hold-when-blocked rule (FR-027a) is off; with it on, back rows freeze
 * after the hero moves (review 2026-10-29). Kept for a later retune. When false no enemy holds
 * and the hold work (blocker test, slide, wedge) is skipped in the separation pass.
 */
export const HOLD_ENABLED = false
/**
 * An enemy is blocked (FR-027a; off as shipped, see `HOLD_ENABLED`) by a neighbour that is
 * closer to the hero, inside its personal space and inside this half-angle of its heading to the
 * hero.
 */
export const HOLD_CONE_HALF_ANGLE_RAD = Math.PI / 4
/**
 * Hysteresis of the hold: an enemy that already holds keeps holding while the blocker is within
 * the personal space times this factor, so a held enemy pushed to the edge of the space does not
 * flip between holding and walking every frame.
 */
export const HOLD_RELEASE_FACTOR = 1.5
/**
 * A holding enemy (FR-027a) whose blocker is in attack range does not walk towards the hero but
 * slides round the hero (always the same way, so the front row flows as one stream) at this share
 * of its move speed, so a crowd that arrived from one side fills the free slots of the ring. It
 * stops when a neighbour touches it on that side, so a full, settled ring comes to rest.
 */
export const HOLD_SLIDE_SHARE = 0.5
/**
 * A neighbour counts as beside an enemy (occupying a side) when the sine of its angle off the
 * heading to the hero is at least this: just outside the blocking cone of HOLD_CONE_HALF_ANGLE_RAD,
 * so the blocker itself never counts as a flank neighbour.
 */
export const HOLD_FLANK_MIN_SIN = 0.7
/** The grid covers the camera view plus this margin; enemies farther out get no push. */
export const GRID_VIEW_MARGIN_PX = 96
/** Distance at which an enemy stops walking and attacks (moved here from Enemy.ts). */
export const STOP_DISTANCE = 38
/** Body radius of the hero in px; Player.ts re-exports it as PLAYER_BODY_RADIUS. */
export const HERO_BODY_RADIUS = 13
/**
 * The hero is an immovable body (T038, FR-024/FR-025): no enemy centre comes closer than
 * `HERO_BODY_RADIUS + enemy physics-body radius - HERO_KEEP_OUT_OVERLAP_MARGIN_PX`. The ring is
 * based on the physics bodies, not the sprites. The ring only stops walkers that the crowd
 * pushes from being driven into the hero's body; it is not what hurts the hero. Damage comes from
 * the attack state (within STOP_DISTANCE), by distance, plus the body-overlap path on contact.
 */
export const HERO_KEEP_OUT_OVERLAP_MARGIN_PX = 2
/** The keep-out ring never exceeds STOP_DISTANCE minus this, so even a big enemy can still attack. */
export const HERO_KEEP_OUT_STOP_GAP_PX = 2
/** An attacker leaves the attack state only beyond `STOP_DISTANCE` plus this (no flicker). */
export const ATTACK_EXIT_MARGIN_PX = 8
/** Heavier enemies push lighter ones more than they are pushed (FR-026). */
export const ARCHETYPE_MASS: Readonly<Record<EnemyArchetype, number>> = {
  grunt: 1,
  runner: 1,
  swarmer: 1,
  shaman: 1,
  bomber: 1,
  shieldbearer: 3,
  splitter: 2,
  splitterCopy: 1,
  brute: 3,
  elite: 4,
  boss: 10,
}
/** Regular enemies a resume snapshot keeps, nearest to the hero first (FR-040). */
export const SNAPSHOT_MAX_REGULAR_ENEMIES = 2_000
/** XP gems a resume snapshot keeps; the rest are summed into the last one. */
export const SNAPSHOT_MAX_GEMS = 500
