import { describe, expect, it, vi } from "vitest"
import { Enemy, HIT_FLASH_TINT, ORC_TEXTURES } from "@/game/entities/Enemy"
import { ATTACK_EXIT_MARGIN_PX, STOP_DISTANCE } from "@/data/crowd.config"
import { composeEnemyVelocity, heroKeepOutDistance } from "@/data/crowdSeparation.rules"
import { ENEMY_TRAITS, ELITE_TINT } from "@/data/enemies.config"
import type { EnemyArchetype } from "@/data/enemies.config"
import { CROWD_RADIUS_PX } from "@/data/crowd.config"
import { SHIELD_TURN_RAD_PER_S } from "@/data/enemyTypes.config"
import { ShieldArcPool } from "@/game/pools/ShieldArcPool"
import type * as Phaser from "phaser"

// Feature 015 T024 (research R10, plan review C1): the enemy's velocity comes from
// composeEnemyVelocity in walk and in attack; frozen and knocked-back enemies ignore separation.

const SPEED = 80

interface MakeEnemyOptions {
  archetypeId?: EnemyArchetype
  arcs?: ShieldArcPool | null
}

/** A scene mock with just enough for a ShieldArcPool of `size` images. */
const makeArcPool = (size: number) => {
  const images = Array.from({ length: size }, () => ({
    setDepth: vi.fn(),
    setActive: vi.fn(),
    setVisible: vi.fn(),
    setPosition: vi.fn(),
    setRotation: vi.fn(),
    setScale: vi.fn(),
    destroy: vi.fn(),
  }))
  let created = 0
  const add = { image: vi.fn(() => images[created++]) }
  const graphics = {
    lineStyle: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    strokePath: vi.fn(),
    generateTexture: vi.fn(),
    destroy: vi.fn(),
  }
  const scene = {
    textures: { exists: vi.fn(() => false) },
    make: { graphics: vi.fn(() => graphics) },
    add,
  }
  const pool = new ShieldArcPool(scene as unknown as Phaser.Scene, size)
  return { pool, images, add }
}

const makeEnemy = (startX: number, options: MakeEnemyOptions = {}) => {
  const body = {
    enable: false,
    setVelocity: vi.fn(),
    setCircle: vi.fn(),
    setAllowGravity: vi.fn(),
    setCollideWorldBounds: vi.fn(),
  }
  const sprite = {
    x: 0,
    y: 0,
    body,
    anims: { isPlaying: true, pause: vi.fn(), resume: vi.fn(), stop: vi.fn(), currentAnim: null },
    on: vi.fn(),
    once: vi.fn(),
    off: vi.fn(),
    play: vi.fn(),
    setScale: vi.fn(),
    setDepth: vi.fn(),
    setActive: vi.fn(),
    setVisible: vi.fn(),
    setPosition: vi.fn(function (this: { x: number; y: number }, nx: number, ny: number) {
      this.x = nx
      this.y = ny
    }),
    setTint: vi.fn(),
    clearTint: vi.fn(),
    setAlpha: vi.fn(),
    setDataEnabled: vi.fn(),
    setData: vi.fn(),
  }
  const scene = { physics: { add: { sprite: vi.fn(() => sprite) } } }
  const enemy = new Enemy(scene as unknown as Phaser.Scene)
  enemy.setShieldArcs(options.arcs ?? null)
  enemy.spawn({
    archetypeId: options.archetypeId ?? "grunt",
    x: startX,
    y: 0,
    hp: 100,
    damage: 5,
    moveSpeed: SPEED,
    xpValue: 1,
    goldValue: 1,
  })
  sprite.play.mockClear()
  return { enemy, sprite, body }
}

const lastVelocity = (body: { setVelocity: ReturnType<typeof vi.fn> }) =>
  body.setVelocity.mock.calls.at(-1) as [number, number]

