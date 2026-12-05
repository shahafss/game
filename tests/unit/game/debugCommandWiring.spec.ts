import { afterEach, describe, expect, it, vi } from "vitest"
import { RunScene } from "@/game/scenes/RunScene"
import { phaserBridge } from "@/game/PhaserBridge"

// Feature 015 T026 review follow-up: the dev-only crowd command (FR-028, SC-004) is wired only
// when import.meta.env.DEV is true, and its listener is removed when the scene shuts down.

type WiringProbe = {
  unsubs: Array<() => void>
  waitingForStart: boolean
  runEnded: boolean
  isActive: boolean
  scene: { isPaused: () => boolean }
  specialSkills: { wireCommand: () => () => void }
  pauseReasons: { wireCommands: () => () => void }
  victoryCollector: { isCollecting: boolean }
  applyDebugSpeed: ReturnType<typeof vi.fn>
  player: { hp: number; getWorldPosition: () => { x: number; y: number } }
  gearDrops: { spawnDisplayMaterialAt: ReturnType<typeof vi.fn> }
  emitHpNow: ReturnType<typeof vi.fn>
  healPickups: { jumpTo: ReturnType<typeof vi.fn> } // feature 043
  stageDir: {
    spawnDebugType: ReturnType<typeof vi.fn>
    setOverride: ReturnType<typeof vi.fn>
    jumpTo: ReturnType<typeof vi.fn>
    phase: string
    stageTimeMs: number
  }
  stageLook: { setShapeOutlines: ReturnType<typeof vi.fn> } | null
  endRun: ReturnType<typeof vi.fn>
  wireCommands: () => void
  shutdown: () => void
}

const createProbe = (): WiringProbe => {
  const scene = Object.create(RunScene.prototype) as WiringProbe
  scene.unsubs = []
  scene.waitingForStart = false
  scene.runEnded = false
  scene.isActive = true
  scene.scene = { isPaused: () => false }
  scene.specialSkills = { wireCommand: () => () => undefined }
  scene.pauseReasons = { wireCommands: () => () => undefined }
  scene.victoryCollector = { isCollecting: false }
  scene.applyDebugSpeed = vi.fn()
  scene.player = { hp: 100, getWorldPosition: () => ({ x: 500, y: 400 }) }
  scene.gearDrops = { spawnDisplayMaterialAt: vi.fn() }
  scene.emitHpNow = vi.fn()
  scene.healPickups = { jumpTo: vi.fn() }
  scene.stageDir = {
    spawnDebugType: vi.fn(),
    setOverride: vi.fn(),
    jumpTo: vi.fn(),
    phase: "playing",
    stageTimeMs: 123_456,
  }
  scene.stageLook = { setShapeOutlines: vi.fn() }
  scene.endRun = vi.fn()
  return scene
}

afterEach(() => {
  vi.unstubAllEnvs()
})

// Feature 016 T026 rewrite: the crowd command now reaches `stageDir.spawnDebugType("grunt", count)`
// (the old `spawnDebugGrunts` was generalized, research R13). Reason: only the director method name
// changed; the DEV-only registration and the cleanup these cases pin are unchanged.
describe("RunScene cmd:debug-spawn-crowd wiring", () => {
  it("is handled under DEV and unsubscribed on shutdown", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-spawn-crowd", { count: 25 })
    expect(scene.stageDir.spawnDebugType).toHaveBeenCalledTimes(1)
    expect(scene.stageDir.spawnDebugType).toHaveBeenCalledWith("grunt", 25)

    try {
      scene.shutdown()
    } catch {
      // the rest of the teardown needs a booted scene; the listeners are removed first
    }
    phaserBridge.emit("cmd:debug-spawn-crowd", { count: 25 })
    expect(scene.stageDir.spawnDebugType).toHaveBeenCalledTimes(1)
  })

  it("is not registered outside DEV", () => {
    vi.stubEnv("DEV", false)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-spawn-crowd", { count: 25 })

    expect(scene.stageDir.spawnDebugType).not.toHaveBeenCalled()
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })
})

