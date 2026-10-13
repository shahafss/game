import { beforeAll, describe, it, expect, vi } from "vitest"
import type { Item } from "@/types/item"
import type { BossDirector as BossDirectorType } from "@/game/systems/BossDirector"
import type { rollChestLoot as rollChestLootType } from "@/game/systems/LootSystem"
import { createPlayerStub, createSceneStub } from "../../helpers/phaserStub"
import type { Player } from "@/game/entities/Player"
import type * as Phaser from "phaser"
import { scaleEnemyStats } from "@/data/waves.config"

vi.mock("@/game/systems/LootSystem", () => ({ rollChestLoot: vi.fn() }))

// tests/setup.ts imports PhaserBridge -> RunScene -> BossDirector -> LootSystem, so the real
// modules are already cached when this file's mock is registered. Reset the module cache and
// load BossDirector (and the mocked rollChestLoot) fresh.
let BossDirector: typeof BossDirectorType
let rollChestLoot: typeof rollChestLootType

beforeAll(async () => {
  vi.resetModules()
  BossDirector = (await import("@/game/systems/BossDirector")).BossDirector
  rollChestLoot = (await import("@/game/systems/LootSystem")).rollChestLoot
})

const SPILLED_ITEM_A = { id: "spill-a" } as unknown as Item
const SPILLED_ITEM_B = { id: "spill-b" } as unknown as Item
const CHEST_GOLD = 90
const CHEST_DIAMONDS = 3
const FRAME_MS = 16

const createDirector = () => {
  const options = { onLootCollected: vi.fn(), spawnSpilled: vi.fn(() => true) }
  const director = new BossDirector(
    createSceneStub() as unknown as Phaser.Scene,
    createPlayerStub() as unknown as Player,
    options
  )
  return { director, options }
}

const collectChests = (director: BossDirectorType): Array<{ x: number; y: number }> => {
  const found: Array<{ x: number; y: number }> = []
  director.forEachAliveChest((x, y) => found.push({ x, y }))
  return found
}

describe("BossDirector chests", () => {
  it("reports a spawned chest at its position and counts it", () => {
    const { director } = createDirector()

    director.spawnChest(120, -45)

    expect(collectChests(director)).toEqual([{ x: 120, y: -45 }])
    expect(director.countAliveChests()).toBe(1)
  })
})

const BOSS_WAVE = 10

const collectBosses = (director: BossDirectorType): Array<{ x: number; y: number; hp: number }> => {
  const found: Array<{ x: number; y: number; hp: number }> = []
  director.forEachAliveBoss((x, y, hp) => found.push({ x, y, hp }))
  return found
}

describe("BossDirector restoreBoss", () => {
  it("spawns a live boss at the saved position with the saved hp and the wave's maxHp", () => {
    const { director } = createDirector()
    director.setWave(BOSS_WAVE)
    const waveMaxHp = scaleEnemyStats("boss", BOSS_WAVE).hp

    director.restoreBoss(300, -50, 500)

    expect(director.countAlive()).toBe(1)
    expect(collectBosses(director)).toEqual([{ x: 300, y: -50, hp: 500 }])
    expect(director.allBosses.filter((boss) => boss.alive)[0].maxHp).toBe(waveMaxHp)
  })

  it("clamps a saved hp above maxHp", () => {
    const { director } = createDirector()
    director.setWave(BOSS_WAVE)
    const waveMaxHp = scaleEnemyStats("boss", BOSS_WAVE).hp

    director.restoreBoss(0, 0, waveMaxHp * 10)

    expect(collectBosses(director)[0].hp).toBe(waveMaxHp)
  })

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])("ignores a saved hp of %s", (badHp) => {
    const { director } = createDirector()
    director.setWave(BOSS_WAVE)

    director.restoreBoss(0, 0, badHp)

    expect(director.countAlive()).toBe(0)
  })
})

const createHeldDirector = (spawnSpilled: (x: number, y: number, item: Item) => boolean) => {
  vi.mocked(rollChestLoot).mockReturnValue({
    items: [SPILLED_ITEM_A, SPILLED_ITEM_B],
    gold: CHEST_GOLD,
    diamonds: CHEST_DIAMONDS,
  })
  const scene = createSceneStub({ holdTweens: true })
  const player = createPlayerStub({ container: { x: 0, y: 0 }, pickupRadius: 80 })
  const options = { onLootCollected: vi.fn(), spawnSpilled: vi.fn(spawnSpilled) }
  const director = new BossDirector(
    scene as unknown as Phaser.Scene,
    player as unknown as Player,
    options
  )
  return { director, options, scene }
}

