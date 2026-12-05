import { afterEach, describe, it, expect, vi } from "vitest"
import { createCamerasStub, createHealPickupsStub } from "tests/helpers/healPickupsStub"
import type { HealPickupsStub } from "tests/helpers/healPickupsStub"
import type { RunEndOutcome } from "@/types/api"
import { RunScene } from "@/game/scenes/RunScene"
import { goldForKill } from "@/data/loot.rules"
import { ELITE_TINT, ENEMY_ARCHETYPE_STATS } from "@/data/enemies.config"
import { heroXpForRun } from "@/data/heroes.config"
import { RunLootLedger } from "@/game/systems/RunLootLedger"
import { DevCombatStats } from "@/game/systems/DevCombatStats"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
  createWeaponInfo,
} from "tests/helpers/phaserStub"
import { BasicAttackSystem } from "@/game/systems/BasicAttackSystem"
import { KillCoinSystem } from "@/game/systems/KillCoinSystem"
import { HealPickupSystem } from "@/game/systems/HealPickupSystem"
import { BOW_KICK_TIMING } from "@/data/heroArt.config"
import {
  KILL_COIN_PILE_EVERY,
  KILL_COIN_REST_MS,
  createKillCoinPurse,
  type KillCoinPurse,
} from "@/data/killCoins.rules"
import { makeTestRng } from "../../helpers/runRandomFixture"
import { ARENA_RADIUS_PX, BOSS_VIEW_INSET_PX, bossSpawnPoint } from "@/data/arena.rules"
import { isInView } from "@/data/visibleView.rules"
import type { ViewRect } from "@/data/visibleView.rules"
import { toStageId } from "@/types/ids"
import type { MidRunSnapshot } from "@/types/save"
import type { VictoryCollectorOptions } from "@/game/systems/VictoryCollector"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { PauseReasons } from "@/game/systems/PauseReasons"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"

// RunScene needs a real Phaser game to run, so these tests call its private methods on a bare
// instance. Both methods call `input$.setCapture` before anything else, so the later code,
// which needs the full scene, may throw and the call is still observable.
type SceneProbe = {
  input$: { setCapture: ReturnType<typeof vi.fn> }
  beginRun: () => void
  endRun: (outcome: RunEndOutcome) => void
}

const callAndIgnoreLaterFailure = (action: () => void): void => {
  try {
    action()
  } catch {
    // the rest of the method needs a booted scene
  }
}

const createProbe = () => {
  const scene = Object.create(RunScene.prototype) as SceneProbe
  scene.input$ = { setCapture: vi.fn() }
  return scene
}

describe("RunScene keyboard capture", () => {
  it("enables capture when a run begins", () => {
    const scene = createProbe()

    callAndIgnoreLaterFailure(() => scene.beginRun())

    expect(scene.input$.setCapture).toHaveBeenCalledWith(true)
  })

  it("releases capture when a run ends", () => {
    const scene = createProbe()

    callAndIgnoreLaterFailure(() => scene.endRun("death"))

    expect(scene.input$.setCapture).toHaveBeenCalledWith(false)
  })
})

// Feature 011 T013 (research R4): kill gold carries the loadout's more-gold bonus.
// Feature 015 T019 (FR-049, waves replaced by stage time): gold, drops and the kill counter follow
// the stage clock; a boss start vanishes the enemies without a kill.
const STAGE_TIME_MS = 450_000
const BOSS_X = 40
const BOSS_Y = -20

type KillProbe = {
  goldBonus: number
  runGold: number
  kills: number
  stageDir: {
    stageTimeMs: number
    notifyBossKilled: ReturnType<typeof vi.fn>
    phase: string
    bossIndex: number
  }
  arena: {
    close: ReturnType<typeof vi.fn>
    open: ReturnType<typeof vi.fn>
    centreX: number
    centreY: number
  }
  player: { getWorldPosition: () => { x: number; y: number } }
  enemies: { vanishAll: ReturnType<typeof vi.fn> }
  // Feature 034: the view-only corpses that play the death clips.
  corpses: {
    spawnFrom: ReturnType<typeof vi.fn>
    update: ReturnType<typeof vi.fn>
    clearAll: ReturnType<typeof vi.fn>
  }
  bolts: { clearAll: ReturnType<typeof vi.fn> }
  abilities: { clear: ReturnType<typeof vi.fn>; queueSplit: ReturnType<typeof vi.fn> }
  deathEmitter: { explode: ReturnType<typeof vi.fn> }
  xpSystem: { spawnGem: ReturnType<typeof vi.fn> }
  gearDrops: { tryDropFromEnemy: ReturnType<typeof vi.fn> }
  skillChests: { dropForBoss: ReturnType<typeof vi.fn> } // feature 028
  healPickups: HealPickupsStub // feature 043
  activeSkills: { onEnemyKilled: ReturnType<typeof vi.fn> } // feature 028 (T016)
  bossDir: {
    onBossKilled: ReturnType<typeof vi.fn>
    setStageTime: ReturnType<typeof vi.fn>
    spawnBoss: ReturnType<typeof vi.fn>
    dropMiniChest: ReturnType<typeof vi.fn>
  }
  // Feature 037 Revision 2: kill gold waits in the purse and arrives with a coin pile.
  killCoins: KillCoinSystem
  killPurse: KillCoinPurse
  onKillCoinCollected: (amount: number) => void
  onEnemyKilled: (enemy: unknown) => void
  onBossKilled: (boss: unknown) => void
  bossPoint: { x: number; y: number }
  handleBossStart: (bossIndex: 1 | 2 | 3) => void
  // Feature 043 T012 (research R8): the boss starts inside the camera's visible view.
  cameras: { main: { worldView: ViewRect } }
}

/** Feature 043 T012: a phone portrait view (390 x 844) centred on the kill probe's hero (10, 20). */
const KILL_PROBE_VIEW: ViewRect = { left: -185, top: -402, right: 205, bottom: 442 }

/** The coin pool of the kill probe: small, so a test can fill it. */
const KILL_PROBE_COIN_CAPACITY = 4

const createKillProbe = (goldBonus: number, coinCapacity = KILL_PROBE_COIN_CAPACITY): KillProbe => {
  const scene = Object.create(RunScene.prototype) as KillProbe
  scene.goldBonus = goldBonus
  scene.runGold = 0
  scene.kills = 0
  scene.stageDir = {
    stageTimeMs: STAGE_TIME_MS,
    notifyBossKilled: vi.fn(),
    phase: "playing",
    bossIndex: 1,
  }
  scene.arena = { close: vi.fn(), open: vi.fn(), centreX: 0, centreY: 0 }
  scene.player = { getWorldPosition: () => ({ x: 10, y: 20 }) }
  scene.enemies = { vanishAll: vi.fn() }
  scene.corpses = { spawnFrom: vi.fn(), update: vi.fn(), clearAll: vi.fn() }
  scene.bolts = { clearAll: vi.fn() }
  scene.abilities = { clear: vi.fn(), queueSplit: vi.fn() }
  scene.deathEmitter = { explode: vi.fn() }
  scene.xpSystem = { spawnGem: vi.fn() }
  scene.gearDrops = { tryDropFromEnemy: vi.fn() }
  scene.skillChests = { dropForBoss: vi.fn() }
  scene.healPickups = createHealPickupsStub()
  scene.activeSkills = { onEnemyKilled: vi.fn() }
  scene.bossDir = {
    onBossKilled: vi.fn(),
    setStageTime: vi.fn(),
    spawnBoss: vi.fn(),
    dropMiniChest: vi.fn(),
  }
  scene.bossPoint = { x: 0, y: 0 }
  scene.cameras = { main: { worldView: { ...KILL_PROBE_VIEW } } }
  // A real coin system on a scene stub; the hero stands at (0, 0) and a pile's arrival calls the
  // scene's own collect handler, as create() wires it.
  scene.killPurse = createKillCoinPurse()
  scene.killCoins = new KillCoinSystem(
    createSceneStub() as unknown as Phaser.Scene,
    { container: { x: 0, y: 0 } },
    (amount) => scene.onKillCoinCollected(amount),
    coinCapacity,
    coinCapacity
  )
  return scene
}

/** Ends every coin's rest, then flies each one to the hero (the probe's hero is at the origin). */
const flyKillCoinsHome = (scene: KillProbe): void => {
  scene.killCoins.update(KILL_COIN_REST_MS)
  for (let frame = 0; frame < 100; frame++) scene.killCoins.update(100)
}

// Feature 037 Revision 2 (FR-021): the gold of a kill no longer reaches runGold at the kill. It
// waits in the purse and arrives with a coin pile; the tests below that expected runGold to rise at
// the kill now read the purse, or let the pile arrive first.
describe("RunScene kill gold", () => {
  const ENEMY_GOLD = 4
  const enemy = {
    sprite: { x: 0, y: 0 },
    xpValue: 1,
    goldValue: ENEMY_GOLD,
    isElite: false,
    die: vi.fn(),
  }
  const boss = { sprite: { x: 0, y: 0 }, xpValue: 1, goldValue: ENEMY_GOLD }

  it("puts the bonus of an enemy kill, scaled by the stage time, in the purse (FR-021)", () => {
    const scene = createKillProbe(0.4)

    scene.onEnemyKilled(enemy)

    expect(scene.killPurse.gold).toBe(goldForKill(ENEMY_GOLD, 1, STAGE_TIME_MS, 0.4))
    expect(scene.runGold).toBe(0)
  })

  it("tells the active skills about a regular kill (Venom Bloom, feature 028)", () => {
    const scene = createKillProbe(0)

    scene.onEnemyKilled(enemy)

    expect(scene.activeSkills.onEnemyKilled).toHaveBeenCalledTimes(1)
    expect(scene.activeSkills.onEnemyKilled).toHaveBeenCalledWith(enemy)
  })

  it("hands the gear drop system the enemy's archetype, position and the stage time", () => {
    const scene = createKillProbe(0)

    scene.onEnemyKilled({ ...enemy, sprite: { x: 12, y: 34 }, archetypeId: "brute" })

    expect(scene.gearDrops.tryDropFromEnemy).toHaveBeenCalledWith(12, 34, "brute", STAGE_TIME_MS)
  })

  it("adds the bonus to a boss kill once its pile arrives", () => {
    const scene = createKillProbe(0.4)

    scene.onBossKilled(boss)
    expect(scene.runGold).toBe(0)
    flyKillCoinsHome(scene)

    expect(scene.runGold).toBe(goldForKill(ENEMY_GOLD, 1, STAGE_TIME_MS, 0.4))
  })

  it("gives today's gold without a bonus", () => {
    const scene = createKillProbe(0)

    scene.onEnemyKilled(enemy)

    expect(scene.killPurse.gold).toBe(goldForKill(ENEMY_GOLD, 1, STAGE_TIME_MS))
  })
})

// Feature 037 Revision 2 T018 (research R12, R14; FR-021 to FR-023): kill gold arrives as coin piles.
describe("RunScene kill coins (feature 037 Revision 2)", () => {
  const killedEnemy = (archetypeId: string, goldValue: number, x = 0, y = 0) => ({
    sprite: { x, y },
    archetypeId,
    xpValue: 1,
    goldValue,
    maxHp: 10,
    isElite: archetypeId === "elite",
    die: vi.fn(),
  })
  const gruntGold = goldForKill(4, 1, STAGE_TIME_MS)

  it("drops no pile and leaves the counter for nine regular kills", () => {
    const scene = createKillProbe(0)

    for (let kill = 0; kill < KILL_COIN_PILE_EVERY - 1; kill++) {
      scene.onEnemyKilled(killedEnemy("grunt", 4))
    }

    expect(scene.killCoins.countAlive()).toBe(0)
    expect(scene.killPurse).toEqual({ gold: 9 * gruntGold, kills: 9 })
    expect(scene.runGold).toBe(0)
  })

  it("drops a pile with the gold of ten regular kills where the tenth enemy died", () => {
    const scene = createKillProbe(0)
    for (let kill = 0; kill < KILL_COIN_PILE_EVERY - 1; kill++) {
      scene.onEnemyKilled(killedEnemy("grunt", 4))
    }
    const spawn = vi.spyOn(scene.killCoins, "spawn")

    scene.onEnemyKilled(killedEnemy("grunt", 4, 120, -60))

    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn).toHaveBeenCalledWith(120, -60, 10 * gruntGold)
    expect(scene.killCoins.aliveTotal()).toBe(10 * gruntGold)
    expect(scene.killPurse).toEqual({ gold: 0, kills: 0 })
    expect(scene.runGold).toBe(0)
  })

  it("raises runGold only when the pile reaches the hero, and the counters with it", () => {
    const countersSpy = spyOnBridge("run:run-counters")
    const scene = createKillProbe(0) as KillProbe & {
      counterEmitElapsedMs: number
      lastEmittedKills: number
      lastEmittedGold: number
      tickRunCounters: (deltaMs: number) => void
    }
    Object.assign(scene, { counterEmitElapsedMs: 0, lastEmittedKills: 0, lastEmittedGold: 0 })
    for (let kill = 0; kill < KILL_COIN_PILE_EVERY; kill++) {
      scene.onEnemyKilled(killedEnemy("grunt", 4))
    }

    scene.tickRunCounters(100)
    expect(countersSpy).toHaveBeenLastCalledWith({ kills: 10, killGold: 0 })

    scene.killCoins.update(KILL_COIN_REST_MS - 1)
    expect(scene.runGold).toBe(0)
    flyKillCoinsHome(scene)
    expect(scene.runGold).toBe(10 * gruntGold)

    scene.tickRunCounters(100)
    expect(countersSpy).toHaveBeenLastCalledWith({ kills: 10, killGold: 10 * gruntGold })
  })

  it("counts a splitter copy's kill and gold toward the next pile", () => {
    const scene = createKillProbe(0)
    for (let kill = 0; kill < KILL_COIN_PILE_EVERY - 1; kill++) {
      scene.onEnemyKilled(killedEnemy("grunt", 4))
    }

    scene.onEnemyKilled(killedEnemy("splitterCopy", 2))

    expect(scene.killCoins.aliveTotal()).toBe(9 * gruntGold + goldForKill(2, 1, STAGE_TIME_MS))
  })

  it("counts a splitter (the parent) neither in the gold nor in the kills toward a pile", () => {
    const scene = createKillProbe(0)

    scene.onEnemyKilled(killedEnemy("splitter", 6))

    expect(scene.killPurse).toEqual({ gold: 0, kills: 0 })
  })

  it("never counts a swarmer (no gold) toward a pile", () => {
    const scene = createKillProbe(0)
    for (let kill = 0; kill < KILL_COIN_PILE_EVERY - 1; kill++) {
      scene.onEnemyKilled(killedEnemy("grunt", 4))
    }

    scene.onEnemyKilled(killedEnemy("swarmer", 0))

    expect(scene.killCoins.countAlive()).toBe(0)
    expect(scene.killPurse.kills).toBe(9)
  })

  it("counts a mini-boss kill like a regular gold-giving kill", () => {
    const scene = createKillProbe(0)

    scene.onEnemyKilled(killedEnemy("elite", 12))

    expect(scene.killPurse).toEqual({ gold: goldForKill(12, 1, STAGE_TIME_MS), kills: 1 })
    expect(scene.killCoins.countAlive()).toBe(0)
  })

  it("drops the purse plus the boss's gold as one pile where the boss died", () => {
    const scene = createKillProbe(0)
    scene.onEnemyKilled(killedEnemy("grunt", 4))
    scene.onEnemyKilled(killedEnemy("grunt", 4))
    const spawn = vi.spyOn(scene.killCoins, "spawn")

    scene.onBossKilled({ sprite: { x: BOSS_X, y: BOSS_Y }, xpValue: 5, goldValue: 30 })

    const bossGold = goldForKill(30, 1, STAGE_TIME_MS)
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn).toHaveBeenCalledWith(BOSS_X, BOSS_Y, 2 * gruntGold + bossGold)
    expect(scene.killPurse).toEqual({ gold: 0, kills: 0 })
    expect(scene.runGold).toBe(0)
  })

  it("adds a pile's gold at once when the coin pool is full (FR-023)", () => {
    const scene = createKillProbe(0, 1)
    for (let kill = 0; kill < 2 * KILL_COIN_PILE_EVERY; kill++) {
      scene.onEnemyKilled(killedEnemy("grunt", 4))
    }

    expect(scene.killCoins.countAlive()).toBe(1)
    expect(scene.runGold).toBe(10 * gruntGold)
    flyKillCoinsHome(scene)
    expect(scene.runGold).toBe(20 * gruntGold)
  })
})

