import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/game/PhaserBridge", () => ({ phaserBridge: { on: vi.fn(() => () => undefined) } }))

import { InputAdapter } from "@/game/input/InputAdapter"
import type * as Phaser from "phaser"

const createKeyboard = () => ({
  createCursorKeys: vi.fn(() => ({})),
  addKeys: vi.fn(() => ({})),
  addCapture: vi.fn(),
  clearCaptures: vi.fn(),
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
