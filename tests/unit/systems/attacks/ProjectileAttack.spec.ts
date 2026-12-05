import { describe, it, expect, vi, beforeEach } from "vitest"
import { ProjectileAttack } from "@/game/systems/attacks/ProjectileAttack"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
  PHONE_VIEW_AT_ORIGIN,
  setStubWorldView,
  WIDE_STUB_VIEW,
} from "tests/helpers/phaserStub"
import type { AttackContext, VolleyTrailEffects } from "@/game/systems/attacks/AttackStrategy"
import type { BasicAttackStats } from "@/data/basicAttack.config"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { makeTestRng } from "../../../helpers/runRandomFixture"
import { BOW_KICK_TIMING } from "@/data/heroArt.config"
import { Projectile } from "@/game/entities/Projectile"
import type { ArrowFrameSize, ProjectileFireOptions } from "@/game/entities/Projectile"
import { VolleyTrailSystem } from "@/game/systems/VolleyTrailSystem"

// Feature 040 T011: the arrows per shot, their pierce and their tint come from the Multishot card
// level (`BOW_SHAPES`), not from `stats.count` / `stats.piercing` any more (both fields were
// removed), so the volley tests below set `level` (the context's `cardLevel`) where they used to
// set `count` or `piercing`. Extra arrows no longer fan around the target: arrow 0 is aimed at the
// target and the others fly at +14°, -14°, +28° ... from it.
// Feature 040 Revision 1 T020 (research R17): the golden tint is replaced by the Hunter's Volley
// look: a level-5 arrow is fired with `arrowLook: "volley"` and attached to the context's volley
// trails; the fire options carry no tint any more.
// Feature 040 Revision 2 T027 (spec FR-015b, research R21): the arrows of a multi-arrow shot leave
// side by side in lanes 24 px apart across arrow 0's direction (lane units 0, +1, -1, +2, -2), a
// targeted arrow aims from its lane point, and an untargeted arrow turns toward its own lane's side
// by 16° per lane (was +14°, -14°, +28° ... counted from the first untargeted arrow), so no
// untargeted arrow crosses the volley. Arrow 0 and every 1-arrow shot are unchanged.

// ─── Helpers ──────────────────────────────────────────────────────────────────

const makeStats = (overrides: Partial<BasicAttackStats> = {}): BasicAttackStats => ({
  cooldownMs: 1000,
  damageMultiplier: 1.0,
  range: 500,
  arcDeg: 0,
  knockback: 0,
  ...overrides,
})

const DEG = Math.PI / 180

/**
 * A projectile pool whose projectile keeps a copy of every fire's options, taken at the call
 * (feature 040: the strategy refills one options object per arrow, so after the release the mock's
 * own argument shows only the last arrow's values).
 */
const createRecordingPool = () => {
  const pool = createProjectilePoolStub()
  const fired: ProjectileFireOptions[] = []
  const projectile = {
    alive: false,
    sprite: { x: 0, y: 0 },
    fire: vi.fn((options: ProjectileFireOptions) => {
      fired.push({ ...options })
    }),
  }
  pool.acquire.mockImplementation(() => projectile)
  return { pool, fired, fire: projectile.fire, projectile }
}

const angleOf = (options: ProjectileFireOptions): number => Math.atan2(options.dirY, options.dirX)

/** Feature 040 Revision 2 (research R21): lane units of arrows 0..4, and the lane spacing. */
const LANE_UNITS: readonly number[] = [0, 1, -1, 2, -2]
const LANE_PX = 24
/** The side arrows' angle step (research R21: 16°, was 14°). */
const SIDE_STEP_DEG = 16

/** Arrow k's lane point: the start moved LANE_UNITS[k] x 24 px across arrow 0's direction. */
const lanePoint = (
  startX: number,
  startY: number,
  firstAngle: number,
  arrowIndex: number
): readonly [number, number] => [
  startX - Math.sin(firstAngle) * LANE_UNITS[arrowIndex] * LANE_PX,
  startY + Math.cos(firstAngle) * LANE_UNITS[arrowIndex] * LANE_PX,
]

/** Expects the arrow to leave 18 px ahead of (fromX, fromY) along its own direction. */
const expectHeroOffsetFrom = (
  options: ProjectileFireOptions,
  fromX: number,
  fromY: number
): void => {
  expect(options.x).toBeCloseTo(fromX + options.dirX * 18, 6)
  expect(options.y).toBeCloseTo(fromY + options.dirY * 18, 6)
}

/** Expects the arrow to fly along the unit vector from (fromX, fromY) to (toX, toY). */
const expectAimedAt = (
  options: ProjectileFireOptions,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number
): void => {
  const length = Math.hypot(toX - fromX, toY - fromY)
  expect(options.dirX).toBeCloseTo((toX - fromX) / length, 6)
  expect(options.dirY).toBeCloseTo((toY - fromY) / length, 6)
}

// feature 017: T056 re-check, R19.11 (T059): the arrows leave when the bow's kick peaks
// (BOW_KICK_TIMING.releaseMs after the attack starts, like the sword's slash effect), not at once.
// The tests run the release timer the way the clock would.
const release = (ctx: AttackContext): void => {
  const scene = ctx.scene as unknown as ReturnType<typeof createSceneStub>
  scene.time.__tick(BOW_KICK_TIMING.releaseMs)
}