const expectedVelocity = (
  dx: number,
  dy: number,
  sepX: number,
  sepY: number,
  inAttack: boolean
) => {
  const out = { vx: 0, vy: 0, inAttack: false }
  composeEnemyVelocity(dx, dy, dx * dx + dy * dy, SPEED, sepX, sepY, inAttack, out)
  return out
}

describe("Enemy.trackTarget with separation", () => {
  it("walks at chase velocity plus the push", () => {
    const { enemy, body } = makeEnemy(200)
    enemy.trackTarget(0, 0, 7, -3)
    const expected = expectedVelocity(-200, 0, 7, -3, false)
    expect(lastVelocity(body)).toEqual([expected.vx, expected.vy])
    expect(expected.vx).toBeCloseTo(-SPEED + 7, 5)
  })

  it("gives an attacker the push and no chase", () => {
    const { enemy, body, sprite } = makeEnemy(STOP_DISTANCE - 8)
    enemy.trackTarget(0, 0, 5, 6)
    expect(lastVelocity(body)).toEqual([5, 6])
    expect(sprite.play).toHaveBeenCalledWith("orc_attack_left", true)
  })

  it("keeps attacking while a pushed attacker stays within STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX", () => {
    const { enemy, body, sprite } = makeEnemy(STOP_DISTANCE - 8)
    enemy.trackTarget(0, 0, 0, 0)
    sprite.play.mockClear()

    sprite.x = STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX - 1
    enemy.trackTarget(0, 0, 4, 0)
    expect(sprite.play).not.toHaveBeenCalled()
    expect(lastVelocity(body)).toEqual([4, 0])

    sprite.x = STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX + 1
    enemy.trackTarget(0, 0, 0, 0)
    expect(sprite.play).toHaveBeenCalledWith("orc_walk_left", true)
    expect(lastVelocity(body)[0]).toBeLessThan(0)
  })

  it("ignores separation while frozen", () => {
    const { enemy, body } = makeEnemy(200)
    enemy.freeze()
    enemy.trackTarget(0, 0, 50, 50)
    expect(lastVelocity(body)).toEqual([0, 0])
  })

  it("ignores separation during a knockback", () => {
    const { enemy, body } = makeEnemy(200)
    enemy.applyKnockback(1, 0, 24)
    enemy.trackTarget(0, 0, 50, 50)
    expect(lastVelocity(body)).toEqual([0, 0])
  })

  it("adds the push to a rush charge too", () => {
    const { enemy, body } = makeEnemy(200)
    enemy.startCharge(0, 1)
    enemy.trackTarget(0, 0, 9, 0)
    expect(lastVelocity(body)).toEqual([9, SPEED])
  })

  it("defaults to no push", () => {
    const { enemy, body } = makeEnemy(200)
    enemy.trackTarget(0, 0)
    expect(lastVelocity(body)).toEqual([-SPEED, 0])
  })
})

describe("Enemy.trackTarget keeps the hero an immovable body (T038)", () => {
  const FRAME_SECONDS = 1 / 60
  const RING = heroKeepOutDistance(18)

  it("walk: a push toward the hero stops at the ring", () => {
    const { enemy, body } = makeEnemy(RING)
    // The enemy sits on the ring; a strong inward push must not move it further in.
    enemy.trackTarget(0, 0, -500, 0, FRAME_SECONDS)
    const [vx] = lastVelocity(body)
    expect(vx).toBeGreaterThanOrEqual(-1e-9)
  })

  it("walk: an enemy further out may close in only up to the ring this frame", () => {
    const { enemy, body } = makeEnemy(RING + 1)
    enemy.trackTarget(0, 0, -500, 0, FRAME_SECONDS)
    const [vx] = lastVelocity(body)
    expect(vx * FRAME_SECONDS).toBeGreaterThanOrEqual(-1 - 1e-9)
  })

  it("charge: a rush on the hero stops at the ring", () => {
    const { enemy, body } = makeEnemy(RING)
    enemy.startCharge(-1, 0)
    enemy.trackTarget(0, 0, 0, 0, FRAME_SECONDS)
    const [vx] = lastVelocity(body)
    expect(vx).toBeGreaterThanOrEqual(-1e-9)
  })

  it("without dtSeconds nothing is clamped", () => {
    const { enemy, body } = makeEnemy(RING)
    enemy.trackTarget(0, 0, -500, 0)
    expect(lastVelocity(body)[0]).toBeLessThan(0)
  })
})

