import { readFileSync } from "node:fs"
import { createCamerasStub, createHealPickupsStub } from "tests/helpers/healPickupsStub"
import type { HealPickupsStub } from "tests/helpers/healPickupsStub"
import { describe, expect, it, vi } from "vitest"
import * as Phaser from "phaser"
import { RunScene } from "@/game/scenes/RunScene"
import { PLAYER_BODY_RADIUS } from "@/game/entities/Player"
import { ArenaSystem } from "@/game/systems/ArenaSystem"
import { BasicAttackSystem } from "@/game/systems/BasicAttackSystem"
import { StageObstacles } from "@/game/systems/StageObstacles"
import { EnemyPool } from "@/game/pools/EnemyPool"
import { createSceneStub } from "tests/helpers/phaserStub"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { stageEdgeKey, stageGroundKey, stagePropsKey } from "@/game/stageArt/stageArtAssets"
import { toStageId } from "@/types/ids"
import type { MidRunSnapshot } from "@/types/save"
import {
  createObstacleField,
  isInsideObstacle,
  setArenaState,
} from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import { STAGES } from "@/data/stages.config"
import type { HealPickupSystem } from "@/game/systems/HealPickupSystem"
import { arenaCentre, ARENA_RADIUS_PX, bossSpawnPoint } from "@/data/arena.rules"
import { buildObstacleLayout } from "@/data/obstacleLayout.rules"
import { resolveStageLook } from "@/data/stageLayout.rules"
import { LOOKS } from "@/data/stageLooks.config"
import type { ObstaclePiece } from "@/types/stageLooks"

// Feature 021 T012 (FR-005, FR-006, FR-013, FR-020; contracts/obstacles-in-run.md
// "Movement", "Hits", "Wiring order"): RunScene's obstacle wiring. Prototype probes, as the other
// RunScene specs (no full create()).

interface Point {
  x: number
  y: number
}

const ROCK_PIECE: ObstaclePiece = {
  frame: "rock",
  weight: 1,
  shape: { offsetX: 0, offsetY: 0, halfWidth: 20, halfHeight: 15, cornerRadius: 4 },
}

const fieldAt = (x: number, y: number): ObstacleField =>
  createObstacleField([{ x, y, pieceIndex: 0, flipX: false }], [ROCK_PIECE])

// RunScene's private members the probes call, through the prototype.
const prototype = RunScene.prototype as unknown as Record<string, (...args: never[]) => unknown>

const createProbe = (members: Record<string, unknown> = {}) =>
  Object.assign(Object.create(RunScene.prototype) as Record<string, unknown>, members)

interface DropStub {
  setObstacles: ReturnType<typeof vi.fn>
  resolveObstacles: ReturnType<typeof vi.fn>
}

/** Projectiles that fail the test on any touch: the obstacle pass must not reach them (SC-008). */
const createThrowingProjectiles = (): object =>
  new Proxy(
    {},
    {
      get: (_target, member) => {
        throw new Error(`the obstacle pass touched projectiles.${String(member)}`)
      },
    }
  )

/** A probe with the members the wiring touches. */
const createWiringProbe = (field: ObstacleField | null) => {
  const probe = createProbe({
    stageLook: field === null ? { obstacles: null } : { obstacles: field },
    specialSkills: { setObstacles: vi.fn() },
    events: { on: vi.fn(), off: vi.fn() },
    unsubs: [] as Array<() => void>,
    waitingForStart: false,
    runEnded: false,
    dyingRemainingMs: 0,
    enemies: { resolveObstacles: vi.fn() },
    player: { container: { x: 40, y: -25 } },
    projectiles: createThrowingProjectiles(),
    // Feature 021 T015/T017: the drops take the field, the arena the link.
    xpSystem: { setObstacles: vi.fn(), resolveObstacles: vi.fn() },
    bossDir: { setObstacles: vi.fn(), resolveObstacles: vi.fn() },
    gearDrops: { setObstacles: vi.fn(), resolveObstacles: vi.fn() },
    skillChests: { setObstacles: vi.fn(), resolveObstacles: vi.fn() }, // feature 028
    healPickups: createHealPickupsStub(), // feature 043
    cameras: createCamerasStub(),
    killCoins: { setObstacles: vi.fn(), resolveObstacles: vi.fn() }, // feature 037 Revision 2
    arena: { setObstacleLink: vi.fn() },
  }) as Record<string, unknown> & {
    xpSystem: DropStub
    bossDir: DropStub
    gearDrops: DropStub
    skillChests: DropStub
    healPickups: HealPickupsStub
    killCoins: DropStub
    arena: { setObstacleLink: ReturnType<typeof vi.fn> }
    specialSkills: { setObstacles: ReturnType<typeof vi.fn> }
    events: { on: ReturnType<typeof vi.fn>; off: ReturnType<typeof vi.fn> }
    unsubs: Array<() => void>
    enemies: { resolveObstacles: ReturnType<typeof vi.fn> }
  }
  return probe
}

const wire = (probe: object): void => {
  ;(prototype.wireObstacles as unknown as (this: object) => void).call(probe)
}

