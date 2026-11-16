import { describe, it, expect, vi, beforeEach } from "vitest"
import { ProjectileAttack } from "@/game/systems/attacks/ProjectileAttack"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
} from "tests/helpers/phaserStub"
import type { AttackContext } from "@/game/systems/attacks/AttackStrategy"
import type { BasicAttackStats } from "@/data/basicAttack.config"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { makeTestRng } from "../../../helpers/runRandomFixture"
import { BOW_KICK_TIMING } from "@/data/heroArt.config"

// ─── Helpers ──────────────────────────────────────────────────────────────────

const makeStats = (overrides: Partial<BasicAttackStats> = {}): BasicAttackStats => ({
  cooldownMs: 1000,
  damageMultiplier: 1.0,
  range: 500,
  count: 1,
  piercing: 0,
  arcDeg: 0,
  knockback: 0,
  ...overrides,
})

// feature 017: T056 re-check, R19.11 (T059): the arrows leave when the bow's kick peaks
// (BOW_KICK_TIMING.releaseMs after the attack starts, like the sword's slash effect), not at once.
// The tests run the release timer the way the clock would.
const release = (ctx: AttackContext): void => {
  const scene = ctx.scene as unknown as ReturnType<typeof createSceneStub>
  scene.time.__tick(BOW_KICK_TIMING.releaseMs)
}

