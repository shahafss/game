// Active skills tuning shared by every skill (feature 028, data-model §5). The per-skill tables are
// added by the tasks of each skill. Pure numbers; the play test may change them.

/** How far a skill looks for its target, game px (today's basic-attack range). */
export const ACTIVE_TARGET_RANGE_PX = 520

/** A projectile starts this far from the hero along its flight, game px. */
export const ACTIVE_SPAWN_OFFSET_PX = 18

/** Wind Boomerang: it is caught (released) this close to the hero on its way back, game px. */
export const CATCH_RADIUS_PX = 24

/** Wind Boomerang: the longest flight, whatever the hero does, ms. */
export const MAX_FLIGHT_MS = 2_500

/** Wind Boomerang: the way back is this much faster than the throw. */
export const BOOMERANG_RETURN_SPEED_FACTOR = 1.1

/** Wind Boomerang: the throw slows down to this share of its speed by the turn. */
export const BOOMERANG_OUT_END_SPEED_FACTOR = 0.3

// ─── Twin Fang → Blade Fury (data-model §5; mode "pierce") ───────────────────────────────────────

export interface TwinFangLevel {
  cooldownMs: number
  /** Damage multiplier of one dagger hit (times atk). */
  multiplier: number
  /** Daggers in the fan (odd, so one flies along the aiming line). */
  count: number
  spreadDeg: number
  speed: number
  rangeMs: number
  /** Extra targets a dagger passes through after its first hit. */
  pierces: number
  /** The drawn length of a dagger, game px. */
  lengthPx: number
  look: "dagger" | "daggerMega"
}

export const TWIN_FANG_LEVELS: readonly TwinFangLevel[] = [
  {
    cooldownMs: 900,
    multiplier: 0.6,
    count: 3,
    spreadDeg: 28,
    speed: 650,
    rangeMs: 900,
    pierces: 0,
    lengthPx: 45,
    look: "dagger",
  },
  {
    cooldownMs: 800,
    multiplier: 0.7,
    count: 3,
    spreadDeg: 28,
    speed: 680,
    rangeMs: 950,
    pierces: 0,
    lengthPx: 45,
    look: "dagger",
  },
  {
    cooldownMs: 700,
    multiplier: 0.8,
    count: 5,
    spreadDeg: 44,
    speed: 710,
    rangeMs: 1000,
    pierces: 0,
    lengthPx: 48,
    look: "dagger",
  },
  {
    cooldownMs: 600,
    multiplier: 0.95,
    count: 5,
    spreadDeg: 44,
    speed: 740,
    rangeMs: 1050,
    pierces: 0,
    lengthPx: 48,
    look: "dagger",
  },
  {
    cooldownMs: 500,
    multiplier: 1.2,
    count: 7,
    spreadDeg: 24,
    speed: 800,
    rangeMs: 1100,
    pierces: 2,
    lengthPx: 57,
    look: "daggerMega",
  },
]

// ─── Fireball → Meteor Strike (data-model §5; mode "explode") ────────────────────────────────────

export interface FireballLevel {
  cooldownMs: number
  /** Damage multiplier of one explosion (times atk). */
  multiplier: number
  count: number
  spreadDeg: number
  speed: number
  rangeMs: number
  /** Explosion radius, game px (bosses are hit too). */
  explosionRadius: number
}

/** Levels 1-4: fireballs that explode on the first hit, a shield block or the end of their range. */
export const FIREBALL_LEVELS: readonly FireballLevel[] = [
  {
    cooldownMs: 2000,
    multiplier: 1.6,
    count: 1,
    spreadDeg: 0,
    speed: 380,
    rangeMs: 1400,
    explosionRadius: 60,
  },
  {
    cooldownMs: 1800,
    multiplier: 1.9,
    count: 1,
    spreadDeg: 0,
    speed: 400,
    rangeMs: 1500,
    explosionRadius: 70,
  },
  {
    cooldownMs: 1600,
    multiplier: 2.2,
    count: 2,
    spreadDeg: 16,
    speed: 420,
    rangeMs: 1600,
    explosionRadius: 75,
  },
  {
    cooldownMs: 1400,
    multiplier: 2.5,
    count: 2,
    spreadDeg: 16,
    speed: 440,
    rangeMs: 1700,
    explosionRadius: 85,
  },
]