describe("RunScene.wireObstacles", () => {
  it("gives the special skills the field and adds one POST_UPDATE listener", () => {
    const field = fieldAt(100, 0)
    const probe = createWiringProbe(field)

    wire(probe)

    expect(probe.specialSkills.setObstacles).toHaveBeenCalledWith(field)
    expect(probe.events.on).toHaveBeenCalledTimes(1)
    expect(probe.events.on).toHaveBeenCalledWith(
      Phaser.Scenes.Events.POST_UPDATE,
      expect.any(Function),
      probe
    )
  })

  it("adds no listener with a null field, and gives the special skills null", () => {
    const probe = createWiringProbe(null)

    wire(probe)

    expect(probe.events.on).not.toHaveBeenCalled()
    expect(probe.specialSkills.setObstacles).toHaveBeenCalledWith(null)
    expect(probe.unsubs).toHaveLength(0)
  })

  it("adds no listener without a stage look", () => {
    const probe = createWiringProbe(null)
    probe.stageLook = null

    wire(probe)

    expect(probe.events.on).not.toHaveBeenCalled()
    expect(probe.specialSkills.setObstacles).toHaveBeenCalledWith(null)
  })

  it("removes the listener and clears the special skills' field on shutdown", () => {
    const field = fieldAt(100, 0)
    const probe = createWiringProbe(field)
    wire(probe)
    const [eventName, handler, context] = probe.events.on.mock.calls[0] as unknown[]

    for (const unsub of probe.unsubs) unsub()

    expect(probe.events.off).toHaveBeenCalledWith(eventName, handler, context)
    expect(probe.specialSkills.setObstacles).toHaveBeenLastCalledWith(null)
  })
})

describe("RunScene.wireObstacles - drops and the arena link (feature 021 T015, T017)", () => {
  const stageLookWith = (field: ObstacleField | null, arenaLink: object | null) => ({
    obstacles: field,
    arenaLink,
  })

  it("gives the XP, boss, gear and kill coin systems the field", () => {
    const field = fieldAt(100, 0)
    const probe = createWiringProbe(field)

    wire(probe)

    expect(probe.xpSystem.setObstacles).toHaveBeenCalledWith(field)
    expect(probe.bossDir.setObstacles).toHaveBeenCalledWith(field)
    expect(probe.gearDrops.setObstacles).toHaveBeenCalledWith(field)
    expect(probe.skillChests.setObstacles).toHaveBeenCalledWith(field)
    expect(probe.healPickups.setObstacles).toHaveBeenCalledWith(field)
    expect(probe.killCoins.setObstacles).toHaveBeenCalledWith(field)
  })

  it("gives the arena the stage look's link and a callback that moves the loot", () => {
    const field = fieldAt(100, 0)
    const link = { closeArena: vi.fn(), openArena: vi.fn() }
    const probe = createWiringProbe(field)
    probe.stageLook = stageLookWith(field, link)

    wire(probe)

    expect(probe.arena.setObstacleLink).toHaveBeenCalledTimes(1)
    const [givenLink, onObstaclesReturned] = probe.arena.setObstacleLink.mock.calls[0] as [
      unknown,
      () => void,
    ]
    expect(givenLink).toBe(link)

    onObstaclesReturned()

    expect(probe.xpSystem.resolveObstacles).toHaveBeenCalledTimes(1)
    expect(probe.bossDir.resolveObstacles).toHaveBeenCalledTimes(1)
    expect(probe.gearDrops.resolveObstacles).toHaveBeenCalledTimes(1)
    expect(probe.skillChests.resolveObstacles).toHaveBeenCalledTimes(1)
    expect(probe.healPickups.resolveObstacles).toHaveBeenCalledTimes(1)
    expect(probe.killCoins.resolveObstacles).toHaveBeenCalledTimes(1)
  })

  it("gives null to everything with a null field or no stage look", () => {
    const probe = createWiringProbe(null)
    probe.stageLook = null

    wire(probe)

    expect(probe.arena.setObstacleLink.mock.calls[0][0]).toBeNull()
    expect(probe.xpSystem.setObstacles).toHaveBeenCalledWith(null)
    expect(probe.bossDir.setObstacles).toHaveBeenCalledWith(null)
    expect(probe.gearDrops.setObstacles).toHaveBeenCalledWith(null)
    expect(probe.skillChests.setObstacles).toHaveBeenCalledWith(null)
    expect(probe.healPickups.setObstacles).toHaveBeenCalledWith(null)
    expect(probe.killCoins.setObstacles).toHaveBeenCalledWith(null)
  })

  it("sets the link and the drops' field back to null on shutdown", () => {
    const field = fieldAt(100, 0)
    const probe = createWiringProbe(field)
    probe.stageLook = stageLookWith(field, { closeArena: vi.fn(), openArena: vi.fn() })
    wire(probe)

    for (const unsub of probe.unsubs) unsub()

    expect(probe.arena.setObstacleLink).toHaveBeenLastCalledWith(null, expect.any(Function))
    expect(probe.xpSystem.setObstacles).toHaveBeenLastCalledWith(null)
    expect(probe.bossDir.setObstacles).toHaveBeenLastCalledWith(null)
    expect(probe.gearDrops.setObstacles).toHaveBeenLastCalledWith(null)
    expect(probe.skillChests.setObstacles).toHaveBeenLastCalledWith(null)
    expect(probe.healPickups.setObstacles).toHaveBeenLastCalledWith(null)
    expect(probe.killCoins.setObstacles).toHaveBeenLastCalledWith(null)
  })

  it("pushLootOutOfObstacles asks each drop system to resolve its drops", () => {
    const probe = createWiringProbe(fieldAt(100, 0))

    ;(prototype.pushLootOutOfObstacles as unknown as (this: object) => void).call(probe)

    expect(probe.xpSystem.resolveObstacles).toHaveBeenCalledTimes(1)
    expect(probe.bossDir.resolveObstacles).toHaveBeenCalledTimes(1)
    expect(probe.gearDrops.resolveObstacles).toHaveBeenCalledTimes(1)
    expect(probe.skillChests.resolveObstacles).toHaveBeenCalledTimes(1)
    expect(probe.healPickups.resolveObstacles).toHaveBeenCalledTimes(1)
    expect(probe.killCoins.resolveObstacles).toHaveBeenCalledTimes(1)
  })

  it("wires the field and the link in create() before it calls beginRun()", () => {
    // create() needs a whole scene, so the order is pinned on the source: a resumed boss fight is
    // restored inside beginRun() and must already reach the link.
    const source = readFileSync("src/game/scenes/RunScene.ts", "utf8")
    const wireAt = source.indexOf("this.wireObstacles()")
    const beginAt = source.indexOf("this.beginRun()")
    expect(wireAt).toBeGreaterThan(0)
    expect(beginAt).toBeGreaterThan(wireAt)
  })
})

