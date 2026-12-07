import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { RunScene } from "@/game/scenes/RunScene"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import { ProjectilePool } from "@/game/pools/ProjectilePool"
import { HitscanLightning } from "@/game/systems/attacks/HitscanLightning"
import { StageObstacles } from "@/game/systems/StageObstacles"
import type { AttackContext } from "@/game/systems/attacks/AttackStrategy"
import type { BasicAttackStats } from "@/data/basicAttack.config"
import { createBoltBuffers, fireBolt, stepBolts } from "@/data/enemyBolts.rules"
import { ENEMY_BOLT_RADIUS_PX } from "@/data/enemyTypes.config"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import { obstacleShapeCentre, buildObstacleLayout } from "@/data/obstacleLayout.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import { resolveStageLook } from "@/data/stageLayout.rules"
import { LOOKS } from "@/data/stageLooks.config"
import {
  createEnemyPoolStub,
  createEnemyStub,
  createPlayerStub,
  createProjectilePoolStub,
  createSceneStub,
  setStubWorldView,
  WIDE_STUB_VIEW,
} from "tests/helpers/phaserStub"
import { makeTestRng } from "../../helpers/runRandomFixture"

// Feature 021 T024 (SC-008, FR-008 as revised on 2026-11-02): obstacles block no projectile, enemy
// bolt or lightning strike. With the stage-1 obstacle field wired into the scene, each of them
// behaves exactly as with no field.

const prototype = RunScene.prototype as unknown as Record<string, (...args: never[]) => unknown>

const stageOneField = (): { field: ObstacleField; rock: { x: number; y: number } } => {
  const art = LOOKS.sunlitMeadow.art
  if (art === null) throw new Error("The meadow has art")
  const layout = buildObstacleLayout(1, "sunlitMeadow", art)
  const scene = createSceneStub()
  scene.textures.exists.mockImplementation(() => true)
  const obstacles = new StageObstacles(
    scene as unknown as Phaser.Scene,
    resolveStageLook(1),
    art,
    layout
  )
  const rock = { x: 0, y: 0 }
  obstacleShapeCentre(layout[0], art.obstacles[layout[0].pieceIndex], rock)
  return { field: obstacles.field, rock }
}

