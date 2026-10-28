import { beforeAll, describe, it, expect, vi } from "vitest"
import type { Item } from "@/types/item"
import type { GearDropIdentity } from "@/types/save"
import type { BossDirector as BossDirectorType } from "@/game/systems/BossDirector"
import type * as LootRules from "@/data/loot.rules"
import { chestMaterials } from "@/data/loot.rules"
import type { ScrollRank } from "@/types/material"
import { createPlayerStub, createSceneStub } from "../../helpers/phaserStub"
import type { Player } from "@/game/entities/Player"
import type * as Phaser from "phaser"
import { scaleEnemyStats } from "@/data/waves.config"
import { createRng, deriveSeed } from "@/data/rng"
import { applyGoldBonus } from "@/data/itemOptions.rules"
import { TEST_RUN_SEED } from "../../helpers/runRandomFixture"

vi.mock("@/data/loot.rules", async (importOriginal) => ({
  ...(await importOriginal<typeof LootRules>()),
  rollChestLoot: vi.fn(),
}))

// tests/setup.ts imports PhaserBridge -> RunScene -> BossDirector -> loot.rules, so the real
// modules are already cached when this file's mock is registered. Reset the module cache and
// load BossDirector (and the mocked rollChestLoot) fresh.
let BossDirector: typeof BossDirectorType
let rollChestLoot: typeof LootRules.rollChestLoot

beforeAll(async () => {
  vi.resetModules()
  BossDirector = (await import("@/game/systems/BossDirector")).BossDirector
  rollChestLoot = (await import("@/data/loot.rules")).rollChestLoot
})

// The rules return rolls, not items: BossDirector creates the items and gives each its own id.
const ROLL_A = { baseId: "dex_sword", rarity: "rare" } as const
const ROLL_B = { baseId: "dex_ring", rarity: "epic" } as const
const SPILLED_ITEM_A = expect.objectContaining({ baseId: ROLL_A.baseId, rarity: ROLL_A.rarity })
const SPILLED_ITEM_B = expect.objectContaining({ baseId: ROLL_B.baseId, rarity: ROLL_B.rarity })
const isItemB = (item: Item): boolean => item.baseId === ROLL_B.baseId
const CHEST_GOLD = 90
const CHEST_DIAMONDS = 3
const FRAME_MS = 16
// Feature 011 T015: the run's stage number reaches the chest roll. Feature 012 T014: so do the
// run's material scales (built once per run by buildRunRandomWiring).
const STAGE_NUMBER = 3
const MATERIAL_SCALES = { scroll: 0.0011, stone: 0.0007, purity: 0.00014 }