describe("RunScene.resolveObstaclesAfterStep", () => {
  const runPass = (probe: object): void => {
    ;(prototype.resolveObstaclesAfterStep as unknown as (this: object) => void).call(probe)
  }

  it("resolves the enemies while the run is active", () => {
    const field = fieldAt(100, 0)
    const probe = createWiringProbe(field)

    runPass(probe)

    expect(probe.enemies.resolveObstacles).toHaveBeenCalledWith(field, 40, -25)
  })

  it.each([
    ["waiting for the start", { waitingForStart: true }],
    ["ended", { runEnded: true }],
    ["dying", { dyingRemainingMs: 300 }],
  ])("does nothing while the run is %s", (_name, state) => {
    const probe = createWiringProbe(fieldAt(100, 0))
    Object.assign(probe, state)

    runPass(probe)

    expect(probe.enemies.resolveObstacles).not.toHaveBeenCalled()
  })

  it("does nothing with a null field", () => {
    const probe = createWiringProbe(null)

    runPass(probe)

    expect(probe.enemies.resolveObstacles).not.toHaveBeenCalled()
  })

  // FR-013, SC-004: a StageDirector spawn, a split copy and a restored enemy all just are alive
  // enemies standing inside a rock when the pass runs; none is drawn inside it.
  it("moves enemies that appeared inside a rock outside every obstacle", () => {
    const field = fieldAt(0, 0)
    const makeEnemy = (x: number, y: number) => {
      const sprite = {
        x,
        y,
        setPosition(this: { x: number; y: number }, nextX: number, nextY: number) {
          this.x = nextX
          this.y = nextY
        },
      }
      return {
        alive: true,
        bodyRadius: 14,
        resolvedX: x,
        resolvedY: y,
        steerSide: 0,
        sprite,
      }
    }
    const spawned = makeEnemy(3, 2)
    const splitCopy = makeEnemy(-10, 5)
    const restored = makeEnemy(15, -4)
    const enemies = Object.create(EnemyPool.prototype) as EnemyPool
    Object.assign(enemies, {
      pool: { all: [spawned, splitCopy, restored] },
      obstacleScratch: { x: 0, y: 0 },
      steerScratch: { x: 0, y: 0 },
    })
    const probe = createProbe({
      stageLook: { obstacles: field },
      waitingForStart: false,
      runEnded: false,
      dyingRemainingMs: 0,
      enemies,
      player: { container: { x: 300, y: 0 } },
    })

    runPass(probe)

    for (const enemy of [spawned, splitCopy, restored]) {
      expect(isInsideObstacle(field, enemy.sprite.x, enemy.sprite.y, enemy.bodyRadius)).toBe(false)
    }
  })
})

describe("RunScene passes the obstacle field to Player.move", () => {
  it("passes it in the play path", () => {
    const field = fieldAt(100, 0)
    const move = vi.fn()
    const probe = createUpdateProbe(move, { obstacles: field, update: vi.fn() })

    ;(prototype.update as unknown as (this: object, time: number, delta: number) => void).call(
      probe,
      0,
      16
    )

    expect(move).toHaveBeenCalledWith(expect.anything(), expect.any(Number), -1500, 1500, field)
  })

  it("passes null when the stage look has no field", () => {
    const move = vi.fn()
    const probe = createUpdateProbe(move, { update: vi.fn() })

    ;(prototype.update as unknown as (this: object, time: number, delta: number) => void).call(
      probe,
      0,
      16
    )

    expect(move).toHaveBeenCalledWith(expect.anything(), expect.any(Number), -1500, 1500, null)
  })

  it("passes null without a stage look", () => {
    const move = vi.fn()
    const probe = createUpdateProbe(move, null)

    ;(prototype.update as unknown as (this: object, time: number, delta: number) => void).call(
      probe,
      0,
      16
    )

    expect(move).toHaveBeenCalledWith(expect.anything(), expect.any(Number), -1500, 1500, null)
  })

  it("passes it in the victory collect path", () => {
    const field = fieldAt(100, 0)
    const move = vi.fn()
    const probe = createUpdateProbe(move, { obstacles: field, update: vi.fn() })

    // Feature 039 T005: the collect frame takes the frame's timestamp too (for the world step).
    ;(
      prototype.updateVictoryCollect as unknown as (
        this: object,
        time: number,
        delta: number
      ) => void
    ).call(probe, 0, 16)

    expect(move).toHaveBeenCalledWith(expect.anything(), 16, -1500, 1500, field)
  })

  it("passes it while the hero is dying", () => {
    const field = fieldAt(100, 0)
    const move = vi.fn()
    const probe = createUpdateProbe(move, { obstacles: field, update: vi.fn() })
    probe.dyingRemainingMs = 500
    ;(prototype.updateDying as unknown as (this: object, delta: number) => void).call(probe, 16)

    expect(move).toHaveBeenCalledWith(expect.anything(), 16, -1500, 1500, field)
  })
})