const makeCtx = (overrides: {
  enemies?: ReturnType<typeof createEnemyStub>[]
  stats?: Partial<BasicAttackStats>
  projectilePool?: ReturnType<typeof createProjectilePoolStub>
  bosses?: { alive: boolean; sprite: { x: number; y: number } }[]
} = {}): AttackContext => {
  const scene = createSceneStub()
  const player = {
    ...createPlayerStub(),
    container: { x: 0, y: 0, scaleX: 1 },
    def: 0, moveSpeed: 200, maxHp: 100, pickupRadius: 80,
  }
  const enemies = overrides.enemies ?? [createEnemyStub(100, 0)]
  const enemyPool = createEnemyPoolStub(enemies)
  const projectilePool = overrides.projectilePool ?? createProjectilePoolStub()

  return {
    scene: scene as unknown as Phaser.Scene,
    player: player as unknown as Player,
    enemies: enemyPool as unknown as EnemyPool,
    projectiles: projectilePool as unknown as ProjectilePool,
    stats: makeStats(overrides.stats),
    random: makeTestRng("combat"),
    bosses: overrides.bosses ? { allBosses: overrides.bosses } : undefined,
    onEnemyKilled: vi.fn(),
    onBossKilled: vi.fn(),
    onDamageDealt: vi.fn(),
  }
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("ProjectileAttack", () => {
  let strategy: ProjectileAttack

  beforeEach(() => {
    strategy = new ProjectileAttack()
  })

  it("has weaponType 'bow'", () => {
    expect(strategy.weaponType).toBe("bow")
  })

  // Feature 036 T015 (FR-017, R7): with no target in range the bow makes no attack and says so.
  describe("execute return value (feature 036)", () => {
    it("returns false and does nothing when no enemy is in range", () => {
      const pool = createProjectilePoolStub()
      const random = vi.fn(() => 0.5)
      const ctx = { ...makeCtx({ enemies: [createEnemyStub(900, 0)], projectilePool: pool }), random }

      expect(strategy.execute(ctx)).toBe(false)
      release(ctx)

      expect(random).not.toHaveBeenCalled()
      expect((ctx.player as unknown as { playAttack: ReturnType<typeof vi.fn> }).playAttack).not.toHaveBeenCalled()
      expect(pool.acquire).not.toHaveBeenCalled()
    })

    it("returns false with an empty enemy list", () => {
      const ctx = makeCtx({ enemies: [] })
      expect(strategy.execute(ctx)).toBe(false)
    })

    it("returns true after an attack at an enemy, and at a boss", () => {
      expect(strategy.execute(makeCtx())).toBe(true)
      const bossCtx = makeCtx({
        enemies: [],
        bosses: [{ alive: true, sprite: { x: 100, y: 0 } }],
      })
      expect(strategy.execute(bossCtx)).toBe(true)
    })
  })

  it("fires one projectile toward the nearest enemy", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })
    strategy.execute(ctx)
    release(ctx)
    expect(pool.acquire).toHaveBeenCalledTimes(1)
    const proj = pool.acquire.mock.results[0].value
    expect(proj.fire).toHaveBeenCalledTimes(1)
  })

  it("selects the nearest enemy by squared distance", () => {
    // Three enemies at different distances from origin (0,0)
    const close = createEnemyStub(50, 0)
    const far = createEnemyStub(400, 0)
    const medium = createEnemyStub(150, 0)
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ enemies: [far, medium, close], projectilePool: pool })

    strategy.execute(ctx)
    release(ctx)

    const fireArgs = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    // The direction should point toward (50, 0) — angle ≈ 0
    expect(fireArgs.dirX).toBeCloseTo(1, 1)
    expect(fireArgs.dirY).toBeCloseTo(0, 1)
  })

  it("shoots a closer enemy instead of a farther boss in range", () => {
    const pool = createProjectilePoolStub()
    const closeEnemy = createEnemyStub(0, 100)
    const farBoss = { alive: true, sprite: { x: 300, y: 0 } }
    const ctx = makeCtx({ enemies: [closeEnemy], bosses: [farBoss], projectilePool: pool })

    strategy.execute(ctx)
    release(ctx)

    const fireArgs = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    expect(fireArgs.dirX).toBeCloseTo(0, 1)
    expect(fireArgs.dirY).toBeCloseTo(1, 1)
  })

  it("fires count projectiles in a spread fan when count > 1", () => {
    const pool = createProjectilePoolStub()
    // Override acquire to return fresh projectile stubs for each call
    let callCount = 0
    const projs = Array.from({ length: 3 }, () => ({ fire: vi.fn() }))
    ;(pool.acquire as ReturnType<typeof vi.fn>).mockImplementation(() => projs[callCount++])

    const ctx = makeCtx({ stats: { count: 3 }, projectilePool: pool })
    strategy.execute(ctx)
    release(ctx)

    expect(pool.acquire).toHaveBeenCalledTimes(3)
    projs.forEach((p) => expect(p.fire).toHaveBeenCalledTimes(1))
  })

  it("aborts gracefully when pool.acquire() returns null", () => {
    const pool = createProjectilePoolStub()
    ;(pool.acquire as ReturnType<typeof vi.fn>).mockReturnValue(null)
    const ctx = makeCtx({ projectilePool: pool })
    expect(() => {
      strategy.execute(ctx)
      release(ctx)
    }).not.toThrow()
  })

  it("passes piercing stat to the projectile fire call", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ stats: { piercing: 2 }, projectilePool: pool })
    strategy.execute(ctx)
    release(ctx)
    const fireArgs = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    expect(fireArgs.piercesRemaining).toBe(2)
  })

  it("does nothing when no enemies are in range", () => {
    const pool = createProjectilePoolStub()
    // Enemy is far outside default range of 500
    const farEnemy = createEnemyStub(2000, 0)
    const ctx = makeCtx({ enemies: [farEnemy], projectilePool: pool })
    strategy.execute(ctx)
    expect(pool.acquire).not.toHaveBeenCalled()
  })

  it("does nothing when the enemy pool is empty", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ enemies: [], projectilePool: pool })
    strategy.execute(ctx)
    expect(pool.acquire).not.toHaveBeenCalled()
  })
})

