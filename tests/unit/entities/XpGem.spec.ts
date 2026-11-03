import { describe, expect, it, vi } from "vitest"
import { XpGem } from "@/game/entities/XpGem"
import type * as Phaser from "phaser"

// Feature 015 T029 (research R11; FR-033): XP gems come in three colours by value, and the three
// textures are baked once per scene.

const makeScene = () => {
  const existing = new Set<string>()
  const graphics = {
    fillStyle: vi.fn(),
    fillCircle: vi.fn(),
    fillRect: vi.fn(),
    generateTexture: vi.fn((key: string, _width: number, _height: number) => {
      existing.add(key)
    }),
    destroy: vi.fn(),
  }
  const sprite = {
    setDepth: vi.fn(),
    setActive: vi.fn(),
    setVisible: vi.fn(),
    setPosition: vi.fn(),
    setTexture: vi.fn(),
  }
  const scene = {
    textures: { exists: vi.fn((key: string) => existing.has(key)) },
    make: { graphics: vi.fn(() => graphics) },
    add: { sprite: vi.fn(() => sprite) },
  }
  return { scene: scene as unknown as Phaser.Scene, graphics, sprite }
}

describe("XpGem", () => {
  it("bakes the three tier textures once per scene", () => {
    const { scene, graphics } = makeScene()
    new XpGem(scene)
    new XpGem(scene)
    const keys = graphics.generateTexture.mock.calls.map((call) => call[0])
    expect(keys.sort()).toEqual(["xp_gem_blue", "xp_gem_gold", "xp_gem_green"])
  })

  it("bakes the gold gem at 12 px and the others at 10 px", () => {
    const { scene, graphics } = makeScene()
    new XpGem(scene)
    const sizes = Object.fromEntries(
      graphics.generateTexture.mock.calls.map((call) => [call[0], call[1]])
    )
    expect(sizes).toEqual({ xp_gem_green: 10, xp_gem_blue: 10, xp_gem_gold: 12 })
  })

  it.each([
    [1, "xp_gem_green"],
    [2, "xp_gem_green"],
    [3, "xp_gem_blue"],
    [4, "xp_gem_blue"],
    [5, "xp_gem_gold"],
    [12, "xp_gem_gold"],
  ])("spawn(x, y, %i) uses the %s texture", (value, texture) => {
    const { scene, sprite } = makeScene()
    const gem = new XpGem(scene)
    gem.spawn(10, 20, value)
    expect(sprite.setTexture).toHaveBeenLastCalledWith(texture)
    expect(sprite.setPosition).toHaveBeenLastCalledWith(10, 20)
    expect(gem.value).toBe(value)
    expect(gem.alive).toBe(true)
  })

  it("uses the green texture on creation", () => {
    const { scene } = makeScene()
    new XpGem(scene)
    expect(scene.add.sprite).toHaveBeenCalledWith(0, 0, "xp_gem_green")
  })
})
