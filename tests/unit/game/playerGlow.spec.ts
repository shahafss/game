import { beforeEach, describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import {
  HeroItemGlow,
  ITEM_GLOW_DISTANCE,
  ITEM_GLOW_QUALITY,
} from "@/game/entities/player/HeroItemGlow"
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
  filters: {
    internal: { addGlow: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> }
  } | null
  enableFilters: ReturnType<typeof vi.fn>
  setVisible: ReturnType<typeof vi.fn>
}

interface Rig {
  calls: string[]
  addedFilters: MockFilter[]
  tweens: MockTween[]
  weapon: MockTarget
  armor: MockTarget
  /** The thrown bow's sprite (feature 027), used only when a test passes it as `extraWeapon`. */
  thrown: MockTarget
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
      setVisible: vi.fn((visible: boolean) => {
        calls.push(`${name}.setVisible(${visible})`)
      }),
    }
    return target
  }

  const weapon = createTarget("weapon")
  const armor = createTarget("armor")
  const thrown = createTarget("thrown")

  const scene = {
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

  return { calls, addedFilters, tweens, weapon, armor, thrown, scene }
}

// Feature 017 T037 (research R17): the weapon's base scale (heightPx / 256) undoes in the Glow
// scale. It is read through a getter at each rebuild because it changes with the weapon type.
let weaponBaseScale = 0.5
const WEAPON_BASE_SCALE = 0.5

const createGlow = (rig: Rig): HeroItemGlow =>
  new HeroItemGlow(
    rig.scene,
    rig.weapon as unknown as Phaser.GameObjects.Sprite,
    rig.armor as unknown as Phaser.GameObjects.Container,
    () => weaponBaseScale
  )

const addGlowArgsOf = (target: MockTarget, callIndex = 0): unknown[] =>
  target.filters?.internal.addGlow.mock.calls[callIndex] ?? []