const createDirector = () => {
  const options = {
    onLootCollected: vi.fn(),
    spawnSpilled: vi.fn(() => true),
    runSeed: TEST_RUN_SEED,
    stageNumber: STAGE_NUMBER,
    difficulty: "normal" as const,
    materialDropScales: MATERIAL_SCALES,
  }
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

const collectChestIdentities = (director: BossDirectorType) => {
  const found: Array<{ chestIndex: number; wave: number }> = []
  director.forEachAliveChest((_x, _y, chestIndex, wave) => found.push({ chestIndex, wave }))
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

describe("BossDirector boss stats (feature 013)", () => {
  it("spawns a boss with the stage's scaled stats", () => {
    const { director } = createDirector()
    director.setWave(BOSS_WAVE)

    director.spawnBoss(10, 20)

    const boss = director.allBosses.filter((candidate) => candidate.alive)[0]
    expect(boss.maxHp).toBe(scaleEnemyStats("boss", BOSS_WAVE, STAGE_NUMBER).hp)
    expect(boss.maxHp).toBeGreaterThan(scaleEnemyStats("boss", BOSS_WAVE, 1).hp)
  })
})

describe("BossDirector restoreBoss", () => {
  it("spawns a live boss at the saved position with the saved hp and the wave's maxHp", () => {
    const { director } = createDirector()
    director.setWave(BOSS_WAVE)
    const waveMaxHp = scaleEnemyStats("boss", BOSS_WAVE, STAGE_NUMBER).hp

    director.restoreBoss(300, -50, 500)

    expect(director.countAlive()).toBe(1)
    expect(collectBosses(director)).toEqual([{ x: 300, y: -50, hp: 500 }])
    expect(director.allBosses.filter((boss) => boss.alive)[0].maxHp).toBe(waveMaxHp)
  })

  it("clamps a saved hp above maxHp", () => {
    const { director } = createDirector()
    director.setWave(BOSS_WAVE)
    const waveMaxHp = scaleEnemyStats("boss", BOSS_WAVE, STAGE_NUMBER).hp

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

const createHeldDirector = (
  spawnSpilled: (x: number, y: number, item: Item, identity: GearDropIdentity) => boolean,
  initialChestIndex?: number,
  devRun?: boolean,
  stageNumber: number = STAGE_NUMBER
) => {
  vi.mocked(rollChestLoot).mockReturnValue({
    items: [ROLL_A, ROLL_B],
    gold: CHEST_GOLD,
    diamonds: CHEST_DIAMONDS,
    scrollRank: null,
    enhancementStones: 0,
    purityStones: 0,
  })
  const scene = createSceneStub({ holdTweens: true })
  const player = createPlayerStub({ container: { x: 0, y: 0 }, pickupRadius: 80 })
  const options = {
    onLootCollected: vi.fn(),
    spawnSpilled: vi.fn(spawnSpilled),
    runSeed: TEST_RUN_SEED,
    stageNumber,
    difficulty: "normal" as const,
    materialDropScales: MATERIAL_SCALES,
    initialChestIndex,
    devRun,
  }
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
      [60, 0, SPILLED_ITEM_A, { dropKind: "chestSpill", dropIndex: 0, wave: 1 }],
      [60, 0, SPILLED_ITEM_B, { dropKind: "chestSpill", dropIndex: 0, wave: 1 }],
    ])
    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: expect.any(Number), wave: 1 }],
      items: [],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
    })
    expect(chestsAliveWhenReported).toEqual([0])
    expect(options.spawnSpilled.mock.invocationCallOrder[1]).toBeLessThan(
      options.onLootCollected.mock.invocationCallOrder[0]
    )
  })

  it("reports the chest gold with the more-gold bonus, and nothing else changed (feature 011 T013)", () => {
    const { director, options, scene } = createHeldDirector(() => true)
    director.setGoldBonus(0.4)
    director.spawnChest(60, 0)
    director.update(FRAME_MS)

    scene.tweens.__completeHeld()

    expect(options.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: expect.any(Number), wave: 1 }],
      items: [],
      gold: applyGoldBonus(CHEST_GOLD, 0.4),
      diamonds: CHEST_DIAMONDS,
    })
    expect(options.spawnSpilled).toHaveBeenCalledTimes(2)
  })

  it("grants items the full drop pool refused in the same report (plan review C1)", () => {
    const { director, options, scene } = createHeldDirector((_x, _y, item) => !isItemB(item))
    director.spawnChest(60, 0)
    director.update(FRAME_MS)

    scene.tweens.__completeHeld()

    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: 0, wave: 1 }],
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
      claims: [{ kind: "chest", index: expect.any(Number), wave: 1 }],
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
    const { director, options } = createHeldDirector((_x, _y, item) => !isItemB(item))
    director.spawnChest(1500, -1500)

    director.completeOpeningNow()

    expect(options.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: 0, wave: 1 }],
      items: [SPILLED_ITEM_B],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
    })
  })
})