describe("Enemy physics body (T038)", () => {
  it("centres the circle in the 480 px frame: radius 216, offset 24", () => {
    const { body } = makeEnemy(0)
    expect(body.setCircle).toHaveBeenCalledWith(216, 24, 24)
  })
})

// ─── Feature 016 T007 ────────────────────────────────────────────────────────

const ORC_SCALE = 40 / 480
const FRAME_SECONDS = 1 / 60

describe("Enemy per-type looks (feature 016 T007)", () => {
  it("applies each type's tint and scale at spawn", () => {
    const { enemy, sprite } = makeEnemy(300, { archetypeId: "swarmer" })
    expect(sprite.setScale).toHaveBeenLastCalledWith(ORC_SCALE * ENEMY_TRAITS.swarmer.look.scale)
    expect(sprite.setTint).toHaveBeenLastCalledWith(ENEMY_TRAITS.swarmer.look.tint)
    expect(enemy.baseTint).toBe(ENEMY_TRAITS.swarmer.look.tint)
  })

  it("scales the crowd radius and the body radius with look.scale", () => {
    const { enemy } = makeEnemy(300, { archetypeId: "shieldbearer" })
    const lookScale = ENEMY_TRAITS.shieldbearer.look.scale
    expect(enemy.crowdRadius).toBeCloseTo(CROWD_RADIUS_PX * lookScale)
    expect(enemy.bodyRadius).toBeCloseTo((CROWD_RADIUS_PX - 2) * lookScale)
  })

  it("leaves a plain type untinted at scale 1", () => {
    const { enemy, sprite } = makeEnemy(300)
    expect(sprite.setScale).toHaveBeenLastCalledWith(ORC_SCALE)
    expect(sprite.setTint).not.toHaveBeenCalled()
    expect(enemy.baseTint).toBeNull()
    expect(enemy.crowdRadius).toBe(CROWD_RADIUS_PX)
  })

  it("keeps the elite scale and radius as today: look scale 1, x1.5 once", () => {
    expect(ENEMY_TRAITS.elite.look).toEqual({ tint: ELITE_TINT, scale: 1 })
    const { enemy, sprite } = makeEnemy(300, { archetypeId: "elite" })
    expect(sprite.setScale).toHaveBeenLastCalledWith(ORC_SCALE)
    expect(enemy.baseTint).toBe(ELITE_TINT)
    expect(enemy.crowdRadius).toBe(CROWD_RADIUS_PX)
    enemy.isElite = true
    expect(enemy.crowdRadius).toBe(CROWD_RADIUS_PX * 1.5)
    expect(enemy.bodyRadius).toBe((CROWD_RADIUS_PX - 2) * 1.5)
  })

  it("starts with firstHitStageMs at -1", () => {
    const { enemy } = makeEnemy(300)
    expect(enemy.firstHitStageMs).toBe(-1)
    enemy.firstHitStageMs = 1234
    enemy.reset()
    enemy.spawn({
      archetypeId: "grunt",
      x: 0,
      y: 0,
      hp: 1,
      damage: 1,
      moveSpeed: 1,
      xpValue: 0,
      goldValue: 0,
    })
    expect(enemy.firstHitStageMs).toBe(-1)
  })

  // Feature 016 T027 (research R13): the DEV time-to-kill needs the stage time of the first hit.
  it("stamps firstHitStageMs with the stage time the scene set, on the first hit only", () => {
    const { enemy } = makeEnemy(300)
    Enemy.setStageTimeMs(12_345)
    enemy.applyDamage(1)
    Enemy.setStageTimeMs(20_000)
    enemy.applyDamage(1)

    expect(enemy.firstHitStageMs).toBe(12_345)
  })

  it("does not stamp a hit on a dead enemy", () => {
    const { enemy } = makeEnemy(300)
    Enemy.setStageTimeMs(5_000)
    enemy.alive = false
    enemy.applyDamage(1)

    expect(enemy.firstHitStageMs).toBe(-1)
  })

  it("restores the type's tint after a hit flash", () => {
    const { enemy, sprite } = makeEnemy(300, { archetypeId: "swarmer" })
    enemy.applyDamage(1)
    expect(sprite.setTint).toHaveBeenLastCalledWith(0xff4030)
    enemy.update(80)
    expect(sprite.setTint).toHaveBeenLastCalledWith(ENEMY_TRAITS.swarmer.look.tint)
    expect(sprite.clearTint).not.toHaveBeenCalled()
  })

  it("restores the elite orange after a hit flash and after a freeze", () => {
    const { enemy, sprite } = makeEnemy(300, { archetypeId: "elite" })
    enemy.applyDamage(1)
    enemy.update(80)
    expect(sprite.setTint).toHaveBeenLastCalledWith(ELITE_TINT)
    enemy.freeze()
    enemy.update(2000)
    expect(enemy.isFrozen).toBe(false)
    expect(sprite.setTint).toHaveBeenLastCalledWith(ELITE_TINT)
    expect(sprite.clearTint).not.toHaveBeenCalled()
  })
})