const makeCtx = (
  overrides: {
    enemies?: ReturnType<typeof createEnemyStub>[]
    stats?: Partial<BasicAttackStats>
    projectilePool?: ReturnType<typeof createProjectilePoolStub>
    /** Feature 040 Revision 3: bosses count their spawns (LockableTarget), as Boss does. */
    bosses?: { alive: boolean; sprite: { x: number; y: number }; spawnCount: number }[]
    /** The Multishot card level (feature 040), 1 by default. */
    level?: number
    /** The Hunter's Volley glow and trail (feature 040 Revision 1); absent by default. */
    volleyTrails?: VolleyTrailEffects
  } = {}
): AttackContext => {
  const scene = createSceneStub()
  const player = {
    ...createPlayerStub(),
    container: { x: 0, y: 0, scaleX: 1 },
    def: 0,
    moveSpeed: 200,
    maxHp: 100,
    pickupRadius: 80,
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
    cardLevel: () => overrides.level ?? 1,
    random: makeTestRng("combat"),
    bosses: overrides.bosses ? { allBosses: overrides.bosses } : undefined,
    onEnemyKilled: vi.fn(),
    onBossKilled: vi.fn(),
    onDamageDealt: vi.fn(),
    volleyTrails: overrides.volleyTrails,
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
      const ctx = {
        ...makeCtx({ enemies: [createEnemyStub(900, 0)], projectilePool: pool }),
        random,
      }
      // Feature 043, research R7: targets are chosen only inside the visible view, so the stub view is
      // widened to hold the target and the range alone decides, as the test intends
      setStubWorldView(ctx.scene, WIDE_STUB_VIEW)

      expect(strategy.execute(ctx)).toBe(false)
      release(ctx)

      expect(random).not.toHaveBeenCalled()
      expect(
        (ctx.player as unknown as { playAttack: ReturnType<typeof vi.fn> }).playAttack
      ).not.toHaveBeenCalled()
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
        bosses: [{ alive: true, sprite: { x: 100, y: 0 }, spawnCount: 1 }],
      })
      expect(strategy.execute(bossCtx)).toBe(true)
    })
  })

  // Feature 043 T009 (FR-019, SC-007, research R7): the bow chooses its targets only inside the
  // camera's visible view; the range is unchanged.
  describe("visible view (feature 043)", () => {
    it("does not shoot an enemy 300 px to the side on a phone even though it is in range", () => {
      const pool = createProjectilePoolStub()
      const ctx = makeCtx({ enemies: [createEnemyStub(300, 0)], projectilePool: pool })
      setStubWorldView(ctx.scene, PHONE_VIEW_AT_ORIGIN)

      expect(strategy.execute(ctx)).toBe(false)
      release(ctx)

      expect(pool.acquire).not.toHaveBeenCalled()
    })

    it("shoots it once it is 20 px inside the view", () => {
      const { pool, fired } = createRecordingPool()
      const ctx = makeCtx({ enemies: [createEnemyStub(175, 0)], projectilePool: pool })
      setStubWorldView(ctx.scene, PHONE_VIEW_AT_ORIGIN)

      expect(strategy.execute(ctx)).toBe(true)
      release(ctx)

      expect(fired).toHaveLength(1)
      expect(fired[0].dirX).toBeCloseTo(1, 6)
    })

    it("gives Multishot only the in-view targets, passing over a nearer one off the view", () => {
      const { pool, fired } = createRecordingPool()
      const nearOffView = createEnemyStub(-250, 0)
      const inView = createEnemyStub(0, 300)
      const offViewBoss = { alive: true, sprite: { x: 280, y: 0 }, spawnCount: 1 }
      const ctx = makeCtx({
        enemies: [nearOffView, inView],
        bosses: [offViewBoss],
        projectilePool: pool,
        level: 5,
      })
      setStubWorldView(ctx.scene, PHONE_VIEW_AT_ORIGIN)

      expect(strategy.execute(ctx)).toBe(true)
      release(ctx)

      // Arrow 0 at the only in-view target; every arrow of the shot is locked on it
      expect(fired.length).toBeGreaterThan(1)
      expectHeroOffsetFrom(fired[0], 0, 0)
      expectAimedAt(fired[0], 0, 0, 0, 300)
      for (const options of fired) expect(options.lockTarget).toBe(inView)
    })

    it("does not shoot an in-view enemy beyond the range (the view never extends reach)", () => {
      const pool = createProjectilePoolStub()
      const ctx = makeCtx({ enemies: [createEnemyStub(700, 0)], projectilePool: pool })
      setStubWorldView(ctx.scene, { left: -960, top: -540, right: 960, bottom: 540 })

      expect(strategy.execute(ctx)).toBe(false)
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
    const farBoss = { alive: true, sprite: { x: 300, y: 0 }, spawnCount: 1 }
    const ctx = makeCtx({ enemies: [closeEnemy], bosses: [farBoss], projectilePool: pool })

    strategy.execute(ctx)
    release(ctx)

    const fireArgs = pool.acquire.mock.results[0].value.fire.mock.calls[0][0]
    expect(fireArgs.dirX).toBeCloseTo(0, 1)
    expect(fireArgs.dirY).toBeCloseTo(1, 1)
  })

  // Feature 040 T011: three arrows come from Multishot level 3 (was `stats.count: 3`).
  it("fires one projectile per arrow of the card level's volley", () => {
    const pool = createProjectilePoolStub()
    // Override acquire to return fresh projectile stubs for each call
    let callCount = 0
    const projs = Array.from({ length: 3 }, () => ({ fire: vi.fn() }))
    ;(pool.acquire as ReturnType<typeof vi.fn>).mockImplementation(() => projs[callCount++])

    const ctx = makeCtx({ level: 3, projectilePool: pool })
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

  // Feature 040 T011: the pierce comes from the card level (level 4 pierces 1; was `stats.piercing: 2`).
  it("passes the card level's pierce to the projectile fire call", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ level: 4, projectilePool: pool })
    strategy.execute(ctx)
    release(ctx)
    expect(fired[0].piercesRemaining).toBe(1)
  })

  it("does nothing when no enemies are in range", () => {
    const pool = createProjectilePoolStub()
    // Enemy is far outside default range of 500
    const farEnemy = createEnemyStub(2000, 0)
    const ctx = makeCtx({ enemies: [farEnemy], projectilePool: pool })
    // Feature 043, research R7: targets are chosen only inside the visible view, so the stub view is
    // widened to hold the target and the range alone decides, as the test intends
    setStubWorldView(ctx.scene, WIDE_STUB_VIEW)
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

  // Feature 040 T011: the volley is Multishot level 4 (3 arrows, pierce 1; was `count: 3, piercing: 2`).
  it("fires every arrow of a volley on release with the damage, speed, range and pierce of before", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ level: 4, projectilePool: pool })

    strategy.execute(ctx)
    release(ctx)

    expect(pool.acquire).toHaveBeenCalledTimes(3)
    expect(fired).toHaveLength(3)
    for (const args of fired) {
      expect(args.speed).toBe(540)
      expect(args.rangeMs).toBe(1400)
      // feature 019: arrow look. The arrow is sized by the projectile itself, so the attack no
      // longer passes the dot's scale (was `expect(args.scale).toBe(1)`) or tint. Feature 040
      // Revision 1: no tint field at all (was `args.tint` undefined), and the plain look below
      // Hunter's Volley.
      expect(args.look).toBe("arrow")
      expect(args.scale).toBeUndefined()
      expect("tint" in args).toBe(false)
      expect(args.arrowLook).toBeUndefined()
      expect(args.piercesRemaining).toBe(1)
      expect(args.damage).toBe(Math.max(1, Math.round(ctx.player.atk)))
    }
  })

  // Feature 036 (FR-025): the shot carries no crit any more (each arrow hit rolls it in the scene),
  // so the fire options have no `crit`, whatever the hero's crit chance (was: `crit` followed the roll).
  // Feature 040 T011 made the options always carry a `tint` field (the check read its value);
  // feature 040 Revision 1 removes the tint (the Hunter's Volley look replaces it), so the check is
  // `"tint" in args` false again, and the plain look (no `arrowLook`) below level 5.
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
      expect(args.arrowLook).toBeUndefined()
      expect("scale" in args).toBe(false)
    }
  })

  // Feature 036 (research R11): the damage before the crit roll, unrounded; the hit rounds it.
  // Feature 040 T011: three arrows from Multishot level 3 (was `count: 3`).
  it("fires every arrow of a volley with damage = atk x damageMultiplier, unrounded", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ level: 3, stats: { damageMultiplier: 1.15 }, projectilePool: pool })
    Object.assign(ctx.player, { atk: 11, critChance: 1, critRollChance: 0.5, critDmg: 3 })

    strategy.execute(ctx)
    release(ctx)

    expect(fired).toHaveLength(3)
    for (const args of fired) expect(args.damage).toBe(11 * 1.15)
  })

  // Feature 040 T011: the pierce is fixed by the card level at the attack; a card picked in the
  // delay changes nothing for the shot (was: `stats.piercing` changed in the delay).
  it("keeps the direction chosen at the attack and the shape of that moment, even if they change before the release", () => {
    const { pool, fired } = createRecordingPool()
    const target = createEnemyStub(100, 0)
    let level = 4
    const volleyTrails = { attach: vi.fn(() => true) }
    const ctx = {
      ...makeCtx({ enemies: [target], projectilePool: pool, volleyTrails }),
      cardLevel: () => level,
    }

    strategy.execute(ctx)
    // the enemy moves and the card rises to Hunter's Volley in the delay
    target.sprite.x = 0
    target.sprite.y = 300
    level = 5
    release(ctx)

    // level 4: 3 arrows, pierce 1, the plain look (feature 040 Revision 1: was untinted), no trails
    expect(fired).toHaveLength(3)
    expect(fired[0].dirX).toBeCloseTo(1, 6)
    expect(fired[0].dirY).toBeCloseTo(0, 6)
    for (const args of fired) {
      expect(args.piercesRemaining).toBe(1)
      expect(args.arrowLook).toBeUndefined()
    }
    expect(volleyTrails.attach).not.toHaveBeenCalled()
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
    const ctx = { ...makeCtx({ level: 5 }), random }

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

  // Feature 040 T011: Multishot level 3 with one target: arrow 0 on the new axis, the side arrows
  // at +14° and -14° from it (was a 14° fan of `count: 3` at -7°, 0°, +7°).
  // Feature 040 Revision 2 (R21): the side arrows leave from their lanes beside the new axis and
  // turn +16° and -16° (was +14° and -14° from the hero's position).
  it("puts the side arrows around the new axis", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ enemies: [createEnemyStub(100, 0)], level: 3, projectilePool: pool })
    const player = ctx.player as unknown as { container: { x: number; y: number } }

    strategy.execute(ctx)
    Object.assign(player.container, { x: 0, y: 100 })
    release(ctx)

    const angles = fired.map(angleOf)
    const axis = Math.atan2(-100, 100)
    expect(angles).toHaveLength(3)
    expect(angles[0]).toBeCloseTo(axis, 6)
    expect(angles[1]).toBeCloseTo(axis + SIDE_STEP_DEG * DEG, 6)
    expect(angles[2]).toBeCloseTo(axis - SIDE_STEP_DEG * DEG, 6)
    fired.forEach((args, index) => {
      const [laneX, laneY] = lanePoint(0, 100, axis, index)
      expectHeroOffsetFrom(args, laneX, laneY)
    })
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

  // Feature 040 T011: Multishot level 3 with one target: side arrows at +14° and -14° from the
  // base angle (was a 14° fan of `count: 3` at -7°, 0°, +7°).
  // Feature 040 Revision 2 (R21): only arrow 0 leaves from the point itself; the side arrows leave
  // from their lanes 24 px to either side of it (was: every arrow from the point) and turn +16° and
  // -16° (was +14° and -14°).
  it("starts arrow 0 at the point, the side arrows in their lanes beside it, turned around the base angle", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ enemies: [createEnemyStub(100, 0)], level: 3, projectilePool: pool })
    setArrowStart(ctx, writeAt(10, -20))

    strategy.execute(ctx)
    release(ctx)

    const baseAngle = Math.atan2(0 - -20, 100 - 10)
    const step = SIDE_STEP_DEG * DEG
    const expectedAngles = [baseAngle, baseAngle + step, baseAngle - step]
    expect(fired).toHaveLength(3)
    expect(fired[0].x).toBe(10)
    expect(fired[0].y).toBe(-20)
    fired.forEach((args, index) => {
      const [laneX, laneY] = lanePoint(10, -20, baseAngle, index)
      expect(args.x).toBeCloseTo(laneX, 6)
      expect(args.y).toBeCloseTo(laneY, 6)
      expect(angleOf(args)).toBeCloseTo(expectedAngles[index], 6)
    })
  })

  // Feature 040 T011 (FR-014): with a target of its own, each arrow is aimed from the bow's point
  // at that target; the side arrow follows arrow 0's angle.
  // Feature 040 Revision 2 (R21): arrow 1 leaves from its lane (+24 px across arrow 0's direction)
  // and is aimed from there at its target (was: from the bow's point); the side arrow sits in lane
  // -1 and turns -16°, toward its own lane's side (was +14°, across arrow 0's path).
  it("aims each arrow with a target from its lane beside the bow's point at it", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({
      enemies: [createEnemyStub(120, 0), createEnemyStub(0, 80)],
      level: 3,
      projectilePool: pool,
    })
    setArrowStart(ctx, writeAt(10, -20))

    strategy.execute(ctx)
    release(ctx)

    expect(fired).toHaveLength(3)
    // nearest to the hero first: (0, 80), then (120, 0)
    const firstAngle = Math.atan2(80 - -20, 0 - 10)
    expect(fired[0].x).toBe(10)
    expect(fired[0].y).toBe(-20)
    expectAimedAt(fired[0], 10, -20, 0, 80)
    const [laneX, laneY] = lanePoint(10, -20, firstAngle, 1)
    expect(fired[1].x).toBeCloseTo(laneX, 6)
    expect(fired[1].y).toBeCloseTo(laneY, 6)
    expectAimedAt(fired[1], laneX, laneY, 120, 0)
    const [sideX, sideY] = lanePoint(10, -20, firstAngle, 2)
    expect(fired[2].x).toBeCloseTo(sideX, 6)
    expect(fired[2].y).toBeCloseTo(sideY, 6)
    expect(angleOf(fired[2])).toBeCloseTo(firstAngle - SIDE_STEP_DEG * DEG, 6)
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

// ─── Multishot (feature 040 T011; spec FR-013 to FR-015, FR-024; research R9) ─────────────────────

/**
 * Six enemies in range (500 px), listed out of distance order. Nearest first from the hero at
 * (0, 0): (100, 0), (0, 150), (-200, 0), (0, -250), (210, 210), then (350, 0).
 */
const crowd = () => [
  createEnemyStub(210, 210),
  createEnemyStub(0, 150),
  createEnemyStub(350, 0),
  createEnemyStub(100, 0),
  createEnemyStub(0, -250),
  createEnemyStub(-200, 0),
]
const CROWD_NEAREST_FIRST: readonly (readonly [number, number])[] = [
  [100, 0],
  [0, 150],
  [-200, 0],
  [0, -250],
  [210, 210],
]

describe("ProjectileAttack Multishot volleys (feature 040)", () => {
  const strategy = new ProjectileAttack()

  it.each([
    [1, 1],
    [2, 2],
    [3, 3],
    [4, 3],
    [5, 5],
  ])("level %i fires %i arrows into a dense crowd", (level, arrows) => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ enemies: crowd(), level, projectilePool: pool })

    expect(strategy.execute(ctx)).toBe(true)
    release(ctx)

    expect(fired).toHaveLength(arrows)
    expect(pool.acquire).toHaveBeenCalledTimes(arrows)
  })

  // Feature 040 Revision 2 (R21): arrow k is aimed from its lane point at its enemy and leaves 18 px
  // ahead of that lane point (was: every arrow aimed from the hero and 18 px ahead of the hero).
  // Arrow 0 aims along +x, so the lanes are (0, 0), (0, 24), (0, -24), (0, 48), (0, -48).
  it.each([1, 2, 3, 4, 5])(
    "level %i aims each arrow at a different enemy, nearest first, from its lane",
    (level) => {
      const { pool, fired } = createRecordingPool()
      const ctx = makeCtx({ enemies: crowd(), level, projectilePool: pool })

      strategy.execute(ctx)
      release(ctx)

      fired.forEach((args, index) => {
        const [targetX, targetY] = CROWD_NEAREST_FIRST[index]
        const [laneX, laneY] = [0, LANE_UNITS[index] * LANE_PX]
        expectAimedAt(args, laneX, laneY, targetX, targetY)
        // no bow point: 18 px ahead of the lane point along the arrow
        expectHeroOffsetFrom(args, laneX, laneY)
      })
    }
  )

  it.each([
    [1, 0],
    [2, 0],
    [3, 0],
    [4, 1],
    [5, 3],
  ])("level %i gives every arrow pierce %i", (level, pierce) => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ enemies: crowd(), level, projectilePool: pool })

    strategy.execute(ctx)
    release(ctx)

    expect(fired.length).toBeGreaterThan(0)
    for (const args of fired) expect(args.piercesRemaining).toBe(pierce)
  })

  // Feature 040 Revision 1 (research R17): the volley look replaces the golden tint (was "tints
  // every arrow golden at level 5 only").
  it("fires every arrow with the volley look at level 5 only", () => {
    for (const level of [1, 2, 3, 4, 5]) {
      const { pool, fired } = createRecordingPool()
      const ctx = makeCtx({ enemies: crowd(), level, projectilePool: pool })

      strategy.execute(ctx)
      release(ctx)

      const expectedLook = level === 5 ? "volley" : undefined
      for (const args of fired) {
        expect(args.arrowLook).toBe(expectedLook)
        expect(args.look).toBe("arrow")
        expect("tint" in args).toBe(false)
      }
    }
  })

  // Feature 040 Revision 1: was "an untinted volley after a golden one is untinted again".
  it("a plain volley after a Hunter's Volley fires plain arrows again", () => {
    const { pool, fired } = createRecordingPool()
    let level = 5
    const ctx = { ...makeCtx({ enemies: crowd(), projectilePool: pool }), cardLevel: () => level }

    strategy.execute(ctx)
    release(ctx)
    level = 4
    strategy.execute(ctx)
    release(ctx)

    expect(fired).toHaveLength(5 + 3)
    expect(fired.slice(0, 5).every((args) => args.arrowLook === "volley")).toBe(true)
    expect(fired.slice(5).every((args) => args.arrowLook === undefined)).toBe(true)
  })

  it("every arrow deals the full bow damage", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({
      enemies: crowd(),
      level: 5,
      stats: { damageMultiplier: 1.9 },
      projectilePool: pool,
    })
    Object.assign(ctx.player, { atk: 13 })

    strategy.execute(ctx)
    release(ctx)

    expect(fired).toHaveLength(5)
    for (const args of fired) expect(args.damage).toBe(13 * 1.9)
  })

  // Feature 040 Revision 2 (R21): the extra arrows turn +16° and -16° (was +14° and -14°) and leave
  // from their lanes.
  it("level 3 with one enemy: the extra arrows fly at +16° and -16° from arrow 0, from their lanes", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ enemies: [createEnemyStub(100, 40)], level: 3, projectilePool: pool })

    strategy.execute(ctx)
    release(ctx)

    const aim = Math.atan2(40, 100)
    expect(fired.map(angleOf)).toHaveLength(3)
    expect(angleOf(fired[0])).toBeCloseTo(aim, 6)
    expect(angleOf(fired[1])).toBeCloseTo(aim + 16 * DEG, 6)
    expect(angleOf(fired[2])).toBeCloseTo(aim - 16 * DEG, 6)
    fired.forEach((args, index) => {
      const [laneX, laneY] = lanePoint(0, 0, aim, index)
      expectHeroOffsetFrom(args, laneX, laneY)
    })
  })

  // Feature 040 Revision 2 (R21): +16° (was +14°), from lane +1.
  it("level 2 with one enemy: the extra arrow flies at +16°, 24 px to the side", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ enemies: [createEnemyStub(100, 0)], level: 2, projectilePool: pool })

    strategy.execute(ctx)
    release(ctx)

    expect(fired.map(angleOf)).toEqual([expect.closeTo(0, 6), expect.closeTo(16 * DEG, 6)])
    expectHeroOffsetFrom(fired[0], 0, 0)
    expectHeroOffsetFrom(fired[1], 0, 24)
  })

  // Feature 040 Revision 2 (R21, FR-015b): 16° steps (was 14°), and the five arrows leave side by
  // side in lanes 24 px apart from the bow, not as one blob.
  it("level 5 with one enemy fires all 5 arrows: one at it, the others at +16°, -16°, +32°, -32°, in lanes 24 px apart", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ enemies: [createEnemyStub(100, 0)], level: 5, projectilePool: pool })
    const player = ctx.player as unknown as { writeArrowStart: ReturnType<typeof vi.fn> }
    player.writeArrowStart = vi.fn((out: { x: number; y: number }) => {
      out.x = 10
      out.y = 0
      return true
    })

    strategy.execute(ctx)
    release(ctx)

    const offsets = [0, 16, -16, 32, -32]
    expect(fired).toHaveLength(5)
    fired.forEach((args, index) => {
      expect(angleOf(args)).toBeCloseTo(offsets[index] * DEG, 6)
      // Arrow 0 aims along +x from the bow at (10, 0): lanes 0, +24, -24, +48, -48 px across
      expect(args.x).toBeCloseTo(10, 6)
      expect(args.y).toBeCloseTo(LANE_UNITS[index] * LANE_PX, 6)
    })
    for (let first = 0; first < fired.length; first++) {
      for (let second = first + 1; second < fired.length; second++) {
        const gap = Math.hypot(fired[first].x - fired[second].x, fired[first].y - fired[second].y)
        expect(gap).toBeGreaterThanOrEqual(24 - 1e-9)
      }
    }
  })

  // Feature 040 Revision 2 (R21, the "two targets" test): arrow 1 is aimed from its lane (0, 24) at
  // its enemy; the side arrows sit in lanes -1, +2, -2 and turn -16°, +32°, -32°, each toward its
  // own lane's side (was +14°, -14°, +28°, counted from arrowIndex - targetCount, so arrow 2 in
  // lane -1 turned across arrow 0's path).
  it("level 5 with two enemies: two aimed arrows, then side arrows turned toward their own lanes", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({
      enemies: [createEnemyStub(0, 150), createEnemyStub(100, 0)],
      level: 5,
      projectilePool: pool,
    })

    strategy.execute(ctx)
    release(ctx)

    expect(fired).toHaveLength(5)
    expectAimedAt(fired[0], 0, 0, 100, 0)
    expectAimedAt(fired[1], 0, 24, 0, 150)
    expect(angleOf(fired[2])).toBeCloseTo(-16 * DEG, 6)
    expect(angleOf(fired[3])).toBeCloseTo(32 * DEG, 6)
    expect(angleOf(fired[4])).toBeCloseTo(-32 * DEG, 6)
    fired.forEach((args, index) => expectHeroOffsetFrom(args, 0, LANE_UNITS[index] * LANE_PX))
  })

  // Feature 040 Revision 2 (spec User Story 2, added scenario, narrowed by the coordinator per
  // FR-015b and R21): the no-crossing guarantee covers only the arrows without a target of their
  // own; an aimed arrow flies straight at its enemy from its lane, so it may cross arrow 0's path
  // when its enemy stands on the far side of arrow 0's line (was "no arrow's path crosses
  // another's", checked on the near-side layout only).
  it.each([
    // the second enemy on lane +1's side of arrow 0's line (+y)
    { layout: "second enemy on lane +1's side", secondX: 0, secondY: 150 },
    // the second enemy on the far side (-y): arrow 1 flies from lane +1 across arrow 0's path
    { layout: "second enemy on the far side", secondX: 120, secondY: -100 },
  ])(
    "Hunter's Volley with two enemies ($layout): no arrow without a target crosses arrow 0 or another one",
    ({ secondX, secondY }) => {
      const { pool, fired } = createRecordingPool()
      const ctx = makeCtx({
        enemies: [createEnemyStub(secondX, secondY), createEnemyStub(100, 0)],
        level: 5,
        projectilePool: pool,
      })

      strategy.execute(ctx)
      release(ctx)

      /** The arrow's flight: 540 px/s for 1,400 ms from where it leaves. */
      const flightPx = 540 * 1.4
      const side = (
        originX: number,
        originY: number,
        endX: number,
        endY: number,
        x: number,
        y: number
      ) => (endX - originX) * (y - originY) - (endY - originY) * (x - originX)
      const crosses = (first: ProjectileFireOptions, second: ProjectileFireOptions): boolean => {
        const firstEndX = first.x + first.dirX * flightPx
        const firstEndY = first.y + first.dirY * flightPx
        const secondEndX = second.x + second.dirX * flightPx
        const secondEndY = second.y + second.dirY * flightPx
        return (
          side(first.x, first.y, firstEndX, firstEndY, second.x, second.y) *
            side(first.x, first.y, firstEndX, firstEndY, secondEndX, secondEndY) <
            0 &&
          side(second.x, second.y, secondEndX, secondEndY, first.x, first.y) *
            side(second.x, second.y, secondEndX, secondEndY, firstEndX, firstEndY) <
            0
        )
      }

      expect(fired).toHaveLength(5)
      // Arrows 0 and 1 are aimed (arrow 1 straight at its enemy from lane +1 at (0, 24))
      expectAimedAt(fired[0], 0, 0, 100, 0)
      expectAimedAt(fired[1], 0, 24, secondX, secondY)
      // Arrows 2-4 have no target of their own
      const untargeted = [2, 3, 4]
      for (const arrowIndex of untargeted) {
        expect(crosses(fired[0], fired[arrowIndex]), `arrow 0 and arrow ${arrowIndex}`).toBe(false)
        for (const otherIndex of untargeted) {
          if (otherIndex === arrowIndex) continue
          expect(
            crosses(fired[arrowIndex], fired[otherIndex]),
            `arrows ${arrowIndex} and ${otherIndex}`
          ).toBe(false)
        }
      }
    }
  )

  it("aims at bosses too, nearest first with the enemies", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({
      enemies: [createEnemyStub(0, 150)],
      bosses: [{ alive: true, sprite: { x: 80, y: 0 }, spawnCount: 1 }],
      level: 3,
      projectilePool: pool,
    })

    strategy.execute(ctx)
    release(ctx)

    // Feature 040 Revision 2 (R21): arrow 1 is aimed from its lane (0, 24) (was from the hero; the
    // same direction here), the side arrow sits in lane -1 and turns -16° (was +14°).
    expect(fired).toHaveLength(3)
    expectAimedAt(fired[0], 0, 0, 80, 0)
    expectAimedAt(fired[1], 0, 24, 0, 150)
    expect(angleOf(fired[2])).toBeCloseTo(-16 * DEG, 6)
  })

  it("skips dead and out-of-range enemies as targets: their arrows become side arrows", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({
      enemies: [createEnemyStub(50, 0, false), createEnemyStub(100, 0), createEnemyStub(0, 600)],
      level: 3,
      projectilePool: pool,
    })
    // Feature 043, research R7: targets are chosen only inside the visible view, so the stub view is
    // widened to hold the target and the range alone decides, as the test intends
    setStubWorldView(ctx.scene, WIDE_STUB_VIEW)

    strategy.execute(ctx)
    release(ctx)

    // Feature 040 Revision 2 (R21): 16° steps (was 14°)
    expect(fired).toHaveLength(3)
    expectAimedAt(fired[0], 0, 0, 100, 0)
    expect(angleOf(fired[1])).toBeCloseTo(16 * DEG, 6)
    expect(angleOf(fired[2])).toBeCloseTo(-16 * DEG, 6)
  })

  it("keeps every target position of the attack, even if the enemies move before the release", () => {
    const { pool, fired } = createRecordingPool()
    const enemies = crowd()
    const ctx = makeCtx({ enemies, level: 3, projectilePool: pool })

    strategy.execute(ctx)
    for (const enemy of enemies) {
      enemy.sprite.x += 37
      enemy.sprite.y -= 21
    }
    release(ctx)

    // Feature 040 Revision 2 (R21): each arrow is aimed from its lane point (was from the hero)
    expect(fired).toHaveLength(3)
    fired.forEach((args, index) => {
      const [targetX, targetY] = CROWD_NEAREST_FIRST[index]
      expectAimedAt(args, 0, LANE_UNITS[index] * LANE_PX, targetX, targetY)
    })
  })

  it("aims each arrow from where the hero is at the release", () => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({
      enemies: [createEnemyStub(0, 150), createEnemyStub(100, 0)],
      level: 2,
      projectilePool: pool,
    })
    const player = ctx.player as unknown as { container: { x: number; y: number } }

    strategy.execute(ctx)
    Object.assign(player.container, { x: -30, y: 50 })
    release(ctx)

    // Feature 040 Revision 2 (R21): arrow 1 is aimed from its lane beside the hero's release
    // position and leaves 18 px ahead of that lane point (was: from the hero's position)
    expect(fired).toHaveLength(2)
    const firstAngle = Math.atan2(0 - 50, 100 - -30)
    expectAimedAt(fired[0], -30, 50, 100, 0)
    expectHeroOffsetFrom(fired[0], -30, 50)
    const [laneX, laneY] = lanePoint(-30, 50, firstAngle, 1)
    expectAimedAt(fired[1], laneX, laneY, 0, 150)
    expectHeroOffsetFrom(fired[1], laneX, laneY)
  })

  it("returns false and queues nothing at level 5 when no target is in range", () => {
    const { pool, fire } = createRecordingPool()
    const ctx = makeCtx({ enemies: [createEnemyStub(900, 0)], level: 5, projectilePool: pool })
    const scene = ctx.scene as unknown as ReturnType<typeof createSceneStub>
    // Feature 043, research R7: targets are chosen only inside the visible view, so the stub view is
    // widened to hold the target and the range alone decides, as the test intends
    setStubWorldView(scene, WIDE_STUB_VIEW)

    expect(strategy.execute(ctx)).toBe(false)
    release(ctx)

    expect(ctx.player.playAttack).not.toHaveBeenCalled()
    expect(scene.time.addEvent).not.toHaveBeenCalled()
    expect(scene.time.delayedCall).not.toHaveBeenCalled()
    expect(fire).not.toHaveBeenCalled()
  })

  it("a cancelled Hunter's Volley fires nothing", () => {
    const local = new ProjectileAttack()
    const { pool, fire } = createRecordingPool()
    const ctx = makeCtx({ enemies: crowd(), level: 5, projectilePool: pool })

    local.execute(ctx)
    local.execute(ctx)
    local.cancelPending()
    release(ctx)

    expect(fire).not.toHaveBeenCalled()
  })

  it("a Hunter's Volley queued when combat ended fires nothing", () => {
    const local = new ProjectileAttack()
    const { pool, fire } = createRecordingPool()
    let disabled = false
    const ctx = {
      ...makeCtx({ enemies: crowd(), level: 5, projectilePool: pool }),
      isDisabled: () => disabled,
    }

    local.execute(ctx)
    disabled = true
    release(ctx)

    expect(fire).not.toHaveBeenCalled()
  })

  it("stops the volley without error when the pool runs dry part-way", () => {
    const { pool, fired, projectile } = createRecordingPool()
    let handedOut = 0
    pool.acquire.mockImplementation(() => (handedOut++ < 2 ? projectile : null))
    const ctx = makeCtx({ enemies: crowd(), level: 5, projectilePool: pool })

    expect(() => {
      strategy.execute(ctx)
      release(ctx)
    }).not.toThrow()

    expect(fired).toHaveLength(2)
    expect(pool.acquire).toHaveBeenCalledTimes(3)
  })
})