describe("HeroItemGlow", () => {
  let rig: Rig

  beforeEach(() => {
    weaponBaseScale = WEAPON_BASE_SCALE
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
    expect(addGlowArgsOf(rig.weapon)[4], "weapon knockout").toBe(false)
    expect(addGlowArgsOf(rig.armor)[4], "armor knockout").toBe(true)
    expect(addGlowArgsOf(rig.weapon)).toEqual([
      weaponStep?.phaserColor,
      weaponStep?.outlineStrengthMin,
      0,
      1 / WEAPON_BASE_SCALE,
      false,
      ITEM_GLOW_QUALITY,
      ITEM_GLOW_DISTANCE,
    ])
    expect(addGlowArgsOf(rig.armor)).toEqual([
      armorStep?.phaserColor,
      armorStep?.outlineStrengthMin,
      0,
      1,
      true, // knockout: only the outline of the glow copy is drawn, never the copy itself
      ITEM_GLOW_QUALITY,
      ITEM_GLOW_DISTANCE,
    ])
  })

  it("uses quality 6 and distance 10", () => {
    expect(ITEM_GLOW_QUALITY).toBe(6)
    expect(ITEM_GLOW_DISTANCE).toBe(10)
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

describe("weapon glow scale and filter count (feature 017, research R11)", () => {
  it("is 1 / the constant weapon base scale it was built with, not a fixed constant", () => {
    for (const baseScale of [0.25, 0.5, 0.8]) {
      const rig = createRig()
      new HeroItemGlow(
        rig.scene,
        rig.weapon as unknown as Phaser.GameObjects.Sprite,
        rig.armor as unknown as Phaser.GameObjects.Container,
        () => baseScale
      ).apply(9, 0)

      expect(addGlowArgsOf(rig.weapon)[3]).toBeCloseTo(1 / baseScale, 10)
    }
  })

  it("reads the base scale through the getter at each rebuild, never at construction", () => {
    const rig = createRig()
    let current = 0.5
    const reads = vi.fn(() => current)
    const glow = new HeroItemGlow(
      rig.scene,
      rig.weapon as unknown as Phaser.GameObjects.Sprite,
      rig.armor as unknown as Phaser.GameObjects.Container,
      reads
    )
    expect(reads).not.toHaveBeenCalled()

    glow.apply(9, 0)
    expect(addGlowArgsOf(rig.weapon, 0)[3]).toBeCloseTo(2, 10)

    // A sword -> bow swap at the same step: the rebuild uses the new weapon's base scale
    current = 0.25
    glow.apply(9, 0)
    expect(addGlowArgsOf(rig.weapon, 1)[3]).toBeCloseTo(4, 10)
  })

  it("never reads the live weapon scale (the staff pulse changes it)", () => {
    const rig = createRig()
    const weapon = rig.weapon as unknown as { scaleX: number; scaleY: number }
    Object.defineProperty(weapon, "scaleX", {
      get: () => {
        throw new Error("live scaleX read")
      },
    })
    Object.defineProperty(weapon, "scaleY", {
      get: () => {
        throw new Error("live scaleY read")
      },
    })

    expect(() => createGlow(rig).apply(9, 0)).not.toThrow()
  })

  it("adds at most 2 Glow filters, one per item, however often the glow is rebuilt", () => {
    const rig = createRig()
    const glow = createGlow(rig)

    glow.apply(15, 15)
    expect(rig.addedFilters).toHaveLength(2)
    glow.apply(6, 9)
    // Every rebuild removes the old two before adding the new two
    expect(rig.addedFilters).toHaveLength(4)
    expect(rig.weapon.filters?.internal.remove).toHaveBeenCalledTimes(1)
    expect(rig.armor.filters?.internal.remove).toHaveBeenCalledTimes(1)
  })
})

describe("armor glow copy visibility (feature 017, research R11)", () => {
  it("shows the copy only while an armor Glow is active", () => {
    const rig = createRig()
    const glow = createGlow(rig)

    glow.apply(0, 5)
    expect(rig.armor.setVisible).toHaveBeenLastCalledWith(false)

    glow.apply(0, 8)
    expect(rig.armor.setVisible).toHaveBeenLastCalledWith(true)

    glow.apply(15, 5)
    expect(rig.armor.setVisible).toHaveBeenLastCalledWith(false)
  })

  it("hides the copy on destroy", () => {
    const rig = createRig()
    const glow = createGlow(rig)
    glow.apply(0, 9)
    rig.armor.setVisible.mockClear()

    glow.destroy()

    expect(rig.armor.setVisible).toHaveBeenLastCalledWith(false)
  })

  it("keeps the copy hidden when the renderer offers no filters", () => {
    const rig = createRig({ filtersAvailable: false })

    createGlow(rig).apply(0, 12)

    expect(rig.armor.setVisible).toHaveBeenLastCalledWith(false)
  })
})

// Feature 027 T011 (FR-020; research R3; contracts/hero-rig.md "HeroItemGlow"): the Archer's thrown
// bow carries the same outline as the held one, at its own scale.
describe("thrown bow glow (feature 027)", () => {
  const THROWN_SCALE = 0.2

  const createGlowWithThrown = (rig: Rig): HeroItemGlow =>
    new HeroItemGlow(
      rig.scene,
      rig.weapon as unknown as Phaser.GameObjects.Sprite,
      rig.armor as unknown as Phaser.GameObjects.Container,
      () => WEAPON_BASE_SCALE,
      { sprite: rig.thrown as unknown as Phaser.GameObjects.Sprite, scale: THROWN_SCALE }
    )

  it("adds the same Glow to the thrown bow as to the held one, with glowScale 1 / its scale", () => {
    const rig = createRig()

    createGlowWithThrown(rig).apply(6, 0)

    const step = getGlowStep(6)
    expect(addGlowArgsOf(rig.weapon)).toEqual([
      step?.phaserColor,
      step?.outlineStrengthMin,
      0,
      1 / WEAPON_BASE_SCALE,
      false,
      ITEM_GLOW_QUALITY,
      ITEM_GLOW_DISTANCE,
    ])
    expect(addGlowArgsOf(rig.thrown)).toEqual([
      step?.phaserColor,
      step?.outlineStrengthMin,
      0,
      1 / THROWN_SCALE,
      false,
      ITEM_GLOW_QUALITY,
      ITEM_GLOW_DISTANCE,
    ])
    expect(rig.tweens).toHaveLength(2)
    for (const tween of rig.tweens) {
      expect(tween.config.outerStrength).toBe(step?.outlineStrengthMax)
      expect(tween.config.yoyo).toBe(true)
    }
    for (const filter of rig.addedFilters) {
      expect(filter.setPaddingOverride).toHaveBeenCalledWith(null)
    }
  })

  it("adds a filter to neither bow below +6", () => {
    const rig = createRig()

    createGlowWithThrown(rig).apply(5, 0)

    expect(rig.weapon.enableFilters).not.toHaveBeenCalled()
    expect(rig.thrown.enableFilters).not.toHaveBeenCalled()
    expect(rig.tweens).toHaveLength(0)
  })

  it("gives the thrown bow nothing when the armor alone is +6 or higher", () => {
    const rig = createRig()

    createGlowWithThrown(rig).apply(0, 9)

    expect(rig.thrown.enableFilters).not.toHaveBeenCalled()
  })

  it("removes the old filters and tweens of both bows before adding new ones", () => {
    const rig = createRig()
    const glow = createGlowWithThrown(rig)
    glow.apply(6, 0)
    const firstFilters = [...rig.addedFilters]
    const firstTweens = [...rig.tweens]

    glow.apply(9, 0)

    expect(rig.weapon.filters?.internal.remove).toHaveBeenCalledWith(firstFilters[0])
    expect(rig.thrown.filters?.internal.remove).toHaveBeenCalledWith(firstFilters[1])
    for (const tween of firstTweens) {
      expect(tween.stop).toHaveBeenCalledTimes(1)
      expect(tween.remove).toHaveBeenCalledTimes(1)
    }
    expect(rig.addedFilters).toHaveLength(4)
  })

  it("removes the thrown bow's filter when the level drops below +6", () => {
    const rig = createRig()
    const glow = createGlowWithThrown(rig)
    glow.apply(12, 0)

    glow.apply(2, 0)

    expect(rig.thrown.filters?.internal.remove).toHaveBeenCalledTimes(1)
    expect(rig.addedFilters).toHaveLength(2)
  })

  it("destroy removes the thrown bow's filter and tween too, and is safe to repeat", () => {
    const rig = createRig()
    const glow = createGlowWithThrown(rig)
    glow.apply(9, 0)

    glow.destroy()
    glow.destroy()

    expect(rig.thrown.filters?.internal.remove).toHaveBeenCalledTimes(1)
    expect(rig.weapon.filters?.internal.remove).toHaveBeenCalledTimes(1)
    for (const tween of rig.tweens) expect(tween.stop).toHaveBeenCalledTimes(1)
  })
})