// feature 017: T056 re-check, R19.11 (T059, spec Clarifications "The Archer's attack?"): "the
// archer's attack animation is not in sync with the attack". The arrows leave when the bow's kick
// reaches its forward peak, through one shared timing value (BOW_KICK_TIMING), the way the sword's
// slash effect (SwordSlashSystem) uses SWORD_SLASH_TIMING. Fire rate, damage and projectile speed do not change.
describe("ProjectileAttack release timing (T059)", () => {
  const strategy = new ProjectileAttack()

  it("does not fire at once: the arrows wait for the release delay of the bow's kick", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })

    strategy.execute(ctx)

    expect(pool.acquire).not.toHaveBeenCalled()
    const scene = ctx.scene as unknown as ReturnType<typeof createSceneStub>
    expect(scene.time.addEvent).toHaveBeenCalledTimes(1)
    expect(scene.time.addEvent.mock.calls[0][0].delay).toBe(BOW_KICK_TIMING.releaseMs)
  })

  it("starts the bow's kick when the attack starts, so the kick's peak is the release", () => {
    const ctx = makeCtx()

    strategy.execute(ctx)

    expect(ctx.player.playAttack).toHaveBeenCalledTimes(1)
    expect(ctx.player.playAttack).toHaveBeenCalledBefore(
      (ctx.scene as unknown as ReturnType<typeof createSceneStub>).time.addEvent
    )
  })

  it("fires every arrow of a volley on release with the damage, speed, range and pierce of before", () => {
    const pool = createProjectilePoolStub()
    const projs = Array.from({ length: 3 }, () => ({ fire: vi.fn() }))
    let next = 0
    ;(pool.acquire as ReturnType<typeof vi.fn>).mockImplementation(() => projs[next++])
    const ctx = makeCtx({ stats: { count: 3, piercing: 2 }, projectilePool: pool })

    strategy.execute(ctx)
    release(ctx)

    expect(pool.acquire).toHaveBeenCalledTimes(3)
    for (const proj of projs) {
      const args = proj.fire.mock.calls[0][0]
      expect(args.speed).toBe(540)
      expect(args.rangeMs).toBe(1400)
      // feature 019: arrow look. The arrow is sized by the projectile itself, so the attack no
      // longer passes the dot's scale (was `expect(args.scale).toBe(1)`) or tint.
      expect(args.look).toBe("arrow")
      expect(args.scale).toBeUndefined()
      expect(args.tint).toBeUndefined()
      expect(args.piercesRemaining).toBe(2)
      expect(args.damage).toBe(Math.max(1, Math.round(ctx.player.atk)))
    }
  })

  // Feature 036 (FR-025): the shot carries no crit any more (each arrow hit rolls it in the scene),
  // so the fire options have no `crit`, whatever the hero's crit chance (was: `crit` followed the roll).
  it("fires arrows (look arrow, no tint, scale or crit) whatever the crit chance", () => {
    for (const critChance of [0, 1]) {
      const pool = createProjectilePoolStub()
      const ctx = makeCtx({ projectilePool: pool })
      Object.assign(ctx.player, { critChance, critRollChance: Math.min(0.5, critChance) })

      strategy.execute(ctx)
      release(ctx)

      const args = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
      expect("crit" in args).toBe(false)
      expect(args.look).toBe("arrow")
      expect("tint" in args).toBe(false)
      expect("scale" in args).toBe(false)
    }
  })

  // Feature 036 (research R11): the damage before the crit roll, unrounded; the hit rounds it.
  it("fires every arrow of a volley with damage = atk x damageMultiplier, unrounded", () => {
    const pool = createProjectilePoolStub()
    const projs = Array.from({ length: 3 }, () => ({ fire: vi.fn() }))
    let next = 0
    ;(pool.acquire as ReturnType<typeof vi.fn>).mockImplementation(() => projs[next++])
    const ctx = makeCtx({ stats: { count: 3, damageMultiplier: 1.15 }, projectilePool: pool })
    Object.assign(ctx.player, { atk: 11, critChance: 1, critRollChance: 0.5, critDmg: 3 })

    strategy.execute(ctx)
    release(ctx)

    for (const proj of projs) expect(proj.fire.mock.calls[0][0].damage).toBe(11 * 1.15)
  })

  it("keeps the direction chosen at the attack and the stats of that moment, even if they change before the release", () => {
    const pool = createProjectilePoolStub()
    const target = createEnemyStub(100, 0)
    const ctx = makeCtx({ enemies: [target], stats: { piercing: 1 }, projectilePool: pool })

    strategy.execute(ctx)
    // the enemy moves and the stats change in the delay
    target.sprite.x = 0
    target.sprite.y = 300
    ;(ctx.stats as { piercing: number }).piercing = 5
    release(ctx)

    const args = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    expect(args.dirX).toBeCloseTo(1, 6)
    expect(args.dirY).toBeCloseTo(0, 6)
    expect(args.piercesRemaining).toBe(1)
  })

  it("starts the arrows at the hero's position at the release", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })
    const player = ctx.player as unknown as { container: { x: number; y: number } }

    strategy.execute(ctx)
    Object.assign(player.container, { x: 40, y: 10 })
    release(ctx)

    const args = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    // 18 px ahead of the hero's release position along the arrow's direction. feature 017: T059
    // review W2: the direction is aimed from the release position at the attack's target (100, 0),
    // no longer the attack-time direction (1, 0).
    expect(args.x).toBeCloseTo(40 + args.dirX * 18, 6)
    expect(args.y).toBeCloseTo(10 + args.dirY * 18, 6)
  })

  // Feature 036 (FR-022, FR-025): the bow no longer rolls at the attack (was one roll here); each
  // arrow hit rolls on the same combat stream in the scene, when it lands.
  it("makes no random draw at the attack or the release", () => {
    const random = vi.fn(() => 0)
    const ctx = { ...makeCtx({ stats: { count: 3 } }), random }

    strategy.execute(ctx)
    release(ctx)

    expect(random).not.toHaveBeenCalled()
  })

  it("fires nothing for an attack with no target, and sets no timer", () => {
    const ctx = makeCtx({ enemies: [] })
    strategy.execute(ctx)
    const scene = ctx.scene as unknown as ReturnType<typeof createSceneStub>
    expect(scene.time.addEvent).not.toHaveBeenCalled()
    expect(scene.time.delayedCall).not.toHaveBeenCalled()
    expect(ctx.player.playAttack).not.toHaveBeenCalled()
  })
})

