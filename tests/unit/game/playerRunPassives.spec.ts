import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import type { CharacterStats } from "@/types/character"
import { Player } from "@/game/entities/Player"
import { PARTS_JSON_KEY, rigJsonKey } from "@/heroArt/assets"
import { FIXTURE_ATLAS_SCALE, fakeParts, fakeRig } from "../../helpers/heroArtStub"

// Feature 028 T011 (FR-014, FR-017; research R3): the run's passives apply once to the permanent
// stats, so the order of the picks never matters. Same fake scene as playerConstructor.spec.ts.

const STATS: CharacterStats = {
  hp: 200,
  atk: 100,
  def: 5,
  moveSpeed: 100,
  attackSpeed: 1,
  critChance: 0.1,
  critDmg: 1.5,
  pickupRadius: 40,
} as CharacterStats

const fakeGameObject = () => {
  const object: Record<string, unknown> = { list: [], body: null, filters: null }
  object.enableFilters = vi.fn(() => {
    object.filters = {
      internal: { addGlow: vi.fn(() => ({ setPaddingOverride: vi.fn() })), remove: vi.fn() },
    }
  })
  for (const method of [
    "add",
    "setVisible",
    "setSize",
    "setDepth",
    "setFrame",
    "setPosition",
    "setRotation",
    "setScale",
    "setAlpha",
    "setOrigin",
    "setTexture",
    "setTint",
    "setTintMode",
    "clearTint",
    "destroy",
  ]) {
    object[method] = vi.fn(() => object)
  }
  return object
}

const createPlayer = (stats: CharacterStats = STATS): Player => {
  const body = { setCircle: vi.fn(), setAllowGravity: vi.fn(), setImmovable: vi.fn(), offset: {} }
  const files: Record<string, unknown> = {
    [rigJsonKey("warrior")]: fakeRig("warrior"),
    [PARTS_JSON_KEY]: fakeParts(),
  }
  const scene = {
    tweens: { add: vi.fn(() => ({ stop: vi.fn(), remove: vi.fn() })) },
    cache: { json: { get: vi.fn((key: string) => files[key]) } },
    textures: { get: vi.fn(() => ({ customData: { meta: { scale: FIXTURE_ATLAS_SCALE } } })) },
    add: { container: vi.fn(() => fakeGameObject()), sprite: vi.fn(() => fakeGameObject()) },
    physics: {
      add: {
        existing: vi.fn((target: Record<string, unknown>) => {
          target.body = body
        }),
      },
    },
  }
  return new Player(scene as unknown as Phaser.Scene, 0, 0, stats)
}

describe("Player.permanentStats and setRunPassives (feature 028)", () => {
  it("permanentStats equals the constructor stats", () => {
    const player = createPlayer()

    expect(player.permanentStats).toEqual(STATS)
  })

  it("permanentStats follows applyStats", () => {
    const player = createPlayer()
    const next = { ...STATS, atk: 150, hp: 300 } as CharacterStats

    player.applyStats(next)

    expect(player.permanentStats).toEqual(next)
    expect(player.atk).toBe(150)
  })

  it("setRunPassives({ might: 2 }) on atk 100 gives 112", () => {
    const player = createPlayer()

    player.setRunPassives({ might: 2 })

    expect(player.atk).toBeCloseTo(112, 9)
    expect(player.permanentStats.atk).toBe(100)
  })

  it("calling it twice with the same levels changes nothing", () => {
    const player = createPlayer()

    player.setRunPassives({ might: 2, vitality: 1, critical_eye: 1 })
    const once = { atk: player.atk, maxHp: player.maxHp, hp: player.hp, crit: player.critChance }
    player.setRunPassives({ might: 2, vitality: 1, critical_eye: 1 })

    expect({
      atk: player.atk,
      maxHp: player.maxHp,
      hp: player.hp,
      crit: player.critChance,
    }).toEqual(once)
  })

  it("vitality raises maxHp and hp by the same amount", () => {
    const player = createPlayer()
    player.hp = 150
    const maxBefore = player.maxHp

    player.setRunPassives({ vitality: 1 })

    const gained = player.maxHp - maxBefore
    expect(gained).toBeGreaterThan(0)
    expect(player.hp).toBe(150 + gained)
  })

  it("a call with fewer levels recomputes from the permanent stats without healing", () => {
    const player = createPlayer()
    player.setRunPassives({ might: 3, vitality: 2 })
    player.hp = 100

    player.setRunPassives({ might: 1, vitality: 1 })

    expect(player.atk).toBeCloseTo(106, 9)
    expect(player.maxHp).toBe(Math.round(200 * 1.1))
    expect(player.hp).toBe(100)
  })

  it("applyStats keeps the passives on top of the new permanent stats", () => {
    const player = createPlayer()
    player.setRunPassives({ might: 2 })

    player.applyStats({ ...STATS, atk: 200 } as CharacterStats)

    expect(player.atk).toBeCloseTo(224, 9)
  })

  it("has no flat or multiplicative run-bonus methods (feature 028: passives are the only way)", () => {
    expect("addRunBonus" in Player.prototype).toBe(false)
    expect("addRunMultiplier" in Player.prototype).toBe(false)
  })
})

// Feature 036 T007 (FR-011, FR-015): the crit chance stat stays uncapped; `critRollChance` is the
// capped chance every crit roll uses.
describe("Player.critRollChance (feature 036)", () => {
  const withCrit = (critChance: number): CharacterStats =>
    ({ ...STATS, critChance, critDmg: 2.96 }) as CharacterStats

  it("caps the roll chance at 50% and leaves the stats untouched", () => {
    const player = createPlayer(withCrit(0.67))

    expect(player.critChance).toBe(0.67)
    expect(player.critDmg).toBe(2.96)
    expect(player.critRollChance).toBe(0.5)
  })

  it("keeps a chance below the cap as it is", () => {
    expect(createPlayer(withCrit(0.4)).critRollChance).toBe(0.4)
  })

  it("setRunPassives that lift the chance above the cap leave the roll chance at 50%", () => {
    const player = createPlayer(withCrit(0.45))

    player.setRunPassives({ critical_eye: 3 })

    expect(player.critChance).toBeGreaterThan(0.5)
    expect(player.critRollChance).toBe(0.5)
  })

  it("applyStats updates the roll chance", () => {
    const player = createPlayer(withCrit(0.4))

    player.applyStats(withCrit(0.9))
    expect(player.critRollChance).toBe(0.5)

    player.applyStats(withCrit(0.2))
    expect(player.critRollChance).toBe(0.2)
  })
})