// Feature 015 T031 (research R14; FR-047): the dev jump exists only in DEV.
describe("RunScene cmd:debug-jump-to-time wiring", () => {
  it("jumps the stage director under DEV and is unsubscribed on shutdown", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-jump-to-time", { stageTimeMs: 290_000 })
    expect(scene.stageDir.jumpTo).toHaveBeenCalledWith(290_000)
    // Feature 043: the heal cursor gets the time the director actually jumped to (its stageTimeMs
    // after the jump, which the stub holds at 123456), not the requested 290000.
    expect(scene.healPickups.jumpTo).toHaveBeenCalledTimes(1)
    expect(scene.healPickups.jumpTo).toHaveBeenCalledWith(123_456)

    try {
      scene.shutdown()
    } catch {
      // the rest of the teardown needs a booted scene; the listeners are removed first
    }
    phaserBridge.emit("cmd:debug-jump-to-time", { stageTimeMs: 1_000 })
    expect(scene.stageDir.jumpTo).toHaveBeenCalledTimes(1)
  })

  it("is not registered outside DEV", () => {
    vi.stubEnv("DEV", false)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-jump-to-time", { stageTimeMs: 290_000 })

    expect(scene.stageDir.jumpTo).not.toHaveBeenCalled()
    expect(scene.healPickups.jumpTo).not.toHaveBeenCalled()
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })

  it("ignores the jump in a boss fight, before the run starts, after it ended and for a bad time", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    scene.stageDir.phase = "bossFight"
    phaserBridge.emit("cmd:debug-jump-to-time", { stageTimeMs: 1_000 })
    scene.stageDir.phase = "playing"
    scene.waitingForStart = true
    phaserBridge.emit("cmd:debug-jump-to-time", { stageTimeMs: 1_000 })
    scene.waitingForStart = false
    scene.runEnded = true
    phaserBridge.emit("cmd:debug-jump-to-time", { stageTimeMs: 1_000 })
    scene.runEnded = false
    phaserBridge.emit("cmd:debug-jump-to-time", { stageTimeMs: Number.NaN })

    expect(scene.stageDir.jumpTo).not.toHaveBeenCalled()
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })
})

// Feature 015 T032 (research R14; FR-047a): the speed command exists only in DEV.
describe("RunScene cmd:debug-set-speed wiring", () => {
  it("sets the speed under DEV and is unsubscribed on shutdown", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-set-speed", { speed: 4 })
    expect(scene.applyDebugSpeed).toHaveBeenCalledWith(4)

    try {
      scene.shutdown()
    } catch {
      // the rest of the teardown needs a booted scene; the listeners are removed first
    }
    phaserBridge.emit("cmd:debug-set-speed", { speed: 2 })
    expect(scene.applyDebugSpeed).toHaveBeenCalledTimes(1)
  })

  it("is not registered outside DEV, and ignores a speed that is not offered", () => {
    vi.stubEnv("DEV", false)
    const off = createProbe()
    off.wireCommands()
    phaserBridge.emit("cmd:debug-set-speed", { speed: 4 })
    expect(off.applyDebugSpeed).not.toHaveBeenCalled()

    vi.stubEnv("DEV", true)
    const on = createProbe()
    on.wireCommands()
    phaserBridge.emit("cmd:debug-set-speed", { speed: 3 as never })
    expect(on.applyDebugSpeed).not.toHaveBeenCalled()
    on.unsubs.forEach((unsubscribe) => unsubscribe())
  })
})

// Feature 016 T026 (research R13; FR-027, FR-028): the type spawn and the feature override.
describe("RunScene cmd:debug-spawn-type wiring", () => {
  it("spawns the type under DEV and is unsubscribed on shutdown", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-spawn-type", { archetype: "shaman", count: 10 })
    expect(scene.stageDir.spawnDebugType).toHaveBeenCalledWith("shaman", 10)
    phaserBridge.emit("cmd:debug-spawn-type", { archetype: "splitterCopy", count: 1 })
    expect(scene.stageDir.spawnDebugType).toHaveBeenLastCalledWith("splitterCopy", 1)

    try {
      scene.shutdown()
    } catch {
      // the rest of the teardown needs a booted scene; the listeners are removed first
    }
    phaserBridge.emit("cmd:debug-spawn-type", { archetype: "shaman", count: 10 })
    expect(scene.stageDir.spawnDebugType).toHaveBeenCalledTimes(2)
  })

  it("is not registered outside DEV", () => {
    vi.stubEnv("DEV", false)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-spawn-type", { archetype: "shaman", count: 10 })

    expect(scene.stageDir.spawnDebugType).not.toHaveBeenCalled()
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })

  it("ignores an unknown type, a count that is not offered, and a run that is not live", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-spawn-type", { archetype: "elite" as never, count: 10 })
    phaserBridge.emit("cmd:debug-spawn-type", { archetype: "grunt", count: 7 as never })
    scene.waitingForStart = true
    phaserBridge.emit("cmd:debug-spawn-type", { archetype: "grunt", count: 10 })
    scene.waitingForStart = false
    scene.runEnded = true
    phaserBridge.emit("cmd:debug-spawn-type", { archetype: "grunt", count: 10 })
    scene.runEnded = false
    scene.scene = { isPaused: () => true }
    phaserBridge.emit("cmd:debug-spawn-type", { archetype: "grunt", count: 10 })

    expect(scene.stageDir.spawnDebugType).not.toHaveBeenCalled()
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })
})