// Feature 007 T008. Carried over from LootSystem.spec.ts (T063): rollChestLoot used to create the
// items, so it was tested that every chest item got its own id. The rules now return only rolls,
// and BossDirector creates the items, so the same guarantee is tested here.
describe("BossDirector chest items", () => {
  const openChestAt = (
    director: BossDirectorType,
    scene: { tweens: { __completeHeld: () => void } }
  ) => {
    director.spawnChest(60, 0)
    director.update(FRAME_MS)
    scene.tweens.__completeHeld()
  }

  it("rolls with the chest wave as a boss chest and creates real items from the rolls", () => {
    const { director, options, scene } = createHeldDirector(() => true)
    director.setWave(10)

    openChestAt(director, scene)

    expect(rollChestLoot).toHaveBeenLastCalledWith(
      10,
      expect.any(Function),
      MATERIAL_SCALES,
      STAGE_NUMBER,
      1, // feature 013: wave 10 of stage 3 has one boss
      false // feature 013: a normal run never forces gear
    )
    const spilled = options.spawnSpilled.mock.calls.map(([, , item]) => item)
    expect(spilled).toHaveLength(2)
    expect(spilled[0]).toMatchObject({
      baseId: ROLL_A.baseId,
      slot: "weapon",
      rarity: ROLL_A.rarity,
      level: 0,
    })
  })

  // Feature 013 T008 (FR-008, FR-022, research R13).
  it("creates the chest's items from rollChestLoot with the run's stage, seed and index", async () => {
    const actual = await vi.importActual<typeof LootRules>("@/data/loot.rules")
    const { director, options, scene } = createHeldDirector(() => true, 2)
    vi.mocked(rollChestLoot).mockImplementation(actual.rollChestLoot)
    director.setWave(10)

    openChestAt(director, scene)

    const expected = actual.rollChestLoot(
      10,
      createRng(deriveSeed(TEST_RUN_SEED, "chest:2")).next,
      MATERIAL_SCALES,
      STAGE_NUMBER,
      1
    )
    expect(expected.items.length).toBeLessThanOrEqual(1)
    const spilled = options.spawnSpilled.mock.calls.map(([, , item]) => item)
    expect(spilled.map((item) => ({ baseId: item.baseId, rarity: item.rarity }))).toEqual(
      expected.items
    )
  })

  // Feature 014 T004 (research R2): the item the chest spills carries the roll's drop options, so
  // the run's copy matches what the server grants for the same seed and chest index.
  it("passes the drop options of the roll to the spilled item", async () => {
    const actual = await vi.importActual<typeof LootRules>("@/data/loot.rules")
    const rollAt = (chestIndex: number) =>
      actual.rollChestLoot(
        10,
        createRng(deriveSeed(TEST_RUN_SEED, "chest:" + chestIndex)).next,
        MATERIAL_SCALES,
        STAGE_NUMBER,
        1
      )
    let chestIndex = 0
    while (!rollAt(chestIndex).items[0]?.dropOptions) {
      chestIndex++
      if (chestIndex > 500_000) throw new Error("no chest index with drop options found")
    }
    const expectedDropOptions = rollAt(chestIndex).items[0].dropOptions
    const { director, options, scene } = createHeldDirector(() => true, chestIndex)
    vi.mocked(rollChestLoot).mockImplementation(actual.rollChestLoot)
    director.setWave(10)

    openChestAt(director, scene)

    const spilled = options.spawnSpilled.mock.calls.map(([, , item]) => item)
    expect(spilled).toHaveLength(1)
    expect(spilled[0].dropOptions).toEqual(expectedDropOptions)
  })

  // Feature 013 T014: the chest of stage 21's wave 20 rolls its materials with bossCount 2 (R6),
  // the same call the server makes for the same seed and index.
  it("passes the wave's boss count to rollChestLoot (stage 21 wave 20: 2)", async () => {
    const actual = await vi.importActual<typeof LootRules>("@/data/loot.rules")
    const { director, scene } = createHeldDirector(() => true, 1, false, 21)
    vi.mocked(rollChestLoot).mockImplementation(actual.rollChestLoot)
    director.setWave(20)

    openChestAt(director, scene)

    expect(rollChestLoot).toHaveBeenLastCalledWith(
      20,
      expect.any(Function),
      MATERIAL_SCALES,
      21,
      2,
      false
    )
  })

  it("still grants gold, diamonds and materials and reports its claim when the chest has no item", () => {
    const { director, options, scene } = createHeldDirector(() => true)
    vi.mocked(rollChestLoot).mockReturnValue({
      items: [],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
      scrollRank: "low",
      enhancementStones: 1,
      purityStones: 0,
    })
    director.setWave(10)

    openChestAt(director, scene)

    expect(options.spawnSpilled).not.toHaveBeenCalled()
    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: 0, wave: 10 }],
      items: [],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
      materials: { scroll_low: 1, enhancement_stone: 1 },
    })
  })

  describe("test-only chest switch (forceGear, FR-022)", () => {
    const forceGearOf = (wave: number, devRun: boolean | undefined): unknown => {
      const { director, scene } = createHeldDirector(() => true, undefined, devRun)
      director.setWave(wave)
      openChestAt(director, scene)
      return vi.mocked(rollChestLoot).mock.calls.at(-1)?.[5]
    }

    it("forces gear only for a dev run's chest on a wave without a boss", () => {
      expect(forceGearOf(7, true)).toBe(true)
    })

    it("never forces gear on a boss wave of a dev run", () => {
      expect(forceGearOf(10, true)).toBe(false)
    })

    it("never forces gear in a run that is not a dev run", () => {
      expect(forceGearOf(7, false)).toBe(false)
      expect(forceGearOf(7, undefined)).toBe(false)
    })
  })

  it("rolls the k-th chest from a stream derived from the seed and k, and counts the chests", () => {
    const { director, scene } = createHeldDirector(() => true)
    director.setWave(10)
    expect(director.getNextChestIndex()).toBe(0)

    openChestAt(director, scene)
    openChestAt(director, scene)

    expect(director.getNextChestIndex()).toBe(2)
    const rollRngs = vi.mocked(rollChestLoot).mock.calls.map(([, rng]) => rng)
    const expectedFirst = createRng(deriveSeed(TEST_RUN_SEED, "chest:0")).next
    const expectedSecond = createRng(deriveSeed(TEST_RUN_SEED, "chest:1")).next
    expect(rollRngs[0]()).toBe(expectedFirst())
    expect(rollRngs[1]()).toBe(expectedSecond())
  })

  it("continues the chest counter from initialChestIndex on a resume", () => {
    const { director, scene } = createHeldDirector(() => true, 3)
    director.setWave(10)
    expect(director.getNextChestIndex()).toBe(3)

    openChestAt(director, scene)

    expect(director.getNextChestIndex()).toBe(4)
    const rollRng = vi.mocked(rollChestLoot).mock.calls.at(-1)?.[1]
    const expectedRng = createRng(deriveSeed(TEST_RUN_SEED, "chest:3")).next
    expect(rollRng?.()).toBe(expectedRng())
  })

  it("gives every item from one chest a distinct, non-empty id", () => {
    vi.mocked(rollChestLoot).mockReturnValue({
      items: [ROLL_A, ROLL_A, ROLL_A],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
      scrollRank: null,
      enhancementStones: 0,
      purityStones: 0,
    })
    const scene = createSceneStub({ holdTweens: true })
    const options = {
      onLootCollected: vi.fn(),
      spawnSpilled: vi.fn(
        (_x: number, _y: number, _item: Item, _identity: GearDropIdentity) => true
      ),
      runSeed: TEST_RUN_SEED,
      stageNumber: STAGE_NUMBER,
      difficulty: "normal" as const,
      materialDropScales: MATERIAL_SCALES,
    }
    const director = new BossDirector(
      scene as unknown as Phaser.Scene,
      createPlayerStub({ container: { x: 0, y: 0 }, pickupRadius: 80 }) as unknown as Player,
      options
    )

    openChestAt(director, scene)

    const ids = options.spawnSpilled.mock.calls.map(([, , item]) => item.id as string)
    expect(ids).toHaveLength(3)
    expect(ids.every((id) => id.length > 0)).toBe(true)
    expect(new Set(ids).size).toBe(3)
  })

  it("gives the items of two chests distinct ids", () => {
    const { director, options, scene } = createHeldDirector(() => true)

    openChestAt(director, scene)
    openChestAt(director, scene)

    const ids = options.spawnSpilled.mock.calls.map(([, , item]) => item.id as string)
    expect(ids).toHaveLength(4)
    expect(new Set(ids).size).toBe(4)
  })
})