/**
 * A stand-in for any engine object: every member is another stand-in (created once, then kept),
 * every call and `new` returns a new one, it reads as 0 in arithmetic and iterates as empty.
 * `preset` gives members fixed values.
 */
const createEngineStandIn = (preset: Record<string, unknown> = {}): unknown => {
  const members = new Map<PropertyKey, unknown>(Object.entries(preset))
  const target = function () {} as unknown as object
  return new Proxy(target, {
    get: (_target, key) => {
      if (key === Symbol.toPrimitive) return () => 0
      if (key === Symbol.iterator) return function* () {}
      if (key === "then") return undefined
      if (!members.has(key)) members.set(key, createEngineStandIn())
      return members.get(key)
    },
    set: (_target, key, value) => {
      members.set(key, value)
      return true
    },
    apply: () => createEngineStandIn(),
    construct: () => createEngineStandIn() as object,
  })
}

/** Thrown by the create() probe's wireOverlaps, which create() calls right after the collector. */
class CreateStoppedAfterCollector extends Error {}

/** The scene engine members create() reaches before it builds the victory collector. */
const CREATE_ENGINE_MEMBERS = [
  "add",
  "anims",
  "cache",
  "cameras",
  "events",
  "input",
  "make",
  "physics",
  "scene",
  "sys",
  "time",
  "tweens",
] as const

type CreateProbe = {
  runGold: number
  killPurse: KillCoinPurse
  killCoins: KillCoinSystem
  victoryCollector: object
  input$: { destroy: () => void }
  create: () => void
}

/**
 * Runs the scene's own create() on stand-in engine objects up to the victory collector, then stops
 * it (its wireOverlaps throws), so the collector holds the options create() built. The level-up
 * code is skipped (it wires bridge listeners); the input adapter is destroyed by the caller.
 */
const runCreateUpToVictoryCollector = (): CreateProbe => {
  const scene = new RunScene() as unknown as CreateProbe & Record<string, unknown>
  for (const member of CREATE_ENGINE_MEMBERS) scene[member] = createEngineStandIn()
  scene.textures = createEngineStandIn({
    // create() refuses to run when the old procedural orc texture exists.
    exists: () => false,
    get: () => createEngineStandIn({ customData: { meta: { scale: 1 } } }),
  })
  scene.currentSeed = "0123456789abcdef0123456789abcdef"
  scene.createSkillProgression = vi.fn()
  scene.wireOverlaps = () => {
    throw new CreateStoppedAfterCollector()
  }
  expect(() => scene.create()).toThrow(CreateStoppedAfterCollector)
  return scene
}

// Feature 037 Revision 2 (review of T016–T020): the scene's own wiring of the kill coins into the
// saved gold and the victory credit. The systems are tested on their own; these probes fail when
// RunScene passes a zero, a no-op credit or another coin system.
describe("RunScene kill coin wiring (feature 037 Revision 2)", () => {
  it("saves runGold, the coins still alive and the purse as collectedGold (FR-026)", () => {
    const scene = createKillProbe(0) as KillProbe &
      Record<string, unknown> & { buildSnapshot: () => MidRunSnapshot }
    Object.assign(scene, {
      currentStageId: toStageId("stage-1"),
      currentDifficulty: "normal",
      runElapsedMs: 5_000,
      currentWeaponInfo: null,
      player: { hp: 50, getWorldPosition: () => ({ x: 0, y: 0 }) },
      levelUpDir: {
        getCurrentXp: () => 0,
        getCurrentLevel: () => 1,
        getActiveUpgradesSnapshot: () => [],
        getPendingChoiceKeys: () => null,
      },
      enemies: { all: [] },
      xpSystem: { forEachAliveGem: vi.fn() },
      gearDrops: {
        getDropIndices: () => ({
          nextGearDropIndex: 0,
          nextStoneDropIndex: 0,
          nextPurityDropIndex: 0,
          nextScrollDropIndex: 0,
        }),
        forEachAliveDrop: vi.fn(),
        forEachAliveStoneDrop: vi.fn(),
        forEachAliveScrollDrop: vi.fn(),
        forEachAliveSpilledMaterial: vi.fn(),
        forEachAliveChestPiece: vi.fn(),
      },
      bossDir: {
        getNextChestIndex: () => 0,
        getNextMiniChestIndex: () => 0,
        forEachAliveChest: vi.fn(),
        forEachAliveBoss: vi.fn(),
      },
      skillChests: { snapshot: () => [] },
      ledger: new RunLootLedger(),
      runRandom: { snapshot: () => ({}) },
      // Feature 038 (FR-008, FR-009): the snapshot also reads the skill cooldowns.
      specialSkills: { savedCooldownMs: 0 },
      activeSkills: { onEnemyKilled: vi.fn(), forEachCooldown: vi.fn() },
    })
    Object.assign(scene.stageDir, { bossesKilled: 0, spawnedRegular: 0, forcedEntryCount: 0 })
    scene.runGold = 100
    scene.killCoins.spawn(200, 0, 40)
    scene.killCoins.spawn(-200, 0, 25)
    scene.killPurse = { gold: 7, kills: 2 }

    const snapshot = scene.buildSnapshot()

    expect(snapshot.collectedGold).toBe(100 + 40 + 25 + 7)
    // A save counts the coins and the purse without taking them: the run goes on.
    expect(scene.killCoins.countAlive()).toBe(2)
    expect(scene.killPurse).toEqual({ gold: 7, kills: 2 })
    expect(scene.runGold).toBe(100)
  })

  it("gives the victory collector the scene's coins and a purse credit into runGold (FR-025)", () => {
    const scene = runCreateUpToVictoryCollector()
    try {
      const options = (scene.victoryCollector as unknown as { options: VictoryCollectorOptions })
        .options
      expect(options.killCoins).toBe(scene.killCoins)
      scene.runGold = 100
      scene.killPurse = { gold: 35, kills: 6 }

      options.creditPurse()

      expect(scene.runGold).toBe(135)
      expect(scene.killPurse).toEqual({ gold: 0, kills: 0 })
    } finally {
      scene.input$.destroy()
    }
  })
})

describe("RunScene kill counter (feature 015)", () => {
  const enemy = { sprite: { x: 0, y: 0 }, xpValue: 1, goldValue: 1, isElite: false, die: vi.fn() }
  const boss = { sprite: { x: 0, y: 0 }, xpValue: 1, goldValue: 1 }

  it("counts an enemy kill, a mini-boss kill and a boss kill", () => {
    const scene = createKillProbe(0)

    scene.onEnemyKilled(enemy)
    scene.onEnemyKilled({ ...enemy, archetypeId: "elite", isElite: true })
    scene.onBossKilled(boss)

    expect(scene.kills).toBe(3)
  })

  it("drops a small chest at the position of a killed mini-boss, and counts one kill", () => {
    const scene = createKillProbe(0)

    scene.onEnemyKilled({
      ...enemy,
      sprite: { x: 70, y: -15 },
      archetypeId: "elite",
      isElite: true,
    })

    expect(scene.kills).toBe(1)
    expect(scene.bossDir.setStageTime).toHaveBeenCalledWith(STAGE_TIME_MS)
    expect(scene.bossDir.dropMiniChest).toHaveBeenCalledTimes(1)
    expect(scene.bossDir.dropMiniChest).toHaveBeenCalledWith(70, -15)
  })

  it("drops no chest for a regular kill", () => {
    const scene = createKillProbe(0)

    scene.onEnemyKilled({ ...enemy, archetypeId: "grunt" })

    expect(scene.bossDir.dropMiniChest).not.toHaveBeenCalled()
  })

  it("never counts the enemies a boss start vanishes", () => {
    const scene = createKillProbe(0)

    scene.handleBossStart(1)

    expect(scene.enemies.vanishAll).toHaveBeenCalledTimes(1)
    expect(scene.kills).toBe(0)
    expect(scene.runGold).toBe(0)
    expect(scene.xpSystem.spawnGem).not.toHaveBeenCalled()
    expect(scene.gearDrops.tryDropFromEnemy).not.toHaveBeenCalled()
  })
})

// Feature 034 T006 (contract C5; research R2; FR-008, FR-009, SC-005): a kill hands the death clip to
// a corpse right before the enemy is freed, after every reward in today's order; a boss start
// removes the corpses with the enemies.
describe("RunScene corpses (feature 034)", () => {
  const makeKilled = (overrides: Record<string, unknown> = {}) => ({
    sprite: { x: 25, y: -35 },
    archetypeId: "elite",
    xpValue: 2,
    goldValue: 3,
    maxHp: 50,
    isElite: true,
    firstHitStageMs: -1,
    die: vi.fn(),
    ...overrides,
  })

  it("starts the corpse after the burst, the rewards and run:enemy-killed, and before die()", () => {
    const killedSpy = spyOnBridge("run:enemy-killed")
    const scene = createKillProbe(0)
    const enemy = makeKilled()

    scene.onEnemyKilled(enemy)

    expect(scene.corpses.spawnFrom).toHaveBeenCalledTimes(1)
    expect(scene.corpses.spawnFrom).toHaveBeenCalledWith(enemy)
    expect(enemy.die).toHaveBeenCalledTimes(1)
    expect(enemy.die).toHaveBeenCalledWith()
    const order = [
      scene.deathEmitter.explode,
      scene.activeSkills.onEnemyKilled,
      scene.xpSystem.spawnGem,
      scene.gearDrops.tryDropFromEnemy,
      scene.bossDir.dropMiniChest,
      killedSpy,
      scene.corpses.spawnFrom,
      enemy.die,
    ].map((step) => step.mock.invocationCallOrder[0])
    expect(order).toEqual([...order].sort((first, second) => first - second))
  })

  it("starts the corpse for a splitter too, after its split is queued", () => {
    const scene = createKillProbe(0)
    const splitter = makeKilled({ archetypeId: "splitter", isElite: false })

    scene.onEnemyKilled(splitter)

    expect(scene.corpses.spawnFrom).toHaveBeenCalledWith(splitter)
    expect(scene.abilities.queueSplit.mock.invocationCallOrder[0]).toBeLessThan(
      scene.corpses.spawnFrom.mock.invocationCallOrder[0]
    )
    expect(scene.corpses.spawnFrom.mock.invocationCallOrder[0]).toBeLessThan(
      splitter.die.mock.invocationCallOrder[0]
    )
  })

  it("starts one corpse per kill and frees each enemy once", () => {
    const scene = createKillProbe(0)
    const first = makeKilled()
    const second = makeKilled({ archetypeId: "grunt", isElite: false })

    scene.onEnemyKilled(first)
    scene.onEnemyKilled(second)

    expect(scene.corpses.spawnFrom).toHaveBeenCalledTimes(2)
    expect(first.die).toHaveBeenCalledTimes(1)
    expect(second.die).toHaveBeenCalledTimes(1)
  })

  it("removes every corpse at a boss start, with the enemies", () => {
    const scene = createKillProbe(0)

    scene.handleBossStart(1)

    expect(scene.enemies.vanishAll).toHaveBeenCalledTimes(1)
    expect(scene.corpses.clearAll).toHaveBeenCalledTimes(1)
    expect(scene.corpses.spawnFrom).not.toHaveBeenCalled()
  })
})

// Feature 016 T010 (research R9; FR-008, FR-017, FR-019): the splitter and its copies, and what a
// boss start clears.
describe("RunScene splitter kills (feature 016)", () => {
  const splitter = {
    sprite: { x: 50, y: 60 },
    archetypeId: "splitter",
    xpValue: 5,
    goldValue: 6,
    maxHp: 400,
    isElite: false,
    die: vi.fn(),
  }

  it("counts a kill but gives no gold, no XP gem and no drop roll, and queues the split", () => {
    const scene = createKillProbe(0)

    scene.onEnemyKilled(splitter)

    expect(scene.kills).toBe(1)
    expect(scene.runGold).toBe(0)
    expect(scene.xpSystem.spawnGem).not.toHaveBeenCalled()
    expect(scene.gearDrops.tryDropFromEnemy).not.toHaveBeenCalled()
    expect(scene.abilities.queueSplit).toHaveBeenCalledWith(50, 60, 400, 5, 6)
    expect(splitter.die).toHaveBeenCalled()
  })

  it("reports no XP in run:enemy-killed for a splitter, and the XP for a copy", () => {
    const killedSpy = spyOnBridge("run:enemy-killed")
    createKillProbe(0).onEnemyKilled(splitter)
    expect(killedSpy).toHaveBeenLastCalledWith({ x: 50, y: 60, xp: 0 })
    createKillProbe(0).onEnemyKilled({ ...splitter, archetypeId: "splitterCopy", xpValue: 3 })
    expect(killedSpy).toHaveBeenLastCalledWith({ x: 50, y: 60, xp: 3 })
  })

  // Feature 037 Revision 2 (FR-021): the copy's gold goes to the purse, not to runGold at the kill.
  it("adds a copy's own gold and XP share, and never splits again", () => {
    const scene = createKillProbe(0)

    scene.onEnemyKilled({ ...splitter, archetypeId: "splitterCopy", xpValue: 3, goldValue: 2 })

    expect(scene.kills).toBe(1)
    expect(scene.killPurse.gold).toBe(goldForKill(2, 1, STAGE_TIME_MS, 0))
    expect(scene.runGold).toBe(0)
    expect(scene.xpSystem.spawnGem).toHaveBeenCalledWith(50, 60, 3)
    expect(scene.abilities.queueSplit).not.toHaveBeenCalled()
  })

  it("a regular kill queues no split", () => {
    const scene = createKillProbe(0)
    scene.onEnemyKilled({ ...splitter, archetypeId: "grunt" })
    expect(scene.abilities.queueSplit).not.toHaveBeenCalled()
  })

  it("a boss start clears the bolts and the split queue", () => {
    const scene = createKillProbe(0)

    scene.handleBossStart(1)

    expect(scene.bolts.clearAll).toHaveBeenCalledTimes(1)
    expect(scene.abilities.clear).toHaveBeenCalledTimes(1)
  })
})

