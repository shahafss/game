import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import { RunScene } from "@/game/scenes/RunScene"
import { DevTimings } from "@/game/systems/DevTimings"
import type { PhysicsSlices } from "@/data/runClock.rules"

// Feature 039 T005 (research R2, R6; contracts/run-clock.md step 4): RunScene steps the Arcade world
// itself (the config sets `customUpdate: true`, `fixedStep: false`), on the frame's game time, in
// equal slices of at most 20 ms. The first slice goes through `world.update` (body pre-update with the
// sprite sync, integration, colliders); the others through `world.step`, which takes seconds.

type WorldStub = {
  isPaused: boolean
  update: ReturnType<typeof vi.fn>
  step: ReturnType<typeof vi.fn>
}

type StepProbe = {
  physics: { world: WorldStub }
  physicsSlicesScratch: PhysicsSlices
  devTimings: DevTimings | null
  stepPhysics: (time: number, gameDeltaMs: number) => void
}

const createStepProbe = (): StepProbe => {
  const scene = Object.create(RunScene.prototype) as StepProbe
  scene.physics = { world: { isPaused: false, update: vi.fn(), step: vi.fn() } }
  scene.physicsSlicesScratch = { count: 0, sliceMs: 0 }
  scene.devTimings = null
  return scene
}

describe("RunScene.stepPhysics", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("steps a 16.7 ms frame once, through the world's update", () => {
    const scene = createStepProbe()

    scene.stepPhysics(1234, 16.7)

    expect(scene.physics.world.update).toHaveBeenCalledTimes(1)
    expect(scene.physics.world.update).toHaveBeenCalledWith(1234, 16.7)
    expect(scene.physics.world.step).not.toHaveBeenCalled()
  })

  it("cuts 50 ms into three equal slices: one update, then two steps in seconds", () => {
    const scene = createStepProbe()
    const world = scene.physics.world

    scene.stepPhysics(1234, 50)

    expect(world.update).toHaveBeenCalledTimes(1)
    expect(world.update).toHaveBeenCalledWith(1234, 50 / 3)
    expect(world.step).toHaveBeenCalledTimes(2)
    expect(world.step).toHaveBeenNthCalledWith(1, 50 / 3 / 1000)
    expect(world.step).toHaveBeenNthCalledWith(2, 50 / 3 / 1000)
    expect(world.update.mock.invocationCallOrder[0]).toBeLessThan(
      world.step.mock.invocationCallOrder[0]
    )
  })

  it("writes the slices into the scene's scratch object (no allocation)", () => {
    const scene = createStepProbe()
    const scratch = scene.physicsSlicesScratch

    scene.stepPhysics(0, 50)

    expect(scene.physicsSlicesScratch).toBe(scratch)
    expect(scratch.count).toBe(3)
    expect(scratch.sliceMs).toBe(50 / 3)
  })

  it("makes no world call for a zero delta", () => {
    const scene = createStepProbe()

    scene.stepPhysics(1234, 0)

    expect(scene.physics.world.update).not.toHaveBeenCalled()
    expect(scene.physics.world.step).not.toHaveBeenCalled()
  })

  it("makes no world call while the world is paused (world.step does not check the pause)", () => {
    const scene = createStepProbe()
    scene.physics.world.isPaused = true

    scene.stepPhysics(1234, 50)

    expect(scene.physics.world.update).not.toHaveBeenCalled()
    expect(scene.physics.world.step).not.toHaveBeenCalled()
  })

  it("records the step's duration in the dev physics timing (DEV)", () => {
    vi.stubEnv("DEV", true)
    const scene = createStepProbe()
    scene.devTimings = new DevTimings()

    scene.stepPhysics(0, 16)

    expect(scene.devTimings.physics.count).toBe(1)
    expect(scene.devTimings.physics.mean).toBeGreaterThanOrEqual(0)
  })

  it("records no dev physics timing for a frame without a step", () => {
    vi.stubEnv("DEV", true)
    const scene = createStepProbe()
    scene.devTimings = new DevTimings()

    scene.stepPhysics(0, 0)

    expect(scene.devTimings.physics.count).toBe(0)
  })

  it("records no dev physics timing in a production build", () => {
    vi.stubEnv("DEV", false)
    const scene = createStepProbe()
    scene.devTimings = new DevTimings()

    scene.stepPhysics(0, 16)

    expect(scene.physics.world.update).toHaveBeenCalledTimes(1)
    expect(scene.devTimings.physics.count).toBe(0)
  })
})