// feature 017: T056 re-check, R19.11 (T059 review C1): the release is queued on the scene clock, so
// it must be cancellable. A queued bow shot must not fire after the run was won or the hero died:
// the arrows would be spawned in a scene that no longer updates projectiles and fly (and hit)
// forever. The same guard Arrow Storm has ("must not fire (and fly forever)").
describe("ProjectileAttack cancellable release (T059 review C1)", () => {
  const strategy = new ProjectileAttack()

  it("cancelPending removes the queued release, so nothing fires when the delay would have passed", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })
    const scene = ctx.scene as unknown as ReturnType<typeof createSceneStub>

    strategy.execute(ctx)
    const queued = scene.time.__timers[0]
    strategy.cancelPending()
    release(ctx)

    expect(queued.remove).toHaveBeenCalledTimes(1)
    expect(pool.acquire).not.toHaveBeenCalled()
  })

  it("cancelPending cancels every shot queued at that moment, not only the last", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })

    strategy.execute(ctx)
    strategy.execute(ctx)
    strategy.execute(ctx)
    strategy.cancelPending()
    release(ctx)

    expect(pool.acquire).not.toHaveBeenCalled()
  })

  it("cancelPending with nothing queued, or after the release ran, does nothing", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })

    expect(() => strategy.cancelPending()).not.toThrow()
    strategy.execute(ctx)
    release(ctx)
    expect(pool.acquire).toHaveBeenCalledTimes(1)
    expect(() => strategy.cancelPending()).not.toThrow()
  })

  it("keeps working after a cancel: the next attack fires as usual", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })

    strategy.execute(ctx)
    strategy.cancelPending()
    strategy.execute(ctx)
    release(ctx)

    expect(pool.acquire).toHaveBeenCalledTimes(1)
  })

  it("a shot that already fired frees its place: many attacks in a row all fire and all stay cancellable", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })
    const scene = ctx.scene as unknown as ReturnType<typeof createSceneStub>

    for (let attack = 0; attack < 100; attack++) {
      strategy.execute(ctx)
      release(ctx)
      // the stub keeps fired timers, so drop them the way the clock would
      scene.time.__timers.length = 0
    }
    expect(pool.acquire).toHaveBeenCalledTimes(100)

    strategy.execute(ctx)
    strategy.cancelPending()
    release(ctx)
    expect(pool.acquire).toHaveBeenCalledTimes(100)
  })

  it("more shots queued than the places kept still fire (the extra one is not cancellable, and not lost)", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })

    for (let attack = 0; attack < 40; attack++) strategy.execute(ctx)
    release(ctx)

    expect(pool.acquire).toHaveBeenCalledTimes(40)
  })

  // feature 017: death review (W3): the extra shots have no place to be cancelled from, so the
  // `isDisabled` guard is their only protection.
  it("17 or more shots queued, then disabled: no release fires, the extra ones included", () => {
    const pool = createProjectilePoolStub()
    let disabled = false
    const ctx = { ...makeCtx({ projectilePool: pool }), isDisabled: () => disabled }

    for (let attack = 0; attack < 20; attack++) strategy.execute(ctx)
    disabled = true
    release(ctx)

    expect(pool.acquire).not.toHaveBeenCalled()
  })

  it("17 or more shots queued, then cancelPending: only the extra shots are left, and the guard stops them", () => {
    const pool = createProjectilePoolStub()
    let disabled = false
    const ctx = { ...makeCtx({ projectilePool: pool }), isDisabled: () => disabled }

    for (let attack = 0; attack < 20; attack++) strategy.execute(ctx)
    strategy.cancelPending()
    disabled = true
    release(ctx)

    expect(pool.acquire).not.toHaveBeenCalled()
  })

  it("bails out in the release when the attack system has been disabled", () => {
    const pool = createProjectilePoolStub()
    let disabled = false
    const ctx = { ...makeCtx({ projectilePool: pool }), isDisabled: () => disabled }

    strategy.execute(ctx)
    disabled = true
    release(ctx)

    expect(pool.acquire).not.toHaveBeenCalled()
  })

  it("fires when the attack system is not disabled", () => {
    const pool = createProjectilePoolStub()
    const ctx = { ...makeCtx({ projectilePool: pool }), isDisabled: () => false }

    strategy.execute(ctx)
    release(ctx)

    expect(pool.acquire).toHaveBeenCalledTimes(1)
  })
})