describe("RunScene run counters (feature 015 T027)", () => {
  type CounterProbe = {
    kills: number
    runGold: number
    counterEmitElapsedMs: number
    lastEmittedKills: number
    lastEmittedGold: number
    tickRunCounters: (deltaMs: number) => void
    broadcastRunCounters: () => void
  }
  const createCounterProbe = (): CounterProbe => {
    const scene = Object.create(RunScene.prototype) as CounterProbe
    scene.kills = 0
    scene.runGold = 0
    scene.counterEmitElapsedMs = 0
    scene.lastEmittedKills = 0
    scene.lastEmittedGold = 0
    return scene
  }

  it("emits at most every 100 ms and only when a value changed", () => {
    const countersSpy = spyOnBridge("run:run-counters")
    const scene = createCounterProbe()

    scene.tickRunCounters(16)
    expect(countersSpy).not.toHaveBeenCalled()

    scene.kills = 3
    scene.runGold = 12
    scene.tickRunCounters(50)
    expect(countersSpy).not.toHaveBeenCalled()

    scene.tickRunCounters(50)
    expect(countersSpy).toHaveBeenCalledTimes(1)
    expect(countersSpy).toHaveBeenLastCalledWith({ kills: 3, killGold: 12 })

    scene.tickRunCounters(200)
    scene.tickRunCounters(200)
    expect(countersSpy).toHaveBeenCalledTimes(1)

    scene.kills = 4
    scene.tickRunCounters(100)
    expect(countersSpy).toHaveBeenCalledTimes(2)
    expect(countersSpy).toHaveBeenLastCalledWith({ kills: 4, killGold: 12 })
  })

  it("broadcasts the current values at once, restored ones on a resume and zeros on a fresh run", () => {
    const countersSpy = spyOnBridge("run:run-counters")
    const fresh = createCounterProbe()
    fresh.broadcastRunCounters()
    expect(countersSpy).toHaveBeenLastCalledWith({ kills: 0, killGold: 0 })

    const resumed = createCounterProbe()
    resumed.kills = 41
    resumed.runGold = 230
    resumed.broadcastRunCounters()
    expect(countersSpy).toHaveBeenLastCalledWith({ kills: 41, killGold: 230 })

    // Nothing changed since the broadcast, so the next tick emits nothing.
    countersSpy.mockClear()
    resumed.tickRunCounters(500)
    expect(countersSpy).not.toHaveBeenCalled()
  })

  it("never counts the enemies a boss start vanishes (the counters stay put)", () => {
    const scene = createKillProbe(0)
    scene.handleBossStart(1)
    expect(scene.kills).toBe(0)
    expect(scene.runGold).toBe(0)
  })
})

// Feature 015 T027 review W2 (FR-032, US5 AS4): the final boss's kill reaches the HUD even though the
// frame loop leaves the normal path once the victory collection starts. Feature 037 Revision 2: its
// gold now reaches the HUD with its coin pile (the collect frames update the coins) or in the
// collector's finish(), which counts the piles still alive and the purse.
describe("RunScene counters at victory", () => {
  type VictoryProbe = {
    kills: number
    runGold: number
    runEnded: boolean
    counterEmitElapsedMs: number
    lastEmittedKills: number
    lastEmittedGold: number
    input$: { readVector: () => { x: number; y: number } }
    vectorScratch: { x: number; y: number }
    player: { move: ReturnType<typeof vi.fn> }
    gearDrops: { update: ReturnType<typeof vi.fn> }
    killCoins: { update: ReturnType<typeof vi.fn> } // feature 037 Revision 2
    killPurse: KillCoinPurse
    damageNumbers: { update: ReturnType<typeof vi.fn> } // feature 027
    bolts: { clearAll: ReturnType<typeof vi.fn> }
    bossDir: { update: ReturnType<typeof vi.fn> }
    victoryCollector: {
      update: ReturnType<typeof vi.fn>
      begin: ReturnType<typeof vi.fn>
      isCollecting: boolean
    }
    stageDir: { stop: ReturnType<typeof vi.fn> }
    arena: { open: ReturnType<typeof vi.fn> }
    skillChests: { clear: ReturnType<typeof vi.fn> }
    healPickups: HealPickupsStub // feature 043
    specialSkills: {
      disable: ReturnType<typeof vi.fn>
      clear: ReturnType<typeof vi.fn>
      destroy: ReturnType<typeof vi.fn>
    }
    projectiles: { releaseAll: ReturnType<typeof vi.fn> }
    activeSkills: { clear: ReturnType<typeof vi.fn> }
    // Feature 039 T005: the collect frame steps the world on the frame time first.
    physics: {
      world: {
        isPaused: boolean
        update: ReturnType<typeof vi.fn>
        step: ReturnType<typeof vi.fn>
      }
    }
    physicsSlicesScratch: { count: number; sliceMs: number }
    handleVictory: () => void
    updateVictoryCollect: (time: number, delta: number) => void
  }
  const createVictoryProbe = (): VictoryProbe => {
    const scene = Object.create(RunScene.prototype) as VictoryProbe
    scene.kills = 120
    scene.runGold = 900
    scene.runEnded = false
    scene.counterEmitElapsedMs = 0
    scene.lastEmittedKills = 119
    scene.lastEmittedGold = 880
    scene.input$ = { readVector: () => ({ x: 0, y: 0 }) }
    scene.vectorScratch = { x: 0, y: 0 }
    scene.player = { move: vi.fn() }
    scene.gearDrops = { update: vi.fn() }
    scene.killCoins = { update: vi.fn() }
    scene.killPurse = createKillCoinPurse()
    scene.damageNumbers = { update: vi.fn() }
    scene.bossDir = { update: vi.fn() }
    scene.victoryCollector = { update: vi.fn(), begin: vi.fn(), isCollecting: false }
    scene.stageDir = { stop: vi.fn() }
    // Feature 016: the victory clears the bolts in flight.
    scene.bolts = { clearAll: vi.fn() }
    scene.arena = { open: vi.fn() }
    scene.specialSkills = { disable: vi.fn(), clear: vi.fn(), destroy: vi.fn() } // feature 027
    scene.projectiles = { releaseAll: vi.fn() }
    scene.activeSkills = { clear: vi.fn() }
    scene.skillChests = { clear: vi.fn() }
    scene.healPickups = createHealPickupsStub()
    scene.physics = { world: { isPaused: false, update: vi.fn(), step: vi.fn() } }
    scene.physicsSlicesScratch = { count: 0, sliceMs: 0 }
    return scene
  }

  it("broadcasts the kills and gold when the victory collection starts", () => {
    const countersSpy = spyOnBridge("run:run-counters")
    const scene = createVictoryProbe()

    scene.handleVictory()

    expect(scene.victoryCollector.begin).toHaveBeenCalledTimes(1)
    expect(countersSpy).toHaveBeenLastCalledWith({ kills: 120, killGold: 900 })
  })

  // Feature 027 T004: the victory clears the active skill (it does not destroy it; shutdown does).
  it("clears the active skill when the victory collection starts", () => {
    const scene = createVictoryProbe()

    scene.handleVictory()

    expect(scene.specialSkills.clear).toHaveBeenCalledTimes(1)
    expect(scene.specialSkills.destroy).not.toHaveBeenCalled()
    // Feature 028: the active skills are cleared with it.
    expect(scene.activeSkills.clear).toHaveBeenCalledTimes(1)
    // A skill chest still on the ground is dropped with the run.
    expect(scene.skillChests.clear).toHaveBeenCalledTimes(1)
    // Feature 043 (FR-016): so is healing on the ground.
    expect(scene.healPickups.clear).toHaveBeenCalledTimes(1)
  })

  // Feature 043 (FR-016): the collect frames still pull gems and coins in, and never eat or drop
  // healing (healing on the ground is cleared, not pulled).
  it("clears healing at the victory while the collect frame still moves gear and coins", () => {
    const scene = createVictoryProbe()

    scene.handleVictory()
    scene.updateVictoryCollect(0, 16)

    expect(scene.healPickups.clear).toHaveBeenCalledTimes(1)
    expect(scene.gearDrops.update).toHaveBeenCalledTimes(1)
    expect(scene.killCoins.update).toHaveBeenCalledTimes(1)
    expect(scene.healPickups.updateTouch).not.toHaveBeenCalled()
    expect(scene.healPickups.updateSchedule).not.toHaveBeenCalled()
  })

  it("keeps the throttled counters ticking during the collection", () => {
    const countersSpy = spyOnBridge("run:run-counters")
    const scene = createVictoryProbe()

    scene.updateVictoryCollect(0, 60)
    expect(countersSpy).not.toHaveBeenCalled()
    scene.updateVictoryCollect(0, 60)

    expect(countersSpy).toHaveBeenCalledTimes(1)
    expect(countersSpy).toHaveBeenLastCalledWith({ kills: 120, killGold: 900 })
  })

  // Feature 037 Revision 2 T020 (research R14): the coins fly in the collect frames, and a pile that
  // arrives in a frame is in that frame's counters (the coins update before tickRunCounters).
  it("updates the kill coins with the raw delta before the counters tick", () => {
    const countersSpy = spyOnBridge("run:run-counters")
    const scene = createVictoryProbe()
    scene.killCoins.update.mockImplementation(() => {
      scene.runGold += 50
    })

    scene.updateVictoryCollect(0, 60)
    scene.updateVictoryCollect(0, 60)

    expect(scene.killCoins.update).toHaveBeenCalledTimes(2)
    expect(scene.killCoins.update).toHaveBeenCalledWith(60)
    expect(countersSpy).toHaveBeenLastCalledWith({ kills: 120, killGold: 1000 })
    expect(scene.killCoins.update.mock.invocationCallOrder[1]).toBeLessThan(
      scene.victoryCollector.update.mock.invocationCallOrder[1]
    )
  })
})