// Feature 039 T007 (research R4; contracts/run-clock.md steps 1 and 7): RunScene keeps the Blink scale
// in its own field. The world's visuals (every scene tween, the sprite animations that time the
// enemies' walk and axe swing) run on dev speed x Blink scale; the scene clock (heartbeat, bow
// release, hit flash) on the dev speed only.
type ClockProbe = {
  debugSpeed: number
  blinkScale: number
  heartbeatTimer: null
  tweens?: { timeScale: number }
  anims?: { globalTimeScale: number }
  time?: { timeScale: number; addEvent: ReturnType<typeof vi.fn> }
  applyClockScales: () => void
  applyDebugSpeed: (speed: number) => void
}

// No `specialSkills` on the probe: create() calls applyDebugSpeed(1) before it builds them.
const createClockProbe = (): ClockProbe => {
  const scene = Object.create(RunScene.prototype) as ClockProbe
  scene.debugSpeed = 1
  scene.blinkScale = 1
  scene.heartbeatTimer = null
  scene.tweens = { timeScale: 1 }
  scene.anims = { globalTimeScale: 1 }
  scene.time = { timeScale: 1, addEvent: vi.fn() }
  return scene
}

describe("RunScene.applyClockScales", () => {
  it("runs the tweens and the sprite animations on dev speed x Blink scale, the scene clock on the dev speed", () => {
    const scene = createClockProbe()
    scene.debugSpeed = 2
    scene.blinkScale = 0.2

    scene.applyClockScales()

    expect(scene.tweens?.timeScale).toBe(0.4)
    expect(scene.anims?.globalTimeScale).toBe(0.4)
    expect(scene.time?.timeScale).toBe(2)
  })

  it("applyDebugSpeed keeps the Blink scale on the tweens and the sprite animations", () => {
    const scene = createClockProbe()
    scene.blinkScale = 0.2

    scene.applyDebugSpeed(4)

    expect(scene.tweens?.timeScale).toBe(0.8)
    expect(scene.anims?.globalTimeScale).toBe(0.8)
    expect(scene.time?.timeScale).toBe(4)
  })

  it("applyDebugSpeed(1) works before the special skills exist (cold boot, plan review C1)", () => {
    const scene = createClockProbe()
    scene.anims = { globalTimeScale: 0.5 }

    expect(() => scene.applyDebugSpeed(1)).not.toThrow()
    expect(scene.tweens?.timeScale).toBe(1)
    expect(scene.anims.globalTimeScale).toBe(1)
    expect(scene.time?.timeScale).toBe(1)
  })

  it("does not throw on a scene without tweens, animations or clock (the Blink's clear() in shutdown)", () => {
    const scene = createClockProbe()
    scene.tweens = undefined
    scene.anims = undefined
    scene.time = undefined
    scene.blinkScale = 1

    expect(() => scene.applyClockScales()).not.toThrow()
  })

  it("create() resets the Blink scale before applyDebugSpeed(1) and hands the skill system the callback", () => {
    // create() needs a whole scene, so the wiring is pinned on the source (like the obstacle order test).
    const source = readFileSync("src/game/scenes/RunScene.ts", "utf8")
    const createAt = source.indexOf("  create(")
    const resetAt = source.indexOf("this.blinkScale = 1", createAt)
    const firstSpeedAt = source.indexOf("this.applyDebugSpeed(1)", createAt)
    expect(createAt).toBeGreaterThan(0)
    expect(resetAt).toBeGreaterThan(createAt)
    expect(firstSpeedAt).toBeGreaterThan(resetAt)

    const skillsAt = source.indexOf("new SpecialSkillSystem(", createAt)
    const callbackAt = source.indexOf("this.blinkScale = scale", skillsAt)
    const applyAt = source.indexOf("this.applyClockScales()", callbackAt)
    const constructorEndAt = source.indexOf("\n    )\n", skillsAt)
    expect(skillsAt).toBeGreaterThan(firstSpeedAt)
    expect(callbackAt).toBeGreaterThan(skillsAt)
    expect(applyAt).toBeGreaterThan(callbackAt)
    expect(constructorEndAt).toBeGreaterThan(applyAt)
  })
})