/** Level 5: every cooldown `count` meteors fall on the densest crowd cells. */
export const METEOR_STRIKE = {
  cooldownMs: 1800,
  multiplier: 4.0,
  count: 4,
  explosionRadius: 110,
} as const

/** A meteor falls this long from its start point to the impact point, ms. */
export const METEOR_FALL_MS = 600
/** A meteor starts this far from its impact point (up and to the left), game px. */
export const METEOR_FALL_OFFSET_X = -260
export const METEOR_FALL_OFFSET_Y = -420
/** The meteors of a cast start this far apart, ms. */
export const METEOR_STAGGER_MS = 120
/** With fewer crowd cells than meteors, the extra ones repeat the fullest cell, shifted this far. */
export const METEOR_REPEAT_OFFSET_PX = 24
/** The crowd grid is a square this far around the hero in every direction, game px. */
export const METEOR_GRID_HALF_PX = 480
export const METEOR_CELL_PX = 96
/** A boss counts as this many enemies in its crowd cell, so a boss fight aims at the boss. */
export const BOSS_CELL_WEIGHT = 10
/** The shadow under a falling meteor grows from the first value to the second. */
export const METEOR_SHADOW_SCALE_START = 0.2
export const METEOR_SHADOW_SCALE_END = 1
export const METEOR_SHADOW_ALPHA_START = 0.15
export const METEOR_SHADOW_ALPHA_END = 0.45
/** Fixed sprite pools (data-model §5). */
export const EXPLOSION_POOL_SIZE = 16
export const METEOR_POOL_SIZE = 8

// ─── Shuriken → Storm Star (data-model §5; mode "ricochet") ──────────────────────────────────────

export interface ShurikenLevel {
  cooldownMs: number
  /** Damage multiplier of one hit (times atk). */
  multiplier: number
  count: number
  spreadDeg: number
  /** How many times a throw may turn to another target after its first hit. */
  bounces: number
  /** How far a bounce looks for the next target, game px. */
  bounceRangePx: number
  speed: number
  /** The drawn size, game px. */
  sizePx: number
}

export const SHURIKEN_LEVELS: readonly ShurikenLevel[] = [
  {
    cooldownMs: 1400,
    multiplier: 0.9,
    count: 1,
    spreadDeg: 0,
    bounces: 2,
    bounceRangePx: 220,
    speed: 520,
    sizePx: 28,
  },
  {
    cooldownMs: 1250,
    multiplier: 1.0,
    count: 1,
    spreadDeg: 0,
    bounces: 3,
    bounceRangePx: 240,
    speed: 540,
    sizePx: 28,
  },
  {
    cooldownMs: 1100,
    multiplier: 1.1,
    count: 2,
    spreadDeg: 12,
    bounces: 3,
    bounceRangePx: 260,
    speed: 560,
    sizePx: 30,
  },
  {
    cooldownMs: 1000,
    multiplier: 1.2,
    count: 2,
    spreadDeg: 12,
    bounces: 4,
    bounceRangePx: 280,
    speed: 580,
    sizePx: 30,
  },
  {
    cooldownMs: 900,
    multiplier: 1.5,
    count: 3,
    spreadDeg: 16,
    bounces: 7,
    bounceRangePx: 320,
    speed: 620,
    sizePx: 36,
  },
]

/** The shuriken spins at this rate, rad/s. */
export const SHURIKEN_SPIN_RAD_PER_S = 14
/** A throw's first range budget, ms. */
export const SHURIKEN_THROW_RANGE_MS = 2_200
/** After each bounce the range budget starts again at this, ms. */
export const BOUNCE_RANGE_MS = 700

/** Storm Star: on its last hit a throw splits into an even ring of small shurikens. */
export const STORM_STAR_SPLIT = {
  count: 4,
  bounces: 1,
  multiplier: 0.8,
  sizePx: 24,
  rangeMs: 600,
} as const