// ─── Healing pickups (feature 043 T006) ───────────────────────────────────────

describe("RunScene healing pickups (feature 043)", () => {
  const callUpdate = (probe: object): void => {
    ;(prototype.update as unknown as (this: object, time: number, delta: number) => void).call(
      probe,
      0,
      16
    )
  }

  it("eats pickups every frame and drops them right after the stage director, in a normal fight", () => {
    const stageLook = { update: vi.fn() }
    const probe = createUpdateProbe(vi.fn(), stageLook)
    const stageDir = { update: vi.fn(), stageTimeMs: 130_000, phase: "playing" }
    probe.stageDir = stageDir
    const healPickups = probe.healPickups as HealPickupsStub

    callUpdate(probe)

    expect(healPickups.updateTouch).toHaveBeenCalledTimes(1)
    expect(healPickups.updateTouch).toHaveBeenCalledWith(0, 0, probe.player)
    // Revision 3 (FR-032): the edge arrows follow the touch step, with the camera's view and size.
    const camera = (probe.cameras as ReturnType<typeof createCamerasStub>).main
    expect(healPickups.updateArrows).toHaveBeenCalledTimes(1)
    expect(healPickups.updateArrows).toHaveBeenCalledWith(
      camera.worldView,
      0,
      0,
      camera.width,
      camera.height
    )
    expect(healPickups.updateTouch.mock.invocationCallOrder[0]).toBeLessThan(
      healPickups.updateArrows.mock.invocationCallOrder[0]
    )
    expect(healPickups.updateSchedule).toHaveBeenCalledTimes(1)
    expect(healPickups.updateSchedule).toHaveBeenCalledWith(130_000, 0, 0)
    // The heartbeat save runs on its own timer before update(), so no save can fall between
    // stageDir.update and updateSchedule.
    // Research R3: the schedule step follows stageDir.update at once, before the rest of the frame
    // (the heartbeat and the loot snapshots read the pickups after it).
    const scheduleOrder = healPickups.updateSchedule.mock.invocationCallOrder[0]
    expect(stageDir.update.mock.invocationCallOrder[0]).toBeLessThan(scheduleOrder)
    expect(scheduleOrder).toBeLessThan(stageLook.update.mock.invocationCallOrder[0])
  })

  it("runs the touch step but not the schedule step during a boss fight", () => {
    const probe = createUpdateProbe(vi.fn(), { update: vi.fn() })
    probe.stageDir = { update: vi.fn(), stageTimeMs: 300_000, phase: "bossFight" }
    const healPickups = probe.healPickups as HealPickupsStub

    callUpdate(probe)

    expect(healPickups.updateTouch).toHaveBeenCalledTimes(1)
    expect(healPickups.updateArrows).toHaveBeenCalledTimes(1)
    expect(healPickups.updateSchedule).not.toHaveBeenCalled()
  })

  it("does nothing for healing in the victory collect or the dying frames", () => {
    const probe = createUpdateProbe(vi.fn(), { update: vi.fn() })
    const healPickups = probe.healPickups as HealPickupsStub
    ;(
      prototype.updateVictoryCollect as unknown as (
        this: object,
        time: number,
        delta: number
      ) => void
    ).call(probe, 0, 16)
    probe.dyingRemainingMs = 500
    ;(prototype.updateDying as unknown as (this: object, delta: number) => void).call(probe, 16)

    expect(healPickups.updateTouch).not.toHaveBeenCalled()
    expect(healPickups.updateArrows).not.toHaveBeenCalled()
    expect(healPickups.updateSchedule).not.toHaveBeenCalled()
  })

  describe("createHealPickups", () => {
    const SEED = "0123456789abcdef0123456789abcdef"

    const createHealProbe = (members: Record<string, unknown> = {}) => {
      const sceneStub = createSceneStub()
      const probe = createProbe({
        ...sceneStub,
        currentStageId: STAGES[4].id,
        stageLook: { obstacles: null, propBoxes: new Float32Array(0) },
        bossDir: { writeChestPoints: vi.fn((_out: Float32Array, count: number) => count) },
        skillChests: { writeChestPoints: vi.fn((_out: Float32Array, count: number) => count) },
        gearDrops: { writeDropPoints: vi.fn((_out: Float32Array, count: number) => count) },
        killCoins: { writePilePoints: vi.fn((_out: Float32Array, count: number) => count) },
        emitHpNow: vi.fn(),
        damageNumbers: { spawnHeal: vi.fn() },
        player: { container: { x: 7, y: 9 } },
        ...members,
      })
      const make = (): HealPickupSystem =>
        (
          prototype.createHealPickups as unknown as (this: object, seed: string) => HealPickupSystem
        ).call(probe, SEED)
      return { probe, make }
    }

    it("is created with the schedule of the stage", () => {
      const stage = STAGES[4]
      const original = stage.healSchedule
      try {
        stage.healSchedule = [{ atMs: 180_000, kind: "elixir" }]
        const { make } = createHealProbe()
        const system = make()
        system.updateSchedule(120_000, 0, 0)
        expect(system.snapshot()).toEqual([])
        system.updateSchedule(180_000, 0, 0)
        expect(system.snapshot().map((pickup) => pickup.kind)).toEqual(["elixir"])
      } finally {
        stage.healSchedule = original
      }
    })

    it("shows the HP at once and a green number over the hero when something is eaten", () => {
      const { probe, make } = createHealProbe()
      const system = make()
      system.dropElixir(500, 500, 0, 0)
      const elixir = system.snapshot()[0]
      const hero = { hp: 50, maxHp: 100, heal: vi.fn(() => true) }

      system.updateTouch(elixir.x, elixir.y, hero)

      expect(probe.emitHpNow).toHaveBeenCalledTimes(1)
      expect(
        (probe.damageNumbers as { spawnHeal: ReturnType<typeof vi.fn> }).spawnHeal
      ).toHaveBeenCalledWith(7, 9 - 20, 50)
    })

    it("avoids the chests, skill chests, gear drops and coin piles through collectObjects", () => {
      const { probe, make } = createHealProbe({
        bossDir: { writeChestPoints: vi.fn((_out: Float32Array, count: number) => count) },
      })
      const order: string[] = []
      const bossDir = probe.bossDir as { writeChestPoints: ReturnType<typeof vi.fn> }
      const skillChests = probe.skillChests as { writeChestPoints: ReturnType<typeof vi.fn> }
      const gearDrops = probe.gearDrops as { writeDropPoints: ReturnType<typeof vi.fn> }
      const killCoins = probe.killCoins as { writePilePoints: ReturnType<typeof vi.fn> }
      bossDir.writeChestPoints.mockImplementation((out: Float32Array, count: number) => {
        order.push("boss")
        out[count * 2] = 1
        out[count * 2 + 1] = 2
        return count + 1
      })
      skillChests.writeChestPoints.mockImplementation((_out: Float32Array, count: number) => {
        order.push("skill")
        return count + 1
      })
      gearDrops.writeDropPoints.mockImplementation((_out: Float32Array, count: number) => {
        order.push("gear")
        return count + 1
      })
      killCoins.writePilePoints.mockImplementation((_out: Float32Array, count: number) => {
        order.push("coins")
        return count + 1
      })
      const system = make()

      system.updateSchedule(120_000, 0, 0)

      expect(order).toEqual(["boss", "skill", "gear", "coins"])
      expect(system.activeCount("meat")).toBe(1)
    })
  })
})

