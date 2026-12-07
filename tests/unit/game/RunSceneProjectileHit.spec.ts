import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { RunScene } from "@/game/scenes/RunScene"
import { ProjectilePool } from "@/game/pools/ProjectilePool"
import { HitSparkSystem } from "@/game/systems/HitSparkSystem"
import { createSceneStub } from "tests/helpers/phaserStub"

// Feature 019 T009: the arrow's hit rule in the projectile overlap handlers. The Arcade body of an
// arrow is a circle that encloses the drawn arrow (broad phase); the handlers then test the exact
// oriented rectangle against the target's circle (narrow phase, research R4) before a hit counts.
// The probes are plain objects; the real methods are called through RunScene.prototype.

const ARROW_HALF_LENGTH = 17
const ARROW_HALF_WIDTH = 3.5
const TARGET_RADIUS = 18

interface Point {
  x: number
  y: number
}

interface ProjectileOptions {
  look?: "arrow" | "dot"
  /** The arrow's body centre: where the arrow is now. */
  center?: Point
  /** The sprite position: stale inside an overlap callback (research R4). */
  sprite?: Point
  velocityX?: number
  piercesRemaining?: number
  /** Feature 036: for the bow and Storm arrows, the damage before the crit roll (unrounded). */
  damage?: number
}

const makeProjectile = (options: ProjectileOptions = {}) => {
  const center = options.center ?? { x: 0, y: 0 }
  const look = options.look ?? "arrow"
  return {
    alive: true,
    look,
    dirX: 1,
    dirY: 0,
    hitHalfLength: look === "arrow" ? ARROW_HALF_LENGTH : 0,
    hitHalfWidth: look === "arrow" ? ARROW_HALF_WIDTH : 0,
    damage: options.damage ?? 9,
    piercesRemaining: options.piercesRemaining ?? 0,
    hitSprites: new Set<unknown>(),
    sprite: {
      x: options.sprite?.x ?? center.x,
      y: options.sprite?.y ?? center.y,
      body: {
        center: { x: center.x, y: center.y },
        velocity: { x: options.velocityX ?? 540, y: 0 },
      },
    },
  }
}

const makeTarget = (
  x: number,
  y: number,
  options: { lethal?: boolean; behaviour?: string } = {}
) => ({
  alive: true,
  applyDamage: vi.fn(() => options.lethal ?? false),
  sprite: { x, y, body: { center: { x, y }, halfWidth: TARGET_RADIUS } },
  traits: { behaviour: options.behaviour ?? "chase" },
  shieldFacingRad: 0,
})

interface HitProbe {
  projectiles: { release: ReturnType<typeof vi.fn> }
  damageNumbers: { spawn: ReturnType<typeof vi.fn> }
  abilities: { playBlockSpark: ReturnType<typeof vi.fn> }
  hitContact: Point
  hitSparks: { play: ReturnType<typeof vi.fn> } | null
  blockWithShield: unknown
  arrowTouchesBody: unknown
  resolveActiveProjectileHit: unknown
  activeSkills: { resolveProjectileHit: ReturnType<typeof vi.fn> }
  onEnemyKilled: ReturnType<typeof vi.fn>
  onBossKilled: ReturnType<typeof vi.fn>
  /** Feature 036: a non-active arrow hit rolls its crit on the combat stream. */
  runRandom: { streams: { combat: ReturnType<typeof vi.fn<() => number>> } }
  player: { critRollChance: number; critDmg: number }
}

const prototype = RunScene.prototype as unknown as {
  blockWithShield: unknown
  arrowTouchesBody: unknown
  resolveActiveProjectileHit: unknown
  onProjectileHitEnemy: (
    this: HitProbe,
    projectile: unknown,
    enemy: unknown,
    sprite: unknown
  ) => void
  onProjectileHitBoss: (this: HitProbe, projectile: unknown, boss: unknown, sprite: unknown) => void
}

interface CritOptions {
  /** The combat stream's draws in turn; then 0.99 (no crit). */
  draws?: number[]
  critRollChance?: number
  critDmg?: number
}

// Feature 036: the hero rolls no crit by default (roll chance 0), so the older tests see the
// projectile's damage as it is.
const makeProbe = (crit: CritOptions = {}): HitProbe => {
  const draws = crit.draws ?? []
  let nextDraw = 0
  return {
    projectiles: { release: vi.fn() },
    damageNumbers: { spawn: vi.fn() },
    abilities: { playBlockSpark: vi.fn() },
    hitContact: { x: 0, y: 0 },
    hitSparks: { play: vi.fn(() => true) },
    blockWithShield: prototype.blockWithShield,
    arrowTouchesBody: prototype.arrowTouchesBody,
    resolveActiveProjectileHit: prototype.resolveActiveProjectileHit,
    activeSkills: { resolveProjectileHit: vi.fn(() => true) },
    onEnemyKilled: vi.fn(),
    onBossKilled: vi.fn(),
    runRandom: { streams: { combat: vi.fn(() => draws[nextDraw++] ?? 0.99) } },
    player: { critRollChance: crit.critRollChance ?? 0, critDmg: crit.critDmg ?? 2 },
  }
}