describe("Enemy shaman (feature 016 T007)", () => {
  it("never reaches the attack state and keeps its distance", () => {
    const { enemy, body } = makeEnemy(100, { archetypeId: "shaman" })
    enemy.trackTarget(0, 0, 0, 0, FRAME_SECONDS)
    expect(enemy.isAttacking).toBe(false)
    // 100 px is below the retreat threshold: it backs away from the hero (to +x).
    expect(lastVelocity(body)[0]).toBeGreaterThan(0)
    const touching = makeEnemy(10, { archetypeId: "shaman" })
    touching.enemy.trackTarget(0, 0, 0, 0, FRAME_SECONDS)
    expect(touching.enemy.isAttacking).toBe(false)
  })
})

describe("Enemy bomber (feature 016 T007)", () => {
  const spawnPriming = () => {
    const made = makeEnemy(50, { archetypeId: "bomber" })
    made.enemy.bomber.state = "priming"
    made.enemy.bomber.remainingMs = 800
    return made
  }

  it("stops chasing while priming and takes only the push", () => {
    const { enemy, body } = spawnPriming()
    enemy.trackTarget(0, 0, 3, -2)
    expect(lastVelocity(body)).toEqual([3, -2])
  })

  it("never enters the attack state, even on top of the hero", () => {
    const { enemy } = makeEnemy(10, { archetypeId: "bomber" })
    enemy.trackTarget(0, 0)
    expect(enemy.isAttacking).toBe(false)
  })

  it("flashes the tint every 100 ms while priming and restores the base tint after", () => {
    const { enemy, sprite } = spawnPriming()
    enemy.update(16)
    const flashTint = sprite.setTint.mock.calls.at(-1)?.[0]
    expect(flashTint).not.toBe(ENEMY_TRAITS.bomber.look.tint)
    enemy.update(100)
    expect(sprite.setTint).toHaveBeenLastCalledWith(ENEMY_TRAITS.bomber.look.tint)
    enemy.update(100)
    expect(sprite.setTint).toHaveBeenLastCalledWith(flashTint)
  })

  it("pauses the flash while frozen", () => {
    const { enemy, sprite } = spawnPriming()
    enemy.update(16)
    enemy.freeze()
    sprite.setTint.mockClear()
    enemy.update(100)
    expect(sprite.setTint).not.toHaveBeenCalled()
  })

  it("resets the bomber state on reset and spawn", () => {
    const { enemy } = spawnPriming()
    enemy.reset()
    expect(enemy.bomber.state).toBe("approach")
  })
})