// Feature 040 T011 (FR-024): a level-5 volley still creates nothing per attack. The targets go into
// one member array, their positions into fixed per-shot storage made with the shot, and every arrow
// is fired with one member options object refilled per arrow (`Projectile.fire` copies its fields).
// Feature 040 Revision 2 (R21): the lane of arrows 1+ is written into one member scratch object.
describe("ProjectileAttack Multishot allocation guard (feature 040, FR-024)", () => {
  it("repeated Hunter's Volley attacks and releases create nothing and reuse the member storage", () => {
    const strategy = new ProjectileAttack()
    const { pool, fire } = createRecordingPool()
    const ctx = makeCtx({ enemies: crowd(), level: 5, projectilePool: pool })
    const scene = ctx.scene as unknown as ReturnType<typeof createSceneStub>
    const player = ctx.player as unknown as { writeArrowStart: ReturnType<typeof vi.fn> }
    player.writeArrowStart = vi.fn((out: { x: number; y: number }) => {
      out.x = 10
      out.y = -20
      return true
    })

    // Feature 040 Revision 3 (research R23 "Shot storage"): each shot also keeps its target objects
    // (a fixed MAX_BOW_ARROWS array) and their spawn counts (a Float64Array), made with the shot.
    type ShotStorage = {
      targetXs: Float64Array
      targetYs: Float64Array
      targets: unknown[]
      targetSpawnCounts: Float64Array
    }
    const members = strategy as unknown as Record<string, unknown>
    const volleyTargets = members.volleyTargets
    const fireOptions = members.fireOptions
    const arrowLane = members.arrowLane
    const shots = members.shots as ShotStorage[]
    expect(Array.isArray(volleyTargets), "volleyTargets").toBe(true)
    expect(fireOptions, "fireOptions").toBeDefined()
    expect(arrowLane, "arrowLane").toBeDefined()
    const storage = shots.map(
      (shot) => [shot.targetXs, shot.targetYs, shot.targets, shot.targetSpawnCounts] as const
    )
    for (const [targetXs, targetYs, targets, targetSpawnCounts] of storage) {
      expect(targetXs).toBeInstanceOf(Float64Array)
      expect(targetYs).toBeInstanceOf(Float64Array)
      expect(targetXs).toHaveLength(5)
      expect(targetYs).toHaveLength(5)
      expect(Array.isArray(targets)).toBe(true)
      expect(targets).toHaveLength(5)
      expect(targetSpawnCounts).toBeInstanceOf(Float64Array)
      expect(targetSpawnCounts).toHaveLength(5)
    }
    const createdBefore = {
      sprites: scene.add.sprite.mock.calls.length,
      images: scene.add.image.mock.calls.length,
      graphics: scene.make.graphics.mock.calls.length,
      physicsSprites: scene.physics.add.sprite.mock.calls.length,
      tweens: scene.tweens.add.mock.calls.length,
      delayedCalls: scene.time.delayedCall.mock.calls.length,
    }

    const madeTimers = new Set<unknown>()
    for (let attack = 0; attack < 200; attack++) {
      strategy.execute(ctx)
      release(ctx)
      for (const timer of scene.time.__timers) madeTimers.add(timer)
    }

    expect(scene.add.sprite.mock.calls.length).toBe(createdBefore.sprites)
    expect(scene.add.image.mock.calls.length).toBe(createdBefore.images)
    expect(scene.make.graphics.mock.calls.length).toBe(createdBefore.graphics)
    expect(scene.physics.add.sprite.mock.calls.length).toBe(createdBefore.physicsSprites)
    expect(scene.tweens.add.mock.calls.length).toBe(createdBefore.tweens)
    expect(scene.time.delayedCall.mock.calls.length).toBe(createdBefore.delayedCalls)
    expect(madeTimers.size).toBe(1)
    // Five arrows per attack, all from the pool, all with the same member options object
    expect(fire).toHaveBeenCalledTimes(200 * 5)
    for (const call of fire.mock.calls) expect(call[0]).toBe(fireOptions)
    // The same scratch array, options object, lane object and per-shot position storage
    expect(members.volleyTargets).toBe(volleyTargets)
    expect(members.fireOptions).toBe(fireOptions)
    expect(members.arrowLane).toBe(arrowLane)
    expect(members.shots).toBe(shots)
    shots.forEach((shot, index) => {
      expect(shot.targetXs).toBe(storage[index][0])
      expect(shot.targetYs).toBe(storage[index][1])
      expect(shot.targets).toBe(storage[index][2])
      expect(shot.targets).toHaveLength(5)
      expect(shot.targetSpawnCounts).toBe(storage[index][3])
    })
  })
})