const hitEnemy = (
  probe: HitProbe,
  projectile: ReturnType<typeof makeProjectile>,
  enemy: ReturnType<typeof makeTarget>
): void => prototype.onProjectileHitEnemy.call(probe, projectile, enemy, enemy.sprite)

const hitBoss = (
  probe: HitProbe,
  projectile: ReturnType<typeof makeProjectile>,
  boss: ReturnType<typeof makeTarget>
): void => prototype.onProjectileHitBoss.call(probe, projectile, boss, boss.sprite)

// The enemy beside the arrow's middle: the broad circle (radius 18 + 18) overlaps it, the
// rectangle (half width 3.5 + 18 = 21.5) does not.
const BESIDE = { x: 0, y: 30 }
// The enemy in front: the arrow's tip (17) is within the enemy's radius (30 - 17 = 13 < 18).
const IN_FRONT = { x: 30, y: 0 }

describe("arrow narrow phase in the projectile → enemy overlap (feature 019)", () => {
  it("ignores an arrow whose broad circle overlaps the enemy but whose rectangle does not", () => {
    const probe = makeProbe()
    const projectile = makeProjectile()
    const enemy = makeTarget(BESIDE.x, BESIDE.y)

    hitEnemy(probe, projectile, enemy)

    expect(enemy.applyDamage).not.toHaveBeenCalled()
    expect(probe.damageNumbers.spawn).not.toHaveBeenCalled()
    expect(projectile.hitSprites.size).toBe(0)
    expect(probe.projectiles.release).not.toHaveBeenCalled()
  })

  it("hits an enemy the arrow touches: damage, number, hit recorded, released", () => {
    const probe = makeProbe()
    // Feature 036: the projectile has no crit flag any more (the hit rolls it); this probe's hero
    // never crits, so the number shows the projectile's damage as a normal hit.
    const projectile = makeProjectile()
    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y)

    hitEnemy(probe, projectile, enemy)

    expect(enemy.applyDamage).toHaveBeenCalledWith(9)
    expect(probe.damageNumbers.spawn).toHaveBeenCalledWith(IN_FRONT.x, IN_FRONT.y, 9, false)
    expect(projectile.hitSprites.has(enemy.sprite)).toBe(true)
    expect(probe.projectiles.release).toHaveBeenCalledWith(projectile)
    expect(probe.onEnemyKilled).not.toHaveBeenCalled()
  })

  it("writes the contact point into the scratch point without replacing it", () => {
    const probe = makeProbe()
    const scratch = probe.hitContact

    hitEnemy(probe, makeProjectile(), makeTarget(IN_FRONT.x, IN_FRONT.y))

    expect(probe.hitContact).toBe(scratch)
    expect(scratch.x).toBeCloseTo(ARROW_HALF_LENGTH, 10)
    expect(scratch.y).toBeCloseTo(0, 10)
  })

  it("consumes one pierce charge, releases on the first hit without pierce and never on infinite pierce", () => {
    const probe = makeProbe()
    const finite = makeProjectile({ piercesRemaining: 2 })
    hitEnemy(probe, finite, makeTarget(IN_FRONT.x, IN_FRONT.y))
    expect(finite.piercesRemaining).toBe(1)

    const infinite = makeProjectile({ piercesRemaining: -1 })
    hitEnemy(probe, infinite, makeTarget(IN_FRONT.x, IN_FRONT.y))
    expect(infinite.piercesRemaining).toBe(-1)

    expect(probe.projectiles.release).not.toHaveBeenCalled()

    const single = makeProjectile({ piercesRemaining: 0 })
    hitEnemy(probe, single, makeTarget(IN_FRONT.x, IN_FRONT.y))
    expect(probe.projectiles.release).toHaveBeenCalledWith(single)
  })

  it("routes a lethal hit to onEnemyKilled", () => {
    const probe = makeProbe()
    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y, { lethal: true })

    hitEnemy(probe, makeProjectile(), enemy)

    expect(probe.onEnemyKilled).toHaveBeenCalledWith(enemy)
  })

  it("hits a piercing arrow's enemy at most once, however many frames it overlaps", () => {
    const probe = makeProbe()
    const projectile = makeProjectile({ piercesRemaining: 3 })
    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y)

    hitEnemy(probe, projectile, enemy)
    hitEnemy(probe, projectile, enemy)
    hitEnemy(probe, projectile, enemy)

    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
    expect(projectile.piercesRemaining).toBe(2)
  })

  it("tests a miss again on the next frame: the same enemy is hit once the arrow has moved on", () => {
    const probe = makeProbe()
    const projectile = makeProjectile({ piercesRemaining: 1 })
    const enemy = makeTarget(BESIDE.x, BESIDE.y)
    hitEnemy(probe, projectile, enemy)
    expect(enemy.applyDamage).not.toHaveBeenCalled()

    // Next frame: the arrow's body centre is closer to the enemy's side (along the flight).
    projectile.sprite.body.center.x = 0
    projectile.sprite.body.center.y = 20
    hitEnemy(probe, projectile, enemy)
    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("lets a dot projectile hit by the broad overlap alone, as before", () => {
    const probe = makeProbe()
    const projectile = makeProjectile({ look: "dot" })
    const enemy = makeTarget(BESIDE.x, BESIDE.y)

    hitEnemy(probe, projectile, enemy)

    expect(enemy.applyDamage).toHaveBeenCalledWith(9)
    expect(probe.projectiles.release).toHaveBeenCalledWith(projectile)
  })

  it("reads the arrow's position from its body centre, not from the stale sprite position", () => {
    // Inside a real overlap callback the sprite still holds the frame's start position, 18 px behind.
    const probe = makeProbe()
    const stale = { x: -18, y: 0 }
    const projectile = makeProjectile({ center: { x: 0, y: 0 }, sprite: stale })

    // Touches the arrow at its body centre (tip at 17, enemy centre at 30), far from the stale position.
    const atBody = makeTarget(IN_FRONT.x, IN_FRONT.y)
    hitEnemy(probe, projectile, atBody)
    expect(atBody.applyDamage).toHaveBeenCalledTimes(1)

    // Touches only the stale sprite position (its tail reaches -35, the enemy at -50 is 15 px away;
    // from the body centre the tail reaches -17 and the enemy is 33 px away).
    const atSprite = makeTarget(-50, 0)
    const second = makeProjectile({ center: { x: 0, y: 0 }, sprite: stale })
    hitEnemy(probe, second, atSprite)
    expect(atSprite.applyDamage).not.toHaveBeenCalled()
  })

  it("applies a shieldbearer's front block only after the narrow phase passes", () => {
    const probe = makeProbe()
    // Coming at the shield's front arc (facing 0, arrow flying left).
    const beside = makeTarget(BESIDE.x, BESIDE.y, { behaviour: "shield" })
    const missed = makeProjectile({ velocityX: -540 })
    hitEnemy(probe, missed, beside)
    expect(probe.projectiles.release).not.toHaveBeenCalled()
    expect(probe.abilities.playBlockSpark).not.toHaveBeenCalled()
    expect(missed.hitSprites.size).toBe(0)
    expect(beside.applyDamage).not.toHaveBeenCalled()

    const touching = makeTarget(-IN_FRONT.x, IN_FRONT.y, { behaviour: "shield" })
    const blocked = makeProjectile({ velocityX: -540, piercesRemaining: -1 })
    blocked.dirX = -1
    hitEnemy(probe, blocked, touching)
    expect(probe.projectiles.release).toHaveBeenCalledWith(blocked)
    expect(probe.abilities.playBlockSpark).toHaveBeenCalledTimes(1)
    expect(touching.applyDamage).not.toHaveBeenCalled()
    expect(blocked.hitSprites.size).toBe(0)
  })
})