// Feature 007 T037: a chest gets its index and the wave the boss died in when it drops, and the
// claim sent on opening names that chest, not whatever wave the run is in later (research R3, R6).
describe("BossDirector chest identity and claims", () => {
  const killBossAt = (director: BossDirectorType, wave: number) => {
    director.setWave(wave)
    director.spawnBoss(0, 0)
    const boss = director.allBosses.filter((candidate) => candidate.alive)[0]
    director.onBossKilled(boss, 300, 300)
  }

  it("stores chestIndex = k and the death wave when the boss dies", () => {
    const { director } = createHeldDirector(() => true)

    killBossAt(director, 10)
    killBossAt(director, 20)

    expect(collectChestIdentities(director)).toEqual([
      { chestIndex: 0, wave: 10 },
      { chestIndex: 1, wave: 20 },
    ])
    expect(director.getNextChestIndex()).toBe(2)
  })

  it("rolls and claims with the death wave and index, not the wave at opening", () => {
    const { director, options, scene } = createHeldDirector(() => true, 5)
    killBossAt(director, 10)
    director.setWave(14)
    scene.tweens.killTweensOf.mockClear()

    director.openAllChests()
    scene.tweens.__completeHeld()

    expect(rollChestLoot).toHaveBeenLastCalledWith(
      10,
      expect.any(Function),
      MATERIAL_SCALES,
      STAGE_NUMBER,
      1, // feature 013: the boss count of wave 10
      false
    )
    const rollRng = vi.mocked(rollChestLoot).mock.calls.at(-1)?.[1]
    expect(rollRng?.()).toBe(createRng(deriveSeed(TEST_RUN_SEED, "chest:5")).next())
    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected.mock.calls[0][0].claims).toEqual([
      { kind: "chest", index: 5, wave: 10 },
    ])
  })

  // Feature 013 T013 (FR-005, research R7): stage 21 wave 20 has 2 bosses, each with its own chest.
  describe("several bosses in one wave (stage 21, wave 20)", () => {
    const STAGE_21 = 21
    const killTwoBossesAtWave20 = () => {
      const held = createHeldDirector(() => true, undefined, undefined, STAGE_21)
      held.director.setWave(20)
      held.director.spawnBoss(0, 0)
      held.director.spawnBoss(10, 10)
      for (const boss of held.director.allBosses.filter((candidate) => candidate.alive)) {
        held.director.onBossKilled(boss, 300, 300)
      }
      return held
    }

    it("drops two chests with consecutive indexes, both on wave 20", () => {
      const { director } = killTwoBossesAtWave20()

      expect(collectChestIdentities(director)).toEqual([
        { chestIndex: 0, wave: 20 },
        { chestIndex: 1, wave: 20 },
      ])
      expect(director.getNextChestIndex()).toBe(2)
    })

    it("reports each chest's own claim and rolls each from its own seed", () => {
      const { director, options } = killTwoBossesAtWave20()

      director.completeOpeningNow()

      const claims = options.onLootCollected.mock.calls.map((call) => call[0].claims)
      expect(claims).toEqual([
        [{ kind: "chest", index: 0, wave: 20 }],
        [{ kind: "chest", index: 1, wave: 20 }],
      ])
      const calls = vi.mocked(rollChestLoot).mock.calls
      expect(calls).toHaveLength(2)
      expect(calls[0][1]()).toBe(createRng(deriveSeed(TEST_RUN_SEED, "chest:0")).next())
      expect(calls[1][1]()).toBe(createRng(deriveSeed(TEST_RUN_SEED, "chest:1")).next())
      expect(calls[0][4]).toBe(2) // bossCount of the wave
      expect(calls[1][4]).toBe(2)
    })
  })

  it("emits exactly one chest claim per chest, however it opens", () => {
    const { director, options } = createHeldDirector(() => true)
    killBossAt(director, 10)

    director.completeOpeningNow()
    director.completeOpeningNow()

    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected.mock.calls[0][0].claims).toHaveLength(1)
  })

  it("spills items as chestSpill drops of the chest's index and wave", () => {
    const { director, options } = createHeldDirector(() => true, 2)
    killBossAt(director, 10)
    director.setWave(11)

    director.completeOpeningNow()

    expect(options.spawnSpilled).toHaveBeenCalledTimes(2)
    for (const call of options.spawnSpilled.mock.calls) {
      expect(call[3]).toEqual({ dropKind: "chestSpill", dropIndex: 2, wave: 10 })
    }
  })

  it("restores a saved chest with its identity without moving the counter", () => {
    const { director, options } = createHeldDirector(() => true, 8)
    director.setWave(30)

    director.spawnChest(10, 10, { chestIndex: 3, wave: 10 })

    expect(collectChestIdentities(director)).toEqual([{ chestIndex: 3, wave: 10 }])
    expect(director.getNextChestIndex()).toBe(8)
    director.completeOpeningNow()
    expect(options.onLootCollected.mock.calls[0][0].claims).toEqual([
      { kind: "chest", index: 3, wave: 10 },
    ])
  })
})

