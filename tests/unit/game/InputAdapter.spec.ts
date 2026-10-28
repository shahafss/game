import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/game/PhaserBridge", () => ({ phaserBridge: { on: vi.fn(() => () => undefined) } }))

import { InputAdapter } from "@/game/input/InputAdapter"
import type * as Phaser from "phaser"

const createKeyboard = () => ({
  createCursorKeys: vi.fn(() => ({})),
  addKeys: vi.fn(() => ({})),
  addCapture: vi.fn(),
  clearCaptures: vi.fn(),
  resetKeys: vi.fn(),
})

let keyboard: ReturnType<typeof createKeyboard>

const createAdapter = (): InputAdapter =>
  new InputAdapter({ input: { keyboard } } as unknown as Phaser.Scene)

beforeEach(() => {
  keyboard = createKeyboard()
})

describe("InputAdapter keyboard capture", () => {
  it("registers the WASD keys without capturing them", () => {
    createAdapter()

    const [, enableCapture] = keyboard.addKeys.mock.calls[0] as unknown as [unknown, boolean]
    expect(enableCapture).toBe(false)
  })

  it("holds no captures in the lobby, before a run starts", () => {
    createAdapter()

    expect(keyboard.clearCaptures).toHaveBeenCalled()
    expect(keyboard.addCapture).not.toHaveBeenCalled()
  })

  it("captures the arrow keys and space when a run starts", () => {
    const adapter = createAdapter()

    adapter.setCapture(true)

    expect(keyboard.addCapture).toHaveBeenCalledWith([38, 40, 37, 39, 32])
  })

  it("releases the captures when the run ends", () => {
    const adapter = createAdapter()
    adapter.setCapture(true)
    keyboard.clearCaptures.mockClear()

    adapter.setCapture(false)

    expect(keyboard.clearCaptures).toHaveBeenCalledTimes(1)
  })

  it("releases the captures when the scene shuts down", () => {
    const adapter = createAdapter()
    adapter.setCapture(true)
    keyboard.clearCaptures.mockClear()

    adapter.destroy()

    expect(keyboard.clearCaptures).toHaveBeenCalledTimes(1)
  })
})

describe("InputAdapter stuck keys on context menu and hidden tab", () => {
  // Phaser itself resets the keys on a window blur (KeyboardPlugin listens to the game's BLUR
  // event), but not on a hidden tab, so the context menu and visibilitychange are handled here.
  const createKeys = () => ({
    W: { isDown: false },
    A: { isDown: false },
    S: { isDown: false },
    D: { isDown: false },
  })

  const setup = () => {
    const canvas = document.createElement("canvas")
    document.body.appendChild(canvas)
    const keys = createKeys()
    const resetKeys = vi.fn(() => {
      for (const key of Object.values(keys)) key.isDown = false
    })
    const scene = {
      input: {
        keyboard: {
          ...createKeyboard(),
          addKeys: vi.fn(() => keys),
          resetKeys,
        },
      },
      game: { canvas },
    } as unknown as Phaser.Scene
    return { adapter: new InputAdapter(scene), keys, canvas, resetKeys }
  }

  const fireContextMenu = (target: EventTarget): Event => {
    const event = new Event("contextmenu", { bubbles: true, cancelable: true })
    target.dispatchEvent(event)
    return event
  }

  it("stops the hero on a context menu and moves the other way on the next key", () => {
    const { adapter, keys } = setup()
    keys.D.isDown = true
    expect(adapter.readVector().x).toBe(1)

    fireContextMenu(document.body)

    expect(keys.D.isDown).toBe(false)
    expect(adapter.readVector()).toEqual({ x: 0, y: 0 })
    keys.A.isDown = true
    expect(adapter.readVector().x).toBe(-1)
  })

  it("stops the hero when the tab becomes hidden, and not when it becomes visible", () => {
    const { adapter, keys, resetKeys } = setup()
    const setHidden = (hidden: boolean) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
      document.dispatchEvent(new Event("visibilitychange"))
    }
    keys.D.isDown = true

    setHidden(false)
    expect(resetKeys).not.toHaveBeenCalled()
    expect(adapter.readVector().x).toBe(1)

    setHidden(true)
    expect(adapter.readVector()).toEqual({ x: 0, y: 0 })
    setHidden(false)
  })

  it("prevents the browser menu over the canvas only", () => {
    const { canvas } = setup()

    expect(fireContextMenu(canvas).defaultPrevented).toBe(true)
    expect(fireContextMenu(document.body).defaultPrevented).toBe(false)
  })

  it("stops resetting and preventing after destroy", () => {
    const { adapter, canvas, resetKeys } = setup()
    adapter.destroy()
    resetKeys.mockClear()

    expect(fireContextMenu(canvas).defaultPrevented).toBe(false)
    expect(resetKeys).not.toHaveBeenCalled()

    Object.defineProperty(document, "hidden", { configurable: true, get: () => true })
    document.dispatchEvent(new Event("visibilitychange"))
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false })
    expect(resetKeys).not.toHaveBeenCalled()
  })
})