describe("Enemy shieldbearer (feature 016 T007)", () => {
  it("turns toward the hero at 90 degrees per second at most", () => {
    const { enemy } = makeEnemy(300, { archetypeId: "shieldbearer" })
    // The first track snaps the facing to the hero (east, 0); then the hero is straight up (-y) and
    // the facing must turn by -PI/2 (full turn needs 1 s).
    enemy.trackTarget(600, 0, 0, 0, FRAME_SECONDS)
    for (let frame = 0; frame < 30; frame++) enemy.trackTarget(300, -300, 0, 0, FRAME_SECONDS)
    expect(Math.abs(enemy.shieldFacingRad)).toBeCloseTo(SHIELD_TURN_RAD_PER_S * 0.5, 5)
  })

  it("faces the hero on the first track after a spawn east of the hero, then turns at the capped rate", () => {
    const { enemy } = makeEnemy(300, { archetypeId: "shieldbearer" })
    enemy.trackTarget(0, 0, 0, 0, FRAME_SECONDS)
    expect(Math.abs(enemy.shieldFacingRad)).toBeCloseTo(Math.PI, 5)
    // The hero moves straight down: from facing PI the shield turns at 90 deg/s, not at once.
    const before = enemy.shieldFacingRad
    enemy.trackTarget(300, 300, 0, 0, 0.5)
    expect(Math.abs(enemy.shieldFacingRad - before)).toBeCloseTo(SHIELD_TURN_RAD_PER_S * 0.5, 5)
  })

  it("faces the hero again on the first track after a reset", () => {
    const { enemy } = makeEnemy(300, { archetypeId: "shieldbearer" })
    enemy.trackTarget(600, 0, 0, 0, FRAME_SECONDS)
    expect(enemy.shieldFacingRad).toBe(0)
    enemy.reset()
    enemy.spawn({
      archetypeId: "shieldbearer",
      x: 300,
      y: 0,
      hp: 100,
      damage: 5,
      moveSpeed: SPEED,
      xpValue: 1,
      goldValue: 1,
    })
    // Hero to the west: a respawned shield snaps to PI at once instead of turning from 0.
    enemy.trackTarget(0, 0, 0, 0, FRAME_SECONDS)
    expect(Math.abs(enemy.shieldFacingRad)).toBeCloseTo(Math.PI, 5)
  })

  it("does not turn while frozen", () => {
    const { enemy } = makeEnemy(300, { archetypeId: "shieldbearer" })
    enemy.freeze()
    enemy.trackTarget(300, -300, 0, 0, 0.5)
    expect(enemy.shieldFacingRad).toBe(0)
  })

  it("keeps turning while knocked back", () => {
    const { enemy } = makeEnemy(300, { archetypeId: "shieldbearer" })
    enemy.trackTarget(600, 0, 0, 0, FRAME_SECONDS)
    enemy.applyKnockback(1, 0, 24)
    enemy.trackTarget(300, -300, 0, 0, 0.25)
    expect(Math.abs(enemy.shieldFacingRad)).toBeCloseTo(SHIELD_TURN_RAD_PER_S * 0.25, 5)
  })

  it("takes an arc from the pool and returns it on death and on reset", () => {
    const { pool } = makeArcPool(2)
    const first = makeEnemy(300, { archetypeId: "shieldbearer", arcs: pool })
    expect(pool.freeSlots).toBe(1)
    first.enemy.die()
    expect(pool.freeSlots).toBe(2)

    const second = makeEnemy(300, { archetypeId: "shieldbearer", arcs: pool })
    expect(pool.freeSlots).toBe(1)
    second.enemy.reset()
    expect(pool.freeSlots).toBe(2)
  })

  it("moves the arc with the enemy and rotates it to the facing", () => {
    const { pool, images } = makeArcPool(1)
    const { enemy, sprite } = makeEnemy(300, { archetypeId: "shieldbearer", arcs: pool })
    sprite.x = 120
    sprite.y = 40
    enemy.update(16)
    expect(images[0].setPosition).toHaveBeenLastCalledWith(120, 40)
    expect(images[0].setRotation).toHaveBeenLastCalledWith(enemy.shieldFacingRad)
  })

  it("spawns without an arc when the pool is empty and still faces the hero", () => {
    const { pool } = makeArcPool(1)
    makeEnemy(300, { archetypeId: "shieldbearer", arcs: pool })
    expect(pool.freeSlots).toBe(0)
    const { enemy } = makeEnemy(300, { archetypeId: "shieldbearer", arcs: pool })
    expect(() => enemy.update(16)).not.toThrow()
    enemy.trackTarget(300, -300, 0, 0, FRAME_SECONDS)
    expect(enemy.shieldFacingRad).not.toBe(0)
  })

  it("takes no arc for other types", () => {
    const { pool } = makeArcPool(2)
    makeEnemy(300, { archetypeId: "grunt", arcs: pool })
    expect(pool.freeSlots).toBe(2)
  })
})