// feature 017: death review (W1, Principle V): the bow attacks as often as the fire rate allows, so
// an attack must not allocate: each place keeps its record, its timer and its bound callback, and
// the timer is reset and re-added to the clock instead of made again.
describe("ProjectileAttack reuses its places (death review W1)", () => {
  it("makes at most one timer per place however many attacks follow", () => {
    const strategy = new ProjectileAttack()
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })
    const scene = ctx.scene as unknown as ReturnType<typeof createSceneStub>
    const madeTimers = new Set<unknown>()

    for (let attack = 0; attack < 200; attack++) {
      strategy.execute(ctx)
      release(ctx)
      for (const timer of scene.time.__timers) madeTimers.add(timer)
    }

    expect(pool.acquire).toHaveBeenCalledTimes(200)
    expect(madeTimers.size).toBe(1)
    expect(scene.time.delayedCall).not.toHaveBeenCalled()
  })

  it("resets and re-adds the same timer for the next shot, with the same callback", () => {
    const strategy = new ProjectileAttack()
    const ctx = makeCtx()
    const scene = ctx.scene as unknown as ReturnType<typeof createSceneStub>

    strategy.execute(ctx)
    const firstTimer = scene.time.addEvent.mock.results[0].value
    release(ctx)
    strategy.execute(ctx)

    expect(firstTimer.reset).toHaveBeenCalledTimes(1)
    expect(firstTimer.reset.mock.calls[0][0]).toBe(scene.time.addEvent.mock.calls[0][0])
    expect(scene.time.addEvent.mock.calls[1][0]).toBe(firstTimer)
  })

  it("reads the hero's position from the container, not from a fresh position object", () => {
    const strategy = new ProjectileAttack()
    const ctx = makeCtx()
    const player = ctx.player as unknown as { getWorldPosition?: unknown }
    player.getWorldPosition = vi.fn()

    strategy.execute(ctx)
    release(ctx)

    expect(player.getWorldPosition).not.toHaveBeenCalled()
  })

  it("a cancelled place is free again for the next shot", () => {
    const strategy = new ProjectileAttack()
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })

    for (let attack = 0; attack < 16; attack++) strategy.execute(ctx)
    strategy.cancelPending()
    strategy.execute(ctx)
    release(ctx)

    expect(pool.acquire).toHaveBeenCalledTimes(1)
  })
})

