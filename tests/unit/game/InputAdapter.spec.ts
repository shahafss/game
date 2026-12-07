import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { InputAdapter } from "@/game/input/InputAdapter"
import { phaserBridge } from "@/game/PhaserBridge"
import type * as Phaser from "phaser"

const createKeyboard = () => ({
  createCursorKeys: vi.fn(() => ({})),
  addKeys: vi.fn(() => ({})),
  addCapture: vi.fn(),
  clearCaptures: vi.fn(),
  resetKeys: vi.fn(),
})

let keyboard: ReturnType<typeof createKeyboard>

// Every adapter subscribes to the real bridge's `cmd:apply-joystick`; destroying them after each
// test keeps the tests isolated (destroy is idempotent).
const created: InputAdapter[] = []
const track = (adapter: InputAdapter): InputAdapter => {
  created.push(adapter)
  return adapter
}

const createAdapter = (): InputAdapter =>
  track(new InputAdapter({ input: { keyboard } } as unknown as Phaser.Scene))

beforeEach(() => {
  keyboard = createKeyboard()
})

afterEach(() => {
  created.splice(0).forEach((adapter) => adapter.destroy())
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
    return { adapter: track(new InputAdapter(scene)), keys, canvas, resetKeys }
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

describe("InputAdapter move vector (feature 033, contract C5)", () => {
  // Feature 033, decision #14: the keys add to the joystick instead of overwriting it (the old
  // code let Right beat Left and Down beat Up, and a key replaced the joystick axis).
  interface KeyState {
    isDown: boolean
  }
  const setup = () => {
    const keys: Record<"W" | "A" | "S" | "D", KeyState> = {
      W: { isDown: false },
      A: { isDown: false },
      S: { isDown: false },
      D: { isDown: false },
    }
    const scene = {
      input: { keyboard: { ...createKeyboard(), addKeys: vi.fn(() => keys) } },
    } as unknown as Phaser.Scene
    const adapter = track(new InputAdapter(scene))
    const push = (x: number, y: number) => phaserBridge.emit("cmd:apply-joystick", { x, y })
    return { adapter, keys, push }
  }

  it("keeps a joystick pushed alone part of the way", () => {
    const { adapter, push } = setup()
    push(0.5, 0)
    expect(adapter.readVector()).toEqual({ x: 0.5, y: 0 })
  })

  it("moves right with Right alone", () => {
    const { adapter, keys } = setup()
    keys.D.isDown = true
    expect(adapter.readVector()).toEqual({ x: 1, y: 0 })
  })

  it("cancels Left and Right (Right no longer beats Left)", () => {
    const { adapter, keys } = setup()
    keys.A.isDown = true
    keys.D.isDown = true
    expect(adapter.readVector()).toEqual({ x: 0, y: 0 })
  })

  it("cancels Up and Down (Down no longer beats Up)", () => {
    const { adapter, keys } = setup()
    keys.W.isDown = true
    keys.S.isDown = true
    expect(adapter.readVector()).toEqual({ x: 0, y: 0 })
  })

  it("gives a unit diagonal for Right + Down", () => {
    const { adapter, keys } = setup()
    keys.D.isDown = true
    keys.S.isDown = true
    const vector = adapter.readVector()
    expect(vector.x).toBeCloseTo(0.7071, 4)
    expect(vector.y).toBeCloseTo(0.7071, 4)
  })

  it("sums the joystick (0.6, -0.6) and Left to (-0.4, -0.6)", () => {
    const { adapter, keys, push } = setup()
    push(0.6, -0.6)
    keys.A.isDown = true
    const vector = adapter.readVector()
    expect(vector.x).toBeCloseTo(-0.4, 6)
    expect(vector.y).toBeCloseTo(-0.6, 6)
  })

  it("scales the joystick (1, 0) + Up down to length 1", () => {
    const { adapter, keys, push } = setup()
    push(1, 0)
    keys.W.isDown = true
    const vector = adapter.readVector()
    expect(vector.x).toBeCloseTo(0.7071, 4)
    expect(vector.y).toBeCloseTo(-0.7071, 4)
  })

  it("writes into the given out object", () => {
    const { adapter, keys } = setup()
    keys.D.isDown = true
    const out = { x: 9, y: 9 }
    expect(adapter.readVector(out)).toBe(out)
    expect(out).toEqual({ x: 1, y: 0 })
  })
})
