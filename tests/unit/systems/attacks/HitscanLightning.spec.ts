import { describe, it, expect, vi } from "vitest"
import { HitscanLightning } from "@/game/systems/attacks/HitscanLightning"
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

// The stubs are not Enemy instances, so the strategy routes them as bosses.
// These tests assert applyDamage and onDamageDealt only, not kill routing.
const createTargetStub = (x: number, y: number) => ({
  ...createEnemyStub(x, y),
  applyDamage: vi.fn(() => false),
})

const stats: BasicAttackStats = {
  cooldownMs: 1000,
  damageMultiplier: 1,
  range: 500,
  count: 1,
  piercing: 0,
  arcDeg: 0,
  knockback: 0,
}

describe("HitscanLightning", () => {
  it("strikes the closer target first, not a farther boss", () => {
    const closeEnemy = createTargetStub(100, 0)
    const farBoss = createTargetStub(300, 0)
    const onDamageDealt = vi.fn()
    const player = {
      ...createPlayerStub(),
      getWorldPosition: vi.fn(() => ({ x: 0, y: 0 })),
    }
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub([closeEnemy]) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      bosses: { allBosses: [farBoss] },
      stats,
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt,
    }

    new HitscanLightning().execute(ctx)

    expect(closeEnemy.applyDamage).toHaveBeenCalledTimes(1)
    expect(farBoss.applyDamage).not.toHaveBeenCalled()
    expect(onDamageDealt.mock.calls[0][0]).toBe(100)
    expect(onDamageDealt.mock.calls[0][1]).toBe(0)
  })
})