// feature 017: T056 re-check, R19.11 (T059 review W2): the arrows leave from the hero's position at
// the release, so the line must be aimed from there. A hero that moved in the 80 ms would
// otherwise shoot a parallel line offset by up to moveSpeed x 0.08 s.
describe("ProjectileAttack aims from the release position (T059 review W2)", () => {
  const strategy = new ProjectileAttack()

  it("aims at the target position of the attack from where the hero is at the release", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ enemies: [createEnemyStub(100, 0)], projectilePool: pool })
    const player = ctx.player as unknown as { container: { x: number; y: number } }

    strategy.execute(ctx)
    Object.assign(player.container, { x: 0, y: 50 })
    release(ctx)

    const args = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    const angle = Math.atan2(0 - 50, 100 - 0)
    expect(args.dirX).toBeCloseTo(Math.cos(angle), 6)
    expect(args.dirY).toBeCloseTo(Math.sin(angle), 6)
    expect(args.x).toBeCloseTo(0 + Math.cos(angle) * 18, 6)
    expect(args.y).toBeCloseTo(50 + Math.sin(angle) * 18, 6)
  })

  it("the line passes through the target position of the attack, not parallel to it", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ enemies: [createEnemyStub(120, 30)], projectilePool: pool })
    const player = ctx.player as unknown as { container: { x: number; y: number } }

    strategy.execute(ctx)
    Object.assign(player.container, { x: 16, y: -12 })
    release(ctx)

    const args = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    // from the arrow's start, the target is straight ahead: the cross product is 0
    const toTargetX = 120 - args.x
    const toTargetY = 30 - args.y
    expect(args.dirX * toTargetY - args.dirY * toTargetX).toBeCloseTo(0, 6)
  })

  it("fans the volley around the new axis, with the same spread", () => {
    const pool = createProjectilePoolStub()
    const projs = Array.from({ length: 3 }, () => ({ fire: vi.fn() }))
    let next = 0
    ;(pool.acquire as ReturnType<typeof vi.fn>).mockImplementation(() => projs[next++])
    const ctx = makeCtx({
      enemies: [createEnemyStub(100, 0)],
      stats: { count: 3 },
      projectilePool: pool,
    })
    const player = ctx.player as unknown as { container: { x: number; y: number } }

    strategy.execute(ctx)
    Object.assign(player.container, { x: 0, y: 100 })
    release(ctx)

    const angles = projs.map((proj) => {
      const args = proj.fire.mock.calls[0][0]
      return Math.atan2(args.dirY, args.dirX)
    })
    const axis = Math.atan2(-100, 100)
    const spread = (14 * Math.PI) / 180
    expect(angles[0]).toBeCloseTo(axis - spread / 2, 6)
    expect(angles[1]).toBeCloseTo(axis, 6)
    expect(angles[2]).toBeCloseTo(axis + spread / 2, 6)
  })

  it("an enemy that moves in the delay is not re-targeted (the attack's target position holds)", () => {
    const pool = createProjectilePoolStub()
    const target = createEnemyStub(100, 0)
    const ctx = makeCtx({ enemies: [target], projectilePool: pool })

    strategy.execute(ctx)
    target.sprite.x = 0
    target.sprite.y = 300
    release(ctx)

    const args = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    expect(args.dirX).toBeCloseTo(1, 6)
    expect(args.dirY).toBeCloseTo(0, 6)
  })
})