describe("arrow narrow phase in the projectile → boss overlap (feature 019)", () => {
  it("ignores a boss the arrow's rectangle does not touch", () => {
    const probe = makeProbe()
    const projectile = makeProjectile()
    const boss = makeTarget(BESIDE.x, BESIDE.y)

    hitBoss(probe, projectile, boss)

    expect(boss.applyDamage).not.toHaveBeenCalled()
    expect(probe.damageNumbers.spawn).not.toHaveBeenCalled()
    expect(projectile.hitSprites.size).toBe(0)
    expect(probe.projectiles.release).not.toHaveBeenCalled()
  })

  it("hits a boss the arrow touches, and routes a lethal hit to onBossKilled", () => {
    const probe = makeProbe()
    const projectile = makeProjectile()
    const boss = makeTarget(IN_FRONT.x, IN_FRONT.y, { lethal: true })

    hitBoss(probe, projectile, boss)

    expect(boss.applyDamage).toHaveBeenCalledWith(9)
    expect(probe.damageNumbers.spawn).toHaveBeenCalledWith(IN_FRONT.x, IN_FRONT.y, 9, false)
    expect(projectile.hitSprites.has(boss.sprite)).toBe(true)
    expect(probe.projectiles.release).toHaveBeenCalledWith(projectile)
    expect(probe.onBossKilled).toHaveBeenCalledWith(boss)
  })

  it("lets a dot projectile hit a boss by the broad overlap alone", () => {
    const probe = makeProbe()
    const boss = makeTarget(BESIDE.x, BESIDE.y)

    hitBoss(probe, makeProjectile({ look: "dot" }), boss)

    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
  })
})