describe("obstacles block no shot (SC-008)", () => {
  const { field, rock } = stageOneField()

  it.each([
    ["a projectile released on its first hit", 0, true],
    ["a finite piercing projectile", 2, true],
    ["an infinite piercing projectile", -1, true],
  ])("%s hits the enemy behind a rock the same with and without a field", (_name, pierces) => {
    const run = (stageLook: { obstacles: ObstacleField } | null) => {
      const projectile = {
        alive: true,
        look: "dot",
        dirX: 1,
        dirY: 0,
        damage: 9,
        // Feature 036: no `crit` on a projectile any more (the hit rolls it)
        piercesRemaining: pierces,
        hitSprites: new Set<unknown>(),
        sprite: { x: rock.x, y: rock.y, body: { center: { x: rock.x, y: rock.y } } },
      }
      const enemy = {
        alive: true,
        applyDamage: vi.fn(() => false),
        sprite: { x: rock.x + 10, y: rock.y, body: { center: { x: rock.x + 10, y: rock.y } } },
        traits: { behaviour: "chase" },
        shieldFacingRad: 0,
      }
      const release = vi.fn()
      const probe = Object.assign(Object.create(RunScene.prototype) as object, {
        stageLook,
        projectiles: { release },
        damageNumbers: { spawn: vi.fn() },
        abilities: { playBlockSpark: vi.fn() },
        hitContact: { x: 0, y: 0 },
        hitSparks: { play: vi.fn(() => true) },
        blockWithShield: prototype.blockWithShield,
        arrowTouchesBody: prototype.arrowTouchesBody,
        onEnemyKilled: vi.fn(),
        onBossKilled: vi.fn(),
        // Feature 036: a basic projectile's hit rolls its crit on the combat stream (never here)
        runRandom: { streams: { combat: () => 0.99 } },
        player: { critRollChance: 0, critDmg: 2 },
      })
      ;(
        prototype.onProjectileHitEnemy as unknown as (
          this: object,
          projectile: object,
          enemy: object,
          sprite: object
        ) => void
      ).call(probe, projectile, enemy, enemy.sprite)
      return {
        damage: enemy.applyDamage.mock.calls,
        released: release.mock.calls.length,
        piercesRemaining: projectile.piercesRemaining,
        hitSprites: projectile.hitSprites.size,
      }
    }

    const without = run(null)
    const withField = run({ obstacles: field })

    expect(withField).toEqual(without)
    expect(withField.damage).toEqual([[9]])
  })

  it("the projectile pool has no obstacle pass and the scene pass never touches it", () => {
    expect(ProjectilePool.prototype).not.toHaveProperty("resolveObstacles")
    expect(prototype).not.toHaveProperty("stopAtObstacle")
  })

  it("an enemy bolt flies through the rock and hits the hero behind it, as with no field", () => {
    const hitRadius = HERO_BODY_RADIUS + ENEMY_BOLT_RADIUS_PX
    // A sixth argument would be the field, if a future `stepBolts` took one: pass it through a cast,
    // the way the scene would wire it, and see that the bolt still crosses the rock.
    const stepWithField = stepBolts as unknown as (
      ...args: [...Parameters<typeof stepBolts>, ObstacleField]
    ) => number
    const fly = (withField: boolean): { hitSlot: number; x: number } => {
      const buffers = createBoltBuffers(2)
      fireBolt(buffers, rock.x - 100, rock.y, rock.x + 100, rock.y, 5)
      let hitSlot = -1
      for (let elapsed = 0; elapsed < 2000 && hitSlot < 0; elapsed += 16) {
        hitSlot = withField
          ? stepWithField(buffers, 16, rock.x + 100, rock.y, hitRadius, field)
          : stepBolts(buffers, 16, rock.x + 100, rock.y, hitRadius)
      }
      return { hitSlot, x: buffers.x[0] }
    }

    const without = fly(false)
    const withField = fly(true)
    expect(without.hitSlot).toBe(0)
    expect(withField.hitSlot).toBe(0)
    expect(withField).toEqual(without)
    // The bolt really crossed the rock: it ended on the far side of its centre, at the hero.
    expect(withField.x).toBeGreaterThan(rock.x)
  })

  it("a lightning strike across a rock damages the target and ends at it, as with no field", () => {
    const run = (withField: boolean) => {
      const target = { ...createEnemyStub(rock.x + 200, rock.y), applyDamage: vi.fn(() => false) }
      const lightning = { playBeam: vi.fn(() => true), playHalo: vi.fn(() => true) }
      const stats: BasicAttackStats = {
        cooldownMs: 1000,
        damageMultiplier: 1,
        range: 600,
        arcDeg: 0,
        knockback: 0,
      }
      // Feature 043, research R7: targets are chosen only inside the visible view, and the camera
      // follows the hero by the rock, so the stub view is widened to hold the hero and the target
      const strikeScene = createSceneStub()
      setStubWorldView(strikeScene, WIDE_STUB_VIEW)
      const ctx = {
        scene: strikeScene as unknown as Phaser.Scene,
        player: {
          ...createPlayerStub(),
          container: { x: rock.x - 200, y: rock.y },
        } as unknown as Player,
        enemies: createEnemyPoolStub([target]) as unknown as EnemyPool,
        projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
        stats,
        cardLevel: () => 1,
        random: makeTestRng("combat"),
        onEnemyKilled: vi.fn(),
        onBossKilled: vi.fn(),
        onDamageDealt: vi.fn(),
        lightning,
        // The attack context has no obstacle member any more; an extra one is ignored.
        ...(withField ? { obstacles: field } : {}),
      } as AttackContext
      new HitscanLightning().execute(ctx)
      return {
        damage: target.applyDamage.mock.calls,
        beams: lightning.playBeam.mock.calls as unknown as number[][],
        halos: lightning.playHalo.mock.calls.length,
      }
    }

    const without = run(false)
    const withField = run(true)

    expect(withField).toEqual(without)
    expect(withField.damage).toHaveLength(1)
    expect(withField.beams).toHaveLength(1)
    expect(withField.beams[0][2]).toBe(rock.x + 200)
    expect(withField.beams[0][3]).toBe(rock.y)
  })
})