/** The members update(), updateVictoryCollect() and updateDying() touch, as plain stubs. */
function createUpdateProbe(move: ReturnType<typeof vi.fn>, stageLook: object | null) {
  return createProbe({
    isActive: true,
    waitingForStart: false,
    runEnded: false,
    runElapsedMs: 0,
    debugSpeed: 1,
    blinkScale: 1, // feature 039 T007: the scene's own Blink scale
    dyingRemainingMs: 0,
    lastHpEmit: 0,
    lastCombatEmit: 0,
    healEmitPending: false,
    healEmitCooldownMs: 0,
    playerHurtCooldownMs: 0,
    counterEmitElapsedMs: 0,
    lastEmittedKills: 0,
    lastEmittedGold: 0,
    kills: 0,
    runGold: 0,
    touchWindow: { windowMs: 0 },
    input$: { readVector: () => ({ x: 0, y: 0 }) },
    vectorScratch: { x: 0, y: 0 },
    victoryCollector: { isCollecting: false, update: vi.fn() },
    specialSkills: { update: vi.fn() },
    damageNumbers: { update: vi.fn() }, // feature 027: the labels step in the frame
    player: { hp: 10, move, getWorldPosition: () => ({ x: 0, y: 0 }) },
    arena: { constrain: vi.fn() },
    bossDir: { allBosses: [], update: vi.fn() },
    enemies: { update: vi.fn() },
    corpses: { update: vi.fn() }, // feature 034
    bolts: { update: vi.fn() },
    abilities: { update: vi.fn() },
    projectiles: { update: vi.fn() },
    basicAttack: { update: vi.fn() },
    activeSkills: { update: vi.fn(), clear: vi.fn() },
    skillChests: { update: vi.fn() },
    healPickups: createHealPickupsStub(), // feature 043
    cameras: createCamerasStub(),
    xpSystem: { update: vi.fn() },
    killCoins: { update: vi.fn() }, // feature 037 Revision 2
    gearDrops: { update: vi.fn() },
    stageDir: { update: vi.fn(), stageTimeMs: 0 },
    lightning: null,
    hitSparks: null,
    scene: { pause: vi.fn() },
    tickRunCounters: vi.fn(),
    stageLook,
    // Feature 039 T005: the main and victory-collect frames step the world themselves.
    physics: { world: { isPaused: false, update: vi.fn(), step: vi.fn() } },
    physicsSlicesScratch: { count: 0, sliceMs: 0 },
  }) as Record<string, unknown> & { dyingRemainingMs: number }
}