// Feature 019 T015 (contracts/hit-sparks.md "Projectile hit flow" step 5; spec FR-008, FR-009,
// FR-012, FR-013): an arrow hit plays one splash at the contact point along the flight direction.
describe("hit sparks on arrow hits (feature 019)", () => {
  it("plays one splash at the contact point with the arrow's direction, after the damage", () => {
    const probe = makeProbe()
    const projectile = makeProjectile()
    projectile.dirX = 0.6
    projectile.dirY = 0.8
    // The arrow flies down-right; the enemy sits ahead along that line.
    projectile.hitHalfLength = ARROW_HALF_LENGTH
    const enemy = makeTarget(18, 24)

    hitEnemy(probe, projectile, enemy)

    expect(probe.hitSparks?.play).toHaveBeenCalledTimes(1)
    // The tip of the arrow touches the circle: contact = centre + dir * halfLength
    expect(probe.hitSparks?.play).toHaveBeenCalledWith(
      expect.closeTo(0.6 * ARROW_HALF_LENGTH, 10),
      expect.closeTo(0.8 * ARROW_HALF_LENGTH, 10),
      0.6,
      0.8
    )
    expect(enemy.applyDamage.mock.invocationCallOrder[0]).toBeLessThan(
      probe.hitSparks?.play.mock.invocationCallOrder[0] ?? 0
    )
  })

  it("sparks on a boss hit too", () => {
    const probe = makeProbe()
    const boss = makeTarget(IN_FRONT.x, IN_FRONT.y)

    hitBoss(probe, makeProjectile(), boss)

    expect(probe.hitSparks?.play).toHaveBeenCalledTimes(1)
    expect(probe.hitSparks?.play).toHaveBeenCalledWith(
      expect.closeTo(ARROW_HALF_LENGTH, 10),
      expect.closeTo(0, 10),
      1,
      0
    )
  })

  it("sparks once per enemy for a piercing arrow, and not again for the same enemy", () => {
    const probe = makeProbe()
    const projectile = makeProjectile({ piercesRemaining: -1 })
    const first = makeTarget(IN_FRONT.x, IN_FRONT.y)
    const second = makeTarget(IN_FRONT.x - 2, IN_FRONT.y + 5)

    hitEnemy(probe, projectile, first)
    hitEnemy(probe, projectile, first)
    hitEnemy(probe, projectile, second)

    expect(probe.hitSparks?.play).toHaveBeenCalledTimes(2)
  })

  it("sparks with the flight direction even when the hit releases the projectile", () => {
    const probe = makeProbe()
    const projectile = makeProjectile()
    // A released projectile may be reset at once; its direction must already be copied.
    probe.projectiles.release.mockImplementation(() => {
      projectile.dirX = 0
      projectile.dirY = 0
    })

    hitEnemy(probe, projectile, makeTarget(IN_FRONT.x, IN_FRONT.y))

    expect(probe.projectiles.release).toHaveBeenCalledTimes(1)
    expect(probe.hitSparks?.play).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 1, 0)
  })

  it("plays none for a dot hit, a shield block or a broad-only overlap", () => {
    const probe = makeProbe()

    hitEnemy(probe, makeProjectile({ look: "dot" }), makeTarget(BESIDE.x, BESIDE.y))
    hitBoss(probe, makeProjectile({ look: "dot" }), makeTarget(BESIDE.x, BESIDE.y))
    hitEnemy(probe, makeProjectile(), makeTarget(BESIDE.x, BESIDE.y))
    hitBoss(probe, makeProjectile(), makeTarget(BESIDE.x, BESIDE.y))
    const blocked = makeProjectile({ velocityX: -540 })
    blocked.dirX = -1
    hitEnemy(probe, blocked, makeTarget(-IN_FRONT.x, IN_FRONT.y, { behaviour: "shield" }))

    expect(probe.projectiles.release).toHaveBeenCalledTimes(3)
    expect(probe.hitSparks?.play).not.toHaveBeenCalled()
  })

  it("changes nothing else when the pool is full (play returns false)", () => {
    const probe = makeProbe()
    probe.hitSparks?.play.mockReturnValue(false)
    const projectile = makeProjectile()
    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y, { lethal: true })

    hitEnemy(probe, projectile, enemy)

    expect(probe.hitSparks?.play).toHaveBeenCalledTimes(1)
    expect(enemy.applyDamage).toHaveBeenCalledWith(9)
    expect(probe.damageNumbers.spawn).toHaveBeenCalledTimes(1)
    expect(probe.projectiles.release).toHaveBeenCalledWith(projectile)
    expect(probe.onEnemyKilled).toHaveBeenCalledWith(enemy)
  })

  it("does not throw without the spark system", () => {
    const probe = makeProbe()
    probe.hitSparks = null
    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y)
    const boss = makeTarget(IN_FRONT.x, IN_FRONT.y)

    expect(() => hitEnemy(probe, makeProjectile(), enemy)).not.toThrow()
    expect(() => hitBoss(probe, makeProjectile(), boss)).not.toThrow()
    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
  })
})