// Feature 021 T010 (research R4): the position of the last obstacle resolve starts at the spawn.
describe("Enemy.resolvedX / resolvedY (feature 021)", () => {
  it("is set to the spawn position", () => {
    const { enemy } = makeEnemy(123)

    enemy.spawn({
      archetypeId: "grunt",
      x: -80,
      y: 31,
      hp: 10,
      damage: 1,
      moveSpeed: SPEED,
      xpValue: 1,
      goldValue: 1,
    })

    expect(enemy.resolvedX).toBe(-80)
    expect(enemy.resolvedY).toBe(31)
  })
})

// Feature 028 T016 (research R5): Toxic Pool's poison memory starts at zero for every spawn.
describe("Enemy.poisonedUntilMs (feature 028)", () => {
  it("is 0 after spawn, also when the pooled enemy was poisoned before", () => {
    const { enemy } = makeEnemy(100)
    expect(enemy.poisonedUntilMs).toBe(0)

    enemy.poisonedUntilMs = 4_000
    enemy.spawn({
      archetypeId: "grunt",
      x: 0,
      y: 0,
      hp: 10,
      damage: 1,
      moveSpeed: SPEED,
      xpValue: 1,
      goldValue: 1,
    })

    expect(enemy.poisonedUntilMs).toBe(0)
  })
})

// Feature 028 T034 (data-model section 5 Revision 1): Golden Ward's per-spark and band hit times (revision 4).
describe("Enemy.wardHitMs (feature 028)", () => {
  it("holds 6 slots (5 sparks and the band), all -Infinity after spawn, also when the pooled enemy was hit before", () => {
    const { enemy } = makeEnemy(100)
    expect(enemy.wardHitMs).toBeInstanceOf(Float64Array)
    expect(enemy.wardHitMs).toHaveLength(6)

    enemy.wardHitMs[0] = 1_000
    enemy.wardHitMs[5] = 2_000
    enemy.spawn({
      archetypeId: "grunt",
      x: 0,
      y: 0,
      hp: 10,
      damage: 1,
      moveSpeed: SPEED,
      xpValue: 1,
      goldValue: 1,
    })

    expect(Array.from(enemy.wardHitMs)).toEqual(Array(6).fill(Number.NEGATIVE_INFINITY))
  })
})

