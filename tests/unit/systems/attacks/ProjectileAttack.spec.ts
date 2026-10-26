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

const makeCtx = (overrides: {
  enemies?: ReturnType<typeof createEnemyStub>[]
  stats?: Partial<BasicAttackStats>
  projectilePool?: ReturnType<typeof createProjectilePoolStub>
  bosses?: { alive: boolean; sprite: { x: number; y: number } }[]
} = {}): AttackContext => {
  const scene = createSceneStub()
  const player = {
    ...createPlayerStub(),
    container: { scaleX: 1 },
    addRunBonus: vi.fn(),
    def: 0, moveSpeed: 200, maxHp: 100, pickupRadius: 80,
    getWorldPosition: vi.fn(() => ({ x: 0, y: 0 })),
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

  it("fires one projectile toward the nearest enemy", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ projectilePool: pool })
    strategy.execute(ctx)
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

    expect(pool.acquire).toHaveBeenCalledTimes(3)
    projs.forEach((p) => expect(p.fire).toHaveBeenCalledTimes(1))
  })

  it("aborts gracefully when pool.acquire() returns null", () => {
    const pool = createProjectilePoolStub()
    ;(pool.acquire as ReturnType<typeof vi.fn>).mockReturnValue(null)
    const ctx = makeCtx({ projectilePool: pool })
    expect(() => strategy.execute(ctx)).not.toThrow()
  })

  it("passes piercing stat to the projectile fire call", () => {
    const pool = createProjectilePoolStub()
    const ctx = makeCtx({ stats: { piercing: 2 }, projectilePool: pool })
    strategy.execute(ctx)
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
