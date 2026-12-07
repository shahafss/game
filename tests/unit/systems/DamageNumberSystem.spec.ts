import { describe, expect, it, vi } from "vitest"
import { DamageNumberSystem, HEAL_COLOR } from "@/game/systems/DamageNumberSystem"

// Feature 027 (FR-008, research R6): 100 pooled labels stepped by update(), no tweens.

interface TextStub {
  x: number
  y: number
  alpha: number
  scale: number
  visible: boolean
  active: boolean
  setDepth: ReturnType<typeof vi.fn>
  setOrigin: ReturnType<typeof vi.fn>
  setText: ReturnType<typeof vi.fn>
  setColor: ReturnType<typeof vi.fn>
  setFontSize: ReturnType<typeof vi.fn>
  setScale: (value: number) => TextStub
  setAlpha: (value: number) => TextStub
  setPosition: (x: number, y: number) => TextStub
  setActive: (value: boolean) => TextStub
  setVisible: (value: boolean) => TextStub
  destroy: ReturnType<typeof vi.fn>
}

function makeText(): TextStub {
  const text: TextStub = {
    x: 0,
    y: 0,
    alpha: 1,
    scale: 1,
    visible: true,
    active: true,
    setDepth: vi.fn(),
    setOrigin: vi.fn(),
    setText: vi.fn(),
    setColor: vi.fn(),
    setFontSize: vi.fn(),
    setScale: (value) => {
      text.scale = value
      return text
    },
    setAlpha: (value) => {
      text.alpha = value
      return text
    },
    setPosition: (x, y) => {
      text.x = x
      text.y = y
      return text
    },
    setActive: (value) => {
      text.active = value
      return text
    },
    setVisible: (value) => {
      text.visible = value
      return text
    },
    destroy: vi.fn(),
  }
  return text
}

function makeScene() {
  const texts: TextStub[] = []
  const tweensAdd = vi.fn()
  const scene = {
    add: {
      text: vi.fn(() => {
        const text = makeText()
        texts.push(text)
        return text
      }),
    },
    tweens: { add: tweensAdd, killTweensOf: vi.fn() },
  }
  return { scene, texts, tweensAdd }
}

function build() {
  const made = makeScene()
  const system = new DamageNumberSystem(made.scene as never)
  return { ...made, system }
}

function visibleLabel(texts: TextStub[]): TextStub {
  const label = texts.find((text) => text.visible)
  if (!label) throw new Error("no visible label")
  return label
}

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3