describe("RunScene.handleBossStart with obstacles", () => {
  it("places the boss inside the closed arena, where every overlapping obstacle is inactive", () => {
    // Obstacles around the hero's position; the arena closes on the hero (the ArenaSystem link
    // deactivates the overlapping ones, wired in T016/T017; simulated by the stub's close).
    const layout = [
      { x: 0, y: 0, pieceIndex: 0, flipX: false },
      { x: 150, y: 60, pieceIndex: 0, flipX: false },
      { x: -200, y: -120, pieceIndex: 0, flipX: false },
    ]
    const field = createObstacleField(layout, [ROCK_PIECE])
    const arenaCentrePoint = { x: 0, y: 0 }
    const spawned: Point[] = []
    // Feature 043 T012 (research R8): a phone view on the hero (20, 10); the boss starts in it.
    const view = { left: -175, top: -412, right: 215, bottom: 432 }
    const probe = createProbe({
      cameras: { main: { worldView: view } },
      enemies: { vanishAll: vi.fn() },
      corpses: { clearAll: vi.fn() }, // feature 034
      bolts: { clearAll: vi.fn() },
      abilities: { clear: vi.fn() },
      player: { getWorldPosition: () => ({ x: 20, y: 10 }) },
      arena: {
        close: (heroX: number, heroY: number) => {
          arenaCentre(heroX, heroY, -1500, 1500, ARENA_RADIUS_PX, arenaCentrePoint)
          setArenaState(field, true, arenaCentrePoint.x, arenaCentrePoint.y, ARENA_RADIUS_PX)
        },
        get centreX() {
          return arenaCentrePoint.x
        },
        get centreY() {
          return arenaCentrePoint.y
        },
      },
      bossPoint: { x: 0, y: 0 },
      bossDir: {
        setStageTime: vi.fn(),
        spawnBoss: (_index: number, x: number, y: number) => spawned.push({ x, y }),
      },
      stageDir: { stageTimeMs: 0 },
    })

    ;(prototype.handleBossStart as unknown as (this: object, index: number) => void).call(probe, 1)

    expect(spawned).toHaveLength(1)
    expect(
      Math.hypot(spawned[0].x - arenaCentrePoint.x, spawned[0].y - arenaCentrePoint.y)
    ).toBeLessThan(ARENA_RADIUS_PX)
    expect(isInsideObstacle(field, spawned[0].x, spawned[0].y, 0)).toBe(false)
    // The same point as the plain rule gives, with the camera's view (feature 043).
    const expected = { x: 0, y: 0 }
    bossSpawnPoint(20, 10, arenaCentrePoint.x, arenaCentrePoint.y, ARENA_RADIUS_PX, view, expected)
    expect(spawned[0]).toEqual(expected)
    expect(spawned[0]).toEqual({ x: 20, y: -270 })
    expect(spawned[0].y).toBeGreaterThanOrEqual(view.top + 48)
  })
})

// ─── beginRun (feature 021 T017 and the RunScene option gap) ──────────────────

const createBeginRunProbe = (field: ObstacleField | null, resume: object | null) => {
  const sceneStub = createSceneStub()
  const container = { setPosition: vi.fn(), x: 0, y: 0 }
  const centerOn = vi.fn()
  const probe = createProbe({
    waitingForStart: true,
    pauseReasons: { paused: false },
    input$: { setCapture: vi.fn() },
    runElapsedMs: 0,
    runGold: 0,
    kills: 0,
    currentResumeSnapshot: resume,
    currentWeaponInfo: { weaponType: "none", damage: 0, cooldown: 1000, range: 260 },
    cameras: { main: { centerOn } },
    time: { delayedCall: vi.fn() },
    player: {
      hp: 0,
      maxHp: 100,
      heroId: "warrior",
      container,
      updateAppearance: vi.fn(),
      getWorldPosition: () => ({ x: container.x, y: container.y }),
    },
    stageLook: field === null ? null : { obstacles: field },
    runRandom: { streams: { combat: () => 0.5 } },
    xpSystem: { spawnGem: vi.fn() },
    // Feature 037 Revision 2: a purse left from before the resume, and the run's coin piles.
    killPurse: { gold: 30, kills: 4 },
    killCoins: { spawn: vi.fn(), countAlive: vi.fn(() => 0) },
    gearDrops: {},
    healPickups: createHealPickupsStub(), // feature 043
    bossDir: {},
    enemies: {},
    projectiles: {},
    damageNumbers: { spawn: vi.fn() },
    lightning: null,
    stageDir: { broadcast: vi.fn() },
    // Feature 038 (FR-008, FR-009): a resume now restores the skill cooldowns, so the probe holds
    // the restore targets. beginRun() no longer reads the bridge cache nor applies the effects
    // (research R1), so the readLoadout and applyRunEffects stubs are gone.
    specialSkills: { emitCooldownNow: vi.fn(), restoreCooldown: vi.fn() },
    activeSkills: { restoreCooldowns: vi.fn() },
    levelUpDir: { forceEmitCurrentState: vi.fn() },
    onEnemyKilled: vi.fn(),
    onBossKilled: vi.fn(),
    restoreEnemies: vi.fn(),
    resumeIntoVictory: vi.fn(),
    emitHpNow: vi.fn(),
    emitStatsNow: vi.fn(),
    saveHeartbeatSnapshot: vi.fn(),
    startHeartbeatTimer: vi.fn(),
    broadcastRunCounters: vi.fn(),
  }) as Record<string, unknown> & {
    player: { container: { setPosition: ReturnType<typeof vi.fn> } }
    cameras: { main: { centerOn: ReturnType<typeof vi.fn> } }
  }
  return { probe, sceneStub, container, centerOn }
}

const runBeginRun = (probe: object, sceneStub: object): void => {
  Object.defineProperty(probe, "scene", { value: sceneStub, configurable: true })
  ;(prototype.beginRun as unknown as (this: object) => void).call(probe)
}

const resumeSnapshot = (overrides: Record<string, unknown> = {}) => ({
  elapsedTime: 1000,
  collectedGold: 0,
  currentHp: 50,
  heroPosition: { x: 0, y: 0 },
  kills: 0,
  enemies: [],
  loot: [],
  activeUpgrades: [],
  pendingLevelUpChoices: [],
  stageTimeMs: 1000,
  phase: { kind: "playing" },
  ...overrides,
})