// ─── Volley lanes (feature 040 Revision 2 T027; spec FR-015b, research R21) ────────────────────

describe("ProjectileAttack volley lanes (feature 040 Revision 2)", () => {
  const strategy = new ProjectileAttack()

  /** Fires one shot at `enemies` at the card level and returns its fire options in order. */
  const shoot = (
    level: number,
    enemies: ReturnType<typeof createEnemyStub>[],
    bowStart: readonly [number, number] | null
  ): ProjectileFireOptions[] => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ enemies, level, projectilePool: pool })
    const player = ctx.player as unknown as {
      container: { x: number; y: number }
      writeArrowStart: ReturnType<typeof vi.fn>
    }
    Object.assign(player.container, { x: 30, y: -10 })
    player.writeArrowStart = vi.fn((out: { x: number; y: number }) => {
      if (bowStart === null) return false
      out.x = bowStart[0]
      out.y = bowStart[1]
      return true
    })
    strategy.execute(ctx)
    release(ctx)
    return fired
  }

  it("a 1-arrow shot is unchanged: from the bow's point, or 18 px ahead of the hero, aimed at the target", () => {
    const atBow = shoot(1, [createEnemyStub(150, 60)], [42, -25])
    expect(atBow).toHaveLength(1)
    expect(atBow[0].x).toBe(42)
    expect(atBow[0].y).toBe(-25)
    expectAimedAt(atBow[0], 42, -25, 150, 60)

    const fromHero = shoot(1, [createEnemyStub(150, 60)], null)
    expect(fromHero).toHaveLength(1)
    expectAimedAt(fromHero[0], 30, -10, 150, 60)
    expectHeroOffsetFrom(fromHero[0], 30, -10)
  })

  it.each([2, 3, 4, 5])(
    "arrow 0 of a level-%i shot leaves exactly like the 1-arrow shot",
    (level) => {
      for (const bowStart of [[42, -25] as const, null]) {
        const single = shoot(1, [createEnemyStub(150, 60)], bowStart)[0]
        const volley = shoot(level, [createEnemyStub(150, 60)], bowStart)
        expect(volley.length).toBeGreaterThan(1)
        expect(volley[0].x).toBe(single.x)
        expect(volley[0].y).toBe(single.y)
        expect(volley[0].dirX).toBe(single.dirX)
        expect(volley[0].dirY).toBe(single.dirY)
      }
    }
  )

  it("a targeted arrow whose lane point is closer than 24 px to its target keeps arrow 0's angle", () => {
    // From the hero at (30, -10): the nearest enemy (50, -10) puts arrow 0 along +x, so lane +1 is
    // (30, 14); the second enemy (35, 15) is 5.1 px from it
    const fired = shoot(2, [createEnemyStub(35, 15), createEnemyStub(50, -10)], null)

    expect(fired).toHaveLength(2)
    expect(angleOf(fired[0])).toBeCloseTo(0, 9)
    expect(angleOf(fired[1])).toBeCloseTo(0, 9)
    expectHeroOffsetFrom(fired[1], 30, 14)
  })
})

