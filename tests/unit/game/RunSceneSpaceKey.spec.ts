import { afterEach, describe, expect, it, vi } from "vitest"
import { RunScene } from "@/game/scenes/RunScene"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"

// RunScene needs a booted Phaser game, so wireSpaceKey() is called on a bare instance with a
// fake keyboard plugin. The fake key records its "down" listeners so the test can fire them.
type KeyHandler = () => void

type SpaceKeyProbe = {
  waitingForStart: boolean
  runEnded: boolean
  victoryCollector: { isCollecting: boolean }
  unsubs: Array<() => void>
  input: { keyboard: { addKey: ReturnType<typeof vi.fn> } }
  wireSpaceKey: () => void
}

const createProbe = () => {
  const handlers: KeyHandler[] = []
  const key = {
    on: vi.fn((_event: string, handler: KeyHandler) => {
      handlers.push(handler)
    }),
    off: vi.fn((_event: string, handler: KeyHandler) => {
      const index = handlers.indexOf(handler)
      if (index >= 0) handlers.splice(index, 1)
    }),
  }
  const scene = Object.create(RunScene.prototype) as SpaceKeyProbe
  scene.waitingForStart = false
  scene.runEnded = false
  scene.victoryCollector = { isCollecting: false }
  scene.unsubs = []
  scene.input = { keyboard: { addKey: vi.fn(() => key) } }
  scene.wireSpaceKey()
  const pressSpace = () => handlers.slice().forEach((handler) => handler())
  return { scene, key, handlers, pressSpace }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("RunScene space key", () => {
  it("emits cmd:use-special-skill when space goes down during a run", () => {
    const spy = spyOnBridge("cmd:use-special-skill")
    const { pressSpace } = createProbe()

    pressSpace()

    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith({})
  })

  it("does nothing before the run starts", () => {
    const spy = spyOnBridge("cmd:use-special-skill")
    const { scene, pressSpace } = createProbe()
    scene.waitingForStart = true

    pressSpace()

    expect(spy).not.toHaveBeenCalled()
  })

  it("does nothing after the run ended", () => {
    const spy = spyOnBridge("cmd:use-special-skill")
    const { scene, pressSpace } = createProbe()
    scene.runEnded = true

    pressSpace()

    expect(spy).not.toHaveBeenCalled()
  })

  it("does nothing while the victory collection runs", () => {
    const spy = spyOnBridge("cmd:use-special-skill")
    const { scene, pressSpace } = createProbe()
    scene.victoryCollector.isCollecting = true

    pressSpace()

    expect(spy).not.toHaveBeenCalled()
  })

  it("removes the listener on shutdown", () => {
    const { scene, handlers } = createProbe()

    for (const unsub of scene.unsubs) unsub()

    expect(handlers).toHaveLength(0)
  })
})