describe("BossDirector chest proximity opening", () => {
  it("starts opening a chest within the pickup radius, without moving it", () => {
    const { director, scene } = createHeldDirector(() => true)
    director.spawnChest(60, 0)

    director.update(FRAME_MS)

    expect(scene.tweens.__held).toHaveLength(1)
    expect(collectChests(director)).toEqual([{ x: 60, y: 0 }])
  })

  it("keeps a chest outside the pickup radius closed", () => {
    const { director, scene } = createHeldDirector(() => true)
    director.spawnChest(150, 0)

    director.update(FRAME_MS)

    expect(scene.tweens.__held).toHaveLength(0)
  })

  it("reports an opening chest as alive until its rewards are granted (FR-001)", () => {
    const { director, scene } = createHeldDirector(() => true)
    director.spawnChest(60, 0)
    director.update(FRAME_MS)

    expect(collectChests(director)).toEqual([{ x: 60, y: 0 }])
    expect(director.countAliveChests()).toBe(1)

    scene.tweens.__completeHeld()

    expect(collectChests(director)).toEqual([])
    expect(director.countAliveChests()).toBe(0)
  })

  it("cannot reopen a chest that is already opening", () => {
    const { director, scene } = createHeldDirector(() => true)
    director.spawnChest(60, 0)

    director.update(FRAME_MS)
    director.update(FRAME_MS)

    expect(scene.tweens.__held).toHaveLength(1)
  })

  it("spills each item at the chest position, then reports gold and diamonds after releasing", () => {
    const { director, options, scene } = createHeldDirector(() => true)
    director.spawnChest(60, 0)
    director.update(FRAME_MS)
    const chestsAliveWhenReported: number[] = []
    options.onLootCollected.mockImplementation(() =>
      chestsAliveWhenReported.push(collectChests(director).length)
    )

    scene.tweens.__completeHeld()

    expect(options.spawnSpilled.mock.calls).toEqual([
      [60, 0, SPILLED_ITEM_A],
      [60, 0, SPILLED_ITEM_B],
    ])
    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected).toHaveBeenCalledWith({
      items: [],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
    })
    expect(chestsAliveWhenReported).toEqual([0])
    expect(options.spawnSpilled.mock.invocationCallOrder[1]).toBeLessThan(
      options.onLootCollected.mock.invocationCallOrder[0]
    )
  })

  it("grants items the full drop pool refused in the same report (plan review C1)", () => {
    const { director, options, scene } = createHeldDirector(
      (_x, _y, item) => item !== SPILLED_ITEM_B
    )
    director.spawnChest(60, 0)
    director.update(FRAME_MS)

    scene.tweens.__completeHeld()

    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected).toHaveBeenCalledWith({
      items: [SPILLED_ITEM_B],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
    })
  })
})

describe("BossDirector victory opening", () => {
  it("openAllChests starts every closed chest regardless of distance, once", () => {
    const { director, scene } = createHeldDirector(() => true)
    director.spawnChest(60, 0)
    director.spawnChest(1500, -1500)
    director.update(FRAME_MS)
    expect(scene.tweens.__held).toHaveLength(1)

    director.openAllChests()

    expect(scene.tweens.__held).toHaveLength(2)
    expect(director.countAliveChests()).toBe(2)
  })

  it("completeOpeningNow finishes opening and closed chests at once, granting each exactly once", () => {
    const { director, options, scene } = createHeldDirector(() => true)
    director.spawnChest(60, 0)
    director.spawnChest(1500, -1500)
    director.update(FRAME_MS)
    scene.tweens.killTweensOf.mockClear()

    director.completeOpeningNow()

    expect(scene.tweens.killTweensOf).toHaveBeenCalled()
    expect(director.countAliveChests()).toBe(0)
    expect(options.onLootCollected).toHaveBeenCalledTimes(2)
    expect(options.onLootCollected).toHaveBeenCalledWith({
      items: [],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
    })
    expect(options.spawnSpilled).toHaveBeenCalledTimes(4)

    // The killed open tween must not grant the first chest a second time.
    scene.tweens.__completeHeld()
    expect(options.onLootCollected).toHaveBeenCalledTimes(2)
  })

  it("completeOpeningNow reports items the drop pool refused", () => {
    const { director, options } = createHeldDirector((_x, _y, item) => item !== SPILLED_ITEM_B)
    director.spawnChest(1500, -1500)

    director.completeOpeningNow()

    expect(options.onLootCollected).toHaveBeenCalledWith({
      items: [SPILLED_ITEM_B],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
    })
  })
})
