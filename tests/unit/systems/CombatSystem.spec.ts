import { describe, it, expect, vi } from "vitest"
import { CombatSystem } from "@/game/systems/CombatSystem"
import { createPlayerStub, createEnemyStub, createEnemyPoolStub } from "tests/helpers/phaserStub"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { makeTestRng } from "../../helpers/runRandomFixture"

describe("CombatSystem targeting", () => {
  it("fires at a closer enemy instead of a farther boss", () => {
    const closeEnemy = createEnemyStub(0, 100)
    const farBoss = { alive: true, sprite: { x: 300, y: 0 } }
    const fire = vi.fn()
    const projectiles = { acquire: vi.fn(() => ({ fire })), releaseAll: vi.fn() }
    const player = { ...createPlayerStub(), getWorldPosition: vi.fn(() => ({ x: 0, y: 0 })) }
    const system = new CombatSystem({
      player: player as unknown as Player,
      enemies: createEnemyPoolStub([closeEnemy]) as unknown as EnemyPool,
      projectiles: projectiles as unknown as ProjectilePool,
      bosses: { allBosses: [farBoss] },
      random: makeTestRng("combat"),
    })

    system.registerWeapon("twin_fang")
    system.update(2000)

    expect(fire).toHaveBeenCalledTimes(3)
    // The middle dagger of the fan flies along the targeting axis (down, toward the enemy).
    const middle = fire.mock.calls[1][0]
    expect(middle.dirX).toBeCloseTo(0, 1)
    expect(middle.dirY).toBeCloseTo(1, 1)
  })

  it("keeps the golden dot for skill-card shots: no arrow look, the card's tint and scale", () => {
    // feature 019: only the bow's attack and Arrow Storm draw arrows; skill cards keep the dot.
    const enemy = createEnemyStub(0, 100)
    const fire = vi.fn()
    const projectiles = { acquire: vi.fn(() => ({ fire })), releaseAll: vi.fn() }
    const player = { ...createPlayerStub(), getWorldPosition: vi.fn(() => ({ x: 0, y: 0 })) }
    const system = new CombatSystem({
      player: player as unknown as Player,
      enemies: createEnemyPoolStub([enemy]) as unknown as EnemyPool,
      projectiles: projectiles as unknown as ProjectilePool,
      random: makeTestRng("combat"),
    })

    system.registerWeapon("twin_fang")
    system.update(2000)

    expect(fire).toHaveBeenCalled()
    for (const [options] of fire.mock.calls) {
      expect(options.look).toBeUndefined()
      expect(options.tint).toBe(0x88ff99)
      expect(options.scale).toBe(0.85)
    }
  })
})
