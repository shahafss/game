import { describe, expect, it } from "vitest"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import { SPECIAL_ARCHETYPES } from "@/data/enemies.config"
import {
  BLAST_RING_POOL_SIZE,
  BLOCK_SPARK_POOL_SIZE,
  BOMBER_BLAST_RADIUS_PX,
  BOMBER_FLASH_MS,
  BOMBER_PRIME_DISTANCE_PX,
  ENEMY_BOLT_LIFE_MS,
  ENEMY_BOLT_POOL_SIZE,
  ENEMY_BOLT_RADIUS_PX,
  ENEMY_BOLT_SPEED_PX_S,
  ENTRY_MINUTE_DEBUT,
  ENTRY_MINUTE_FLOOR,
  FEATURED_SLOTS,
  FEATURED_WEIGHT,
  MEAN_SWARMER_GROUP,
  SHAMAN_FIRE_INTERVAL_MS,
  SHAMAN_FIRE_RANGE_PX,
  SHAMAN_KEEP_DISTANCE_PX,
  SHAMAN_RETREAT_PX,
  SHIELD_ARC_POOL_SIZE,
  SHIELD_HALF_ARC_RAD,
  SHIELD_TURN_RAD_PER_S,
  SPLITTER_COPIES,
  SPLITTER_COPY_HP_SHARE,
  SPLITTER_COPY_OFFSET_PX,
  SWARMER_GROUP_MAX,
  SWARMER_GROUP_MIN,
  SWARMER_GROUP_RADIUS_PX,
} from "@/data/enemyTypes.config"

// Feature 016 T003 (research R1; contracts/rules.md `enemyTypes.config.ts`): behaviour and
// placement constants of the special enemy types.

describe("enemyTypes.config values", () => {
  it("has the shaman values", () => {
    expect(SHAMAN_KEEP_DISTANCE_PX).toBe(260)
    expect(SHAMAN_RETREAT_PX).toBe(200)
    expect(SHAMAN_FIRE_RANGE_PX).toBe(320)
    expect(SHAMAN_FIRE_INTERVAL_MS).toBe(2_500)
  })

  it("has the bolt values", () => {
    expect(ENEMY_BOLT_SPEED_PX_S).toBe(160)
    expect(ENEMY_BOLT_LIFE_MS).toBe(3_000)
    expect(ENEMY_BOLT_RADIUS_PX).toBe(6)
    expect(ENEMY_BOLT_POOL_SIZE).toBe(200)
  })

  it("has the bomber values", () => {
    expect(BOMBER_PRIME_DISTANCE_PX).toBe(60)
    expect(BOMBER_FLASH_MS).toBe(800)
    expect(BOMBER_BLAST_RADIUS_PX).toBe(80)
  })

  it("has the shieldbearer values", () => {
    expect(SHIELD_TURN_RAD_PER_S).toBe(Math.PI / 2)
    expect(SHIELD_HALF_ARC_RAD).toBe(Math.PI / 3)
  })

  it("has the splitter values", () => {
    expect(SPLITTER_COPIES).toBe(3)
    expect(SPLITTER_COPY_HP_SHARE).toBe(0.3)
    expect(SPLITTER_COPY_OFFSET_PX).toBe(24)
  })

  it("has the pool sizes", () => {
    expect(SHIELD_ARC_POOL_SIZE).toBe(300)
    expect(BLAST_RING_POOL_SIZE).toBe(16)
    expect(BLOCK_SPARK_POOL_SIZE).toBe(16)
  })

  it("has the swarmer group values", () => {
    expect(SWARMER_GROUP_MIN).toBe(8)
    expect(SWARMER_GROUP_MAX).toBe(12)
    expect(MEAN_SWARMER_GROUP).toBe(10)
    expect(SWARMER_GROUP_RADIUS_PX).toBe(40)
  })

  it("has the placement values", () => {
    expect(FEATURED_SLOTS).toBe(3)
    expect(ENTRY_MINUTE_DEBUT).toBe(6)
    expect(ENTRY_MINUTE_FLOOR).toBe(2)
  })

  it("has a featured weight for each special type", () => {
    expect(FEATURED_WEIGHT).toEqual({
      swarmer: 1.5,
      shaman: 8,
      bomber: 8,
      shieldbearer: 6,
      splitter: 6,
    })
    expect(Object.keys(FEATURED_WEIGHT)).toEqual([...SPECIAL_ARCHETYPES])
  })
})

describe("enemyTypes.config relations", () => {
  it("keeps the shaman retreat inside its keep distance inside its fire range", () => {
    expect(SHAMAN_RETREAT_PX).toBeLessThan(SHAMAN_KEEP_DISTANCE_PX)
    expect(SHAMAN_KEEP_DISTANCE_PX).toBeLessThan(SHAMAN_FIRE_RANGE_PX)
  })

  it("primes the bomber inside its blast radius", () => {
    expect(BOMBER_PRIME_DISTANCE_PX).toBeLessThan(BOMBER_BLAST_RADIUS_PX)
  })

  it("keeps the swarmer group size ordered", () => {
    expect(SWARMER_GROUP_MIN).toBeLessThanOrEqual(MEAN_SWARMER_GROUP)
    expect(MEAN_SWARMER_GROUP).toBeLessThanOrEqual(SWARMER_GROUP_MAX)
  })

  it("lets a bolt reach the hero from the edge of the fire range (plan review C1)", () => {
    const reachPx = (ENEMY_BOLT_SPEED_PX_S * ENEMY_BOLT_LIFE_MS) / 1000
    expect(reachPx).toBeGreaterThanOrEqual(
      SHAMAN_FIRE_RANGE_PX + HERO_BODY_RADIUS + ENEMY_BOLT_RADIUS_PX
    )
  })
})
