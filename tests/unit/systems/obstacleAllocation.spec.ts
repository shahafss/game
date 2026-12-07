import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { RunScene } from "@/game/scenes/RunScene"
import { Player } from "@/game/entities/Player"
import { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { StageObstacles } from "@/game/systems/StageObstacles"
import { HitscanLightning } from "@/game/systems/attacks/HitscanLightning"
import type { AttackContext } from "@/game/systems/attacks/AttackStrategy"
import type { BasicAttackStats } from "@/data/basicAttack.config"
import { obstacleShapeCentre } from "@/data/obstacleLayout.rules"
import { buildObstacleLayout } from "@/data/obstacleLayout.rules"
import { isInsideObstacle } from "@/data/obstacleCollision.rules"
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

// Feature 021 T021 (FR-022, US5 scenario 2; tasks.md "Allocation"): after the stage-1 setup, 300
// frames of the obstacle hot paths create no game object, texture or tween.

const FRAMES = 300
const FRAME_MS = 16
const ARENA_CLOSE_FRAME = 100
const ARENA_OPEN_FRAME = 200

const prototype = RunScene.prototype as unknown as Record<string, (...args: never[]) => unknown>

const stats: BasicAttackStats = {
  cooldownMs: 1000,
  damageMultiplier: 1,
  range: 600,
  arcDeg: 0,
  knockback: 0,
}

describe("obstacle hot paths create nothing (feature 021)", () => {
  it("runs 300 frames without any scene.add, scene.make, texture or tween call", () => {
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
    // The DEV outlines on: their redraw on every arena change must not create anything either.
    obstacles.setShapeOutlines(true)
    const field = obstacles.field

    // The first rock: the hero walks into it from the left; the lightning strikes across it (unblocked).
    const rock = { x: 0, y: 0 }
    obstacleShapeCentre(layout[0], art.obstacles[layout[0].pieceIndex], rock)

    const hero = {
      aimX: 1,
      aimY: 0,
      hurtFlashMs: 0,
      moveSpeed: 100,
      container: { x: rock.x - 150, y: rock.y, scaleX: 1, alpha: 1 },
      rig: { setMovement: vi.fn(), update: vi.fn() },
      obstacleScratch: { x: 0, y: 0 },
    }

    const setEnemyPosition = vi.fn(function (
      this: { x: number; y: number },
      nextX: number,
      nextY: number
    ) {
      this.x = nextX
      this.y = nextY
    })
    const enemy = {
      alive: true,
      bodyRadius: 14,
      resolvedX: rock.x,
      resolvedY: rock.y,
      steerSide: 0,
      sprite: {
        x: rock.x,
        y: rock.y,
        setPosition: setEnemyPosition,
      },
    }
    const enemies = Object.create(EnemyPool.prototype) as EnemyPool
    Object.assign(enemies, {
      pool: { all: [enemy] },
      obstacleScratch: { x: 0, y: 0 },
      steerScratch: { x: 0, y: 0 },
    })

    const sceneProbe = Object.assign(Object.create(RunScene.prototype) as object, {
      stageLook: { obstacles: field },
      waitingForStart: false,
      runEnded: false,
      dyingRemainingMs: 0,
      enemies,
      player: { container: { x: rock.x + 300, y: rock.y } },
    })

    const target = { ...createEnemyStub(rock.x + 200, rock.y), applyDamage: vi.fn(() => false) }
    const strikeScene = createSceneStub()
    // Feature 043, research R7: targets are chosen only inside the visible view, and the camera
    // follows the hero by the rock, so the stub view is widened to hold the hero and the target
    setStubWorldView(strikeScene, WIDE_STUB_VIEW)
    const player = {
      ...createPlayerStub(),
      container: { x: rock.x - 200, y: rock.y },
    }
    const lightning = { playBeam: vi.fn(() => true), playHalo: vi.fn(() => true) }
    const context: AttackContext = {
      scene: strikeScene as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub([target]) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats,
      cardLevel: () => 1,
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt: vi.fn(),
      lightning,
    }
    const strike = new HitscanLightning()

    // Every mock under add, make, physics.add and time, plus the texture creation and the tweens.
    const mocksOf = (group: object) =>
      Object.values(group).filter((member) => vi.isMockFunction(member))
    const counts = () =>
      [scene, strikeScene].map((stub) =>
        [
          ...mocksOf(stub.add),
          ...mocksOf(stub.make),
          ...mocksOf(stub.physics.add),
          ...mocksOf(stub.time),
          ...mocksOf(stub.tweens),
          stub.textures.createCanvas,
        ].map((mock) => mock.mock.calls.length)
      )
    const before = counts()

    let heroXBeforeClose = Number.NaN
    for (let frame = 0; frame < FRAMES; frame++) {
      if (frame === ARENA_CLOSE_FRAME) {
        heroXBeforeClose = hero.container.x
        obstacles.closeArena(rock.x, rock.y, 400, false)
      }
      if (frame === ARENA_OPEN_FRAME) obstacles.openArena()
      // Each frame the enemy is shoved back into the rock, so the push-out branch runs every frame
      // the rock is active.
      enemy.resolvedX = rock.x - 200
      enemy.resolvedY = rock.y
      enemy.sprite.x = rock.x
      enemy.sprite.y = rock.y
      Player.prototype.move.call(
        hero as unknown as Player,
        { x: 1, y: 0 },
        FRAME_MS,
        -5000,
        5000,
        field
      )
      ;(prototype.resolveObstaclesAfterStep as unknown as (this: object) => void).call(sceneProbe)
      obstacles.update(FRAME_MS)
      strike.execute(context)
      // The enemy ends each frame outside the rock (it is inside only while the rock is faded).
      if (frame < ARENA_CLOSE_FRAME || frame >= ARENA_OPEN_FRAME) {
        expect(isInsideObstacle(field, enemy.sprite.x, enemy.sprite.y, enemy.bodyRadius)).toBe(
          false
        )
      }
    }

    expect(counts()).toEqual(before)
    // The paths really ran: the hero was held back by the rock (before the arena faded it) and the
    // lightning struck across it.
    expect(heroXBeforeClose).toBeLessThan(rock.x)
    expect(lightning.playBeam).toHaveBeenCalled()
    // The rock is active for about 200 of the 300 frames: the enemy was pushed out each time.
    const activeFrames = FRAMES - (ARENA_OPEN_FRAME - ARENA_CLOSE_FRAME)
    expect(setEnemyPosition.mock.calls.length).toBeGreaterThanOrEqual(activeFrames - 10)
  })
})