describe("RunScene cmd:debug-feature-override wiring", () => {
  it("sets and clears the override under DEV and is unsubscribed on shutdown", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-feature-override", { archetype: "bomber" })
    expect(scene.stageDir.setOverride).toHaveBeenLastCalledWith("bomber")
    phaserBridge.emit("cmd:debug-feature-override", { archetype: null })
    expect(scene.stageDir.setOverride).toHaveBeenLastCalledWith(null)

    try {
      scene.shutdown()
    } catch {
      // the rest of the teardown needs a booted scene; the listeners are removed first
    }
    phaserBridge.emit("cmd:debug-feature-override", { archetype: "bomber" })
    expect(scene.stageDir.setOverride).toHaveBeenCalledTimes(2)
  })

  it("is not registered outside DEV", () => {
    vi.stubEnv("DEV", false)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-feature-override", { archetype: "bomber" })

    expect(scene.stageDir.setOverride).not.toHaveBeenCalled()
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })

  it("ignores the command before the run starts and after it ends", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    scene.waitingForStart = true
    phaserBridge.emit("cmd:debug-feature-override", { archetype: "bomber" })
    scene.waitingForStart = false
    scene.runEnded = true
    phaserBridge.emit("cmd:debug-feature-override", { archetype: "bomber" })

    expect(scene.stageDir.setOverride).not.toHaveBeenCalled()
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })

  it("ignores a type the stream cannot draw", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-feature-override", { archetype: "splitterCopy" as never })
    phaserBridge.emit("cmd:debug-feature-override", { archetype: "elite" as never })

    expect(scene.stageDir.setOverride).not.toHaveBeenCalled()
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })
})

// feature 017: US5 death (T028, contracts/bridge-ui.md): the dev panel's "Kill hero" sets the hero's
// HP to 0 so the death flow runs (E2E, manual check). DEV only; ignored outside a live run.
describe("RunScene cmd:debug-kill-hero wiring", () => {
  it("sets the hero's HP to 0 under DEV, tells the HUD, and is unsubscribed on shutdown", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-kill-hero", {})
    expect(scene.player.hp).toBe(0)
    expect(scene.emitHpNow).toHaveBeenCalledTimes(1)

    scene.player.hp = 100
    try {
      scene.shutdown()
    } catch {
      // the rest of the teardown needs a booted scene; the listeners are removed first
    }
    phaserBridge.emit("cmd:debug-kill-hero", {})
    expect(scene.player.hp).toBe(100)
  })

  it("is not registered outside DEV", () => {
    vi.stubEnv("DEV", false)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-kill-hero", {})

    expect(scene.player.hp).toBe(100)
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })

  it("is ignored before the run starts, after it ended and during the victory collection", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    scene.waitingForStart = true
    phaserBridge.emit("cmd:debug-kill-hero", {})
    scene.waitingForStart = false
    scene.runEnded = true
    phaserBridge.emit("cmd:debug-kill-hero", {})
    scene.runEnded = false
    scene.victoryCollector.isCollecting = true
    phaserBridge.emit("cmd:debug-kill-hero", {})

    expect(scene.player.hp).toBe(100)
    expect(scene.emitHpNow).not.toHaveBeenCalled()
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })
})