describe("RunScene.beginRun with obstacles (feature 021)", () => {
  // Feature 033 (research R3): the joystick turns on right after run:started, when nothing pauses.
  it("turns the joystick on right after run:started when no pause reason is set (feature 033)", () => {
    const order: string[] = []
    const startedSpy = spyOnBridge("run:started")
    startedSpy.mockImplementation(() => order.push("started"))
    const joystickSpy = spyOnBridge("run:joystick-enabled")
    joystickSpy.mockImplementation((payload) => order.push(`joystick:${payload.enabled}`))
    const { probe, sceneStub } = createBeginRunProbe(null, null)

    runBeginRun(probe, sceneStub)

    expect(order).toEqual(["started", "joystick:true"])
  })

  it("leaves the joystick off when a pause reason is already set at the start (feature 033)", () => {
    const joystickSpy = spyOnBridge("run:joystick-enabled")
    const { probe, sceneStub } = createBeginRunProbe(null, null)
    probe.pauseReasons = { paused: true }

    runBeginRun(probe, sceneStub)

    expect(joystickSpy).not.toHaveBeenCalled()
  })

  it("does not pass the obstacle field to the basic attack (shots are not blocked)", () => {
    const field = fieldAt(100, 0)
    const { probe, sceneStub } = createBeginRunProbe(field, null)

    runBeginRun(probe, sceneStub)

    const attack = probe.basicAttack as BasicAttackSystem
    expect(attack).toBeInstanceOf(BasicAttackSystem)
    const context = (attack as unknown as { ctx: Record<string, unknown> }).ctx
    expect(context.obstacles).toBeUndefined()
    expect(context.onObstacleImpact).toBeUndefined()
  })

  it("resolves a resumed hero standing inside a rock before it places the hero and the camera", () => {
    const field = fieldAt(100, 0)
    const { probe, sceneStub, container, centerOn } = createBeginRunProbe(
      field,
      resumeSnapshot({ heroPosition: { x: 102, y: 1 } })
    )

    runBeginRun(probe, sceneStub)

    expect(container.setPosition).toHaveBeenCalledTimes(1)
    const [x, y] = container.setPosition.mock.calls[0] as [number, number]
    expect(isInsideObstacle(field, x, y, PLAYER_BODY_RADIUS)).toBe(false)
    expect(Math.hypot(x - 102, y - 1)).toBeGreaterThan(1)
    expect(centerOn).toHaveBeenCalledWith(x, y)
  })

  // Feature 043 (research R3): the heal cursor is rebuilt from the saved stage time.
  it("rebuilds the heal cursor from the saved stage time on a resume, and not on a fresh start", () => {
    const resumed = createBeginRunProbe(null, resumeSnapshot({ stageTimeMs: 250_000 }))
    runBeginRun(resumed.probe, resumed.sceneStub)
    const resumedHeal = resumed.probe.healPickups as HealPickupsStub
    expect(resumedHeal.setCursorFromStageTime).toHaveBeenCalledTimes(1)
    expect(resumedHeal.setCursorFromStageTime).toHaveBeenCalledWith(250_000)

    const fresh = createBeginRunProbe(null, null)
    runBeginRun(fresh.probe, fresh.sceneStub)
    expect(
      (fresh.probe.healPickups as HealPickupsStub).setCursorFromStageTime
    ).not.toHaveBeenCalled()
  })

  it("keeps a resumed hero in the open where it was saved", () => {
    const field = fieldAt(100, 0)
    const { probe, sceneStub, container, centerOn } = createBeginRunProbe(
      field,
      resumeSnapshot({ heroPosition: { x: -300, y: 200 } })
    )

    runBeginRun(probe, sceneStub)

    expect(container.setPosition).toHaveBeenCalledWith(-300, 200)
    expect(centerOn).toHaveBeenCalledWith(-300, 200)
  })

  // Feature 037 Revision 2 T019 (research R14; FR-026): the saved collectedGold already holds the
  // coin piles and the purse of the saved run, so a resume restores it as counted gold, with an
  // empty purse and no coin pile (nothing is counted twice).
  it("restores collectedGold as runGold, with an empty purse and no coin pile", () => {
    const { probe, sceneStub } = createBeginRunProbe(null, resumeSnapshot({ collectedGold: 250 }))

    runBeginRun(probe, sceneStub)

    expect(probe.runGold).toBe(250)
    expect(probe.killPurse).toEqual({ gold: 0, kills: 0 })
    const killCoins = probe.killCoins as { spawn: ReturnType<typeof vi.fn> }
    expect(killCoins.spawn).not.toHaveBeenCalled()
  })

  it("keeps the saved position with no field", () => {
    const { probe, sceneStub, container } = createBeginRunProbe(
      null,
      resumeSnapshot({ heroPosition: { x: 102, y: 1 } })
    )

    runBeginRun(probe, sceneStub)

    expect(container.setPosition).toHaveBeenCalledWith(102, 1)
  })

  // FR-012, US3 scenario 4: a resumed boss fight restores the arena through `arena.restore`, which
  // reaches the link wired before beginRun(): the arena's obstacles are hidden at once.
  it("hides the arena's obstacles at once when it resumes into a boss fight", () => {
    const sceneStub = createSceneStub()
    const stageObstacles = buildMeadowObstacles(sceneStub)
    const field = stageObstacles.field
    const centre = { x: field.centreX[0], y: field.centreY[0] }
    const arena = new ArenaSystem(sceneStub as unknown as Phaser.Scene, {
      worldMin: -1500,
      worldMax: 1500,
      heroRadius: PLAYER_BODY_RADIUS,
      bossMargin: 40,
    })
    const { probe } = createBeginRunProbe(field, null)
    Object.assign(probe, {
      stageLook: { obstacles: field, arenaLink: stageObstacles },
      arena,
      xpSystem: { setObstacles: vi.fn(), resolveObstacles: vi.fn() },
      bossDir: {
        setObstacles: vi.fn(),
        resolveObstacles: vi.fn(),
        setStageTime: vi.fn(),
        restoreBoss: vi.fn(() => true),
      },
      gearDrops: { setObstacles: vi.fn(), resolveObstacles: vi.fn() },
      skillChests: { setObstacles: vi.fn(), resolveObstacles: vi.fn(), restore: vi.fn() },
      healPickups: createHealPickupsStub(), // feature 043
      killCoins: { setObstacles: vi.fn(), resolveObstacles: vi.fn() }, // feature 037 Revision 2
      // Feature 038 (FR-008): the resume restores the special skill cooldown too.
      specialSkills: { setObstacles: vi.fn(), emitCooldownNow: vi.fn(), restoreCooldown: vi.fn() },
      events: { on: vi.fn(), off: vi.fn() },
      unsubs: [] as Array<() => void>,
      restoreEnemies: prototype.restoreEnemies,
      fightBossAlreadyDead: () => false,
    })
    ;(prototype.wireObstacles as unknown as (this: object) => void).call(probe)
    const resume = resumeSnapshot({
      phase: { kind: "bossFight", bossIndex: 1, arenaX: centre.x, arenaY: centre.y },
      enemies: [{ archetypeId: "boss", x: centre.x, y: centre.y, hp: 10 }],
    })
    probe.currentResumeSnapshot = resume

    runBeginRun(probe, sceneStub)

    expect(arena.isClosed).toBe(true)
    expect(field.active[0]).toBe(0)
    const hidden = Array.from(field.active).filter((flag) => flag === 0).length
    expect(hidden).toBeGreaterThan(0)
    // At once: the first update leaves them at alpha 0, not mid-fade.
    const firstPiece = sceneStub.add.image.mock.results[field.count].value
    expect(firstPiece.visible).toBe(false)
  })
})