// feature 019 T012 (research R5): the bow's arrows start at the drawn bow's arrow start point,
// read at the release, and are aimed from there at the target point fixed at the attack. Without
// a start point (or with one on top of the target) the start and angle of before are kept.
describe("ProjectileAttack arrow start at the bow (feature 019)", () => {
  const strategy = new ProjectileAttack()

  type ArrowStartWriter = (out: { x: number; y: number }) => boolean
  const setArrowStart = (ctx: AttackContext, writer: ArrowStartWriter) => {
    const player = ctx.player as unknown as { writeArrowStart: ReturnType<typeof vi.fn> }
    player.writeArrowStart = vi.fn(writer)
    return player.writeArrowStart
  }
  const writeAt =
    (x: number, y: number): ArrowStartWriter =>
    (out) => {
      out.x = x
      out.y = y
      return true
    }

  it("starts a single arrow at the bow's point, aimed from there at the target", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ enemies: [createEnemyStub(100, 0)], projectilePool: pool })
    setArrowStart(ctx, writeAt(10, -20))

    strategy.execute(ctx)
    release(ctx)

    const args = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    const length = Math.hypot(100 - 10, 0 - -20)
    expect(args.x).toBe(10)
    expect(args.y).toBe(-20)
    expect(args.dirX).toBeCloseTo((100 - 10) / length, 6)
    expect(args.dirY).toBeCloseTo((0 - -20) / length, 6)
    expect(args.look).toBe("arrow")
  })

  it("starts every arrow of a volley at the point and fans around the base angle by the same spread", () => {
    const pool = createProjectilePoolStub()
    const projs = Array.from({ length: 3 }, () => ({ fire: vi.fn() }))
    let next = 0
    ;(pool.acquire as ReturnType<typeof vi.fn>).mockImplementation(() => projs[next++])
    const ctx = makeCtx({
      enemies: [createEnemyStub(100, 0)],
      stats: { count: 3 },
      projectilePool: pool,
    })
    setArrowStart(ctx, writeAt(10, -20))

    strategy.execute(ctx)
    release(ctx)

    const baseAngle = Math.atan2(0 - -20, 100 - 10)
    const spread = (14 * Math.PI) / 180
    const expectedAngles = [baseAngle - spread / 2, baseAngle, baseAngle + spread / 2]
    projs.forEach((proj, index) => {
      const args = proj.fire.mock.calls[0][0]
      expect(args.x).toBe(10)
      expect(args.y).toBe(-20)
      expect(Math.atan2(args.dirY, args.dirX)).toBeCloseTo(expectedAngles[index], 6)
    })
  })

  it("reads the start point at the release, not at the attack, so it follows the hero's move", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ enemies: [createEnemyStub(100, 0)], projectilePool: pool })
    const player = ctx.player as unknown as { container: { x: number; y: number } }
    const writer = setArrowStart(ctx, (out) => {
      out.x = player.container.x + 10
      out.y = player.container.y - 20
      return true
    })

    strategy.execute(ctx)
    expect(writer).not.toHaveBeenCalled()
    Object.assign(player.container, { x: 40, y: 10 })
    release(ctx)

    expect(writer).toHaveBeenCalledTimes(1)
    const args = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    expect(args.x).toBe(50)
    expect(args.y).toBe(-10)
  })

  it("keeps today's start and angle when the bow has no start point", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ enemies: [createEnemyStub(100, 0)], projectilePool: pool })
    const writer = setArrowStart(ctx, () => false)

    strategy.execute(ctx)
    release(ctx)

    expect(writer).toHaveBeenCalledTimes(1)
    const args = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    expect(args.dirX).toBeCloseTo(1, 6)
    expect(args.dirY).toBeCloseTo(0, 6)
    expect(args.x).toBeCloseTo(18, 6)
    expect(args.y).toBeCloseTo(0, 6)
  })

  it("keeps today's start and angle when the point is within 1 px of the target point", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ enemies: [createEnemyStub(100, 0)], projectilePool: pool })
    const player = ctx.player as unknown as { container: { x: number; y: number } }
    Object.assign(player.container, { x: 0, y: 50 })
    setArrowStart(ctx, writeAt(100.5, 0.4))

    strategy.execute(ctx)
    release(ctx)

    const args = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    const angle = Math.atan2(0 - 50, 100 - 0)
    expect(args.dirX).toBeCloseTo(Math.cos(angle), 6)
    expect(args.dirY).toBeCloseTo(Math.sin(angle), 6)
    expect(args.x).toBeCloseTo(Math.cos(angle) * 18, 6)
    expect(args.y).toBeCloseTo(50 + Math.sin(angle) * 18, 6)
  })

  it("still picks the nearest target from the hero's position, not from the bow's point", () => {
    const pool = createProjectilePoolStub()
    const nearToHero = createEnemyStub(100, 0)
    const nearToBow = createEnemyStub(190, 0)
    const ctx = makeCtx({ enemies: [nearToBow, nearToHero], projectilePool: pool })
    setArrowStart(ctx, writeAt(200, 0))

    strategy.execute(ctx)
    release(ctx)

    // aimed from the bow's point (200, 0) at the hero's nearest target (100, 0)
    const args = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    expect(args.dirX).toBeCloseTo(-1, 6)
    expect(args.dirY).toBeCloseTo(0, 6)
  })

  it("passes the same `out` object to writeArrowStart on every release", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })
    const writer = setArrowStart(ctx, writeAt(10, -20))

    for (let attack = 0; attack < 5; attack++) {
      strategy.execute(ctx)
      release(ctx)
    }

    expect(writer).toHaveBeenCalledTimes(5)
    const firstOut = writer.mock.calls[0][0]
    for (const call of writer.mock.calls) expect(call[0]).toBe(firstOut)
  })
})