// Feature 015 T032 (research R14; FR-047a): the dev speed multiplies the simulation delta only.
describe("RunScene debug speed", () => {
  type SpeedProbe = {
    bolts: { update: ReturnType<typeof vi.fn> }
    abilities: { update: ReturnType<typeof vi.fn> }
    isActive: boolean
    waitingForStart: boolean
    runEnded: boolean
    runElapsedMs: number
    debugSpeed: number
    lastHpEmit: number
    lastCombatEmit: number
    healEmitPending: boolean
    healEmitCooldownMs: number
    playerHurtCooldownMs: number
    counterEmitElapsedMs: number
    lastEmittedKills: number
    lastEmittedGold: number
    kills: number
    runGold: number
    touchWindow: { windowMs: number }
    heartbeatTimer: { destroy: ReturnType<typeof vi.fn> } | null
    saveHeartbeatSnapshot: () => void
    input$: { readVector: () => { x: number; y: number } }
    vectorScratch: { x: number; y: number }
    victoryCollector: { isCollecting: boolean; update?: ReturnType<typeof vi.fn> }
    specialSkills: { update: ReturnType<typeof vi.fn> }
    // feature 027: the labels step in every frame branch
    damageNumbers: { update: ReturnType<typeof vi.fn> }
    player: {
      hp: number
      move: ReturnType<typeof vi.fn>
      getWorldPosition: () => { x: number; y: number }
    }
    arena: { constrain: ReturnType<typeof vi.fn> }
    bossDir: { allBosses: never[]; update: ReturnType<typeof vi.fn> }
    enemies: { update: ReturnType<typeof vi.fn> }
    corpses: { update: ReturnType<typeof vi.fn> } // feature 034
    projectiles: { update: ReturnType<typeof vi.fn> }
    basicAttack: { update: ReturnType<typeof vi.fn> }
    lightning: { update: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> } | null
    hitSparks: { update: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> } | null
    swordSlashes: { update: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> } | null
    activeSkills: { update: ReturnType<typeof vi.fn> }
    skillChests: { update: ReturnType<typeof vi.fn> }
    healPickups: HealPickupsStub // feature 043
    cameras: ReturnType<typeof createCamerasStub>
    xpSystem: { update: ReturnType<typeof vi.fn> }
    killCoins: { update: ReturnType<typeof vi.fn> } // feature 037 Revision 2
    gearDrops: { update: ReturnType<typeof vi.fn> }
    stageDir: { update: ReturnType<typeof vi.fn> }
    // Feature 039 T005: RunScene steps the world itself (customUpdate), on the frame's game time.
    physics: {
      world: {
        isPaused: boolean
        update: ReturnType<typeof vi.fn>
        step: ReturnType<typeof vi.fn>
      }
    }
    physicsSlicesScratch: { count: number; sliceMs: number }
    time: { timeScale: number; addEvent: ReturnType<typeof vi.fn> }
    tweens: { timeScale: number }
    // Feature 039 T007: the Blink scale lives in the scene and reaches the sprite animations too.
    anims: { globalTimeScale: number }
    blinkScale: number
    dyingRemainingMs?: number
    applyDebugSpeed: (speed: number) => void
    update: (time: number, delta: number) => void
  }
  const createSpeedProbe = (): SpeedProbe => {
    const scene = Object.create(RunScene.prototype) as SpeedProbe
    scene.isActive = true
    scene.waitingForStart = false
    scene.runEnded = false
    scene.runElapsedMs = 0
    scene.debugSpeed = 1
    scene.lastHpEmit = 0
    scene.lastCombatEmit = 0
    scene.healEmitPending = false
    scene.healEmitCooldownMs = 0
    scene.playerHurtCooldownMs = 0
    scene.counterEmitElapsedMs = 0
    scene.lastEmittedKills = 0
    scene.lastEmittedGold = 0
    scene.kills = 0
    scene.runGold = 0
    scene.touchWindow = { windowMs: 0 }
    scene.heartbeatTimer = { destroy: vi.fn() }
    scene.input$ = { readVector: () => ({ x: 0, y: 0 }) }
    scene.vectorScratch = { x: 0, y: 0 }
    scene.victoryCollector = { isCollecting: false }
    scene.specialSkills = { update: vi.fn() }
    scene.damageNumbers = { update: vi.fn() }
    scene.player = { hp: 10, move: vi.fn(), getWorldPosition: () => ({ x: 0, y: 0 }) }
    scene.arena = { constrain: vi.fn() }
    scene.bossDir = { allBosses: [], update: vi.fn() }
    scene.enemies = { update: vi.fn() }
    scene.corpses = { update: vi.fn() }
    // Feature 016: the scene ticks the bolts and the ability system after the enemies.
    scene.bolts = { update: vi.fn() }
    scene.abilities = { update: vi.fn() }
    scene.projectiles = { update: vi.fn() }
    scene.basicAttack = { update: vi.fn() }
    scene.activeSkills = { update: vi.fn() }
    scene.skillChests = { update: vi.fn() }
    scene.healPickups = createHealPickupsStub()
    scene.cameras = createCamerasStub()
    scene.xpSystem = { update: vi.fn() }
    scene.killCoins = { update: vi.fn() }
    scene.gearDrops = { update: vi.fn() }
    scene.stageDir = { update: vi.fn() }
    scene.physics = { world: { isPaused: false, update: vi.fn(), step: vi.fn() } }
    scene.physicsSlicesScratch = { count: 0, sliceMs: 0 }
    scene.time = { timeScale: 1, addEvent: vi.fn(() => ({ destroy: vi.fn() })) }
    scene.tweens = { timeScale: 1 }
    scene.anims = { globalTimeScale: 1 }
    scene.blinkScale = 1
    return scene
  }

  it("at x4 one 16 ms frame steps the simulation 64 ms, the run clock 16 ms, physics 64 ms", () => {
    const scene = createSpeedProbe()
    scene.applyDebugSpeed(4)

    scene.update(0, 16)

    expect(scene.stageDir.update).toHaveBeenCalledWith(64)
    expect(scene.enemies.update.mock.calls[0][0]).toBe(64)
    expect(scene.activeSkills.update).toHaveBeenCalledWith(64)
    // Feature 028: the skill chests tick once in the main update.
    expect(scene.skillChests.update).toHaveBeenCalledTimes(1)
    expect(scene.xpSystem.update).toHaveBeenCalledWith(64)
    // Feature 037 Revision 2: the kill coins step with the XP gems, on the effective delta.
    expect(scene.killCoins.update).toHaveBeenCalledWith(64)
    expect(scene.specialSkills.update).toHaveBeenCalledWith(64)
    expect(scene.runElapsedMs).toBe(16)
    // 039: physics steps on game time; Arcade's inverse timeScale is no longer used. 64 ms of game
    // time in four 16 ms slices: one world update, then three steps (in seconds).
    expect(scene.physics.world.update).toHaveBeenCalledTimes(1)
    expect(scene.physics.world.update).toHaveBeenCalledWith(0, 16)
    expect(scene.physics.world.step).toHaveBeenCalledTimes(3)
    expect(scene.physics.world.step).toHaveBeenCalledWith(16 / 1000)
    // 039 (research R4): the tweens and the sprite animations run on debugSpeed x blinkScale (4 x 1).
    expect(scene.time.timeScale).toBe(4)
    expect(scene.tweens.timeScale).toBe(4)
    expect(scene.anims.globalTimeScale).toBe(4)
  })

  // Feature 039 T007 (research R3, R4; inventory 02 #4): one Blink scale, the scene's own, for the
  // game time. Bosses are physics bodies with full velocity, so through the world step they crawl
  // at 0.2x like the enemies.
  it("hands the Blink-scaled game time to the world step, the bosses and the enemies alike", () => {
    const scene = createSpeedProbe()
    scene.blinkScale = 0.2

    scene.update(0, 16)

    expect(scene.physics.world.update).toHaveBeenCalledWith(0, 3.2)
    expect(scene.bossDir.update).toHaveBeenCalledWith(3.2)
    expect(scene.enemies.update.mock.calls[0][0]).toBe(3.2)
    expect(scene.stageDir.update).toHaveBeenCalledWith(3.2)
    // The skill's own timers stay on the unslowed run time.
    expect(scene.specialSkills.update).toHaveBeenCalledWith(16)
  })

  it("keeps the Blink scale on the tweens and the sprite animations when the dev speed changes", () => {
    const scene = createSpeedProbe()
    scene.blinkScale = 0.5

    scene.applyDebugSpeed(4)

    expect(scene.tweens.timeScale).toBe(2)
    expect(scene.anims.globalTimeScale).toBe(2)
    expect(scene.time.timeScale).toBe(4)
  })

  it("keeps the heartbeat on real time and goes back to x1", () => {
    const scene = createSpeedProbe()
    const firstTimer = scene.heartbeatTimer
    scene.applyDebugSpeed(2)
    expect(firstTimer?.destroy).toHaveBeenCalledTimes(1)
    expect(scene.time.addEvent.mock.calls[0][0].delay).toBe(6_000)

    scene.applyDebugSpeed(1)
    scene.update(0, 16)

    expect(scene.time.addEvent.mock.calls[1][0].delay).toBe(3_000)
    expect(scene.stageDir.update).toHaveBeenCalledWith(16)
    // 039: physics steps on game time; Arcade's inverse timeScale is no longer used. Back at x1 a
    // 16 ms frame is one 16 ms step.
    expect(scene.physics.world.update).toHaveBeenCalledTimes(1)
    expect(scene.physics.world.update).toHaveBeenCalledWith(0, 16)
    expect(scene.physics.world.step).not.toHaveBeenCalled()
  })

  // Feature 039 T005 (research R2; FR-005, FR-007): physics steps in the frame, on the same game time
  // as the systems, before the hero moves (where Arcade's own UPDATE step used to run).
  it("steps physics on the Blink-scaled game time: 16 ms at a Blink scale of 0.2 is 3.2 ms", () => {
    const scene = createSpeedProbe()
    scene.blinkScale = 0.2

    scene.update(500, 16)

    expect(scene.physics.world.update).toHaveBeenCalledTimes(1)
    expect(scene.physics.world.update).toHaveBeenCalledWith(500, 3.2)
    expect(scene.physics.world.step).not.toHaveBeenCalled()
  })

  it("steps the world before the hero moves and before the systems tick", () => {
    const scene = createSpeedProbe()

    scene.update(0, 16)

    const worldStepAt = scene.physics.world.update.mock.invocationCallOrder[0]
    expect(worldStepAt).toBeLessThan(scene.player.move.mock.invocationCallOrder[0])
    expect(worldStepAt).toBeLessThan(scene.enemies.update.mock.invocationCallOrder[0])
  })

  it("makes no world call in a dying frame", () => {
    const scene = createSpeedProbe()
    scene.dyingRemainingMs = 500

    scene.update(0, 16)

    expect(scene.player.move).toHaveBeenCalledTimes(1)
    expect(scene.physics.world.update).not.toHaveBeenCalled()
    expect(scene.physics.world.step).not.toHaveBeenCalled()
  })

  it("makes no world call while the scene does not run the frame", () => {
    const scene = createSpeedProbe()

    scene.waitingForStart = true
    scene.update(0, 16)
    scene.waitingForStart = false
    scene.runEnded = true
    scene.update(0, 16)
    scene.runEnded = false
    scene.isActive = false
    scene.update(0, 16)

    expect(scene.physics.world.update).not.toHaveBeenCalled()
    expect(scene.physics.world.step).not.toHaveBeenCalled()
  })

  it("steps the victory-collect frame on the capped frame time, without dev speed or Blink, before the hero moves", () => {
    const scene = createSpeedProbe()
    scene.applyDebugSpeed(4)
    scene.blinkScale = 0.2
    scene.victoryCollector = { isCollecting: true, update: vi.fn() }

    scene.update(700, 250)

    // 100 ms (the cap) in five 20 ms slices.
    expect(scene.physics.world.update).toHaveBeenCalledTimes(1)
    expect(scene.physics.world.update).toHaveBeenCalledWith(700, 20)
    expect(scene.physics.world.step).toHaveBeenCalledTimes(4)
    expect(scene.physics.world.step).toHaveBeenCalledWith(20 / 1000)
    expect(scene.physics.world.update.mock.invocationCallOrder[0]).toBeLessThan(
      scene.player.move.mock.invocationCallOrder[0]
    )
  })

  // Research R2, "One order change": a projectile that kills the last boss calls handleVictory()
  // from an overlap callback inside the step; the rest of that frame still runs, as for a melee kill.
  it("survives a victory begun inside the physics step: no death and no throw in that frame", () => {
    const endedSpy = spyOnBridge("run:ended")
    const scene = createSpeedProbe()
    const collector = {
      isCollecting: false,
      update: vi.fn(),
      begin: vi.fn(() => {
        collector.isCollecting = true
      }),
    }
    Object.assign(scene, {
      victoryCollector: collector,
      stageDir: { update: vi.fn(), stop: vi.fn() },
      arena: { constrain: vi.fn(), open: vi.fn() },
      bolts: { update: vi.fn(), clearAll: vi.fn() },
      specialSkills: { update: vi.fn(), disable: vi.fn(), clear: vi.fn() },
      basicAttack: { update: vi.fn(), disable: vi.fn() },
      projectiles: { update: vi.fn(), releaseAll: vi.fn() },
      activeSkills: { update: vi.fn(), clear: vi.fn() },
      skillChests: { update: vi.fn(), clear: vi.fn() },
      healPickups: createHealPickupsStub(), // feature 043
      cameras: createCamerasStub(),
    })
    const victoryProbe = scene as SpeedProbe & { handleVictory: () => void; runEnded: boolean }
    scene.physics.world.update.mockImplementation(() => victoryProbe.handleVictory())
    scene.applyDebugSpeed(4)

    expect(() => scene.update(0, 16)).not.toThrow()

    expect(collector.begin).toHaveBeenCalledTimes(1)
    expect(endedSpy).not.toHaveBeenCalled()
    expect(victoryProbe.runEnded).toBe(false)
    // The remaining slices of that frame still run (64 ms at x4: one update, three steps).
    expect(scene.physics.world.step).toHaveBeenCalledTimes(3)
  })
  // Feature 039 T003 (FR-001, FR-002): one frame advances by the real frame time, capped at 100 ms.
  it("caps a 250 ms frame at 100 ms for the frame-time systems and at 100 x speed for the run-time ones", () => {
    const scene = createSpeedProbe()
    scene.applyDebugSpeed(2)

    scene.update(0, 250)

    expect(scene.runElapsedMs).toBe(100)
    expect(scene.damageNumbers.update).toHaveBeenCalledWith(100)
    expect(scene.stageDir.update).toHaveBeenCalledWith(200)
    expect(scene.enemies.update.mock.calls[0][0]).toBe(200)
  })

  it("hands a 16 ms frame to the systems unchanged", () => {
    const scene = createSpeedProbe()

    scene.update(0, 16)

    expect(scene.runElapsedMs).toBe(16)
    expect(scene.damageNumbers.update).toHaveBeenCalledWith(16)
    expect(scene.stageDir.update).toHaveBeenCalledWith(16)
  })

  it("hands the victory-collect frame 100 ms from a 250 ms frame", () => {
    const scene = createSpeedProbe()
    const collector = { isCollecting: true, update: vi.fn() }
    scene.victoryCollector = collector

    scene.update(0, 250)

    expect(collector.update).toHaveBeenCalledWith(100)
    expect(scene.gearDrops.update).toHaveBeenCalledWith(100)
    expect(scene.killCoins.update).toHaveBeenCalledWith(100)
    expect(scene.bossDir.update).toHaveBeenCalledWith(100)
    expect(scene.player.move.mock.calls[0][1]).toBe(100)
  })

  // Feature 034 T006 (research R2; FR-011): the corpses tick where the enemies tick, on the same delta.
  it("ticks the corpses once with the effective delta, like the enemies", () => {
    const scene = createSpeedProbe()
    scene.applyDebugSpeed(4)
    scene.blinkScale = 0.5

    scene.update(0, 16)

    // 16 ms x dev speed 4 x Void Blink time scale 0.5
    expect(scene.corpses.update).toHaveBeenCalledTimes(1)
    expect(scene.corpses.update).toHaveBeenCalledWith(32)
    expect(scene.enemies.update.mock.calls[0][0]).toBe(32)
  })

  it("does not tick the corpses when the scene does not run the frame", () => {
    const scene = createSpeedProbe()

    scene.waitingForStart = true
    scene.update(0, 16)
    scene.waitingForStart = false
    scene.runEnded = true
    scene.update(0, 16)
    scene.runEnded = false
    scene.isActive = false
    scene.update(0, 16)

    expect(scene.corpses.update).not.toHaveBeenCalled()
    expect(scene.enemies.update).not.toHaveBeenCalled()
  })

  // Feature 018 T011 (research R3; FR-015): the lightning effects follow the game's clock.
  it("ticks the lightning effects with the effective delta, before the basic attack", () => {
    const scene = createSpeedProbe()
    scene.lightning = { update: vi.fn(), clear: vi.fn() }
    scene.applyDebugSpeed(4)
    scene.blinkScale = 0.5

    scene.update(0, 16)

    // 16 ms x dev speed 4 x Void Blink time scale 0.5
    expect(scene.lightning.update).toHaveBeenCalledTimes(1)
    expect(scene.lightning.update).toHaveBeenCalledWith(32)
    expect(scene.basicAttack.update).toHaveBeenCalledWith(32)
    expect(scene.lightning.update.mock.invocationCallOrder[0]).toBeLessThan(
      scene.basicAttack.update.mock.invocationCallOrder[0]
    )
    // T020: the beam follows the staff, so the hero moves first
    expect(scene.player.move.mock.invocationCallOrder[0]).toBeLessThan(
      scene.lightning.update.mock.invocationCallOrder[0]
    )
  })

  // Feature 027 T003: the damage numbers step with the raw frame delta (not the dev speed, not the
  // Blink time scale), the clock their tweens ran on.
  it("steps the damage numbers with the raw delta in the main update", () => {
    const scene = createSpeedProbe()
    scene.applyDebugSpeed(4)
    scene.blinkScale = 0.5

    scene.update(0, 16)

    expect(scene.damageNumbers.update).toHaveBeenCalledTimes(1)
    expect(scene.damageNumbers.update).toHaveBeenCalledWith(16)
  })

  it("does not tick the lightning effects when the scene does not run the frame", () => {
    const scene = createSpeedProbe()
    scene.lightning = { update: vi.fn(), clear: vi.fn() }

    scene.waitingForStart = true
    scene.update(0, 16)
    scene.waitingForStart = false
    scene.runEnded = true
    scene.update(0, 16)
    scene.runEnded = false
    scene.isActive = false
    scene.update(0, 16)

    expect(scene.lightning.update).not.toHaveBeenCalled()
  })

  // Feature 019 T015 (contracts/hit-sparks.md "RunScene wiring"): the hit sparks follow the game's clock.
  it("ticks the hit sparks with the effective delta", () => {
    const scene = createSpeedProbe()
    scene.hitSparks = { update: vi.fn(), clear: vi.fn() }
    scene.applyDebugSpeed(4)
    scene.blinkScale = 0.5

    scene.update(0, 16)

    // 16 ms x dev speed 4 x Void Blink time scale 0.5
    expect(scene.hitSparks.update).toHaveBeenCalledTimes(1)
    expect(scene.hitSparks.update).toHaveBeenCalledWith(32)
  })

  it("does not tick the hit sparks when the scene does not run the frame", () => {
    const scene = createSpeedProbe()
    scene.hitSparks = { update: vi.fn(), clear: vi.fn() }

    scene.waitingForStart = true
    scene.update(0, 16)
    scene.waitingForStart = false
    scene.runEnded = true
    scene.update(0, 16)
    scene.runEnded = false
    scene.isActive = false
    scene.update(0, 16)

    expect(scene.hitSparks.update).not.toHaveBeenCalled()
  })

  // Feature 023 T010 (contracts/sword-slash.md "RunScene wiring"): the sword's slash follows the
  // game's clock, like the hit sparks.
  it("ticks the sword slashes with the effective delta", () => {
    const scene = createSpeedProbe()
    scene.swordSlashes = { update: vi.fn(), clear: vi.fn() }
    scene.applyDebugSpeed(4)
    scene.blinkScale = 0.5

    scene.update(0, 16)

    // 16 ms x dev speed 4 x Void Blink time scale 0.5
    expect(scene.swordSlashes.update).toHaveBeenCalledTimes(1)
    expect(scene.swordSlashes.update).toHaveBeenCalledWith(32)
  })

  it("does not tick the sword slashes when the scene does not run the frame", () => {
    const scene = createSpeedProbe()
    scene.swordSlashes = { update: vi.fn(), clear: vi.fn() }

    scene.waitingForStart = true
    scene.update(0, 16)
    scene.waitingForStart = false
    scene.runEnded = true
    scene.update(0, 16)
    scene.runEnded = false
    scene.isActive = false
    scene.update(0, 16)

    expect(scene.swordSlashes.update).not.toHaveBeenCalled()
  })

  // Feature 016 T027 and T030 (research R13; FR-029, FR-030): run:dev-combat goes out once a second
  // under DEV, and never in a production build.
  describe("run:dev-combat", () => {
    afterEach(() => {
      vi.unstubAllEnvs()
    })

    const runOneSecond = (scene: SpeedProbe): void => {
      for (let frame = 0; frame < 63; frame++) scene.update(0, 16)
    }
    const createCombatProbe = (): SpeedProbe => {
      const scene = createSpeedProbe()
      const withStats = scene as SpeedProbe & {
        devCombat: DevCombatStats | null
        devCombatElapsedMs: number
        stageDir: { update: ReturnType<typeof vi.fn>; stageTimeMs: number }
        bolts: { update: ReturnType<typeof vi.fn>; aliveCount: number }
      }
      withStats.devCombat = new DevCombatStats()
      withStats.devCombatElapsedMs = 0
      withStats.stageDir.stageTimeMs = 5_000
      withStats.bolts.aliveCount = 42
      // After a second the frame also sends run:combat-stats, which reads these.
      const withCounts = scene as unknown as {
        game: { loop: { actualFps: number } }
        enemies: { update: ReturnType<typeof vi.fn>; countAlive: () => number }
        projectiles: { update: ReturnType<typeof vi.fn>; countAlive: () => number }
      }
      withCounts.game = { loop: { actualFps: 60 } }
      withCounts.enemies.countAlive = () => 0
      withCounts.projectiles.countAlive = () => 0
      return scene
    }

    it("is emitted once a second with the bolts alive while the run is active (DEV)", () => {
      vi.stubEnv("DEV", true)
      const scene = createCombatProbe()
      const combatSpy = spyOnBridge("run:dev-combat")

      runOneSecond(scene)

      expect(combatSpy).toHaveBeenCalledTimes(1)
      expect(combatSpy.mock.calls[0][0]).toMatchObject({ boltsAlive: 42, killsPerMinute: 0 })
      runOneSecond(scene)
      expect(combatSpy).toHaveBeenCalledTimes(2)
    })

    it("is not emitted in a production build, even over a simulated second", () => {
      vi.stubEnv("DEV", false)
      const scene = createCombatProbe()
      const combatSpy = spyOnBridge("run:dev-combat")

      runOneSecond(scene)

      expect(combatSpy).not.toHaveBeenCalled()
    })

    it("is not emitted when no stats were created (a production scene never creates them)", () => {
      vi.stubEnv("DEV", true)
      const scene = createCombatProbe() as unknown as { devCombat: DevCombatStats | null }
      scene.devCombat = null
      const combatSpy = spyOnBridge("run:dev-combat")

      runOneSecond(scene as unknown as SpeedProbe)

      expect(combatSpy).not.toHaveBeenCalled()
    })
  })
})