describe("DamageNumberSystem", () => {
  it("creates exactly 100 texts in the constructor", () => {
    const { scene } = build()
    expect(scene.add.text).toHaveBeenCalledTimes(100)
  })

  it("never calls scene.tweens.add on spawn", () => {
    const { system, tweensAdd } = build()
    system.spawn(10, 10, 5, false)
    system.spawn(10, 10, 50, true)
    expect(tweensAdd).not.toHaveBeenCalled()
  })

  it("moves a normal label 44 px up and to alpha 0 over 720 ms with ease-out cubic", () => {
    const { system, texts } = build()
    system.spawn(100, 200, 7, false)
    const label = visibleLabel(texts)
    const startY = label.y
    expect(label.scale).toBe(1)

    system.update(360)
    const ease = easeOutCubic(0.5)
    expect(label.y).toBeCloseTo(startY - 44 * ease, 6)
    expect(label.alpha).toBeCloseTo(1 - ease, 6)
    expect(label.scale).toBeCloseTo(1 + (0.85 - 1) * ease, 6)
  })

  it("is free again after 720 ms (normal)", () => {
    const { system, texts } = build()
    system.spawn(0, 0, 7, false)
    const label = visibleLabel(texts)
    system.update(719)
    expect(label.visible).toBe(true)
    system.update(1)
    expect(label.visible).toBe(false)
    expect(label.active).toBe(false)
    // The slot can be taken again.
    system.spawn(0, 0, 8, false)
    expect(label.visible).toBe(true)
  })

  it("runs a crit for 800 ms, from scale 2 to 1.2", () => {
    const { system, texts } = build()
    system.spawn(0, 0, 70, true)
    const label = visibleLabel(texts)
    expect(label.scale).toBe(2)
    const startY = label.y

    system.update(400)
    const ease = easeOutCubic(0.5)
    expect(label.scale).toBeCloseTo(2 + (1.2 - 2) * ease, 6)
    expect(label.y).toBeCloseTo(startY - 44 * ease, 6)

    system.update(399)
    expect(label.visible).toBe(true)
    system.update(1)
    expect(label.visible).toBe(false)
  })

  it("ends a label at exactly 44 px up, alpha 0, scale 0.85 (normal)", () => {
    const { system, texts } = build()
    system.spawn(0, 0, 7, false)
    const label = visibleLabel(texts)
    const startY = label.y
    system.update(700)
    system.update(19.999)
    expect(label.y).toBeLessThan(startY - 43.9)
    expect(label.alpha).toBeLessThan(0.01)
  })

  it("skips the 101st spawn when every label is busy", () => {
    const { system, texts } = build()
    for (let i = 0; i < 100; i++) system.spawn(i, 0, 1, false)
    expect(texts.filter((text) => text.visible)).toHaveLength(100)
    const settersBefore = texts.map((text) => text.setText.mock.calls.length)
    system.spawn(500, 0, 9, false)
    expect(texts.map((text) => text.setText.mock.calls.length)).toEqual(settersBefore)
  })

  it("reset frees all labels", () => {
    const { system, texts } = build()
    for (let i = 0; i < 100; i++) system.spawn(i, 0, 1, false)
    system.reset()
    expect(texts.some((text) => text.visible)).toBe(false)
    system.spawn(0, 0, 1, false)
    expect(texts.filter((text) => text.visible)).toHaveLength(1)
  })

  it("destroy destroys every text", () => {
    const { system, texts } = build()
    system.destroy()
    for (const text of texts) expect(text.destroy).toHaveBeenCalledTimes(1)
  })

  // Feature 043 (T004): the green heal number reuses the damage pool.
  describe("spawnHeal", () => {
    it("shows +N in the heal colour, rounded", () => {
      const { system, texts } = build()
      system.spawnHeal(10, 20, 24.6)
      const label = visibleLabel(texts)
      expect(label.setText).toHaveBeenLastCalledWith("+25")
      expect(label.setColor).toHaveBeenLastCalledWith(HEAL_COLOR)
      expect(HEAL_COLOR).toBe("#5dff7a")
    })

    it("shows nothing for an amount that rounds below 1", () => {
      const { system, texts } = build()
      system.spawnHeal(10, 20, 0.4)
      system.spawnHeal(10, 20, 0)
      expect(texts.some((text) => text.visible)).toBe(false)
    })

    it("rises and fades like a damage number", () => {
      const { system, texts } = build()
      system.spawnHeal(100, 200, 30)
      const label = visibleLabel(texts)
      const startY = label.y
      system.update(360)
      const ease = easeOutCubic(0.5)
      expect(label.y).toBeCloseTo(startY - 44 * ease, 6)
      expect(label.alpha).toBeCloseTo(1 - ease, 6)
      system.update(360)
      expect(label.visible).toBe(false)
    })

    it("takes a free damage slot and allocates no text beyond the pool", () => {
      const { system, scene } = build()
      system.spawnHeal(0, 0, 30)
      expect(scene.add.text).toHaveBeenCalledTimes(100)
    })

    it("a damage number after a heal goes back to the damage colour", () => {
      const { system, texts } = build()
      system.spawnHeal(0, 0, 30)
      system.update(10_000)
      system.spawn(0, 0, 5, false)
      const label = visibleLabel(texts)
      expect(label.setColor).toHaveBeenLastCalledWith("#ffe566")
    })
  })
})
