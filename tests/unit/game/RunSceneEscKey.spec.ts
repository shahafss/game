import { afterEach, describe, expect, it, vi } from "vitest"
import { RunScene } from "@/game/scenes/RunScene"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"

// RunScene needs a booted Phaser game, so wireEscKey() is called on a bare instance with a fake
// keyboard plugin. The fake key records its "down" listeners so the test can fire them with a
// keyboard event. Resuming with Escape is the Pause screen's job (Phaser drops keys while the scene
// is paused), so the scene only pauses.
type KeyHandler = (key: unknown, event: KeyboardEvent) => void

type EscKeyProbe = {
  waitingForStart: boolean
  runEnded: boolean
  victoryCollector: { isCollecting: boolean }
  unsubs: Array<() => void>
  input: { keyboard: { addKey: ReturnType<typeof vi.fn> } }
  scene: { isPaused: () => boolean }
  wireEscKey: () => void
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
  const probe = Object.create(RunScene.prototype) as EscKeyProbe
  probe.waitingForStart = false
  probe.runEnded = false
  probe.victoryCollector = { isCollecting: false }
  probe.unsubs = []
  probe.input = { keyboard: { addKey: vi.fn(() => key) } }
  probe.scene = { isPaused: () => false }
  probe.wireEscKey()
  const pressEsc = (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", { key: "Escape", ...init })
    handlers.slice().forEach((handler) => handler(key, event))
  }
  return { probe, handlers, pressEsc }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("RunScene Esc key", () => {
  it("emits cmd:pause when Esc goes down during a run", () => {
    const spy = spyOnBridge("cmd:pause")
    const { pressEsc } = createProbe()

    pressEsc()

    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith({})
  })

  it("never emits cmd:resume (the Pause screen resumes on Escape)", () => {
    const spy = spyOnBridge("cmd:resume")
    const { probe, pressEsc } = createProbe()
    probe.scene.isPaused = () => true

    pressEsc()

    expect(spy).not.toHaveBeenCalled()
  })

  it("ignores a held Esc (key repeat), so a held key does not pause the run it just resumed", () => {
    const spy = spyOnBridge("cmd:pause")
    const { pressEsc } = createProbe()

    pressEsc({ repeat: true })

    expect(spy).not.toHaveBeenCalled()
  })

  it("does nothing before the run starts", () => {
    const spy = spyOnBridge("cmd:pause")
    const { probe, pressEsc } = createProbe()
    probe.waitingForStart = true

    pressEsc()

    expect(spy).not.toHaveBeenCalled()
  })

  it("does nothing after the run ended", () => {
    const spy = spyOnBridge("cmd:pause")
    const { probe, pressEsc } = createProbe()
    probe.runEnded = true

    pressEsc()

    expect(spy).not.toHaveBeenCalled()
  })

  it("does nothing while the victory collection runs", () => {
    const spy = spyOnBridge("cmd:pause")
    const { probe, pressEsc } = createProbe()
    probe.victoryCollector.isCollecting = true

    pressEsc()

    expect(spy).not.toHaveBeenCalled()
  })

  it("removes the listener on shutdown", () => {
    const { probe, handlers } = createProbe()

    for (const unsub of probe.unsubs) unsub()

    expect(handlers).toHaveLength(0)
  })
})