// ─── Hunter's Volley look (feature 040 Revision 1 T020; spec FR-015a, research R17) ────────────

/** A pool that hands out `count` different projectiles in turn, each recording its fires. */
const createDistinctPool = (count = 5) => {
  const pool = createProjectilePoolStub()
  const projectiles = Array.from({ length: count }, () => ({
    alive: false,
    sprite: { x: 0, y: 0 },
    fire: vi.fn(),
  }))
  let next = 0
  pool.acquire.mockImplementation(() => projectiles[next++ % count])
  return { pool, projectiles }
}

describe("ProjectileAttack Hunter's Volley trails (feature 040 Revision 1)", () => {
  it("level 5 attaches every arrow to the volley trails right after its fire", () => {
    const strategy = new ProjectileAttack()
    const { pool, projectiles } = createDistinctPool()
    const volleyTrails = { attach: vi.fn(() => true) }
    const ctx = makeCtx({ enemies: crowd(), level: 5, projectilePool: pool, volleyTrails })

    strategy.execute(ctx)
    expect(volleyTrails.attach).not.toHaveBeenCalled()
    release(ctx)

    expect(volleyTrails.attach).toHaveBeenCalledTimes(5)
    projectiles.forEach((projectile, index) => {
      expect(volleyTrails.attach.mock.calls[index]).toEqual([projectile])
      const attachOrder = volleyTrails.attach.mock.invocationCallOrder[index]
      // After its own fire (the trail starts where the arrow was fired) and before the next one
      expect(projectile.fire.mock.invocationCallOrder[0]).toBeLessThan(attachOrder)
      const nextFire = projectiles[index + 1]?.fire.mock.invocationCallOrder[0]
      if (nextFire !== undefined) expect(attachOrder).toBeLessThan(nextFire)
    })
  })

  it.each([1, 2, 3, 4])("level %i attaches no arrow", (level) => {
    const strategy = new ProjectileAttack()
    const { pool, projectiles } = createDistinctPool()
    const volleyTrails = { attach: vi.fn(() => true) }
    const ctx = makeCtx({ enemies: crowd(), level, projectilePool: pool, volleyTrails })

    strategy.execute(ctx)
    release(ctx)

    expect(projectiles.some((projectile) => projectile.fire.mock.calls.length > 0)).toBe(true)
    expect(volleyTrails.attach).not.toHaveBeenCalled()
  })

  it("full trail pools (attach false) skip only the visual: all five arrows still fly", () => {
    const strategy = new ProjectileAttack()
    const { pool, projectiles } = createDistinctPool()
    const volleyTrails = { attach: vi.fn(() => false) }
    const ctx = makeCtx({ enemies: crowd(), level: 5, projectilePool: pool, volleyTrails })

    strategy.execute(ctx)
    release(ctx)

    for (const projectile of projectiles) expect(projectile.fire).toHaveBeenCalledTimes(1)
    expect(volleyTrails.attach).toHaveBeenCalledTimes(5)
  })

  it("without volley trails in the context (not a Multishot run) a level-5 volley still fires", () => {
    const strategy = new ProjectileAttack()
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ enemies: crowd(), level: 5, projectilePool: pool })

    expect(() => {
      strategy.execute(ctx)
      release(ctx)
    }).not.toThrow()

    expect(fired).toHaveLength(5)
    for (const args of fired) expect(args.arrowLook).toBe("volley")
  })

  it("the look of a shot is fixed at the attack: a Hunter's Volley queued at level 5 keeps it", () => {
    const strategy = new ProjectileAttack()
    const { pool, fired } = createRecordingPool()
    const volleyTrails = { attach: vi.fn(() => true) }
    let level = 5
    const ctx = {
      ...makeCtx({ enemies: crowd(), projectilePool: pool, volleyTrails }),
      cardLevel: () => level,
    }

    strategy.execute(ctx)
    level = 4
    release(ctx)

    expect(fired).toHaveLength(5)
    for (const args of fired) expect(args.arrowLook).toBe("volley")
    expect(volleyTrails.attach).toHaveBeenCalledTimes(5)
  })

  it("FR-024: repeated Hunter's Volleys with the real volley trails create no game objects after construction", () => {
    const scene = createSceneStub()
    const arrowFrame: ArrowFrameSize = {
      sourceWidth: 96,
      sourceHeight: 38,
      opaqueWidth: 92,
      opaqueHeight: 19,
    }
    const volleyTrails = new VolleyTrailSystem(scene as unknown as Phaser.Scene)
    const projectiles = Array.from(
      { length: 40 },
      () => new Projectile(scene as unknown as Phaser.Scene, arrowFrame)
    )
    const pool = createProjectilePoolStub()
    let next = 0
    // Like the pool: the next projectile that is not flying
    pool.acquire.mockImplementation(() => {
      for (let tries = 0; tries < projectiles.length; tries++) {
        const projectile = projectiles[next++ % projectiles.length]
        if (!projectile.alive) return projectile
      }
      return null
    })
    const ctx: AttackContext = {
      ...makeCtx({ enemies: crowd(), level: 5, projectilePool: pool, volleyTrails }),
      scene: scene as unknown as Phaser.Scene,
    }
    const strategy = new ProjectileAttack()
    const glowsAndTrailsAndSparkles = scene.add.image.mock.results.map((result) => result.value)
    const createdBefore = {
      images: scene.add.image.mock.calls.length,
      sprites: scene.add.sprite.mock.calls.length,
      graphics: scene.make.graphics.mock.calls.length,
      physicsSprites: scene.physics.add.sprite.mock.calls.length,
      tweens: scene.tweens.add.mock.calls.length,
      canvases: scene.textures.createCanvas.mock.calls.length,
      delayedCalls: scene.time.delayedCall.mock.calls.length,
    }
    const attach = vi.spyOn(volleyTrails, "attach")

    for (let attack = 0; attack < 200; attack++) {
      strategy.execute(ctx)
      release(ctx)
      volleyTrails.update(16)
      // The arrows of three volleys back are gone (range end or a hit): the pool resets them
      if (attack % 3 === 2) for (const projectile of projectiles) projectile.reset()
    }

    expect(attach).toHaveBeenCalledTimes(200 * 5)
    expect(scene.add.image.mock.calls.length).toBe(createdBefore.images)
    expect(scene.add.sprite.mock.calls.length).toBe(createdBefore.sprites)
    expect(scene.make.graphics.mock.calls.length).toBe(createdBefore.graphics)
    expect(scene.physics.add.sprite.mock.calls.length).toBe(createdBefore.physicsSprites)
    expect(scene.tweens.add.mock.calls.length).toBe(createdBefore.tweens)
    expect(scene.textures.createCanvas.mock.calls.length).toBe(createdBefore.canvases)
    expect(scene.time.delayedCall.mock.calls.length).toBe(createdBefore.delayedCalls)
    // The glows and trails of the last volley are pooled images made at construction
    const shown = glowsAndTrailsAndSparkles.filter((image) => image.visible)
    expect(shown.length).toBeGreaterThanOrEqual(10)
  })
})