// Feature 019 T016 (spec FR-011, SC-004): the release, with the bow's start point set, creates
// nothing and fires only pooled projectiles.
describe("ProjectileAttack allocation guard (feature 019)", () => {
  it("creates no objects in 1,000 attacks and releases, beyond the records made in the constructor", () => {
    const strategy = new ProjectileAttack()
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ enemies: [createEnemyStub(100, 0)], projectilePool: pool })
    const scene = ctx.scene as unknown as ReturnType<typeof createSceneStub>
    const player = ctx.player as unknown as { writeArrowStart: ReturnType<typeof vi.fn> }
    player.writeArrowStart = vi.fn((out: { x: number; y: number }) => {
      out.x = 10
      out.y = -20
      return true
    })

    type Members = Record<string, unknown>
    const members = strategy as unknown as Members
    const shotsArray = members.shots as object[]
    const shotRecords = shotsArray.slice()
    const arrowStartPoint = members.arrowStart
    expect(shotsArray, "shots").toBeDefined()
    expect(arrowStartPoint, "arrowStart").toBeDefined()
    const createdBefore = {
      sprites: scene.add.sprite.mock.calls.length,
      images: scene.add.image.mock.calls.length,
      graphics: scene.make.graphics.mock.calls.length,
      physicsSprites: scene.physics.add.sprite.mock.calls.length,
      tweens: scene.tweens.add.mock.calls.length,
      delayedCalls: scene.time.delayedCall.mock.calls.length,
    }

    const madeTimers = new Set<unknown>()
    for (let attack = 0; attack < 1000; attack++) {
      strategy.execute(ctx)
      release(ctx)
      for (const timer of scene.time.__timers) madeTimers.add(timer)
    }

    expect(scene.add.sprite.mock.calls.length).toBe(createdBefore.sprites)
    expect(scene.add.image.mock.calls.length).toBe(createdBefore.images)
    expect(scene.make.graphics.mock.calls.length).toBe(createdBefore.graphics)
    expect(scene.physics.add.sprite.mock.calls.length).toBe(createdBefore.physicsSprites)
    expect(scene.tweens.add.mock.calls.length).toBe(createdBefore.tweens)
    // delayedCall is the overflow path, used when all PENDING_SLOTS are taken; it allocates and is never taken here
    expect(scene.time.delayedCall.mock.calls.length).toBe(createdBefore.delayedCalls)
    // One timer in all (a release before every attack uses one place), and every arrow came from the pool
    expect(madeTimers.size).toBe(1)
    expect(pool.acquire).toHaveBeenCalledTimes(1000)
    expect(player.writeArrowStart).toHaveBeenCalledTimes(1000)
    // The same records and the same scratch point
    expect(members.shots).toBe(shotsArray)
    expect(shotsArray).toHaveLength(shotRecords.length)
    shotRecords.forEach((record, index) => expect(shotsArray[index]).toBe(record))
    expect(members.arrowStart).toBe(arrowStartPoint)
  })
})