// Feature 040 Revision 3 T031 (research R23 "Spawn count"): a locked volley arrow stores its
// enemy and the enemy's spawnCount; the pooled enemy counts every spawn, so a reused slot is never
// chased by an arrow fired at its previous life.
describe("Enemy.spawnCount (feature 040 Revision 3)", () => {
  const spawnAgain = (enemy: Enemy): void =>
    enemy.spawn({
      archetypeId: "grunt",
      x: 0,
      y: 0,
      hp: 10,
      damage: 1,
      moveSpeed: SPEED,
      xpValue: 1,
      goldValue: 1,
    })

  it("rises by 1 per spawn(), and a kill or reset keeps it", () => {
    const { enemy } = makeEnemy(100)
    const afterFirstSpawn = enemy.spawnCount
    expect(afterFirstSpawn).toBe(1)

    spawnAgain(enemy)
    expect(enemy.spawnCount).toBe(afterFirstSpawn + 1)

    enemy.die()
    expect(enemy.spawnCount).toBe(afterFirstSpawn + 1)
    spawnAgain(enemy)
    expect(enemy.spawnCount).toBe(afterFirstSpawn + 2)
  })
})

// Feature 034 T003 (contract C3; research R1): a kill frees the enemy at once. `die()` ends its
// gameplay and hides its sprite; the death clip plays on a separate corpse (CorpsePool), so the
// enemy has no clip, no callback and no dying state, and keeps its reward fields until re-spawned.
describe("Enemy.die (feature 034)", () => {
  /** Private countdowns read through a cast: die() has no other observable effect on them. */
  type PrivateTimers = { knockbackRemainingMs: number; freezeRemainingMs: number }

  it("takes no callback", () => {
    const { enemy } = makeEnemy(300)
    expect(enemy.die).toHaveLength(0)
  })

  it("ends the enemy's gameplay: not alive, not frozen, no knockback, no attack", () => {
    const { enemy, sprite } = makeEnemy(STOP_DISTANCE - 8)
    enemy.trackTarget(0, 0)
    enemy.attackDamageActive = true
    expect(enemy.isAttacking).toBe(true)
    enemy.freeze()

    enemy.die()

    expect(enemy.alive).toBe(false)
    expect(enemy.isFrozen).toBe(false)
    expect(sprite.anims.resume).toHaveBeenCalled()
    expect(enemy.attackDamageActive).toBe(false)
    expect(enemy.isAttacking).toBe(false)
    expect(enemy.isHolding).toBe(false)
  })

  it("drops a knockback in progress", () => {
    const { enemy } = makeEnemy(300)
    enemy.applyKnockback(1, 0, 24)
    expect((enemy as unknown as PrivateTimers).knockbackRemainingMs).toBeGreaterThan(0)

    enemy.die()

    expect((enemy as unknown as PrivateTimers).knockbackRemainingMs).toBe(0)
  })

  it("turns the body off with velocity 0, stops the animation and hides the sprite", () => {
    const { enemy, sprite, body } = makeEnemy(300)
    body.enable = true

    enemy.die()

    expect(body.enable).toBe(false)
    expect(body.setVelocity).toHaveBeenLastCalledWith(0, 0)
    expect(sprite.anims.stop).toHaveBeenCalled()
    expect(sprite.setActive).toHaveBeenLastCalledWith(false)
    expect(sprite.setVisible).toHaveBeenLastCalledWith(false)
  })

  it("does not play the death clip or listen for its end", () => {
    const { enemy, sprite } = makeEnemy(300)
    sprite.on.mockClear()
    sprite.once.mockClear()

    enemy.die()

    expect(sprite.play).not.toHaveBeenCalledWith(ORC_TEXTURES.death)
    expect(sprite.once).not.toHaveBeenCalled()
    expect(sprite.on).not.toHaveBeenCalledWith("animationcomplete", expect.anything())
  })

  it("keeps the reward fields and the position as they were at the kill", () => {
    const { enemy, sprite } = makeEnemy(300, { archetypeId: "brute" })
    enemy.isElite = true
    sprite.setPosition(140, -60)

    enemy.die()

    expect(enemy.archetypeId).toBe("brute")
    expect(enemy.maxHp).toBe(100)
    expect(enemy.xpValue).toBe(1)
    expect(enemy.goldValue).toBe(1)
    expect(enemy.isElite).toBe(true)
    expect(sprite.x).toBe(140)
    expect(sprite.y).toBe(-60)
  })

  it("has no dying state any more", () => {
    const { enemy } = makeEnemy(300)
    enemy.die()
    expect("isDying" in enemy).toBe(false)
  })

  it("does nothing on later frames", () => {
    const { enemy, sprite } = makeEnemy(300)
    enemy.applyDamage(1)
    enemy.die()
    sprite.setTint.mockClear()
    sprite.clearTint.mockClear()
    sprite.setPosition.mockClear()

    enemy.update(500)

    expect(sprite.setTint).not.toHaveBeenCalled()
    expect(sprite.clearTint).not.toHaveBeenCalled()
    expect(sprite.setPosition).not.toHaveBeenCalled()
  })

  it("behaves as a fresh enemy when spawn() takes it again", () => {
    const { enemy, sprite, body } = makeEnemy(300, { archetypeId: "brute" })
    enemy.isElite = true
    enemy.applyDamage(30)
    enemy.freeze()
    enemy.die()

    enemy.spawn({
      archetypeId: "swarmer",
      x: -50,
      y: 75,
      hp: 12,
      damage: 2,
      moveSpeed: SPEED,
      xpValue: 3,
      goldValue: 4,
    })

    expect(enemy.alive).toBe(true)
    expect(enemy.archetypeId).toBe("swarmer")
    expect(enemy.hp).toBe(12)
    expect(enemy.maxHp).toBe(12)
    expect(enemy.isElite).toBe(false)
    expect(enemy.isFrozen).toBe(false)
    expect(enemy.hitFlashRemainingMs).toBe(0)
    expect((enemy as unknown as PrivateTimers).freezeRemainingMs).toBe(0)
    expect(enemy.baseTint).toBe(ENEMY_TRAITS.swarmer.look.tint)
    expect(sprite.x).toBe(-50)
    expect(sprite.y).toBe(75)
    expect(sprite.setActive).toHaveBeenLastCalledWith(true)
    expect(sprite.setVisible).toHaveBeenLastCalledWith(true)
    expect(sprite.play).toHaveBeenLastCalledWith(ORC_TEXTURES.walkFront)
    expect(body.enable).toBe(true)
  })
})