// Feature 016 T026 rewrite: `stageDir.spawnDebugType(count)` is now `spawnDebugType("grunt", count)`.
// Reason: the director method was generalized (research R13); the scene guards these three cases
// pin (live run only, positive whole count) are unchanged.
describe("RunScene debug crowd (feature 015 T026)", () => {
  type CrowdProbe = {
    waitingForStart: boolean
    runEnded: boolean
    stageDir: { spawnDebugType: ReturnType<typeof vi.fn> }
    spawnDebugCrowd: (count: number) => void
  }
  const createCrowdProbe = (): CrowdProbe => {
    const scene = Object.create(RunScene.prototype) as CrowdProbe
    scene.waitingForStart = false
    scene.runEnded = false
    scene.stageDir = { spawnDebugType: vi.fn() }
    return scene
  }

  it("asks the stage director for count grunts while the run is live", () => {
    const scene = createCrowdProbe()

    scene.spawnDebugCrowd(300)

    expect(scene.stageDir.spawnDebugType).toHaveBeenCalledWith("grunt", 300)
  })

  it("does nothing before the run starts or after it ended", () => {
    const waiting = createCrowdProbe()
    waiting.waitingForStart = true
    waiting.spawnDebugCrowd(10)
    const ended = createCrowdProbe()
    ended.runEnded = true
    ended.spawnDebugCrowd(10)

    expect(waiting.stageDir.spawnDebugType).not.toHaveBeenCalled()
    expect(ended.stageDir.spawnDebugType).not.toHaveBeenCalled()
  })

  it("ignores a count that is not a positive whole number", () => {
    const scene = createCrowdProbe()
    scene.spawnDebugCrowd(0)
    scene.spawnDebugCrowd(-5)
    scene.spawnDebugCrowd(Number.NaN)
    expect(scene.stageDir.spawnDebugType).not.toHaveBeenCalled()
  })
})

describe("RunScene boss phase wiring (feature 015)", () => {
  it("on a boss start: closes the arena on the hero and spawns the boss inside it", () => {
    const scene = createKillProbe(0)
    scene.arena.centreX = 10
    scene.arena.centreY = 20

    scene.handleBossStart(2)

    expect(scene.enemies.vanishAll).toHaveBeenCalledTimes(1)
    expect(scene.arena.close).toHaveBeenCalledWith(10, 20)
    expect(scene.bossDir.setStageTime).toHaveBeenCalledWith(STAGE_TIME_MS)
    expect(scene.bossDir.spawnBoss).toHaveBeenCalledTimes(1)
    const [bossIndex, bossX, bossY] = scene.bossDir.spawnBoss.mock.calls[0]
    expect(bossIndex).toBe(2)
    // The boss stands 0.7 radius from the hero.
    expect(Math.hypot(bossX - 10, bossY - 20)).toBeCloseTo(280)
  })

  // Feature 043 T012 (research R8; FR-024): the boss starts inside the visible view.
  it("on a boss start: places the boss inside the camera's view, as bossSpawnPoint gives", () => {
    const scene = createKillProbe(0)
    scene.arena.centreX = 10
    scene.arena.centreY = 20

    scene.handleBossStart(1)

    const [, bossX, bossY] = scene.bossDir.spawnBoss.mock.calls[0]
    const expected = { x: 0, y: 0 }
    bossSpawnPoint(10, 20, 10, 20, ARENA_RADIUS_PX, KILL_PROBE_VIEW, expected)
    expect({ x: bossX, y: bossY }).toEqual(expected)
    // The hero stands on the arena centre: today's point (280 px right) is off the phone view, so
    // the boss starts 280 px above the hero.
    expect(expected).toEqual({ x: 10, y: -260 })
    const inset = {
      left: KILL_PROBE_VIEW.left + BOSS_VIEW_INSET_PX,
      top: KILL_PROBE_VIEW.top + BOSS_VIEW_INSET_PX,
      right: KILL_PROBE_VIEW.right - BOSS_VIEW_INSET_PX,
      bottom: KILL_PROBE_VIEW.bottom - BOSS_VIEW_INSET_PX,
    }
    expect(isInView(bossX, bossY, inset)).toBe(true)
  })

  it("on a boss kill: stamps the chest time, opens the arena and tells the clock", () => {
    const scene = createKillProbe(0)
    const boss = { sprite: { x: BOSS_X, y: BOSS_Y }, xpValue: 5, goldValue: 3 }

    scene.onBossKilled(boss)

    expect(scene.bossDir.setStageTime).toHaveBeenCalledWith(STAGE_TIME_MS)
    expect(scene.bossDir.onBossKilled).toHaveBeenCalledWith(boss, BOSS_X, BOSS_Y)
    expect(scene.arena.open).toHaveBeenCalledTimes(1)
    expect(scene.stageDir.notifyBossKilled).toHaveBeenCalledTimes(1)
    expect(scene.arena.open.mock.invocationCallOrder[0]).toBeLessThan(
      scene.stageDir.notifyBossKilled.mock.invocationCallOrder[0]
    )
  })

  // Feature 028 T023 (FR-020): the boss index is read BEFORE notifyBossKilled() moves the clock on.
  it("on a boss kill: drops the skill chest of the boss that died, before the clock moves on", () => {
    const scene = createKillProbe(0)
    scene.stageDir.bossIndex = 2
    const boss = { sprite: { x: BOSS_X, y: BOSS_Y }, xpValue: 5, goldValue: 3 }
    scene.stageDir.notifyBossKilled.mockImplementation(() => {
      scene.stageDir.bossIndex = 3
    })

    scene.onBossKilled(boss)

    expect(scene.skillChests.dropForBoss).toHaveBeenCalledTimes(1)
    expect(scene.skillChests.dropForBoss).toHaveBeenCalledWith(2, BOSS_X, BOSS_Y)
    expect(scene.skillChests.dropForBoss.mock.invocationCallOrder[0]).toBeLessThan(
      scene.stageDir.notifyBossKilled.mock.invocationCallOrder[0]
    )
  })

  // Feature 043 T008 (FR-007, SC-005): bosses 1 and 2 drop an elixir beside the skill chest; boss 3,
  // a mini-boss and a regular enemy drop none.
  describe("the boss elixir (feature 043)", () => {
    const boss = { sprite: { x: BOSS_X, y: BOSS_Y }, xpValue: 5, goldValue: 3 }

    it.each([1, 2])(
      "boss %i drops one elixir, after the skill chest, with the hero position",
      (index) => {
        const scene = createKillProbe(0)
        scene.stageDir.bossIndex = index

        scene.onBossKilled(boss)

        expect(scene.healPickups.dropElixir).toHaveBeenCalledTimes(1)
        // The probe's hero stands at (10, 20).
        expect(scene.healPickups.dropElixir).toHaveBeenCalledWith(BOSS_X, BOSS_Y, 10, 20)
        expect(scene.skillChests.dropForBoss.mock.invocationCallOrder[0]).toBeLessThan(
          scene.healPickups.dropElixir.mock.invocationCallOrder[0]
        )
      }
    )

    it("boss 3 drops none", () => {
      const scene = createKillProbe(0)
      scene.stageDir.bossIndex = 3

      scene.onBossKilled(boss)

      expect(scene.healPickups.dropElixir).not.toHaveBeenCalled()
    })

    it("lands exactly one elixir at x - 48 with the real system and the hero elsewhere", () => {
      const scene = createKillProbe(0)
      const sceneStub = createSceneStub()
      scene.healPickups = new HealPickupSystem({
        scene: sceneStub as unknown as Phaser.Scene,
        schedule: [],
        runSeed: "0123456789abcdef0123456789abcdef",
        worldMin: -1500,
        worldMax: 1500,
        propBoxes: new Float32Array(0),
        overlapsObstacle: () => false,
        collectObjects: () => 0,
        onHealed: vi.fn(),
      }) as unknown as HealPickupsStub
      scene.stageDir.bossIndex = 1
      scene.player = { getWorldPosition: () => ({ x: 900, y: 900 }) }

      scene.onBossKilled(boss)

      const system = scene.healPickups as unknown as HealPickupSystem
      expect(system.snapshot()).toEqual([
        { type: "heal", kind: "elixir", x: BOSS_X - 48, y: BOSS_Y },
      ])
    })

    it("a mini-boss and a regular enemy drop none", () => {
      const scene = createKillProbe(0)
      const enemy = {
        sprite: { x: 0, y: 0 },
        xpValue: 1,
        goldValue: 1,
        isElite: false,
        die: vi.fn(),
      }

      scene.onEnemyKilled({ ...enemy, archetypeId: "elite", isElite: true })
      scene.onEnemyKilled({ ...enemy, archetypeId: "grunt" })

      expect(scene.healPickups.dropElixir).not.toHaveBeenCalled()
    })
  })
})

