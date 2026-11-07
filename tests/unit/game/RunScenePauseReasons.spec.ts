import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { PauseReasons } from "@/game/systems/PauseReasons"
import { LevelUpDirector } from "@/game/systems/LevelUpDirector"
import { phaserBridge } from "@/game/PhaserBridge"
import type { Player } from "@/game/entities/Player"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { createSceneStub } from "tests/helpers/phaserStub"
import { makeTestRng } from "../../helpers/runRandomFixture"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

// Feature 007 T041 (spec Story 3, research R9): the scene keeps three independent pause reasons
// (player, levelUp, connection) and runs only while none is set. RunScene itself needs a booted
// Phaser game, so the controller it owns is tested here with a scene stub and the real bridge.

type SceneStub = ReturnType<typeof createSceneStub>

/** Mirrors Phaser's isPaused(): the stub's pause/resume calls flip it. */
const makePausableScene = (): { scene: SceneStub; isPaused: () => boolean } => {
  const scene = createSceneStub()
  let paused = false
  scene.scene.pause.mockImplementation(() => {
    paused = true
  })
  scene.scene.resume.mockImplementation(() => {
    paused = false
  })
  return { scene, isPaused: () => paused }
}

let unwire: (() => void) | null = null

const setup = (options: { canPause?: () => boolean } = {}) => {
  const { scene, isPaused } = makePausableScene()
  const reasons = new PauseReasons(scene as unknown as Phaser.Scene)
  unwire = reasons.wireCommands({ canPause: options.canPause ?? (() => true) })
  return { scene, reasons, isPaused }
}

afterEach(() => {
  unwire?.()
  unwire = null
})

describe("PauseReasons", () => {
  it("runs only while no reason is set", () => {
    const { scene, reasons } = setup()

    expect(reasons.paused).toBe(false)
    reasons.set("player")
    expect(reasons.paused).toBe(true)
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)

    reasons.clear("player")
    expect(reasons.paused).toBe(false)
    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })

  it("pauses and resumes the scene only on transitions", () => {
    const { scene, reasons } = setup()

    reasons.set("player")
    reasons.set("levelUp")
    reasons.set("levelUp")
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)

    reasons.clear("player")
    expect(scene.scene.resume).not.toHaveBeenCalled()
    reasons.clear("levelUp")
    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })

  it("clearing a reason that is not set does nothing", () => {
    const { scene, reasons } = setup()

    reasons.clear("connection")

    expect(scene.scene.resume).not.toHaveBeenCalled()
  })

  it("keeps the scene paused until every reason is cleared, in any order", () => {
    const { scene, reasons } = setup()

    reasons.set("levelUp")
    reasons.set("connection")
    reasons.clear("levelUp")
    expect(scene.scene.resume).not.toHaveBeenCalled()
    expect(reasons.has("connection")).toBe(true)

    reasons.clear("connection")
    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })
})

describe("cmd:connection-lost and cmd:connection-restored", () => {
  it("cmd:connection-lost sets the connection reason and pauses the scene", () => {
    const { scene, reasons } = setup()

    phaserBridge.emit("cmd:connection-lost", {})

    expect(reasons.has("connection")).toBe(true)
    expect(scene.scene.pause).toHaveBeenCalledTimes(1)
  })

  it("cmd:connection-restored resumes the scene when nothing else holds it", () => {
    const { scene, reasons } = setup()
    phaserBridge.emit("cmd:connection-lost", {})

    phaserBridge.emit("cmd:connection-restored", {})

    expect(reasons.paused).toBe(false)
    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })

  it("cmd:connection-restored keeps the scene paused while a level-up offer is open", () => {
    const { scene, reasons } = setup()
    reasons.set("levelUp")
    phaserBridge.emit("cmd:connection-lost", {})

    phaserBridge.emit("cmd:connection-restored", {})

    expect(reasons.has("connection")).toBe(false)
    expect(reasons.has("levelUp")).toBe(true)
    expect(scene.scene.resume).not.toHaveBeenCalled()
  })

  it("cmd:connection-restored keeps the scene paused while the player has paused", () => {
    const { scene, reasons } = setup()
    phaserBridge.emit("cmd:pause", {})
    phaserBridge.emit("cmd:connection-lost", {})

    phaserBridge.emit("cmd:connection-restored", {})

    expect(reasons.has("player")).toBe(true)
    expect(scene.scene.resume).not.toHaveBeenCalled()
  })
})