// Feature 019 T016 (spec FR-011, SC-004): the whole arrow path allocates nothing once the pool and
// the spark system are built. A real ProjectilePool and HitSparkSystem run on the scene stub; any
// later call that creates a game object, a texture, a physics body or a tween shows up in the
// spied factories.
describe("arrow path allocation guard (feature 019)", () => {
  const CYCLES = 1000
  const FRAME_MS = 16

  // Every factory that creates a game object, a texture, a body or a tween (queries are not creation)
  const creationCounts = (scene: ReturnType<typeof createSceneStub>): number[] => {
    const counts: number[] = []
    for (const factory of [scene.add, scene.make, scene.physics.add]) {
      for (const create of Object.values(factory)) {
        counts.push((create as ReturnType<typeof vi.fn>).mock.calls.length)
      }
    }
    counts.push(scene.tweens.add.mock.calls.length)
    for (const [name, member] of Object.entries(scene.textures)) {
      // exists and getFrame only read; anything else on the manager would create a texture
      if (name === "exists" || name === "getFrame") continue
      counts.push((member as ReturnType<typeof vi.fn>).mock.calls.length)
    }
    return counts
  }

  it("creates no objects, textures, bodies or tweens in 1,000 fire, hit, spark and release cycles", () => {
    const scene = createSceneStub()
    const pool = new ProjectilePool(scene as unknown as Phaser.Scene, 4)
    const sparks = new HitSparkSystem(scene as unknown as Phaser.Scene)
    const probe = makeProbe()
    Object.assign(probe, { projectiles: pool, hitSparks: sparks })
    const scratch = probe.hitContact
    const countsBefore = creationCounts(scene)
    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y)
    const playSpy = vi.spyOn(sparks, "play")

    for (let cycle = 0; cycle < CYCLES; cycle++) {
      // Alternates an arrow (hit, spark) with a dot (hit, no spark), both released by the hit.
      const look = cycle % 2 === 0 ? "arrow" : "dot"
      const projectile = pool.acquire()
      expect(projectile).not.toBeNull()
      if (!projectile) return
      projectile.fire({
        x: 0,
        y: 0,
        dirX: 1,
        dirY: 0,
        speed: 540,
        damage: 9,
        rangeMs: 1400,
        look,
      })
      // The stub's physics body has no centre; the arrow's rule reads it.
      Object.assign(projectile.sprite.body as object, { center: { x: 0, y: 0 } })

      hitEnemy(probe, projectile as never, enemy)
      sparks.update(FRAME_MS)
      // The hit released the projectile (no pierce)
      expect(projectile.alive).toBe(false)
    }

    expect(creationCounts(scene)).toEqual(countsBefore)
    expect(enemy.applyDamage).toHaveBeenCalledTimes(CYCLES)
    // The real HitSparkSystem.play ran once per arrow hit and started a splash each time
    expect(playSpy).toHaveBeenCalledTimes(CYCLES / 2)
    for (const result of playSpy.mock.results) expect(result.value).toBe(true)
    expect(probe.hitContact).toBe(scratch)
    expect(pool.countAlive()).toBe(0)
  })
})