// Feature 015 T030 (research R12; FR-040, FR-041; US6 AS1-AS3): a resume restores a boss fight
// with the boss at its exact saved hp inside the saved arena, and never respawns a boss that died.
describe("RunScene resume into a boss fight (feature 015 T030)", () => {
  type ResumeProbe = {
    player: { getWorldPosition: () => { x: number; y: number } }
    arena: {
      restore: ReturnType<typeof vi.fn>
      open: ReturnType<typeof vi.fn>
      centreX: number
      centreY: number
    }
    enemies: { acquire: ReturnType<typeof vi.fn> }
    bossDir: {
      restoreBoss: ReturnType<typeof vi.fn>
      spawnBoss: ReturnType<typeof vi.fn>
      setStageTime: ReturnType<typeof vi.fn>
    }
    stageDir: { notifyBossKilled: ReturnType<typeof vi.fn> }
    bossPoint: { x: number; y: number }
    cameras: { main: { worldView: ViewRect } } // feature 043 T012
    restoreEnemies: (snapshot: unknown) => void
    resumeIntoVictory: (snapshot: unknown) => void
  }
  const createResumeProbe = (restored = true): ResumeProbe => {
    const scene = Object.create(RunScene.prototype) as ResumeProbe
    scene.player = { getWorldPosition: () => ({ x: 100, y: -60 }) }
    scene.arena = { restore: vi.fn(), open: vi.fn(), centreX: 120, centreY: -80 }
    scene.enemies = { acquire: vi.fn(() => null) }
    scene.bossDir = {
      restoreBoss: vi.fn(() => restored),
      spawnBoss: vi.fn(),
      setStageTime: vi.fn(),
    }
    scene.stageDir = { notifyBossKilled: vi.fn() }
    scene.bossPoint = { x: 0, y: 0 }
    // The resume runs before the first render: the camera's view has no size yet.
    scene.cameras = { main: { worldView: { left: 0, top: 0, right: 0, bottom: 0 } } }
    return scene
  }
  const bossFightSnapshot = (bossesKilled: number, bossIndex: 1 | 2 | 3 = 2) => ({
    stageTimeMs: 600_000,
    bossIndex,
    bossesKilled,
    phase: { kind: "bossFight", bossIndex, arenaX: 120, arenaY: -80 },
    heroPosition: { x: 100, y: -60 },
    enemies: [
      { archetypeId: "grunt", isElite: false, x: 1, y: 1, hp: 3 },
      { archetypeId: "boss", isElite: false, x: 150, y: -90, hp: 4_000 },
    ],
  })

  it("restores the arena at the saved centre and the boss at exactly the saved hp, and no regular enemy", () => {
    const scene = createResumeProbe()

    scene.restoreEnemies(bossFightSnapshot(1))

    expect(scene.arena.restore).toHaveBeenCalledWith(120, -80)
    expect(scene.bossDir.restoreBoss).toHaveBeenCalledWith(2, 150, -90, 4_000)
    expect(scene.bossDir.spawnBoss).not.toHaveBeenCalled()
    expect(scene.enemies.acquire).not.toHaveBeenCalled()
  })

  it("spawns the boss fresh when the saved boss entry is missing or unusable", () => {
    const missing = createResumeProbe()
    const noBoss = { ...bossFightSnapshot(1), enemies: [] }
    missing.restoreEnemies(noBoss)
    expect(missing.bossDir.spawnBoss).toHaveBeenCalledTimes(1)
    expect(missing.bossDir.spawnBoss.mock.calls[0][0]).toBe(2)

    const unusable = createResumeProbe(false)
    unusable.restoreEnemies(bossFightSnapshot(1))
    expect(unusable.bossDir.spawnBoss).toHaveBeenCalledTimes(1)
  })

  // Feature 043 T012 (research R8; FR-024): before the first render the camera's view has no size;
  // the fresh boss then starts inside the 390 x 844 stand-in view centred on the hero.
  it("spawns a fresh boss inside the stand-in phone view when the camera has not rendered yet", () => {
    const scene = createResumeProbe()
    scene.restoreEnemies({ ...bossFightSnapshot(1), enemies: [] })
    const [, bossX, bossY] = scene.bossDir.spawnBoss.mock.calls[0]
    const expected = { x: 0, y: 0 }
    const zero: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
    bossSpawnPoint(100, -60, 120, -80, ARENA_RADIUS_PX, zero, expected)
    expect({ x: bossX, y: bossY }).toEqual(expected)
    // Hero (100, -60): the phone view around him, shrunk by 48 px, is -47..247 x -434..314.
    expect(expected).toEqual({ x: 100, y: -340 })
  })

  it("restores no boss when the fight's boss already died (boss 3 killed, victory pending)", () => {
    const scene = createResumeProbe()

    scene.restoreEnemies(bossFightSnapshot(3, 3))

    expect(scene.bossDir.restoreBoss).not.toHaveBeenCalled()
    expect(scene.bossDir.spawnBoss).not.toHaveBeenCalled()
    expect(scene.arena.restore).not.toHaveBeenCalled()
  })

  it("goes straight to victory when the fight's boss already died", () => {
    const scene = createResumeProbe()

    scene.resumeIntoVictory(bossFightSnapshot(3, 3))

    expect(scene.arena.open).toHaveBeenCalledTimes(1)
    expect(scene.stageDir.notifyBossKilled).toHaveBeenCalledTimes(1)
  })

  it("treats a jumped final fight with no saved boss as victory, and spawns no boss", () => {
    const scene = createResumeProbe()
    const jumped = {
      ...bossFightSnapshot(0, 3),
      enemies: [{ archetypeId: "grunt", isElite: false, x: 1, y: 1, hp: 3 }],
    }

    scene.restoreEnemies(jumped)
    scene.resumeIntoVictory(jumped)

    expect(scene.bossDir.spawnBoss).not.toHaveBeenCalled()
    expect(scene.arena.open).toHaveBeenCalledTimes(1)
    expect(scene.stageDir.notifyBossKilled).toHaveBeenCalledTimes(1)
  })

  it("does not treat a missing boss as dead before the final fight", () => {
    const scene = createResumeProbe()
    const earlier = { ...bossFightSnapshot(0, 2), enemies: [] }

    scene.resumeIntoVictory(earlier)

    expect(scene.stageDir.notifyBossKilled).not.toHaveBeenCalled()
  })

  it("does not go to victory while the boss is alive, nor in a playing snapshot", () => {
    const scene = createResumeProbe()

    scene.resumeIntoVictory(bossFightSnapshot(2, 3))
    scene.resumeIntoVictory({ ...bossFightSnapshot(3, 3), phase: { kind: "playing" } })

    expect(scene.stageDir.notifyBossKilled).not.toHaveBeenCalled()
  })
})

// Feature 015 T019 (FR-034): the run ends with stage time, boss kills and kills; hero XP follows
// the stage time.
type EndProbe = {
  input$: { setCapture: ReturnType<typeof vi.fn> }
  runEnded: boolean
  isActive: boolean
  heartbeatTimer: null
  runGold: number
  kills: number
  ledger: RunLootLedger
  currentStageId: string
  stageDir: { stageTimeMs: number; bossesKilled: number; stop: ReturnType<typeof vi.fn> }
  physics: { world: { pause: ReturnType<typeof vi.fn> } }
  specialSkills: { disable: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> }
  activeSkills: { clear: ReturnType<typeof vi.fn> }
  skillChests: { clear: ReturnType<typeof vi.fn> }
  healPickups: HealPickupsStub // feature 043
  basicAttack: { disable: ReturnType<typeof vi.fn> }
  scene: { pause: ReturnType<typeof vi.fn> }
  endRun: (outcome: RunEndOutcome) => void
}

describe("RunScene run end (feature 015)", () => {
  const buildEndProbe = (): EndProbe => {
    const scene = Object.create(RunScene.prototype) as EndProbe
    scene.input$ = { setCapture: vi.fn() }
    scene.runEnded = false
    scene.isActive = true
    scene.heartbeatTimer = null
    scene.runGold = 12
    scene.kills = 77
    scene.ledger = new RunLootLedger()
    scene.currentStageId = "stage_1"
    scene.stageDir = { stageTimeMs: 300_000, bossesKilled: 1, stop: vi.fn() }
    scene.physics = { world: { pause: vi.fn() } }
    scene.specialSkills = { disable: vi.fn(), clear: vi.fn() } // feature 027: every ending clears
    scene.activeSkills = { clear: vi.fn() } // feature 028: every ending clears the active skills
    scene.skillChests = { clear: vi.fn() }
    scene.healPickups = createHealPickupsStub()
    scene.basicAttack = { disable: vi.fn() }
    scene.scene = { pause: vi.fn() }
    return scene
  }

  // feature 017: T056 re-check, R19.11 (T059 review C1): a bow shot queued in the last 80 ms must
  // not fire after the run ended (R19.11 keeps the scene running for the Died clip).
  it("cancels a queued bow release and stops the basic attack when the run ends", () => {
    const scene = buildEndProbe()

    scene.endRun("death")

    expect(scene.basicAttack.disable).toHaveBeenCalledTimes(1)
  })

  // Feature 028 T023: a skill chest on the ground is dropped with the run, whatever the ending.
  it("clears the skill chests when the run ends", () => {
    const scene = buildEndProbe()

    scene.endRun("death")

    expect(scene.skillChests.clear).toHaveBeenCalledTimes(1)
  })

  it("emits run:ended with the stage time, boss kills, kills and the hero XP of the stage time", () => {
    const endedSpy = spyOnBridge("run:ended")
    const scene = buildEndProbe()

    scene.endRun("death")

    expect(endedSpy).toHaveBeenCalledTimes(1)
    const payload = endedSpy.mock.calls[0][0]
    expect(payload).toMatchObject({
      stageTimeMs: 300_000,
      bossesKilled: 1,
      kills: 77,
      outcome: "death",
      killGold: 12,
    })
    expect(payload.rewards.xp).toBe(heroXpForRun(300_000, false))
    expect(payload).not.toHaveProperty("survivedWaves")
  })

  it("a surrender reports outcome surrender with the same hero XP as a death (feature 033)", () => {
    const endedSpy = spyOnBridge("run:ended")
    const scene = buildEndProbe()

    scene.endRun("surrender")

    const payload = endedSpy.mock.calls[0][0]
    expect(payload.outcome).toBe("surrender")
    expect(payload.rewards.xp).toBe(heroXpForRun(300_000, false))
  })

  // Feature 033 (research R3, contract C1): the joystick goes off before run:ended.
  it("turns the joystick off before it emits run:ended (feature 033)", () => {
    const order: string[] = []
    const joystickSpy = spyOnBridge("run:joystick-enabled")
    joystickSpy.mockImplementation((payload) => order.push(`joystick:${payload.enabled}`))
    const endedSpy = spyOnBridge("run:ended")
    endedSpy.mockImplementation(() => order.push("ended"))
    const scene = buildEndProbe()

    scene.endRun("death")

    expect(order).toEqual(["joystick:false", "ended"])
  })

  it("doubles the hero XP on a victory", () => {
    const endedSpy = spyOnBridge("run:ended")
    const scene = buildEndProbe()
    scene.stageDir.stageTimeMs = 900_000
    scene.stageDir.bossesKilled = 3

    scene.endRun("victory")

    expect(endedSpy.mock.calls[0][0].outcome).toBe("victory")
    expect(endedSpy.mock.calls[0][0].rewards.xp).toBe(heroXpForRun(900_000, true))
    expect(endedSpy.mock.calls[0][0].bossesKilled).toBe(3)
  })
})

// Feature 011 T012 review follow-up (guarding): a frozen enemy never hurts the hero, even in the
// frames where its axe attack is active and the hero is in range. The guard is the
// `if (enemy.isFrozen) return` in the player-to-enemy overlap of `wireOverlaps`.
type OverlapProbe = {
  physics: { add: { overlap: ReturnType<typeof vi.fn> } }
  player: {
    container: { x: number; y: number }
    takeDamage: ReturnType<typeof vi.fn>
    def: number
  }
  enemies: { group: object; setAttackerListener: ReturnType<typeof vi.fn> }
  projectiles: { group: object }
  bossDir: { bossGroup: object }
  victoryCollector: { isCollecting: boolean; update?: ReturnType<typeof vi.fn> }
  playerHurtCooldownMs: number
  touchWindow: { windowMs: number }
  debugInvulnerable?: boolean
  specialSkills: { isHeroShielded: boolean }
  emitHpNow: ReturnType<typeof vi.fn>
  wireOverlaps: () => void
}

describe("RunScene enemy overlap", () => {
  const ENEMY_DAMAGE = 7

  const wire = () => {
    const scene = Object.create(RunScene.prototype) as OverlapProbe
    scene.physics = { add: { overlap: vi.fn() } }
    scene.player = {
      container: { x: 0, y: 0 },
      takeDamage: vi.fn(),
      def: 0,
    }
    scene.enemies = { group: { name: "enemy group" }, setAttackerListener: vi.fn() }
    scene.projectiles = { group: { name: "projectile group" } }
    scene.bossDir = { bossGroup: { name: "boss group" } }
    scene.victoryCollector = { isCollecting: false }
    scene.specialSkills = { isHeroShielded: false }
    scene.playerHurtCooldownMs = 0
    scene.touchWindow = { windowMs: 0 }
    scene.emitHpNow = vi.fn()
    scene.wireOverlaps()
    const call = scene.physics.add.overlap.mock.calls.find(
      ([first, second]) => first === scene.player.container && second === scene.enemies.group
    )
    if (!call) throw new Error("the player-to-enemy overlap was not registered")
    // The scene hands the pool one attacker listener; it must reach the same damage handler.
    expect(scene.enemies.setAttackerListener).toHaveBeenCalledTimes(1)
    const attackerListener = scene.enemies.setAttackerListener.mock.calls[0][0] as (
      enemy: object
    ) => void
    const bossCall = scene.physics.add.overlap.mock.calls.find(
      ([first, second]) => first === scene.player.container && second === scene.bossDir.bossGroup
    )
    if (!bossCall) throw new Error("the player-to-boss overlap was not registered")
    return {
      scene,
      attackerListener,
      overlap: call[2] as (playerObject: object, enemySprite: object) => void,
      bossOverlap: bossCall[2] as (playerObject: object, bossSprite: object) => void,
    }
  }

  // Feature 016 (reviewer warning 2): the Projectile -> Enemy overlap asks the shield first.
  describe("projectile overlap with a shieldbearer", () => {
    type ProjectileOverlapProbe = Omit<OverlapProbe, "projectiles" | "player"> & {
      // Feature 036: a basic projectile's hit rolls its crit on the combat stream
      player: OverlapProbe["player"] & { critRollChance: number; critDmg: number }
      runRandom: { streams: { combat: () => number } }
      projectiles: { group: object; release: ReturnType<typeof vi.fn> }
      abilities: { playBlockSpark: ReturnType<typeof vi.fn> }
      damageNumbers: { spawn: ReturnType<typeof vi.fn> }
      onEnemyKilled: ReturnType<typeof vi.fn>
    }
    const wireProjectileOverlap = () => {
      const scene = Object.create(RunScene.prototype) as unknown as ProjectileOverlapProbe
      scene.physics = { add: { overlap: vi.fn() } }
      scene.player = {
        container: { x: 0, y: 0 },
        takeDamage: vi.fn(),
        def: 0,
        critRollChance: 0,
        critDmg: 2,
      }
      scene.runRandom = { streams: { combat: () => 0.99 } }
      scene.enemies = { group: { name: "enemy group" }, setAttackerListener: vi.fn() }
      scene.projectiles = { group: { name: "projectile group" }, release: vi.fn() }
      scene.bossDir = { bossGroup: { name: "boss group" } }
      scene.abilities = { playBlockSpark: vi.fn() }
      scene.damageNumbers = { spawn: vi.fn() }
      scene.onEnemyKilled = vi.fn()
      scene.wireOverlaps()
      const call = scene.physics.add.overlap.mock.calls.find(
        ([first, second]) => first === scene.projectiles.group && second === scene.enemies.group
      )
      if (!call) throw new Error("the projectile-to-enemy overlap was not registered")
      return { scene, overlap: call[2] as (projectile: object, enemy: object) => void }
    }
    const build = (velocityX: number) => {
      const enemy = {
        alive: true,
        traits: { behaviour: "shield" },
        shieldFacingRad: 0,
        sprite: { x: 0, y: 0 },
        applyDamage: vi.fn(() => true),
      }
      const projectile = {
        alive: true,
        damage: 5,
        // Feature 036: no `crit` on a projectile any more (the hit rolls it)
        piercesRemaining: -1,
        hitSprites: new Set<object>(),
        sprite: { x: 10, y: 0, body: { velocity: { x: velocityX, y: 0 } } },
      }
      const enemySprite = { getData: () => enemy }
      const projectileSprite = { getData: () => projectile }
      return { enemy, projectile, enemySprite, projectileSprite }
    }

    it("a front-arc hit deals no damage, spawns no number and kills nothing", () => {
      const { scene, overlap } = wireProjectileOverlap()
      const { enemy, projectile, enemySprite, projectileSprite } = build(-300)
      overlap(projectileSprite, enemySprite)
      expect(enemy.applyDamage).not.toHaveBeenCalled()
      expect(scene.damageNumbers.spawn).not.toHaveBeenCalled()
      expect(scene.onEnemyKilled).not.toHaveBeenCalled()
      expect(scene.projectiles.release).toHaveBeenCalledWith(projectile)
    })

    it("a hit from behind damages and kills as usual", () => {
      const { scene, overlap } = wireProjectileOverlap()
      const { enemy, enemySprite, projectileSprite } = build(300)
      overlap(projectileSprite, enemySprite)
      expect(enemy.applyDamage).toHaveBeenCalledWith(5)
      expect(scene.onEnemyKilled).toHaveBeenCalledWith(enemy)
    })
  })

  const buildAttackingEnemy = (isFrozen: boolean) => {
    const enemy = {
      alive: true,
      // Feature 016: only melee types hurt by touch or swing.
      traits: { melee: true },
      isFrozen,
      attackDamageActive: true,
      hasDealtDamageThisCycle: false,
      damage: ENEMY_DAMAGE,
      isPlayerInAxeRange: vi.fn(() => true),
    }
    return { enemy, sprite: { getData: () => enemy } }
  }

  // Feature 013 FR-023: touch damage lands before the axe checks and consumes neither the
  // 50 ms cooldown nor the per-swing flag; the swing hit lands in the same frame.
  it("applies a touch hit even when the enemy's axe is out of range", () => {
    const { scene, overlap } = wire()
    const { enemy, sprite } = buildAttackingEnemy(false)
    enemy.isPlayerInAxeRange.mockReturnValue(false)

    overlap(scene.player.container, sprite)

    expect(scene.player.takeDamage).toHaveBeenCalledTimes(1)
    expect(scene.player.takeDamage).toHaveBeenCalledWith(ENEMY_DAMAGE)
    expect(enemy.hasDealtDamageThisCycle).toBe(false)
    expect(scene.playerHurtCooldownMs).toBe(0)
    expect(scene.touchWindow.windowMs).toBe(400)
    expect(scene.emitHpNow).toHaveBeenCalled()
  })

  it("hurts the hero from the attacker listener, without any body overlap", () => {
    const { scene, attackerListener } = wire()
    const { enemy } = buildAttackingEnemy(false)

    attackerListener(enemy)

    expect(scene.player.takeDamage).toHaveBeenCalledTimes(2)
    expect(enemy.hasDealtDamageThisCycle).toBe(true)
  })

  it("applies both the touch hit and the swing hit in the same frame", () => {
    const { scene, overlap } = wire()
    const { enemy, sprite } = buildAttackingEnemy(false)

    overlap(scene.player.container, sprite)

    expect(scene.player.takeDamage).toHaveBeenCalledTimes(2)
    expect(enemy.hasDealtDamageThisCycle).toBe(true)
  })

  it("deals no damage at all while the dev invulnerable flag is set (touch and swing)", () => {
    const { scene, overlap } = wire()
    scene.debugInvulnerable = true
    const { sprite } = buildAttackingEnemy(false)

    overlap(scene.player.container, sprite)

    expect(scene.player.takeDamage).not.toHaveBeenCalled()
  })

  it("deals no touch damage inside the window", () => {
    const { scene, overlap } = wire()
    scene.touchWindow.windowMs = 200
    const { enemy, sprite } = buildAttackingEnemy(false)
    enemy.isPlayerInAxeRange.mockReturnValue(false)

    overlap(scene.player.container, sprite)

    expect(scene.player.takeDamage).not.toHaveBeenCalled()
  })

  it("does not hurt the hero when the attacking enemy is frozen", () => {
    const { scene, overlap } = wire()
    const { enemy, sprite } = buildAttackingEnemy(true)

    overlap(scene.player.container, sprite)

    expect(scene.player.takeDamage).not.toHaveBeenCalled()
    expect(enemy.hasDealtDamageThisCycle).toBe(false)
  })

  it("hurts the hero when the same enemy is not frozen (the test's control)", () => {
    const { scene, overlap } = wire()
    const { sprite } = buildAttackingEnemy(false)

    overlap(scene.player.container, sprite)

    expect(scene.player.takeDamage).toHaveBeenCalledWith(ENEMY_DAMAGE)
  })

  // Feature 027 play-test round 2 (FR-015a): the boss contact overlap and the landing shield.
  it("hurts the hero on boss contact, and not while the blink landing shield is up", () => {
    const { scene, bossOverlap } = wire()
    const bossSprite = { getData: vi.fn(() => ({ alive: true, damage: 12 })) }

    scene.specialSkills.isHeroShielded = true
    bossOverlap(scene.player.container, bossSprite)
    expect(scene.player.takeDamage).not.toHaveBeenCalled()

    scene.specialSkills.isHeroShielded = false
    bossOverlap(scene.player.container, bossSprite)
    expect(scene.player.takeDamage).toHaveBeenCalledWith(12)
  })
})