describe("BossDirector debug chest (T053)", () => {
  it("gives a debug-spawned chest the next chest index at the current wave", () => {
    const { director } = createDirector()
    director.setWave(7)

    director.spawnChest(10, 10)
    director.spawnChest(20, 20)

    expect(collectChestIdentities(director)).toEqual([
      { chestIndex: 0, wave: 7 },
      { chestIndex: 1, wave: 7 },
    ])
    expect(director.getNextChestIndex()).toBe(2)
  })
})

// Feature 011 T017 (FR-010), moved to `materials` in feature 012 T016: the materials a boss chest
// rolled (its scroll by rank and its stones) are reported with its one claim.
describe("BossDirector chest materials", () => {
  const rollOf = (
    stones: { enhancementStones: number; purityStones: number },
    scrollRank: ScrollRank | null = null
  ) => ({
    items: [],
    gold: CHEST_GOLD,
    diamonds: CHEST_DIAMONDS,
    scrollRank,
    ...stones,
  })
  const openOnly = (
    stones: { enhancementStones: number; purityStones: number },
    scrollRank: ScrollRank | null = null
  ) => {
    const { director, options, scene } = createHeldDirector(() => true)
    vi.mocked(rollChestLoot).mockReturnValue(rollOf(stones, scrollRank))
    director.setWave(10)
    director.spawnChest(60, 0)
    director.update(FRAME_MS)
    scene.tweens.__completeHeld()
    return options
  }

  it("reports the chest's Enhancement and Purity Stone as materials with its claim", () => {
    const options = openOnly({ enhancementStones: 1, purityStones: 1 })

    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected.mock.calls[0][0]).toMatchObject({
      claims: [{ kind: "chest", index: 0, wave: 10 }],
      materials: { enhancement_stone: 1, purity_stone: 1 },
    })
  })

  it.each(["low", "medium", "high", "highest"] as const)(
    "reports the chest's scroll of rank %s as scroll_<rank> in the report itself (feature 012 T014/T016)",
    (rank) => {
      const options = openOnly({ enhancementStones: 1, purityStones: 0 }, rank)

      const report = options.onLootCollected.mock.calls[0][0]
      expect(report.materials).toEqual({ [`scroll_${rank}`]: 1, enhancement_stone: 1 })
      expect(report).not.toHaveProperty("enhancementStones")
      expect(report).not.toHaveProperty("purityStones")
    }
  )

  it("reports a scroll alone when the chest holds no stones", () => {
    const options = openOnly({ enhancementStones: 0, purityStones: 0 }, "medium")

    expect(options.onLootCollected.mock.calls[0][0].materials).toEqual({ scroll_medium: 1 })
  })

  it("adds no materials field to the report of a chest without scroll or stones", () => {
    const options = openOnly({ enhancementStones: 0, purityStones: 0 })

    expect(options.onLootCollected.mock.calls[0][0]).not.toHaveProperty("materials")
  })

  it("maps the roll to counts with chestMaterials", () => {
    expect(chestMaterials(rollOf({ enhancementStones: 1, purityStones: 0 }, "high"))).toEqual({
      scroll_high: 1,
      enhancement_stone: 1,
    })
  })
})