// ─── Locked volley arrows (feature 040 Revision 3 T031; spec FR-015c, FR-015d, research R23) ─────

describe("ProjectileAttack locked volley arrows (feature 040 Revision 3)", () => {
  const strategy = new ProjectileAttack()

  /** Fires one shot at `enemies` (and `bosses`) at the card level; returns its fire options. */
  const shoot = (
    level: number,
    enemies: ReturnType<typeof createEnemyStub>[],
    bosses?: { alive: boolean; sprite: { x: number; y: number }; spawnCount: number }[],
    beforeRelease?: () => void
  ): ProjectileFireOptions[] => {
    const { pool, fired } = createRecordingPool()
    const ctx = makeCtx({ enemies, bosses, level, projectilePool: pool })
    strategy.execute(ctx)
    beforeRelease?.()
    release(ctx)
    return fired
  }

  const locksOf = (fired: ProjectileFireOptions[]): unknown[] =>
    fired.map((options) => options.lockTarget ?? null)

  it("a 1-arrow shot passes no lock", () => {
    const fired = shoot(1, [createEnemyStub(100, 0)])

    expect(fired).toHaveLength(1)
    expect(locksOf(fired)).toEqual([null])
  })

  it.each([2, 3, 5])(
    "level %i with one enemy: every arrow is locked on it, with its spawn count at the attack",
    (level) => {
      const enemy = createEnemyStub(150, 40)
      enemy.spawnCount = 6
      const fired = shoot(level, [enemy])

      expect(fired.length).toBeGreaterThanOrEqual(2)
      for (const options of fired) {
        expect(options.lockTarget).toBe(enemy)
        expect(options.lockSpawnCount).toBe(6)
      }
    }
  )

  it("a lone boss takes every arrow of a Hunter's Volley", () => {
    const boss = { alive: true, sprite: { x: 0, y: -200 }, spawnCount: 2 }
    const fired = shoot(5, [], [boss])

    expect(fired).toHaveLength(5)
    for (const options of fired) {
      expect(options.lockTarget).toBe(boss)
      expect(options.lockSpawnCount).toBe(2)
    }
  })

  it("two enemies and 5 arrows: locks 0, 1, 0, 1, 0, nearest first", () => {
    const near = createEnemyStub(100, 0)
    const far = createEnemyStub(0, 200)
    far.spawnCount = 9
    const fired = shoot(5, [far, near])

    expect(locksOf(fired)).toEqual([near, far, near, far, near])
    expect(fired.map((options) => options.lockSpawnCount)).toEqual([1, 9, 1, 9, 1])
  })

  it("a crowd: each arrow is locked on the target it was aimed at", () => {
    const enemies = crowd()
    const fired = shoot(3, enemies)
    const byPosition = (x: number, y: number) =>
      enemies.find((enemy) => enemy.sprite.x === x && enemy.sprite.y === y)

    expect(locksOf(fired)).toEqual(
      CROWD_NEAREST_FIRST.slice(0, 3).map(([x, y]) => byPosition(x, y))
    )
  })

  it("a target dead between the attack and the release gives its arrows no lock", () => {
    const near = createEnemyStub(100, 0)
    const far = createEnemyStub(0, 200)
    const fired = shoot(5, [near, far], undefined, () => {
      near.alive = false
    })

    expect(fired).toHaveLength(5)
    expect(locksOf(fired)).toEqual([null, far, null, far, null])
  })

  it("a target spawned again between the attack and the release gives its arrows no lock", () => {
    const near = createEnemyStub(100, 0)
    const far = createEnemyStub(0, 200)
    const fired = shoot(3, [near, far], undefined, () => {
      // The slot was freed and holds a new enemy at the release
      near.spawnCount++
    })

    expect(locksOf(fired)).toEqual([null, far, null])
  })

  it("a later 1-arrow shot passes no lock again (the options object is shared by every arrow)", () => {
    const enemy = createEnemyStub(100, 0)
    const { pool, fired } = createRecordingPool()
    let level = 3
    const ctx = { ...makeCtx({ enemies: [enemy], projectilePool: pool }), cardLevel: () => level }

    strategy.execute(ctx)
    release(ctx)
    level = 1
    strategy.execute(ctx)
    release(ctx)

    expect(locksOf(fired)).toEqual([enemy, enemy, enemy, null])
  })

  it("the launch is unchanged: the lanes and angles of Revision 2 (one enemy, level 5)", () => {
    const enemy = createEnemyStub(100, 0)
    const fired = shoot(5, [enemy])

    // Arrow 0 at the enemy from 18 px ahead of the hero; the others in their lanes at +16°, -16°,
    // +32°, -32° (the "level 5 with one enemy" launch test above)
    expect(angleOf(fired[0])).toBeCloseTo(0, 9)
    ;[16, -16, 32, -32].forEach((expectedDeg, index) =>
      expect(angleOf(fired[index + 1])).toBeCloseTo(expectedDeg * DEG, 9)
    )
  })
})