// Feature 028 T016 (contracts/active-skills.md "Projectile seam"): a projectile of an active skill
// is resolved by its skill; the return value decides the release.
describe("active skill projectile hits (feature 028)", () => {
  const withSkill = (options: ProjectileOptions = {}) => ({
    ...makeProjectile({ look: "dot", ...options }),
    activeSkill: { id: "twin_fang" },
  })

  it("hands an enemy hit to resolveProjectileHit and releases on a true return", () => {
    const probe = makeProbe()
    const projectile = withSkill()
    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y)

    hitEnemy(probe, projectile, enemy)

    expect(probe.activeSkills.resolveProjectileHit).toHaveBeenCalledTimes(1)
    expect(probe.activeSkills.resolveProjectileHit).toHaveBeenCalledWith(
      projectile,
      enemy,
      false,
      false
    )
    expect(probe.projectiles.release).toHaveBeenCalledWith(projectile)
    // The skill deals the damage, not the scene
    expect(enemy.applyDamage).not.toHaveBeenCalled()
    expect(probe.damageNumbers.spawn).not.toHaveBeenCalled()
    expect(probe.onEnemyKilled).not.toHaveBeenCalled()
  })

  it("keeps the projectile flying on a false return and records the target so it is hit once", () => {
    const probe = makeProbe()
    probe.activeSkills.resolveProjectileHit.mockReturnValue(false)
    const projectile = withSkill({ piercesRemaining: 2 })
    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y)

    hitEnemy(probe, projectile, enemy)
    hitEnemy(probe, projectile, enemy)

    expect(probe.activeSkills.resolveProjectileHit).toHaveBeenCalledTimes(1)
    expect(probe.projectiles.release).not.toHaveBeenCalled()
    expect(projectile.hitSprites.has(enemy.sprite)).toBe(true)
  })

  it("records the target before the skill runs (a ricochet excludes it)", () => {
    const probe = makeProbe()
    const projectile = withSkill()
    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y)
    probe.activeSkills.resolveProjectileHit.mockImplementation(() => {
      expect(projectile.hitSprites.has(enemy.sprite)).toBe(true)
      return false
    })

    hitEnemy(probe, projectile, enemy)

    expect(probe.activeSkills.resolveProjectileHit).toHaveBeenCalledTimes(1)
  })

  it("hands a boss hit over with isBoss true", () => {
    const probe = makeProbe()
    const projectile = withSkill()
    const boss = makeTarget(IN_FRONT.x, IN_FRONT.y)

    hitBoss(probe, projectile, boss)

    expect(probe.activeSkills.resolveProjectileHit).toHaveBeenCalledWith(
      projectile,
      boss,
      true,
      false
    )
    expect(probe.projectiles.release).toHaveBeenCalledWith(projectile)
    expect(boss.applyDamage).not.toHaveBeenCalled()
  })

  it("passes blocked = true for a shielded hit, calls the skill before any release, and sparks", () => {
    const probe = makeProbe()
    const projectile = withSkill({ velocityX: -540 })
    projectile.dirX = -1
    const shield = makeTarget(-IN_FRONT.x, IN_FRONT.y, { behaviour: "shield" })

    hitEnemy(probe, projectile, shield)

    expect(probe.activeSkills.resolveProjectileHit).toHaveBeenCalledWith(
      projectile,
      shield,
      false,
      true
    )
    expect(probe.activeSkills.resolveProjectileHit.mock.invocationCallOrder[0]).toBeLessThan(
      probe.projectiles.release.mock.invocationCallOrder[0]
    )
    expect(probe.abilities.playBlockSpark).toHaveBeenCalledTimes(1)
    expect(probe.projectiles.release).toHaveBeenCalledWith(projectile)
    expect(shield.applyDamage).not.toHaveBeenCalled()
    // A blocked hit is not a hit: the shield is not recorded
    expect(projectile.hitSprites.size).toBe(0)
  })

  it("releases a blocked active projectile even when the skill returns false", () => {
    const probe = makeProbe()
    probe.activeSkills.resolveProjectileHit.mockReturnValue(false)
    const projectile = withSkill({ velocityX: -540 })
    projectile.dirX = -1
    const shield = makeTarget(-IN_FRONT.x, IN_FRONT.y, { behaviour: "shield" })

    hitEnemy(probe, projectile, shield)

    expect(probe.activeSkills.resolveProjectileHit).toHaveBeenCalledWith(
      projectile,
      shield,
      false,
      true
    )
    expect(probe.abilities.playBlockSpark).toHaveBeenCalledTimes(1)
    expect(probe.projectiles.release).toHaveBeenCalledTimes(1)
    expect(probe.projectiles.release).toHaveBeenCalledWith(projectile)
  })

  it("a shield the projectile does not face is a plain hit", () => {
    const probe = makeProbe()
    // Flying away from the shield's front arc (facing 0, so the front is +x)
    const projectile = withSkill({ velocityX: 540 })
    const shield = makeTarget(IN_FRONT.x, IN_FRONT.y, { behaviour: "shield" })

    hitEnemy(probe, projectile, shield)

    expect(probe.activeSkills.resolveProjectileHit).toHaveBeenCalledWith(
      projectile,
      shield,
      false,
      false
    )
    expect(probe.abilities.playBlockSpark).not.toHaveBeenCalled()
  })

  it("leaves a basic projectile on today's path, including a shield block that sparks and releases", () => {
    const probe = makeProbe()
    const basic = makeProjectile({ look: "dot" })
    hitEnemy(probe, basic, makeTarget(IN_FRONT.x, IN_FRONT.y))
    expect(probe.activeSkills.resolveProjectileHit).not.toHaveBeenCalled()

    const blocked = makeProjectile({ look: "dot", velocityX: -540 })
    hitEnemy(probe, blocked, makeTarget(-IN_FRONT.x, IN_FRONT.y, { behaviour: "shield" }))

    expect(probe.activeSkills.resolveProjectileHit).not.toHaveBeenCalled()
    expect(probe.abilities.playBlockSpark).toHaveBeenCalledTimes(1)
    expect(probe.projectiles.release).toHaveBeenCalledWith(blocked)
  })
})