/** `skillTag` of a throw and of a split (a split never splits again). */
export const SHURIKEN_TAG_THROW = 0
export const SHURIKEN_TAG_SPLIT = 1

// ─── Toxic Pool → Venom Bloom (data-model §5; area, look "toxic") ────────────────────────────────

export interface ToxicPoolLevel {
  cooldownMs: number
  /** Damage multiplier of one tick (times atk). */
  tickMultiplier: number
  tickMs: number
  durationMs: number
  radius: number
  /** Pools a cast places (the k-th on the k-th nearest enemy). */
  poolsPerCast: number
}

export const TOXIC_POOL_LEVELS: readonly ToxicPoolLevel[] = [
  {
    cooldownMs: 3000,
    tickMultiplier: 0.35,
    tickMs: 500,
    durationMs: 3000,
    radius: 30,
    poolsPerCast: 1,
  },
  {
    cooldownMs: 2800,
    tickMultiplier: 0.4,
    tickMs: 500,
    durationMs: 3500,
    radius: 32.5,
    poolsPerCast: 1,
  },
  {
    cooldownMs: 2600,
    tickMultiplier: 0.45,
    tickMs: 500,
    durationMs: 3500,
    radius: 35,
    poolsPerCast: 2,
  },
  {
    cooldownMs: 2400,
    tickMultiplier: 0.5,
    tickMs: 450,
    durationMs: 4000,
    radius: 40,
    poolsPerCast: 2,
  },
  {
    cooldownMs: 2200,
    tickMultiplier: 0.6,
    tickMs: 450,
    durationMs: 4500,
    // Revision 2: the Mega pools are twice as wide (45 -> 90)
    radius: 90,
    poolsPerCast: 2,
  },
]

/** With fewer enemies than pools, the extra pools sit on the nearest one, shifted this far on a ring. */
export const POOL_STACK_OFFSET_PX = 15
/** A pool with no enemy in range lands this far from the hero, at a random angle. */
export const POOL_FALLBACK_DISTANCE_PX = 140
/** An enemy a pool hit counts as poisoned for this long, ms (against the system's clock). */
export const POISON_MEMORY_MS = 1_000
/** Fixed pool of pool sprites (blooms included). */
export const TOXIC_POOL_SIZE = 16

/** Venom Bloom (level 5): a poisoned enemy's death queues a small pool at the death point. */
export const VENOM_BLOOM = {
  // Revision 2: twice as wide (27.5 -> 55)
  radius: 55,
  durationMs: 2_000,
  tickMs: 450,
  multiplier: 0.5,
} as const
/** At most one bloom is queued per this many ms. */
export const BLOOM_MIN_INTERVAL_MS = 250
/** Blooms waiting for the next update; a full queue skips the bloom. */
export const BLOOM_QUEUE_SIZE = 8

// ─── Wind Boomerang → Typhoon (data-model §5; mode "boomerang", look "wind") ─────────────────────

export interface WindBoomerangLevel {
  cooldownMs: number
  /** Damage multiplier of one hit (times atk); a target is hit once out and once back. */
  multiplier: number
  count: number
  spreadDeg: number
  /** How long the throw flies out before it turns, ms. */
  outMs: number
  speed: number
  /** The drawn size, game px. */
  sizePx: number
}

export const WIND_BOOMERANG_LEVELS: readonly WindBoomerangLevel[] = [
  { cooldownMs: 1800, multiplier: 0.8, count: 1, spreadDeg: 0, outMs: 450, speed: 600, sizePx: 72 },
  { cooldownMs: 1650, multiplier: 0.9, count: 1, spreadDeg: 0, outMs: 480, speed: 620, sizePx: 75 },
  {
    cooldownMs: 1500,
    multiplier: 1.0,
    count: 2,
    spreadDeg: 20,
    outMs: 500,
    speed: 640,
    sizePx: 78,
  },
  {
    cooldownMs: 1350,
    multiplier: 1.1,
    count: 2,
    spreadDeg: 20,
    outMs: 520,
    speed: 660,
    sizePx: 81,
  },
]