/** The stage-1 meadow obstacles on a scene stub (for the boss-fight resume case). */
function buildMeadowObstacles(sceneStub: ReturnType<typeof createSceneStub>): StageObstacles {
  const art = LOOKS.sunlitMeadow.art
  if (art === null) throw new Error("The meadow has art")
  const layout = buildObstacleLayout(1, "sunlitMeadow", art)
  return new StageObstacles(sceneStub as unknown as Phaser.Scene, resolveStageLook(1), art, layout)
}

// Feature 021 T018 (FR-015, SC-003): setupStageLook builds the same obstacles whether or not the run
// is resumed (the layout depends on the stage only, never on the resume data or the run seed).
describe("RunScene.setupStageLook obstacles", () => {
  const meadowKeys = [
    stageGroundKey("sunlitMeadow"),
    stageEdgeKey("sunlitMeadow"),
    stagePropsKey("sunlitMeadow"),
  ]

  const setUp = (init: object) => {
    const stub = createSceneStub()
    const probe = createProbe({
      add: stub.add,
      make: stub.make,
      textures: {
        exists: vi.fn((key: string) => meadowKeys.includes(key) || key === "tile_stone"),
        getFrame: vi.fn(() => ({ realWidth: 58, realHeight: 64 })),
        createCanvas: stub.textures.createCanvas,
      },
      cameras: {
        main: {
          setBounds: vi.fn(),
          width: 800,
          height: 600,
          worldView: { x: -400, y: -300, width: 800, height: 600 },
        },
      },
    }) as Record<string, unknown> & { stageLook: { obstacles: ObstacleField | null } }
    ;(prototype.init as unknown as (this: object, data: object) => void).call(probe, init)
    ;(prototype.setupStageLook as unknown as (this: object) => void).call(probe)
    return { probe, stub }
  }

  it("builds the same obstacles with and without a resume snapshot", () => {
    const stageData = {
      stageId: toStageId("stage_1"),
      difficulty: "normal",
      stageLengthMs: 900_000,
    }
    const fresh = setUp({ ...stageData, seed: "fresh-seed" })
    const resumed = setUp({
      ...stageData,
      resumeSnapshot: { savedAt: 1 } as unknown as MidRunSnapshot,
      seed: "resumed-seed",
    })

    const freshField = fresh.probe.stageLook.obstacles
    const resumedField = resumed.probe.stageLook.obstacles
    expect(freshField).not.toBeNull()
    expect(resumedField).not.toBeNull()
    expect(Array.from(resumedField?.active ?? [])).toEqual(Array.from(freshField?.active ?? []))
    expect(resumedField?.count).toBe(freshField?.count)
    const propsKey = stagePropsKey("sunlitMeadow")
    const pieceCalls = (stub: ReturnType<typeof createSceneStub>) =>
      stub.add.image.mock.calls.filter((call) => call[2] === propsKey)
    expect(pieceCalls(resumed.stub)).toHaveLength(freshField?.count ?? -1)
    expect(pieceCalls(resumed.stub)).toEqual(pieceCalls(fresh.stub))
  })
})