// Feature 036 T011 (FR-022, FR-025; research R11): a bow or Storm arrow carries its damage before
// the crit; each hit rolls the crit on the combat stream when it lands, with the hero's crit chance
// (capped) and crit damage at that moment. A shield block and an active projectile roll nothing here.
describe("arrow crit rolled at each hit (feature 036)", () => {
  const BASE_DAMAGE = 22.4
  const CRIT = { critRollChance: 0.5, critDmg: 2 }
  const CRIT_HIT = 45 // round(22.4 x 2)
  const NORMAL_HIT = 22 // round(22.4)

  it("rolls once per enemy a piercing arrow hits, in hit order, and deals the rounded damage", () => {
    const probe = makeProbe({ ...CRIT, draws: [0.1, 0.9, 0.1] })
    const projectile = makeProjectile({ damage: BASE_DAMAGE, piercesRemaining: 2 })
    const enemies = [
      makeTarget(IN_FRONT.x, IN_FRONT.y),
      makeTarget(IN_FRONT.x - 2, IN_FRONT.y + 5),
      makeTarget(IN_FRONT.x + 2, IN_FRONT.y - 5),
    ]

    for (const enemy of enemies) hitEnemy(probe, projectile, enemy)

    expect(probe.runRandom.streams.combat).toHaveBeenCalledTimes(3)
    expect(enemies[0].applyDamage).toHaveBeenCalledWith(CRIT_HIT)
    expect(enemies[1].applyDamage).toHaveBeenCalledWith(NORMAL_HIT)
    expect(enemies[2].applyDamage).toHaveBeenCalledWith(CRIT_HIT)
    expect(probe.damageNumbers.spawn.mock.calls).toEqual([
      [enemies[0].sprite.x, enemies[0].sprite.y, CRIT_HIT, true],
      [enemies[1].sprite.x, enemies[1].sprite.y, NORMAL_HIT, false],
      [enemies[2].sprite.x, enemies[2].sprite.y, CRIT_HIT, true],
    ])
    // The projectile keeps its damage before the crit for the next enemy it pierces
    expect(projectile.damage).toBe(BASE_DAMAGE)
    expect(probe.projectiles.release).toHaveBeenCalledWith(projectile)
  })

  it("rolls a boss hit the same way", () => {
    const critProbe = makeProbe({ ...CRIT, draws: [0.1] })
    const critBoss = makeTarget(IN_FRONT.x, IN_FRONT.y)
    hitBoss(critProbe, makeProjectile({ damage: BASE_DAMAGE }), critBoss)

    const normalProbe = makeProbe({ ...CRIT, draws: [0.9] })
    const normalBoss = makeTarget(IN_FRONT.x, IN_FRONT.y)
    hitBoss(normalProbe, makeProjectile({ damage: BASE_DAMAGE }), normalBoss)

    expect(critProbe.runRandom.streams.combat).toHaveBeenCalledTimes(1)
    expect(critBoss.applyDamage).toHaveBeenCalledWith(CRIT_HIT)
    expect(critProbe.damageNumbers.spawn).toHaveBeenCalledWith(IN_FRONT.x, IN_FRONT.y, CRIT_HIT, true)
    expect(normalProbe.runRandom.streams.combat).toHaveBeenCalledTimes(1)
    expect(normalBoss.applyDamage).toHaveBeenCalledWith(NORMAL_HIT)
    expect(normalProbe.damageNumbers.spawn).toHaveBeenCalledWith(
      IN_FRONT.x,
      IN_FRONT.y,
      NORMAL_HIT,
      false
    )
  })

  it("compares the draw with the capped roll chance, not a fixed one", () => {
    const probe = makeProbe({ critRollChance: 0.3, critDmg: 2, draws: [0.4, 0.2] })
    const projectile = makeProjectile({ damage: BASE_DAMAGE, piercesRemaining: 1 })
    const first = makeTarget(IN_FRONT.x, IN_FRONT.y)
    const second = makeTarget(IN_FRONT.x - 2, IN_FRONT.y + 5)

    hitEnemy(probe, projectile, first)
    hitEnemy(probe, projectile, second)

    expect(first.applyDamage).toHaveBeenCalledWith(NORMAL_HIT)
    expect(second.applyDamage).toHaveBeenCalledWith(CRIT_HIT)
  })

  it("reads the hero's crit damage at the hit, not when the arrow was fired", () => {
    const probe = makeProbe({ ...CRIT, draws: [0.1, 0.1] })
    const projectile = makeProjectile({ damage: 10, piercesRemaining: 1 })
    const first = makeTarget(IN_FRONT.x, IN_FRONT.y)
    const second = makeTarget(IN_FRONT.x - 2, IN_FRONT.y + 5)

    hitEnemy(probe, projectile, first)
    probe.player.critDmg = 3
    hitEnemy(probe, projectile, second)

    expect(first.applyDamage).toHaveBeenCalledWith(20)
    expect(second.applyDamage).toHaveBeenCalledWith(30)
  })

  it("deals at least 1 on a hit", () => {
    const probe = makeProbe()
    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y)

    hitEnemy(probe, makeProjectile({ damage: 0.2 }), enemy)

    expect(enemy.applyDamage).toHaveBeenCalledWith(1)
  })

  it("makes no draw for a shield-blocked arrow, which deals nothing", () => {
    const probe = makeProbe({ ...CRIT, draws: [0.1] })
    const blocked = makeProjectile({ damage: BASE_DAMAGE, velocityX: -540 })
    blocked.dirX = -1
    const shield = makeTarget(-IN_FRONT.x, IN_FRONT.y, { behaviour: "shield" })

    hitEnemy(probe, blocked, shield)

    expect(probe.runRandom.streams.combat).not.toHaveBeenCalled()
    expect(shield.applyDamage).not.toHaveBeenCalled()
    expect(probe.damageNumbers.spawn).not.toHaveBeenCalled()
    expect(probe.projectiles.release).toHaveBeenCalledWith(blocked)
  })

  it("makes no draw for a narrow-phase miss or a second overlap of an enemy already hit", () => {
    const probe = makeProbe({ ...CRIT, draws: [0.1] })
    const projectile = makeProjectile({ damage: BASE_DAMAGE, piercesRemaining: 3 })

    hitEnemy(probe, projectile, makeTarget(BESIDE.x, BESIDE.y))
    expect(probe.runRandom.streams.combat).not.toHaveBeenCalled()

    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y)
    hitEnemy(probe, projectile, enemy)
    hitEnemy(probe, projectile, enemy)
    expect(probe.runRandom.streams.combat).toHaveBeenCalledTimes(1)
  })

  it("leaves an active skill's projectile to resolveActiveProjectileHit with no roll in the scene", () => {
    const probe = makeProbe({ ...CRIT, draws: [0.1] })
    const enemyHit = { ...makeProjectile({ look: "dot" }), activeSkill: { id: "twin_fang" } }
    const bossHit = { ...makeProjectile({ look: "dot" }), activeSkill: { id: "twin_fang" } }
    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y)
    const boss = makeTarget(IN_FRONT.x, IN_FRONT.y)

    hitEnemy(probe, enemyHit, enemy)
    hitBoss(probe, bossHit, boss)

    expect(probe.activeSkills.resolveProjectileHit).toHaveBeenCalledTimes(2)
    expect(probe.runRandom.streams.combat).not.toHaveBeenCalled()
    expect(enemy.applyDamage).not.toHaveBeenCalled()
    expect(boss.applyDamage).not.toHaveBeenCalled()
  })
})

