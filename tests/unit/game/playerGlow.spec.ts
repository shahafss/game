import { beforeEach, describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import {
  HeroItemGlow,
  ITEM_GLOW_DISTANCE,
  ITEM_GLOW_QUALITY,
  WEAPON_SPRITE_SCALE,
  buildArmorGlowContainer,
} from "@/game/entities/player/HeroItemGlow"
import type { PlayerLayer } from "@/game/entities/player/PlayerLayers"
import { getGlowStep } from "@/styles/tokens"

// Feature 010 T019 (FR-011, research R12): the weapon sprite and the armor sub-container get a
// real Glow filter from +6. The scene, the objects, the filters and the tweens are mocks; every
// call lands in one shared log so the order of calls can be asserted.

interface MockFilter {
  name: string
  setPaddingOverride: ReturnType<typeof vi.fn>
  outerStrength: number
}

interface MockTween {
  config: { targets: MockFilter; outerStrength: number; duration: number; yoyo: boolean }
  stop: ReturnType<typeof vi.fn>
  remove: ReturnType<typeof vi.fn>
}

interface MockTarget {
  name: string
  filters: { internal: { addGlow: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> } } | null
  enableFilters: ReturnType<typeof vi.fn>
  setSize: ReturnType<typeof vi.fn>
}

interface Rig {
  calls: string[]
  addedFilters: MockFilter[]
  tweens: MockTween[]
  weapon: MockTarget
  armor: MockTarget
  scene: Phaser.Scene
}

const createRig = (options: { filtersAvailable?: boolean } = {}): Rig => {
  const filtersAvailable = options.filtersAvailable ?? true
  const calls: string[] = []
  const addedFilters: MockFilter[] = []
  const tweens: MockTween[] = []

  const createTarget = (name: string): MockTarget => {
    const target: MockTarget = {
      name,
      filters: null,
      enableFilters: vi.fn(() => {
        calls.push(`${name}.enableFilters`)
        if (filtersAvailable && target.filters === null) {
          target.filters = {
            internal: {
              addGlow: vi.fn(() => {
                const filter: MockFilter = {
                  name: `${name}.filter${addedFilters.length}`,
                  outerStrength: 0,
                  setPaddingOverride: vi.fn(() => {
                    calls.push(`${name}.setPaddingOverride`)
                  }),
                }
                addedFilters.push(filter)
                calls.push(`${name}.addGlow`)
                return filter
              }),
              remove: vi.fn(() => {
                calls.push(`${name}.removeFilter`)
              }),
            },
          }
        }
        return target
      }),
      setSize: vi.fn(() => {
        calls.push(`${name}.setSize`)
      }),
    }
    return target
  }

  const weapon = createTarget("weapon")
  const armor = createTarget("armor")

  const scene = {
    add: { container: vi.fn(() => armor) },
    tweens: {
      add: vi.fn((config: MockTween["config"]) => {
        const tween: MockTween = {
          config,
          stop: vi.fn(() => {
            calls.push("tween.stop")
          }),
          remove: vi.fn(() => {
            calls.push("tween.remove")
          }),
        }
        tweens.push(tween)
        calls.push("tween.add")
        return tween
      }),
    },
  } as unknown as Phaser.Scene

  return { calls, addedFilters, tweens, weapon, armor, scene }
}

const createGlow = (rig: Rig): HeroItemGlow =>
  new HeroItemGlow(
    rig.scene,
    rig.weapon as unknown as Phaser.GameObjects.Sprite,
    rig.armor as unknown as Phaser.GameObjects.Container
  )

const addGlowArgsOf = (target: MockTarget, callIndex = 0): unknown[] =>
  target.filters?.internal.addGlow.mock.calls[callIndex] ?? []

describe("HeroItemGlow", () => {
  let rig: Rig

  beforeEach(() => {
    rig = createRig()
  })

  it("adds no filter below +6", () => {
    const glow = createGlow(rig)

    glow.apply(5, 5)
    glow.apply(0, 0)

    expect(rig.weapon.enableFilters).not.toHaveBeenCalled()
    expect(rig.armor.enableFilters).not.toHaveBeenCalled()
    expect(rig.tweens).toHaveLength(0)
  })

  it("adds one Glow to the weapon and one to the armor container from +6", () => {
    const glow = createGlow(rig)

    glow.apply(13, 8)

    expect(rig.weapon.filters?.internal.addGlow).toHaveBeenCalledTimes(1)
    expect(rig.armor.filters?.internal.addGlow).toHaveBeenCalledTimes(1)
    const weaponStep = getGlowStep(13)
    const armorStep = getGlowStep(8)
    expect(addGlowArgsOf(rig.weapon)).toEqual([
      weaponStep?.phaserColor,
      weaponStep?.outlineStrengthMin,
      0,
      1 / WEAPON_SPRITE_SCALE,
      false,
      ITEM_GLOW_QUALITY,
      ITEM_GLOW_DISTANCE,
    ])
    expect(addGlowArgsOf(rig.armor)).toEqual([
      armorStep?.phaserColor,
      armorStep?.outlineStrengthMin,
      0,
      1,
      false,
      ITEM_GLOW_QUALITY,
      ITEM_GLOW_DISTANCE,
    ])
  })

  it("uses quality 6 and distance 10", () => {
    expect(ITEM_GLOW_QUALITY).toBe(6)
    expect(ITEM_GLOW_DISTANCE).toBe(10)
    expect(WEAPON_SPRITE_SCALE).toBe(0.3)
  })

  it("clears the padding override of each filter right after adding it", () => {
    const glow = createGlow(rig)

    glow.apply(6, 6)

    for (const name of ["weapon", "armor"]) {
      const added = rig.calls.indexOf(`${name}.addGlow`)
      const padded = rig.calls.indexOf(`${name}.setPaddingOverride`)
      expect(added, `${name} addGlow`).toBeGreaterThanOrEqual(0)
      expect(padded, `${name} padding`).toBe(added + 1)
    }
    for (const filter of rig.addedFilters) {
      expect(filter.setPaddingOverride).toHaveBeenCalledWith(null)
    }
  })

  it("glows only the item that is +6 or higher", () => {
    createGlow(rig).apply(13, 5)

    expect(rig.weapon.filters?.internal.addGlow).toHaveBeenCalledTimes(1)
    expect(rig.armor.enableFilters).not.toHaveBeenCalled()

    const other = createRig()
    createGlow(other).apply(5, 15)

    expect(other.weapon.enableFilters).not.toHaveBeenCalled()
    expect(other.armor.filters?.internal.addGlow).toHaveBeenCalledTimes(1)
  })

  it("tweens outerStrength of each filter from the step's minimum to its maximum, yoyo", () => {
    createGlow(rig).apply(10, 7)

    expect(rig.tweens).toHaveLength(2)
    const weaponTween = rig.tweens.find((tween) => tween.config.targets === rig.addedFilters[0])
    const armorTween = rig.tweens.find((tween) => tween.config.targets === rig.addedFilters[1])
    expect(weaponTween?.config.outerStrength).toBe(getGlowStep(10)?.outlineStrengthMax)
    expect(weaponTween?.config.duration).toBe(getGlowStep(10)?.durationMs)
    expect(armorTween?.config.outerStrength).toBe(getGlowStep(7)?.outlineStrengthMax)
    expect(armorTween?.config.duration).toBe(getGlowStep(7)?.durationMs)
    for (const tween of rig.tweens) {
      expect(tween.config.yoyo).toBe(true)
      expect(tween.config).toMatchObject({ repeat: -1 })
    }
  })

  it("removes the old filters and stops their tweens before adding new ones", () => {
    const glow = createGlow(rig)
    glow.apply(6, 6)
    const firstTweens = [...rig.tweens]
    const firstFilters = [...rig.addedFilters]
    rig.calls.length = 0

    glow.apply(7, 6)

    for (const tween of firstTweens) {
      expect(tween.stop).toHaveBeenCalledTimes(1)
      expect(tween.remove).toHaveBeenCalledTimes(1)
    }
    expect(rig.weapon.filters?.internal.remove).toHaveBeenCalledWith(firstFilters[0])
    expect(rig.armor.filters?.internal.remove).toHaveBeenCalledWith(firstFilters[1])
    const lastRemoval = Math.max(
      rig.calls.lastIndexOf("tween.stop"),
      rig.calls.lastIndexOf("weapon.removeFilter"),
      rig.calls.lastIndexOf("armor.removeFilter")
    )
    const firstAddition = Math.min(
      rig.calls.indexOf("weapon.addGlow"),
      rig.calls.indexOf("armor.addGlow")
    )
    expect(lastRemoval).toBeGreaterThanOrEqual(0)
    expect(firstAddition).toBeGreaterThan(lastRemoval)
    expect(rig.addedFilters).toHaveLength(4)
  })

  it("leaves no filter and no tween running when the levels drop below +6", () => {
    const glow = createGlow(rig)
    glow.apply(15, 15)

    glow.apply(5, 5)

    expect(rig.weapon.filters?.internal.remove).toHaveBeenCalledTimes(1)
    expect(rig.armor.filters?.internal.remove).toHaveBeenCalledTimes(1)
    for (const tween of rig.tweens) expect(tween.stop).toHaveBeenCalledTimes(1)
    expect(rig.addedFilters).toHaveLength(2)
  })

  it("destroy removes both filters and stops both tweens, and is safe to repeat", () => {
    const glow = createGlow(rig)
    glow.apply(9, 12)

    glow.destroy()
    glow.destroy()

    expect(rig.weapon.filters?.internal.remove).toHaveBeenCalledWith(rig.addedFilters[0])
    expect(rig.armor.filters?.internal.remove).toHaveBeenCalledWith(rig.addedFilters[1])
    for (const tween of rig.tweens) {
      expect(tween.stop).toHaveBeenCalledTimes(1)
      expect(tween.remove).toHaveBeenCalledTimes(1)
    }
  })

  it("does nothing, and does not throw, when the renderer offers no filters", () => {
    const noFilters = createRig({ filtersAvailable: false })
    const glow = createGlow(noFilters)

    expect(() => glow.apply(15, 15)).not.toThrow()
    expect(noFilters.tweens).toHaveLength(0)
    expect(() => glow.destroy()).not.toThrow()
  })
})

describe("buildArmorGlowContainer", () => {
  const armorLayerWithChildren = (): PlayerLayer => {
    const chest = { width: 20, height: 14, __baseX: 0, __baseY: -2 }
    const pauldron = { width: 12, height: 6, __baseX: 10, __baseY: -6 }
    return { children: [chest, pauldron], restX: 0, restY: 0 } as unknown as PlayerLayer
  }

  it("holds the armor primitives and is sized, symmetric about its origin, around them", () => {
    const rig = createRig()

    const container = buildArmorGlowContainer(rig.scene, armorLayerWithChildren())

    expect(container).toBe(rig.armor)
    const addCall = (rig.scene.add.container as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(addCall[0]).toBe(0)
    expect(addCall[1]).toBe(0)
    expect(addCall[2]).toHaveLength(2)
    const [width, height] = rig.armor.setSize.mock.calls[0]
    // The right pauldron reaches x = 10 + 6 = 16, the chest reaches y = -2 - 7 = -9 and the
    // pauldron y = -6 + 3 = -3 / -9; the box must hold them plus the stroke and the bob.
    expect(width).toBeGreaterThanOrEqual(2 * 16)
    expect(height).toBeGreaterThanOrEqual(2 * 9)
    expect(width).toBeLessThan(60)
    expect(height).toBeLessThan(60)
  })

  it("sizes the container before any filter is enabled on it", () => {
    const rig = createRig()
    const container = buildArmorGlowContainer(rig.scene, armorLayerWithChildren())
    const glow = new HeroItemGlow(
      rig.scene,
      rig.weapon as unknown as Phaser.GameObjects.Sprite,
      container
    )

    glow.apply(15, 15)

    const sized = rig.calls.indexOf("armor.setSize")
    const enabled = rig.calls.indexOf("armor.enableFilters")
    expect(sized).toBeGreaterThanOrEqual(0)
    expect(enabled).toBeGreaterThan(sized)
  })
})