/**
 * Level 5 (revision 2, data-model §5): the Typhoon. No crescents: every `intervalMs` (times the
 * cooldown factor) one typhoon leaves the hero in a random direction, travels in a straight line
 * at `speedPxPerS` for `lifeMs` and, at ages 0, tickMs, 2 * tickMs, ... (below lifeMs: 6 ticks),
 * damages everything whose centre is inside its `radiusPx` circle for `multiplier` times atk.
 */
export const TYPHOON = {
  intervalMs: 750,
  lifeMs: 1_500,
  speedPxPerS: 110,
  radiusPx: 60,
  tickMs: 250,
  multiplier: 1.4,
} as const

/** Fixed pool of typhoon sprites: 1,500 / (750 x 0.5 Focus floor) = 4 at most out, plus one. */
export const TYPHOON_POOL_SIZE = 5

// ─── Golden Ward → Divine Halo (data-model §5 Revision 4; magenta sparks on the hero) ──────

export interface GoldenWardLevel {
  /** Sparks circling the hero (the Divine Halo, level 5, shows 3 and adds its orb ring and band). */
  sparkCount: number
  /** Damage multiplier of one spark hit (times atk). */
  multiplier: number
  /** Distance of the spark circle (and of the halo ring's centre line) from the hero, px; 48 in every row. */
  orbitRadiusPx: number
  /** The sparks' turn rate, rad/s (Focus divides it by the cooldown factor, at every level). */
  spinRadPerS: number
}

export const GOLDEN_WARD_LEVELS: readonly GoldenWardLevel[] = [
  { sparkCount: 2, multiplier: 1.05, orbitRadiusPx: 48, spinRadPerS: 1.6 },
  { sparkCount: 3, multiplier: 0.88, orbitRadiusPx: 48, spinRadPerS: 1.9 },
  { sparkCount: 4, multiplier: 0.83, orbitRadiusPx: 48, spinRadPerS: 2.2 },
  { sparkCount: 5, multiplier: 0.78, orbitRadiusPx: 48, spinRadPerS: 2.5 },
  // Level 5 = the Divine Halo: 3 faster sparks that hit on top of the band
  { sparkCount: 3, multiplier: 1.0, orbitRadiusPx: 48, spinRadPerS: 3.0 },
]

/** Hit radius of a spark = its drawn glow radius (what you see is what hits), px. */
export const WARD_SPARK_HIT_RADIUS_PX = 7.2
/** The spark trail (look only): how many dots, and the gap between them behind the head, rad. */
export const WARD_SPARK_TRAIL_DOTS = 12
export const WARD_SPARK_TRAIL_STEP_RAD = 0.055
/** Divine Halo: half the width of the band (half the drawn orb, revision 3), px. */
export const HALO_BAND_HALF_PX = 9
/** Divine Halo: damage multiplier of the band (times atk). */
export const HALO_BAND_MULTIPLIER = 0.7
/** A spark may hit the same target again after this part of a full turn (one hit per spark per turn). */
export const WARD_SPARK_REHIT_TURN = 0.9
/** Divine Halo: each target at most once per this many ms (times the cooldown factor). */
export const WARD_REHIT_MS = 250
/** The most sparks any level shows (the size of the spark sprite pool; `wardHitMs` has one more slot). */
export const WARD_MAX_SPARKS = 5
/** The slot of `wardHitMs` that holds the Divine Halo band's last hit (slots 0 to 4 are the sparks). */
export const HALO_BAND_SLOT = WARD_MAX_SPARKS
/** Divine Halo: the look-only turn of the black-purple orbs, rad/s (Focus divides it by the cooldown factor). */
export const HALO_ORB_SPIN_RAD_PER_S = 0.96
/** Divine Halo: black-purple orbs packed on the ring (revision 3). */
export const HALO_ORB_COUNT = 36
/** Radius of a boss body, px (the Boss physics circle: (48 / 2 - 4) * 2.5). */
export const BOSS_BODY_RADIUS_PX = 50