// Feature 040 Revision 3 T031 (spec FR-015d, research R23): a volley arrow locked on a target flies
// straight on after it hits that target, so the hit that touches the locked target ends the lock
// (`clearLock()`); a hit on any other enemy or boss on the way keeps it.
describe("locked volley arrow hits (feature 040 Revision 3)", () => {
  /** A piercing arrow locked on `lockTarget` (pierce keeps it flying after the hit). */
  const lockedArrow = (lockTarget: unknown) => {
    const projectile = { ...makeProjectile({ piercesRemaining: 3 }), lockTarget }
    const clearLock = vi.fn(() => {
      projectile.lockTarget = null
    })
    return Object.assign(projectile, { clearLock })
  }

  it("a hit on the locked enemy clears the lock", () => {
    const probe = makeProbe()
    const enemy = makeTarget(IN_FRONT.x, IN_FRONT.y)
    const projectile = lockedArrow(enemy)

    hitEnemy(probe, projectile, enemy)

    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
    expect(projectile.clearLock).toHaveBeenCalledTimes(1)
    expect(projectile.lockTarget).toBeNull()
    expect(projectile.piercesRemaining).toBe(2)
  })

  it("a hit on another enemy keeps the lock", () => {
    const probe = makeProbe()
    const lockedOn = makeTarget(300, 0)
    const onTheWay = makeTarget(IN_FRONT.x, IN_FRONT.y)
    const projectile = lockedArrow(lockedOn)

    hitEnemy(probe, projectile, onTheWay)

    expect(onTheWay.applyDamage).toHaveBeenCalledTimes(1)
    expect(projectile.clearLock).not.toHaveBeenCalled()
    expect(projectile.lockTarget).toBe(lockedOn)
  })

  it("an overlap with the locked enemy that the arrow's rectangle does not touch keeps the lock", () => {
    const probe = makeProbe()
    const enemy = makeTarget(BESIDE.x, BESIDE.y)
    const projectile = lockedArrow(enemy)

    hitEnemy(probe, projectile, enemy)

    expect(enemy.applyDamage).not.toHaveBeenCalled()
    expect(projectile.clearLock).not.toHaveBeenCalled()
  })

  it("a hit on the locked boss clears the lock", () => {
    const probe = makeProbe()
    const boss = makeTarget(IN_FRONT.x, IN_FRONT.y)
    const projectile = lockedArrow(boss)

    hitBoss(probe, projectile, boss)

    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    expect(projectile.clearLock).toHaveBeenCalledTimes(1)
    expect(projectile.lockTarget).toBeNull()
  })

  it("a hit on a boss the arrow is not locked on keeps the lock", () => {
    const probe = makeProbe()
    const lockedOn = makeTarget(0, -300)
    const boss = makeTarget(IN_FRONT.x, IN_FRONT.y)
    const projectile = lockedArrow(lockedOn)

    hitBoss(probe, projectile, boss)

    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    expect(projectile.clearLock).not.toHaveBeenCalled()
    expect(projectile.lockTarget).toBe(lockedOn)
  })

  it("a real arrow hitting its locked enemy flies straight on afterwards", () => {
    const scene = createSceneStub()
    const pool = new ProjectilePool(scene as unknown as Phaser.Scene, 1)
    const probe = makeProbe()
    Object.assign(probe, { projectiles: pool })
    const enemy = Object.assign(makeTarget(IN_FRONT.x, IN_FRONT.y), { spawnCount: 1 })
    const projectile = pool.acquire()
    expect(projectile).not.toBeNull()
    if (!projectile) return
    projectile.fire({
      x: 0,
      y: 0,
      dirX: 1,
      dirY: 0,
      speed: 540,
      damage: 9,
      rangeMs: 1400,
      look: "arrow",
      piercesRemaining: 1,
      lockTarget: enemy,
      lockSpawnCount: 1,
    })
    Object.assign(projectile.sprite.body as object, { center: { x: 0, y: 0 } })

    hitEnemy(probe, projectile as never, enemy)

    expect(projectile.alive).toBe(true)
    expect(projectile.lockTarget).toBeNull()
  })
})