// Feature 034 T003 (contract C3; research R2): what the corpse pool reads from a killed enemy.
describe("Enemy hit flash for the corpse (feature 034)", () => {
  it("exports the hit-flash tint the enemy shows", () => {
    const { enemy, sprite } = makeEnemy(300)
    enemy.applyDamage(1)
    expect(sprite.setTint).toHaveBeenLastCalledWith(HIT_FLASH_TINT)
    expect(HIT_FLASH_TINT).toBe(0xff4030)
  })

  it("reports the flash time left through a read-only getter", () => {
    const { enemy } = makeEnemy(300)
    expect(enemy.hitFlashRemainingMs).toBe(0)
    enemy.applyDamage(1)
    expect(enemy.hitFlashRemainingMs).toBe(80)
    enemy.update(30)
    expect(enemy.hitFlashRemainingMs).toBe(50)
    const descriptor = Object.getOwnPropertyDescriptor(Enemy.prototype, "hitFlashRemainingMs")
    expect(descriptor?.get).toBeTypeOf("function")
    expect(descriptor?.set).toBeUndefined()
  })

  it("reports 0, never a negative time, once the flash has run out", () => {
    const { enemy } = makeEnemy(300)
    enemy.applyDamage(1)
    enemy.update(100)
    expect(enemy.hitFlashRemainingMs).toBe(0)
  })
})