// Feature 016 T010 (research R12; FR-031): a saved enemy comes back as its type with its saved HP
// (clamped to the table), a copy with its saved share; bombers and shamans restart fresh.
describe("RunScene.hydrateEnemies (feature 016)", () => {
  type SpawnedEnemy = {
    spawn: ReturnType<typeof vi.fn>
    hp: number
    maxHp: number
    xpValue: number
    goldValue: number
    isElite: boolean
    baseTint: number | null
    sprite: {
      setTint: ReturnType<typeof vi.fn>
      setScale: ReturnType<typeof vi.fn>
      scaleX: number
    }
  }
  type HydrateProbe = {
    currentStageId: string
    enemies: { acquire: () => SpawnedEnemy }
    hydrateEnemies: (saved: ReadonlyArray<unknown>, stageTimeMs: number) => void
  }
  const setup = () => {
    const spawned: SpawnedEnemy[] = []
    const scene = Object.create(RunScene.prototype) as HydrateProbe
    scene.currentStageId = "stage_1"
    scene.enemies = {
      acquire: () => {
        // Updated by feature 038 T009 (reason: hydrateEnemies now passes a copy's saved XP and
        // gold share through spawn(), as `restoredEnemyStats` returns it): the mock sets the
        // rewards from the spawn options like Enemy.spawn, not only the HP.
        const enemy: SpawnedEnemy = {
          spawn: vi.fn((options: { hp: number; xpValue: number; goldValue: number }) => {
            enemy.hp = options.hp
            enemy.maxHp = options.hp
            enemy.xpValue = options.xpValue
            enemy.goldValue = options.goldValue
          }),
          hp: 0,
          maxHp: 0,
          xpValue: 0,
          goldValue: 0,
          isElite: false,
          baseTint: null,
          sprite: { setTint: vi.fn(), setScale: vi.fn(), scaleX: 1 },
        }
        spawned.push(enemy)
        return enemy
      },
    }
    return { scene, spawned }
  }

  it("restores each enemy as its saved type", () => {
    const { scene, spawned } = setup()
    scene.hydrateEnemies(
      [
        { archetypeId: "shaman", isElite: false, x: 1, y: 2, hp: 1 },
        { archetypeId: "bomber", isElite: false, x: 3, y: 4, hp: 1 },
      ],
      0
    )
    expect(spawned[0].spawn.mock.calls[0][0]).toMatchObject({ archetypeId: "shaman", x: 1, y: 2 })
    expect(spawned[1].spawn.mock.calls[0][0]).toMatchObject({ archetypeId: "bomber", x: 3, y: 4 })
  })

  it("clamps the saved HP to the type's table HP and keeps lower values", () => {
    const { scene, spawned } = setup()
    scene.hydrateEnemies(
      [
        { archetypeId: "splitterCopy", isElite: false, x: 0, y: 0, hp: 1_000_000 },
        { archetypeId: "grunt", isElite: false, x: 0, y: 0, hp: 5 },
      ],
      0
    )
    expect(spawned[0].hp).toBe(spawned[0].maxHp)
    expect(spawned[1].hp).toBe(5)
  })

  it("gives a copy its saved XP and gold share, and no other type", () => {
    const { scene, spawned } = setup()
    scene.hydrateEnemies(
      [
        {
          archetypeId: "splitterCopy",
          isElite: false,
          x: 0,
          y: 0,
          hp: 1,
          xpValue: 3,
          goldValue: 2,
        },
        { archetypeId: "grunt", isElite: false, x: 0, y: 0, hp: 1, xpValue: 99, goldValue: 99 },
      ],
      0
    )
    expect(spawned[0].xpValue).toBe(3)
    expect(spawned[0].goldValue).toBe(2)
    // The grunt's saved 99 is ignored: it gets its type's table values (feature 038 T009: the mock
    // now sets the spawn rewards, so these are the table values, not the mock's 0).
    expect(spawned[1].xpValue).toBe(ENEMY_ARCHETYPE_STATS.grunt.xpValue)
    expect(spawned[1].goldValue).toBe(ENEMY_ARCHETYPE_STATS.grunt.goldValue)
  })

  it("restores an elite with its tint as base tint", () => {
    const { scene, spawned } = setup()
    scene.hydrateEnemies([{ archetypeId: "elite", isElite: true, x: 0, y: 0, hp: 1 }], 0)
    expect(spawned[0].isElite).toBe(true)
    expect(spawned[0].baseTint).toBe(ELITE_TINT)
  })
})

// Feature 016 T027 (research R13; FR-029): kills and hero damage feed the DEV combat numbers.
describe("RunScene DEV combat recording", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const killedEnemy = (archetypeId: string, firstHitStageMs: number, isElite = false) => ({
    sprite: { x: 0, y: 0 },
    xpValue: 1,
    goldValue: 1,
    isElite,
    archetypeId,
    firstHitStageMs,
    maxHp: 10,
    die: vi.fn(),
  })

  it("records a kill with its time to kill (DEV)", () => {
    vi.stubEnv("DEV", true)
    const scene = createKillProbe(0) as KillProbe & { devCombat: DevCombatStats | null }
    scene.devCombat = new DevCombatStats()

    scene.onEnemyKilled(killedEnemy("shaman", STAGE_TIME_MS - 2_000))
    scene.onEnemyKilled(killedEnemy("elite", STAGE_TIME_MS - 9_000, true))

    const payload = scene.devCombat.snapshot(STAGE_TIME_MS, 0)
    expect(payload.ttkMsByType).toEqual({ shaman: 2_000, elite: 9_000 })
    expect(payload.killsPerMinute).toBe(2)
  })

  // Feature 036: hurtHero applies Defense before the readout, so the DEV numbers count the damage
  // taken (the old title said "raw amount"). The probe needs a `def` (undefined would give NaN).
  it("records the damage taken by every hit on the hero (DEV)", () => {
    vi.stubEnv("DEV", true)
    const takeDamage = vi.fn()
    const scene = {
      player: { takeDamage, def: 0 },
      stageDir: { stageTimeMs: STAGE_TIME_MS },
      devCombat: new DevCombatStats(),
    }
    const hurtHero = (
      RunScene.prototype as unknown as { hurtHero: (this: typeof scene, amount: number) => void }
    ).hurtHero

    hurtHero.call(scene, 7)
    hurtHero.call(scene, 5)

    expect(takeDamage).toHaveBeenCalledWith(7)
    expect(takeDamage).toHaveBeenCalledWith(5)
    expect(scene.devCombat.snapshot(STAGE_TIME_MS, 0).damageTakenPerMinute).toBe(12)
  })

  it("records the damage after Defense: a 37 hit at Defense 27 counts 29 (DEV)", () => {
    vi.stubEnv("DEV", true)
    const takeDamage = vi.fn()
    const scene = {
      player: { takeDamage, def: 27 },
      stageDir: { stageTimeMs: STAGE_TIME_MS },
      devCombat: new DevCombatStats(),
    }
    const hurtHero = (
      RunScene.prototype as unknown as { hurtHero: (this: typeof scene, amount: number) => void }
    ).hurtHero

    hurtHero.call(scene, 37)

    expect(takeDamage).toHaveBeenCalledWith(29)
    expect(scene.devCombat.snapshot(STAGE_TIME_MS, 0).damageTakenPerMinute).toBe(29)
  })

  it("records nothing outside DEV, and still hurts the hero", () => {
    vi.stubEnv("DEV", false)
    const takeDamage = vi.fn()
    const devCombat = new DevCombatStats()
    const scene = {
      player: { takeDamage, def: 0 },
      stageDir: { stageTimeMs: STAGE_TIME_MS },
      devCombat,
    }
    const hurtHero = (
      RunScene.prototype as unknown as { hurtHero: (this: typeof scene, amount: number) => void }
    ).hurtHero

    hurtHero.call(scene, 7)

    expect(takeDamage).toHaveBeenCalledWith(7)
    expect(devCombat.snapshot(STAGE_TIME_MS, 0).damageTakenPerMinute).toBe(0)
  })
})

// feature 017: T056 re-check, R19.11 (T059 review C1): a bow attack made in the 80 ms before the last
// boss died queues its release on the scene clock, which keeps running during the victory collect.
// The arrows would be fired into a scene that does not update projectiles and fly forever (and
// could add kills after the victory). handleVictory cancels the release before it clears the
// projectiles. The real BasicAttackSystem and bow strategy run against a scene stub.
describe("RunScene victory with a bow shot queued (T059 review C1)", () => {
  type QueuedShotProbe = {
    kills: number
    runGold: number
    runEnded: boolean
    counterEmitElapsedMs: number
    lastEmittedKills: number
    lastEmittedGold: number
    victoryCollector: { begin: ReturnType<typeof vi.fn>; isCollecting: boolean }
    stageDir: { stop: ReturnType<typeof vi.fn> }
    bolts: { clearAll: ReturnType<typeof vi.fn> }
    arena: { open: ReturnType<typeof vi.fn> }
    specialSkills: { disable: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> }
    projectiles: { releaseAll: ReturnType<typeof vi.fn> }
    activeSkills: { clear: ReturnType<typeof vi.fn> }
    skillChests: { clear: ReturnType<typeof vi.fn> }
    healPickups: HealPickupsStub // feature 043
    basicAttack: BasicAttackSystem
    handleVictory: () => void
  }

  const buildQueuedShot = () => {
    const stageScene = createSceneStub()
    const projectilePool = createProjectilePoolStub()
    const basicAttack = new BasicAttackSystem(createWeaponInfo("bow"), {
      scene: stageScene as unknown as Phaser.Scene,
      player: createPlayerStub() as unknown as Player,
      enemies: createEnemyPoolStub([createEnemyStub(100, 0)]) as unknown as EnemyPool,
      projectiles: projectilePool as unknown as ProjectilePool,
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
    })
    const scene = Object.create(RunScene.prototype) as QueuedShotProbe
    scene.kills = 5
    scene.runGold = 10
    scene.runEnded = false
    scene.counterEmitElapsedMs = 0
    scene.lastEmittedKills = 5
    scene.lastEmittedGold = 10
    scene.victoryCollector = { begin: vi.fn(), isCollecting: false }
    scene.stageDir = { stop: vi.fn() }
    scene.bolts = { clearAll: vi.fn() }
    scene.arena = { open: vi.fn() }
    scene.specialSkills = { disable: vi.fn(), clear: vi.fn() } // feature 027: clear, not destroy
    scene.projectiles = { releaseAll: vi.fn() }
    scene.activeSkills = { clear: vi.fn() }
    scene.skillChests = { clear: vi.fn() }
    scene.healPickups = createHealPickupsStub()
    scene.basicAttack = basicAttack
    return { scene, stageScene, projectilePool, basicAttack }
  }

  it("fires no arrow when the victory comes inside the release window", () => {
    const { scene, stageScene, projectilePool, basicAttack } = buildQueuedShot()
    basicAttack.update(1000) // the bow attack: the release is queued 80 ms ahead

    scene.handleVictory()
    stageScene.time.__tick(BOW_KICK_TIMING.releaseMs)

    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })

  it("cancels the release before it clears the projectiles", () => {
    const { scene, stageScene, projectilePool, basicAttack } = buildQueuedShot()
    basicAttack.update(1000)
    const order: string[] = []
    scene.projectiles.releaseAll.mockImplementation(() => order.push("releaseAll"))
    const timer = stageScene.time.__timers[0]
    timer.remove.mockImplementation(() => order.push("cancel"))

    scene.handleVictory()

    expect(order).toEqual(["cancel", "releaseAll"])
    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })

  it("control: without the victory the same shot does fire", () => {
    const { stageScene, projectilePool, basicAttack } = buildQueuedShot()
    basicAttack.update(1000)

    stageScene.time.__tick(BOW_KICK_TIMING.releaseMs)

    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)
  })
})

