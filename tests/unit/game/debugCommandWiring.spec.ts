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
  stageDir: { spawnDebugGrunts: ReturnType<typeof vi.fn>; jumpTo: ReturnType<typeof vi.fn>; phase: string }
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
  scene.stageDir = { spawnDebugGrunts: vi.fn(), jumpTo: vi.fn(), phase: "playing" }
  return scene
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("RunScene cmd:debug-spawn-crowd wiring", () => {
  it("is handled under DEV and unsubscribed on shutdown", () => {
    vi.stubEnv("DEV", true)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-spawn-crowd", { count: 25 })
    expect(scene.stageDir.spawnDebugGrunts).toHaveBeenCalledTimes(1)
    expect(scene.stageDir.spawnDebugGrunts).toHaveBeenCalledWith(25)

    try {
      scene.shutdown()
    } catch {
      // the rest of the teardown needs a booted scene; the listeners are removed first
    }
    phaserBridge.emit("cmd:debug-spawn-crowd", { count: 25 })
    expect(scene.stageDir.spawnDebugGrunts).toHaveBeenCalledTimes(1)
  })

  it("is not registered outside DEV", () => {
    vi.stubEnv("DEV", false)
    const scene = createProbe()
    scene.wireCommands()

    phaserBridge.emit("cmd:debug-spawn-crowd", { count: 25 })

    expect(scene.stageDir.spawnDebugGrunts).not.toHaveBeenCalled()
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