describe("cmd:pause and cmd:resume", () => {
  it("cmd:pause sets the player reason and emits run:paused", () => {
    const { reasons } = setup()
    const paused = spyOnBridge("run:paused")

    phaserBridge.emit("cmd:pause", {})

    expect(reasons.has("player")).toBe(true)
    expect(paused).toHaveBeenCalledTimes(1)
  })

  it("cmd:pause is ignored while the scene cannot be paused by the player", () => {
    const { reasons } = setup({ canPause: () => false })
    const paused = spyOnBridge("run:paused")

    phaserBridge.emit("cmd:pause", {})

    expect(reasons.paused).toBe(false)
    expect(paused).not.toHaveBeenCalled()
  })

  it("cmd:pause is ignored while a level-up offer or a lost connection already holds the scene", () => {
    const { reasons } = setup()
    const paused = spyOnBridge("run:paused")
    reasons.set("levelUp")

    phaserBridge.emit("cmd:pause", {})

    expect(reasons.has("player")).toBe(false)
    expect(paused).not.toHaveBeenCalled()
  })

  it("cmd:resume clears the player reason and emits run:resumed", () => {
    const { reasons } = setup()
    const resumed = spyOnBridge("run:resumed")
    phaserBridge.emit("cmd:pause", {})

    phaserBridge.emit("cmd:resume", {})

    expect(reasons.paused).toBe(false)
    expect(resumed).toHaveBeenCalledTimes(1)
  })

  it("cmd:resume (Esc or the pause menu) is ignored while the connection reason is set", () => {
    const { scene, reasons } = setup()
    const resumed = spyOnBridge("run:resumed")
    phaserBridge.emit("cmd:pause", {})
    phaserBridge.emit("cmd:connection-lost", {})

    phaserBridge.emit("cmd:resume", {})

    expect(reasons.has("player")).toBe(true)
    expect(reasons.has("connection")).toBe(true)
    expect(scene.scene.resume).not.toHaveBeenCalled()
    expect(resumed).not.toHaveBeenCalled()
  })

  it("cmd:resume does not lift a level-up pause", () => {
    const { scene, reasons } = setup()
    reasons.set("levelUp")

    phaserBridge.emit("cmd:resume", {})

    expect(reasons.has("levelUp")).toBe(true)
    expect(scene.scene.resume).not.toHaveBeenCalled()
  })

  it("after the connection is restored the player can resume", () => {
    const { scene, reasons } = setup()
    phaserBridge.emit("cmd:pause", {})
    phaserBridge.emit("cmd:connection-lost", {})
    phaserBridge.emit("cmd:connection-restored", {})
    expect(scene.scene.resume).not.toHaveBeenCalled()

    phaserBridge.emit("cmd:resume", {})

    expect(reasons.paused).toBe(false)
    expect(scene.scene.resume).toHaveBeenCalledTimes(1)
  })
})

describe("cleanup", () => {
  it("removes every bridge listener when unwired", () => {
    const { reasons } = setup()
    unwire?.()
    unwire = null

    phaserBridge.emit("cmd:connection-lost", {})
    phaserBridge.emit("cmd:pause", {})

    expect(reasons.paused).toBe(false)
  })
})

describe("LevelUpDirector with pause reasons", () => {
  const createPlayerStub = (): Player =>
    ({
      atk: 100,
      maxHp: 500,
      def: 10,
      moveSpeed: 220,
      attackSpeed: 1,
      critChance: 0.05,
      critDmg: 1.5,
      pickupRadius: 80,
      setRunPassives: vi.fn(),
      heal: vi.fn(),
    }) as unknown as Player

  const makeDirector = (reasons: PauseReasons, scene: SceneStub) =>
    new LevelUpDirector(
      scene as unknown as Phaser.Scene,
      createPlayerStub(),
      { addSkill: vi.fn(), setSkillLevel: vi.fn(), getActiveSkills: () => new Map() },
      makeTestRng("levelup"),
      1,
      vi.fn(),
      vi.fn(),
      vi.fn(),
      undefined,
      undefined,
      reasons
    )

  let offerCards: Array<{ cardKey: string }> = []
  let stopOffers: (() => void) | null = null

  beforeEach(() => {
    offerCards = []
    stopOffers = phaserBridge.on("run:levelup-offer", ({ cards }) => {
      offerCards = cards
    })
  })

  afterEach(() => {
    stopOffers?.()
  })

  it("sets and clears the levelUp reason instead of calling scene.pause()/resume() itself", () => {
    const { scene, isPaused } = makePausableScene()
    const reasons = new PauseReasons(scene as unknown as Phaser.Scene)
    const director = makeDirector(reasons, scene)

    director.grantXp()
    expect(reasons.has("levelUp")).toBe(true)
    expect(isPaused()).toBe(true)

    phaserBridge.emit("cmd:select-levelup-card", { cardKey: offerCards[0].cardKey })
    expect(reasons.has("levelUp")).toBe(false)
    expect(isPaused()).toBe(false)
    director.destroy()
  })

  it("picking a card while the connection is lost clears levelUp but the scene stays paused", () => {
    const { scene, isPaused } = makePausableScene()
    const reasons = new PauseReasons(scene as unknown as Phaser.Scene)
    const director = makeDirector(reasons, scene)
    director.grantXp()
    reasons.set("connection")

    phaserBridge.emit("cmd:select-levelup-card", { cardKey: offerCards[0].cardKey })

    expect(reasons.has("levelUp")).toBe(false)
    expect(reasons.has("connection")).toBe(true)
    expect(isPaused()).toBe(true)
    expect(scene.scene.resume).not.toHaveBeenCalled()
    director.destroy()
  })

  it("the source of LevelUpDirector no longer touches scene.scene.pause/resume", () => {
    const source = readFileSync(resolve("src/game/systems/LevelUpDirector.ts"), "utf8")

    expect(source).not.toMatch(/scene\.scene\.(pause|resume)\(/)
  })
})