// Feature 018 T011 (research R3; contracts/lightning-effects.md "Called by RunScene"): the effects
// are also ticked in the branches that return before the systems run, and cleared on shutdown.
describe("RunScene lightning effects: dying, victory collect and shutdown", () => {
  type EffectsProbe = {
    lightning: { update: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> } | null
    hitSparks: { update: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> } | null
    swordSlashes: { update: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> } | null
    damageNumbers: { update: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }
    isActive: boolean
    waitingForStart: boolean
    runEnded: boolean
    runElapsedMs: number
    dyingRemainingMs: number
    unsubs: Array<() => void>
    debugSpeed: number
    vectorScratch: { x: number; y: number }
    input$: { readVector: () => { x: number; y: number }; destroy: ReturnType<typeof vi.fn> }
    victoryCollector: { isCollecting: boolean; update: ReturnType<typeof vi.fn> }
    player: { move: ReturnType<typeof vi.fn> }
    gearDrops: { update: ReturnType<typeof vi.fn> }
    killCoins: { update: ReturnType<typeof vi.fn>; releaseAll: ReturnType<typeof vi.fn> }
    bossDir: { update: ReturnType<typeof vi.fn> }
    tickRunCounters: ReturnType<typeof vi.fn>
    activeSkills?: { clear: ReturnType<typeof vi.fn> }
    skillChests: { update: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> }
    healPickups: HealPickupsStub // feature 043
    // Feature 039 T005: the victory-collect frame steps the world first.
    physics: {
      world: {
        isPaused: boolean
        update: ReturnType<typeof vi.fn>
        step: ReturnType<typeof vi.fn>
      }
    }
    physicsSlicesScratch: { count: number; sliceMs: number }
    update: (time: number, delta: number) => void
    shutdown: () => void
  }
  const createEffectsProbe = (): EffectsProbe => {
    const scene = Object.create(RunScene.prototype) as EffectsProbe
    scene.lightning = { update: vi.fn(), clear: vi.fn() }
    scene.hitSparks = { update: vi.fn(), clear: vi.fn() }
    scene.swordSlashes = { update: vi.fn(), clear: vi.fn() }
    scene.damageNumbers = { update: vi.fn(), destroy: vi.fn() }
    scene.isActive = true
    scene.waitingForStart = false
    scene.runEnded = false
    scene.runElapsedMs = 0
    scene.dyingRemainingMs = 0
    scene.unsubs = []
    scene.debugSpeed = 4
    scene.vectorScratch = { x: 0, y: 0 }
    scene.input$ = { readVector: () => ({ x: 0, y: 0 }), destroy: vi.fn() }
    scene.victoryCollector = { isCollecting: false, update: vi.fn() }
    scene.player = { move: vi.fn() }
    scene.gearDrops = { update: vi.fn() }
    // Feature 037 Revision 2: the coins fly in the victory collect and go at the teardown.
    scene.killCoins = { update: vi.fn(), releaseAll: vi.fn() }
    scene.bossDir = { update: vi.fn() }
    scene.tickRunCounters = vi.fn()
    scene.activeSkills = { clear: vi.fn() }
    scene.skillChests = { update: vi.fn(), clear: vi.fn() }
    scene.healPickups = createHealPickupsStub()
    scene.physics = { world: { isPaused: false, update: vi.fn(), step: vi.fn() } }
    scene.physicsSlicesScratch = { count: 0, sliceMs: 0 }
    return scene
  }

  it("ticks them with the raw delta while the hero dies", () => {
    const scene = createEffectsProbe()
    scene.dyingRemainingMs = 500

    scene.update(0, 16)

    // The dev speed (4) does not stretch the dying phase.
    expect(scene.lightning?.update).toHaveBeenCalledTimes(1)
    expect(scene.lightning?.update).toHaveBeenCalledWith(16)
    expect(scene.player.move.mock.invocationCallOrder[0]).toBeLessThan(
      scene.lightning?.update.mock.invocationCallOrder[0] ?? 0
    )
  })

  it("ticks them with the raw delta while the victory is collected", () => {
    const scene = createEffectsProbe()
    scene.victoryCollector.isCollecting = true

    scene.update(0, 16)

    expect(scene.victoryCollector.update).toHaveBeenCalledWith(16)
    expect(scene.lightning?.update).toHaveBeenCalledTimes(1)
    expect(scene.lightning?.update).toHaveBeenCalledWith(16)
    expect(scene.player.move.mock.invocationCallOrder[0]).toBeLessThan(
      scene.lightning?.update.mock.invocationCallOrder[0] ?? 0
    )
  })

  it("clears them on shutdown", () => {
    const scene = createEffectsProbe()
    // The teardown of the other systems needs a booted scene: a bare one has none of them.
    Object.assign(scene, { bossDir: undefined, gearDrops: undefined })

    scene.shutdown()

    expect(scene.lightning?.clear).toHaveBeenCalledTimes(1)
  })

  // Feature 034 T006 (research R2; FR-009, FR-011): the corpses freeze while the hero dies (the
  // enemies do too), never tick in the victory collect, and go at the teardown.
  it("does not tick the corpses while the hero dies or the victory is collected", () => {
    const dying = Object.assign(createEffectsProbe(), { corpses: { update: vi.fn() } })
    dying.dyingRemainingMs = 500
    dying.update(0, 16)
    const collecting = Object.assign(createEffectsProbe(), { corpses: { update: vi.fn() } })
    collecting.victoryCollector.isCollecting = true
    collecting.update(0, 16)

    expect(dying.corpses.update).not.toHaveBeenCalled()
    expect(collecting.corpses.update).not.toHaveBeenCalled()
  })

  // Feature 037 Revision 2: kill coin piles left on the ground go with the run, uncounted.
  it("releases the kill coins on shutdown", () => {
    const scene = createEffectsProbe()
    Object.assign(scene, { bossDir: undefined, gearDrops: undefined })

    scene.shutdown()

    expect(scene.killCoins.releaseAll).toHaveBeenCalledTimes(1)
  })

  it("clears the corpses on shutdown", () => {
    const corpses = { clearAll: vi.fn() }
    const scene = Object.assign(createEffectsProbe(), { corpses })
    Object.assign(scene, { bossDir: undefined, gearDrops: undefined })

    scene.shutdown()

    expect(corpses.clearAll).toHaveBeenCalledTimes(1)
  })

  it("shuts down without corpses when create() never ran", () => {
    const scene = createEffectsProbe()
    Object.assign(scene, { bossDir: undefined, gearDrops: undefined })

    expect(() => scene.shutdown()).not.toThrow()
  })

  // Feature 033 (research R3): a restart or a return to the lobby ends the joystick once.
  it("turns the joystick off once on shutdown, before the input adapter is destroyed", () => {
    const joystickSpy = spyOnBridge("run:joystick-enabled")
    const scene = createEffectsProbe()
    Object.assign(scene, { bossDir: undefined, gearDrops: undefined })
    joystickSpy.mockImplementation(() => {
      expect(scene.input$.destroy).not.toHaveBeenCalled()
    })

    scene.shutdown()
    scene.shutdown()

    expect(joystickSpy).toHaveBeenCalledTimes(1)
    expect(joystickSpy).toHaveBeenCalledWith({ enabled: false })
  })

  // Feature 028 T023: the skill chests never tick in the dying or the victory-collect loop.
  it("does not tick the skill chests while the hero dies or the victory is collected", () => {
    const dying = createEffectsProbe()
    dying.dyingRemainingMs = 500
    dying.update(0, 16)
    const collecting = createEffectsProbe()
    collecting.victoryCollector.isCollecting = true
    collecting.update(0, 16)

    expect(dying.skillChests.update).not.toHaveBeenCalled()
    expect(collecting.skillChests.update).not.toHaveBeenCalled()
  })

  it("clears the skill chests on shutdown", () => {
    const scene = createEffectsProbe()
    Object.assign(scene, { bossDir: undefined, gearDrops: undefined })

    scene.shutdown()

    expect(scene.skillChests.clear).toHaveBeenCalledTimes(1)
  })

  // Feature 028: the active skills are cleared at the teardown too.
  it("clears the active skills on shutdown", () => {
    const scene = createEffectsProbe()
    Object.assign(scene, { bossDir: undefined, gearDrops: undefined })

    scene.shutdown()

    expect(scene.activeSkills?.clear).toHaveBeenCalledTimes(1)
  })

  // Feature 019 T015: the hit sparks are ticked and cleared in the same places.
  it("ticks the hit sparks with the raw delta while the hero dies", () => {
    const scene = createEffectsProbe()
    scene.dyingRemainingMs = 500

    scene.update(0, 16)

    expect(scene.hitSparks?.update).toHaveBeenCalledTimes(1)
    expect(scene.hitSparks?.update).toHaveBeenCalledWith(16)
  })

  it("ticks the hit sparks with the raw delta while the victory is collected", () => {
    const scene = createEffectsProbe()
    scene.victoryCollector.isCollecting = true

    scene.update(0, 16)

    expect(scene.hitSparks?.update).toHaveBeenCalledTimes(1)
    expect(scene.hitSparks?.update).toHaveBeenCalledWith(16)
  })

  it("clears the hit sparks on shutdown", () => {
    const scene = createEffectsProbe()
    Object.assign(scene, { bossDir: undefined, gearDrops: undefined })

    scene.shutdown()

    expect(scene.hitSparks?.clear).toHaveBeenCalledTimes(1)
  })

  // Feature 023 T011: the sword's fire slash is ticked and cleared in the same places.
  it("ticks the sword slashes with the raw delta while the hero dies", () => {
    const scene = createEffectsProbe()
    scene.dyingRemainingMs = 500

    scene.update(0, 16)

    expect(scene.swordSlashes?.update).toHaveBeenCalledTimes(1)
    expect(scene.swordSlashes?.update).toHaveBeenCalledWith(16)
  })

  it("ticks the sword slashes with the raw delta while the victory is collected", () => {
    const scene = createEffectsProbe()
    scene.victoryCollector.isCollecting = true

    scene.update(0, 16)

    expect(scene.swordSlashes?.update).toHaveBeenCalledTimes(1)
    expect(scene.swordSlashes?.update).toHaveBeenCalledWith(16)
  })

  // Feature 027 T003 (FR-008, R6): the damage numbers have no tweens, so every frame branch steps
  // them with the raw frame delta (labels in flight finish while the hero dies or the victory is collected).
  it("steps the damage numbers with the raw delta while the hero dies", () => {
    const scene = createEffectsProbe()
    scene.dyingRemainingMs = 500

    scene.update(0, 16)

    expect(scene.damageNumbers.update).toHaveBeenCalledTimes(1)
    expect(scene.damageNumbers.update).toHaveBeenCalledWith(16)
  })

  it("steps the damage numbers with the raw delta while the victory is collected", () => {
    const scene = createEffectsProbe()
    scene.victoryCollector.isCollecting = true

    scene.update(0, 16)

    expect(scene.damageNumbers.update).toHaveBeenCalledTimes(1)
    expect(scene.damageNumbers.update).toHaveBeenCalledWith(16)
  })

  // Feature 027 T004: the endings clear() the skill; shutdown still destroys it (frees its pools).
  it("destroys the special skills on shutdown", () => {
    const scene = createEffectsProbe()
    const specialSkills = { destroy: vi.fn() }
    Object.assign(scene, { bossDir: undefined, gearDrops: undefined, specialSkills })

    scene.shutdown()

    expect(specialSkills.destroy).toHaveBeenCalledTimes(1)
  })

  it("clears the sword slashes on shutdown", () => {
    const scene = createEffectsProbe()
    Object.assign(scene, { bossDir: undefined, gearDrops: undefined })

    scene.shutdown()

    expect(scene.swordSlashes?.clear).toHaveBeenCalledTimes(1)
  })
})

// Feature 033 (research R3, data-model §2): one rule, "a run is going and no pause reason is set".
describe("RunScene joystick-enabled on pause transitions (feature 033)", () => {
  type PauseProbe = {
    runEnded: boolean
    waitingForStart: boolean
    input: { keyboard: null }
    input$: { reset: ReturnType<typeof vi.fn> }
    groundTooltip?: { close: ReturnType<typeof vi.fn> }
    scene: { pause: ReturnType<typeof vi.fn>; resume: ReturnType<typeof vi.fn> }
    pauseReasons: PauseReasons
    createPauseReasons: () => PauseReasons
  }

  const buildPauseProbe = (): PauseProbe => {
    const scene = Object.create(RunScene.prototype) as PauseProbe
    scene.runEnded = false
    scene.waitingForStart = false
    scene.input = { keyboard: null }
    scene.input$ = { reset: vi.fn() }
    scene.groundTooltip = { close: vi.fn() }
    scene.scene = { pause: vi.fn(), resume: vi.fn() }
    scene.pauseReasons = scene.createPauseReasons()
    return scene
  }

  it("sends false when a reason pauses the run and true when the last one clears", () => {
    const joystickSpy = spyOnBridge("run:joystick-enabled")
    const scene = buildPauseProbe()

    scene.pauseReasons.set("player")
    scene.pauseReasons.clear("player")
    scene.pauseReasons.set("levelUp")
    scene.pauseReasons.clear("levelUp")

    expect(joystickSpy.mock.calls.map(([payload]) => payload.enabled)).toEqual([
      false,
      true,
      false,
      true,
    ])
  })

  it("sends nothing while a second reason is added or one of two is cleared", () => {
    const scene = buildPauseProbe()
    scene.pauseReasons.set("levelUp")
    const joystickSpy = spyOnBridge("run:joystick-enabled")

    scene.pauseReasons.set("connection")
    scene.pauseReasons.clear("levelUp")

    expect(joystickSpy).not.toHaveBeenCalled()
  })

  it("sends nothing before the start or after the end", () => {
    const joystickSpy = spyOnBridge("run:joystick-enabled")
    const waiting = buildPauseProbe()
    waiting.waitingForStart = true
    waiting.pauseReasons.set("connection")
    const ended = buildPauseProbe()
    ended.runEnded = true
    ended.pauseReasons.set("player")
    ended.pauseReasons.clear("player")

    expect(joystickSpy).not.toHaveBeenCalled()
  })
})