// Feature 021 T019 (contracts/obstacles-in-run.md "StageObstacles"): the DEV outline toggle.
describe("RunScene cmd:debug-obstacle-outlines wiring", () => {
  it("reaches the stage look under DEV and is unsubscribed on shutdown", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-obstacle-outlines", { visible: true })
    expect(scene.stageLook?.setShapeOutlines).toHaveBeenLastCalledWith(true)
    phaserBridge.emit("cmd:debug-obstacle-outlines", { visible: false })
    expect(scene.stageLook?.setShapeOutlines).toHaveBeenLastCalledWith(false)

    try {
      scene.shutdown()
    } catch {
      // the rest of the teardown needs a booted scene; the listeners are removed first
    }
    phaserBridge.emit("cmd:debug-obstacle-outlines", { visible: true })
    expect(scene.stageLook?.setShapeOutlines).toHaveBeenCalledTimes(2)
  })

  it("is not registered outside DEV", () => {
    vi.stubEnv("DEV", false)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-obstacle-outlines", { visible: true })

    expect(scene.stageLook?.setShapeOutlines).not.toHaveBeenCalled()
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })

  it("does not throw without a stage look", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.stageLook = null
    scene.wireCommands()

    expect(() => phaserBridge.emit("cmd:debug-obstacle-outlines", { visible: true })).not.toThrow()
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })
})

// Feature 025 T029 review follow-up: the loot showcase sends `kind: "material"` with the material,
// and the hook must hand that material to the display-only spawn (a dropped argument would still
// compile and spawn nothing useful).
describe("RunScene cmd:debug-spawn-loot material wiring", () => {
  it("passes the material and the offset position to the display-only spawn", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-spawn-loot", {
      kind: "material",
      dx: 120,
      dy: -30,
      material: "scroll_high",
    })

    expect(scene.gearDrops.spawnDisplayMaterialAt).toHaveBeenCalledTimes(1)
    const [x, y, material, stageTimeMs] = scene.gearDrops.spawnDisplayMaterialAt.mock.calls[0]
    expect({ x, y, material, stageTimeMs }).toEqual({
      x: 620,
      y: 370,
      material: "scroll_high",
      stageTimeMs: scene.stageDir.stageTimeMs,
    })
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })
})

// Feature 034 T006 (research R1, R2; FR-009): the DEV victory releases the alive enemies only (a
// killed enemy's slot is already free) and removes every playing corpse.
describe("RunScene cmd:debug-trigger-victory wiring", () => {
  type VictoryProbe = WiringProbe & {
    enemies: { all: Array<{ alive: boolean }>; release: ReturnType<typeof vi.fn> }
    corpses: { clearAll: ReturnType<typeof vi.fn> }
    bossDir: { releaseBosses: ReturnType<typeof vi.fn> }
    handleVictory: ReturnType<typeof vi.fn>
  }

  const createVictoryProbe = (): VictoryProbe => {
    const scene = createProbe() as VictoryProbe
    scene.enemies = { all: [{ alive: true }, { alive: false }, { alive: true }], release: vi.fn() }
    scene.corpses = { clearAll: vi.fn() }
    scene.bossDir = { releaseBosses: vi.fn() }
    scene.handleVictory = vi.fn()
    return scene
  }

  it("releases only the alive enemies, clears the corpses and wins the run (DEV)", () => {
    vi.stubEnv("DEV", true)
    const scene = createVictoryProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-trigger-victory", {})

    const [first, killed, third] = scene.enemies.all
    expect(scene.enemies.release).toHaveBeenCalledTimes(2)
    expect(scene.enemies.release).toHaveBeenCalledWith(first)
    expect(scene.enemies.release).toHaveBeenCalledWith(third)
    expect(scene.enemies.release).not.toHaveBeenCalledWith(killed)
    expect(scene.corpses.clearAll).toHaveBeenCalledTimes(1)
    expect(scene.bossDir.releaseBosses).toHaveBeenCalledTimes(1)
    expect(scene.handleVictory).toHaveBeenCalledTimes(1)
    expect(scene.corpses.clearAll.mock.invocationCallOrder[0]).toBeLessThan(
      scene.handleVictory.mock.invocationCallOrder[0]
    )
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })
})

// Feature 033 (research R1): the pause menu's confirmed Surrender (cmd:end-run) ends the run as a
// surrender, not as a death.
describe("RunScene cmd:end-run wiring", () => {
  it("ends the run with the surrender outcome", () => {
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:end-run", {})

    expect(scene.endRun).toHaveBeenCalledTimes(1)
    expect(scene.endRun).toHaveBeenCalledWith("surrender")
    scene.unsubs.forEach((unsubscribe) => unsubscribe())
  })
})
