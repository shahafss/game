import { beforeAll, describe, it, expect, vi } from "vitest"
import type { Item } from "@/types/item"
import type { GearDropIdentity } from "@/types/save"
import type { BossDirector as BossDirectorType } from "@/game/systems/BossDirector"
import type * as LootRules from "@/data/loot.rules"
import { chestMaterials, rollMiniChestLoot } from "@/data/loot.rules"
import type { MaterialId, ScrollRank } from "@/types/material"
import { createPlayerStub, createSceneStub } from "../../helpers/phaserStub"
import type { Player } from "@/game/entities/Player"
import type * as Phaser from "phaser"
import { bossStats } from "@/data/enemies.config"
import { bossTimesMs, bossesReachedBy } from "@/data/stages.config"
import { createRng, deriveSeed } from "@/data/rng"
import { applyGoldBonus } from "@/data/itemOptions.rules"
import { TEST_RUN_SEED } from "../../helpers/runRandomFixture"
import { createObstacleField, setArenaState } from "@/data/obstacleCollision.rules"
import { DROP_CLEARANCE_PX } from "@/data/stageLooks.config"
import type { ObstaclePiece } from "@/types/stageLooks"

vi.mock("@/data/loot.rules", async (importOriginal) => ({
  ...(await importOriginal<typeof LootRules>()),
  rollChestLoot: vi.fn(),
}))

// Feature 015 T017: waves replaced by stage time. A chest names {chestIndex, stageTimeMs, chestKind};
// chest index k is boss k + 1's chest; bosses come from `bossStats(bossIndex, s, d)`.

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
    spawnSpilledMaterial: vi.fn(() => true),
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
  const found: Array<{ chestIndex: number; stageTimeMs: number; chestKind: string }> = []
  director.forEachAliveChest((_x, _y, chestIndex, stageTimeMs, chestKind) =>
    found.push({ chestIndex, stageTimeMs, chestKind })
  )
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

const collectBosses = (director: BossDirectorType): Array<{ x: number; y: number; hp: number }> => {
  const found: Array<{ x: number; y: number; hp: number }> = []
  director.forEachAliveBoss((x, y, hp) => found.push({ x, y, hp }))
  return found
}

const createDirectorFor = (difficulty: "normal" | "hard", stageNumber = STAGE_NUMBER) =>
  new BossDirector(
    createSceneStub() as unknown as Phaser.Scene,
    createPlayerStub() as unknown as Player,
    {
      onLootCollected: vi.fn(),
      spawnSpilled: vi.fn(() => true),
      spawnSpilledMaterial: vi.fn(() => true),
      runSeed: TEST_RUN_SEED,
      stageNumber,
      difficulty,
      materialDropScales: MATERIAL_SCALES,
    }
  )

describe("BossDirector boss stats (feature 015)", () => {
  it.each([1, 2, 3] as const)("spawns boss %i with bossStats for its boss time", (bossIndex) => {
    const { director } = createDirector()

    director.spawnBoss(bossIndex, 10, 20)

    const boss = director.allBosses.filter((candidate) => candidate.alive)[0]
    expect(boss.maxHp).toBe(bossStats(bossIndex, STAGE_NUMBER, "normal").hp)
  })

  it("makes boss 3 stronger than boss 1 and a higher stage stronger than a lower one", () => {
    const first = createDirector().director
    const third = createDirector().director
    first.spawnBoss(1, 0, 0)
    third.spawnBoss(3, 0, 0)
    expect(third.allBosses.filter((b) => b.alive)[0].maxHp).toBeGreaterThan(
      first.allBosses.filter((b) => b.alive)[0].maxHp
    )
    const stageOne = createDirectorFor("normal", 1)
    stageOne.spawnBoss(1, 0, 0)
    expect(first.allBosses.filter((b) => b.alive)[0].maxHp).toBeGreaterThan(
      stageOne.allBosses.filter((b) => b.alive)[0].maxHp
    )
  })

  it("spawns one boss on hard with double the HP of normal (FR-016)", () => {
    const normal = createDirectorFor("normal")
    const hard = createDirectorFor("hard")
    normal.spawnBoss(2, 0, 0)
    hard.spawnBoss(2, 0, 0)
    expect(hard.countAlive()).toBe(1)
    const normalHp = normal.allBosses.filter((b) => b.alive)[0].maxHp
    const hardHp = hard.allBosses.filter((b) => b.alive)[0].maxHp
    expect(hardHp).toBe(bossStats(2, STAGE_NUMBER, "hard").hp)
    expect(hardHp).toBe(Math.round(normalHp * 2))
  })
})

describe("BossDirector restoreBoss", () => {
  it("spawns a live boss at the saved position with the saved hp and bossStats' maxHp", () => {
    const { director } = createDirector()
    const bossMaxHp = bossStats(2, STAGE_NUMBER, "normal").hp

    expect(director.restoreBoss(2, 300, -50, 500)).toBe(true)

    expect(director.countAlive()).toBe(1)
    expect(collectBosses(director)).toEqual([{ x: 300, y: -50, hp: 500 }])
    expect(director.allBosses.filter((boss) => boss.alive)[0].maxHp).toBe(bossMaxHp)
  })

  it("clamps a saved hp above maxHp", () => {
    const { director } = createDirector()
    const bossMaxHp = bossStats(3, STAGE_NUMBER, "normal").hp

    director.restoreBoss(3, 0, 0, bossMaxHp * 10)

    expect(collectBosses(director)[0].hp).toBe(bossMaxHp)
  })

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])("ignores a saved hp of %s", (badHp) => {
    const { director } = createDirector()

    expect(director.restoreBoss(1, 0, 0, badHp)).toBe(false)

    expect(director.countAlive()).toBe(0)
  })
})

const createHeldDirector = (
  spawnSpilled: (x: number, y: number, item: Item, identity: GearDropIdentity) => boolean,
  initialChestIndex?: number,
  devRun?: boolean,
  stageNumber: number = STAGE_NUMBER,
  spawnSpilledMaterial: (
    x: number,
    y: number,
    material: MaterialId,
    identity: GearDropIdentity
  ) => boolean = () => true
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
    spawnSpilledMaterial: vi.fn(spawnSpilledMaterial),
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
      [60, 0, SPILLED_ITEM_A, { dropKind: "chestSpill", dropIndex: 0, stageTimeMs: 0 }],
      [60, 0, SPILLED_ITEM_B, { dropKind: "chestSpill", dropIndex: 0, stageTimeMs: 0 }],
    ])
    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: expect.any(Number), stageTimeMs: 0 }],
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
      claims: [{ kind: "chest", index: expect.any(Number), stageTimeMs: 0 }],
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
      claims: [{ kind: "chest", index: 0, stageTimeMs: 0 }],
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
      claims: [{ kind: "chest", index: expect.any(Number), stageTimeMs: 0 }],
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
      claims: [{ kind: "chest", index: 0, stageTimeMs: 0 }],
      items: [SPILLED_ITEM_B],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
    })
  })
})

const BOSS_1_MS = bossTimesMs(STAGE_NUMBER)[0]
const BOSS_2_MS = bossTimesMs(STAGE_NUMBER)[1]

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

  it("rolls the first boss chest as boss 1 and creates real items from the rolls", () => {
    const { director, options, scene } = createHeldDirector(() => true)

    openChestAt(director, scene)

    expect(rollChestLoot).toHaveBeenLastCalledWith(
      1, // chest index 0 is boss 1's chest
      expect.any(Function),
      MATERIAL_SCALES,
      STAGE_NUMBER,
      false // a normal run never forces gear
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

    openChestAt(director, scene)

    const expected = actual.rollChestLoot(
      3, // chest index 2 is boss 3's chest
      createRng(deriveSeed(TEST_RUN_SEED, "chest:2")).next,
      MATERIAL_SCALES,
      STAGE_NUMBER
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
        chestIndex + 1,
        createRng(deriveSeed(TEST_RUN_SEED, "chest:" + chestIndex)).next,
        MATERIAL_SCALES,
        STAGE_NUMBER
      )
    let chestIndex = 0
    while (!rollAt(chestIndex).items[0]?.dropOptions) {
      chestIndex++
      if (chestIndex > 500_000) throw new Error("no chest index with drop options found")
    }
    const expectedDropOptions = rollAt(chestIndex).items[0].dropOptions
    const { director, options, scene } = createHeldDirector(() => true, chestIndex)
    vi.mocked(rollChestLoot).mockImplementation(actual.rollChestLoot)

    openChestAt(director, scene)

    const spilled = options.spawnSpilled.mock.calls.map(([, , item]) => item)
    expect(spilled).toHaveLength(1)
    expect(spilled[0].dropOptions).toEqual(expectedDropOptions)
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
    director.setStageTime(BOSS_1_MS)

    openChestAt(director, scene)

    expect(options.spawnSpilled).not.toHaveBeenCalled()
    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: 0, stageTimeMs: BOSS_1_MS }],
      items: [],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
      materials: { scroll_low: 1, enhancement_stone: 1 },
    })
  })

  // Feature 015 T017 (contracts/api.md): the client's developer-chest rule matches the server's.
  describe("test-only chest switch (forceGear, FR-022)", () => {
    const forceGearOf = (
      chestIndex: number,
      stageTimeMs: number,
      devRun: boolean | undefined
    ): unknown => {
      const { director, scene } = createHeldDirector(() => true, undefined, devRun)
      director.spawnChest(60, 0, { chestIndex, stageTimeMs, chestKind: "boss" })
      director.update(FRAME_MS)
      scene.tweens.__completeHeld()
      return vi.mocked(rollChestLoot).mock.calls.at(-1)?.[4]
    }

    it("forces gear for a dev run's chest beyond the bosses reached at its time", () => {
      // After 2 bosses a dev chest has index 2 and rolls as boss 3's chest with forced gear.
      expect(bossesReachedBy(STAGE_NUMBER, BOSS_2_MS)).toBe(2)
      expect(forceGearOf(2, BOSS_2_MS, true)).toBe(true)
    })

    it("forces gear for a dev chest at the very start of the stage", () => {
      expect(forceGearOf(0, 0, true)).toBe(true)
    })

    it("never forces gear for a real boss's chest, even in a dev run", () => {
      expect(forceGearOf(0, BOSS_1_MS, true)).toBe(false)
      expect(forceGearOf(1, BOSS_2_MS, true)).toBe(false)
    })

    it("never forces gear in a run that is not a dev run", () => {
      expect(forceGearOf(2, BOSS_2_MS, false)).toBe(false)
      expect(forceGearOf(2, BOSS_2_MS, undefined)).toBe(false)
    })
  })

  // Feature 015 T017: a dev chest after 3 bosses has index 3 (boss 4): the material time is the
  // last boss's, so no chance is undefined or NaN.
  it("rolls a dev chest beyond boss 3 with finite chances (clamped to the last boss time)", async () => {
    const actual = await vi.importActual<typeof LootRules>("@/data/loot.rules")
    const { director, options, scene } = createHeldDirector(() => true, undefined, true)
    vi.mocked(rollChestLoot).mockImplementation(actual.rollChestLoot)
    director.spawnChest(60, 0, {
      chestIndex: 3,
      stageTimeMs: bossTimesMs(STAGE_NUMBER)[2],
      chestKind: "boss",
    })
    director.update(FRAME_MS)
    scene.tweens.__completeHeld()

    const report = options.onLootCollected.mock.calls[0][0]
    expect(Number.isFinite(report.gold)).toBe(true)
    expect(Number.isFinite(report.diamonds)).toBe(true)
    expect(options.spawnSpilled).toHaveBeenCalledTimes(1) // forced gear
    for (const count of Object.values(report.materials ?? {})) {
      expect(Number.isFinite(count)).toBe(true)
    }
  })

  it("rolls the k-th chest from a stream derived from the seed and k, and counts the chests", () => {
    const { director, scene } = createHeldDirector(() => true)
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
      spawnSpilledMaterial: vi.fn(() => true),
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

// Feature 007 T037: a chest gets its index and the stage time its boss died at when it drops, and
// the claim sent on opening names that chest, not whatever time the run is at later (research R3).
describe("BossDirector chest identity and claims", () => {
  const killBossAt = (director: BossDirectorType, bossIndex: 1 | 2 | 3) => {
    director.setStageTime(bossTimesMs(STAGE_NUMBER)[bossIndex - 1])
    director.spawnBoss(bossIndex, 0, 0)
    const boss = director.allBosses.filter((candidate) => candidate.alive)[0]
    director.onBossKilled(boss, 300, 300)
  }

  it("stores chestIndex = k, the death stage time and kind boss when the boss dies", () => {
    const { director } = createHeldDirector(() => true)

    killBossAt(director, 1)
    killBossAt(director, 2)

    expect(collectChestIdentities(director)).toEqual([
      { chestIndex: 0, stageTimeMs: BOSS_1_MS, chestKind: "boss" },
      { chestIndex: 1, stageTimeMs: BOSS_2_MS, chestKind: "boss" },
    ])
    expect(director.getNextChestIndex()).toBe(2)
  })

  it("holds the chests of all three bosses plus more (the pool holds 20)", () => {
    const { director } = createHeldDirector(() => true)
    for (let chest = 0; chest < 20; chest++) director.spawnChest(chest, 0)
    expect(director.countAliveChests()).toBe(20)
    director.spawnChest(99, 0)
    expect(director.countAliveChests()).toBe(20)
  })

  it("rolls and claims with the death stage time and index, not the time at opening", () => {
    const { director, options, scene } = createHeldDirector(() => true, 5)
    killBossAt(director, 1)
    director.setStageTime(BOSS_1_MS + 120_000)
    scene.tweens.killTweensOf.mockClear()

    director.openAllChests()
    scene.tweens.__completeHeld()

    expect(rollChestLoot).toHaveBeenLastCalledWith(
      6, // chest index 5 is boss 6's chest (a resumed counter)
      expect.any(Function),
      MATERIAL_SCALES,
      STAGE_NUMBER,
      false
    )
    const rollRng = vi.mocked(rollChestLoot).mock.calls.at(-1)?.[1]
    expect(rollRng?.()).toBe(createRng(deriveSeed(TEST_RUN_SEED, "chest:5")).next())
    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected.mock.calls[0][0].claims).toEqual([
      { kind: "chest", index: 5, stageTimeMs: BOSS_1_MS },
    ])
  })

  it("emits exactly one chest claim per chest, however it opens", () => {
    const { director, options } = createHeldDirector(() => true)
    killBossAt(director, 1)

    director.completeOpeningNow()
    director.completeOpeningNow()

    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected.mock.calls[0][0].claims).toHaveLength(1)
  })

  it("spills items as chestSpill drops of the chest's index and stage time", () => {
    const { director, options } = createHeldDirector(() => true, 2)
    killBossAt(director, 1)
    director.setStageTime(BOSS_1_MS + 5_000)

    director.completeOpeningNow()

    expect(options.spawnSpilled).toHaveBeenCalledTimes(2)
    for (const call of options.spawnSpilled.mock.calls) {
      expect(call[3]).toEqual({ dropKind: "chestSpill", dropIndex: 2, stageTimeMs: BOSS_1_MS })
    }
  })

  it("restores a saved chest with its identity without moving the counter", () => {
    const { director, options } = createHeldDirector(() => true, 8)

    director.spawnChest(10, 10, { chestIndex: 3, stageTimeMs: 123_000, chestKind: "boss" })

    expect(collectChestIdentities(director)).toEqual([
      { chestIndex: 3, stageTimeMs: 123_000, chestKind: "boss" },
    ])
    expect(director.getNextChestIndex()).toBe(8)
    director.completeOpeningNow()
    expect(options.onLootCollected.mock.calls[0][0].claims).toEqual([
      { kind: "chest", index: 3, stageTimeMs: 123_000 },
    ])
  })
})

describe("BossDirector debug chest (T053)", () => {
  it("gives a debug-spawned chest the next chest index at the current stage time", () => {
    const { director } = createDirector()
    director.setStageTime(77_000)

    director.spawnChest(10, 10)
    director.spawnChest(20, 20)

    expect(collectChestIdentities(director)).toEqual([
      { chestIndex: 0, stageTimeMs: 77_000, chestKind: "boss" },
      { chestIndex: 1, stageTimeMs: 77_000, chestKind: "boss" },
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
    director.setStageTime(BOSS_1_MS)
    director.spawnChest(60, 0)
    director.update(FRAME_MS)
    scene.tweens.__completeHeld()
    return options
  }

  it("reports the chest's Enhancement and Purity Stone as materials with its claim", () => {
    const options = openOnly({ enhancementStones: 1, purityStones: 1 })

    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected.mock.calls[0][0]).toMatchObject({
      claims: [{ kind: "chest", index: 0, stageTimeMs: BOSS_1_MS }],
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

// Feature 025 T018 (FR-015, FR-016, SC-009; research R9): a chest's stones and scroll also spill as
// visual-only drops, while the chest report stays what it was.
describe("BossDirector chest material spill (feature 025)", () => {
  const rollWith = (
    scrollRank: ScrollRank | null,
    enhancementStones: number,
    purityStones: number
  ) => ({
    items: [ROLL_A],
    gold: CHEST_GOLD,
    diamonds: CHEST_DIAMONDS,
    scrollRank,
    enhancementStones,
    purityStones,
  })
  const open = (
    roll: ReturnType<typeof rollWith>,
    spawnSpilledMaterial?: (
      x: number,
      y: number,
      material: MaterialId,
      identity: GearDropIdentity
    ) => boolean
  ) => {
    const created = createHeldDirector(() => true, undefined, undefined, undefined, spawnSpilledMaterial)
    vi.mocked(rollChestLoot).mockReturnValue(roll)
    created.director.setStageTime(BOSS_1_MS)
    created.director.spawnChest(60, 0)
    created.director.update(FRAME_MS)
    created.scene.tweens.__completeHeld()
    return created.options
  }
  const identity = { dropKind: "chestSpill", dropIndex: 0, stageTimeMs: BOSS_1_MS }

  it("spills the scroll and each stone once per unit, after the item and before the report", () => {
    const options = open(rollWith("high", 2, 1))

    expect(options.spawnSpilledMaterial.mock.calls).toEqual([
      [60, 0, "scroll_high", identity],
      [60, 0, "enhancement_stone", identity],
      [60, 0, "enhancement_stone", identity],
      [60, 0, "purity_stone", identity],
    ])
    expect(options.spawnSpilled.mock.invocationCallOrder[0]).toBeLessThan(
      options.spawnSpilledMaterial.mock.invocationCallOrder[0]
    )
    expect(options.spawnSpilledMaterial.mock.invocationCallOrder[3]).toBeLessThan(
      options.onLootCollected.mock.invocationCallOrder[0]
    )
    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
  })

  it("leaves the report as it was", () => {
    const options = open(rollWith("medium", 2, 1))

    expect(options.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: 0, stageTimeMs: BOSS_1_MS }],
      items: [],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
      materials: { scroll_medium: 1, enhancement_stone: 2, purity_stone: 1 },
    })
  })

  it("changes nothing in the report when a spill is refused", () => {
    const options = open(rollWith("medium", 2, 1), () => false)

    expect(options.spawnSpilledMaterial).toHaveBeenCalledTimes(4)
    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: 0, stageTimeMs: BOSS_1_MS }],
      items: [],
      gold: CHEST_GOLD,
      diamonds: CHEST_DIAMONDS,
      materials: { scroll_medium: 1, enhancement_stone: 2, purity_stone: 1 },
    })
  })

  it("spills nothing for a chest without materials", () => {
    const options = open(rollWith(null, 0, 0))

    expect(options.spawnSpilledMaterial).not.toHaveBeenCalled()
  })
})

// Feature 015 T023 (research R6; FR-022): the small chest of a mini-boss.
describe("BossDirector mini-boss chests", () => {
  const MINI_STAGE_TIME_MS = 130_000

  const createMiniDirector = (initialMiniChestIndex?: number) => {
    const scene = createSceneStub({ holdTweens: true })
    const player = createPlayerStub({ container: { x: 0, y: 0 }, pickupRadius: 80 })
    const options = {
      onLootCollected: vi.fn(),
      spawnSpilled: vi.fn(
        (_x: number, _y: number, _item: Item, _identity: GearDropIdentity) => true
      ),
      spawnSpilledMaterial: vi.fn(() => true),
      runSeed: TEST_RUN_SEED,
      stageNumber: STAGE_NUMBER,
      difficulty: "normal" as const,
      materialDropScales: MATERIAL_SCALES,
      initialMiniChestIndex,
    }
    const director = new BossDirector(
      scene as unknown as Phaser.Scene,
      player as unknown as Player,
      options
    )
    return { director, options, scene }
  }

  const rollFor = (index: number) =>
    rollMiniChestLoot(
      MINI_STAGE_TIME_MS,
      createRng(deriveSeed(TEST_RUN_SEED, "miniChest:" + index)).next,
      MATERIAL_SCALES,
      STAGE_NUMBER,
      "normal"
    )

  const indexWithGear = (() => {
    for (let index = 0; index < 5_000; index++) if (rollFor(index).items.length > 0) return index
    throw new Error("no mini chest with gear found")
  })()

  it("drops a small chest (scale 0.6) with the next mini index and the stage time", () => {
    const { director, scene } = createMiniDirector()
    director.setStageTime(MINI_STAGE_TIME_MS)

    director.dropMiniChest(30, 40)
    director.dropMiniChest(50, 60)

    expect(collectChestIdentities(director)).toEqual([
      { chestIndex: 0, stageTimeMs: MINI_STAGE_TIME_MS, chestKind: "mini" },
      { chestIndex: 1, stageTimeMs: MINI_STAGE_TIME_MS, chestKind: "mini" },
    ])
    expect(director.getNextMiniChestIndex()).toBe(2)
    expect(director.getNextChestIndex()).toBe(0)
    // The chest pops in towards its resting scale.
    expect(scene.tweens.__held.map((tween) => tween.scaleX)).toEqual([0.6, 0.6])
  })

  it("rolls rollMiniChestLoot from the miniChest seed and reports one miniChest claim", () => {
    const { director, options } = createMiniDirector(indexWithGear)
    director.setStageTime(MINI_STAGE_TIME_MS)
    director.dropMiniChest(0, 0)
    vi.mocked(rollChestLoot).mockClear()

    director.completeOpeningNow()

    const expected = rollFor(indexWithGear)
    expect(rollChestLoot).not.toHaveBeenCalled()
    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    const report = options.onLootCollected.mock.calls[0][0]
    expect(report.claims).toEqual([
      { kind: "miniChest", index: indexWithGear, stageTimeMs: MINI_STAGE_TIME_MS },
    ])
    expect(report.gold).toBe(expected.gold)
    expect(report.diamonds).toBe(expected.diamonds)
    expect(options.spawnSpilled).toHaveBeenCalledTimes(expected.items.length)
    expect(options.spawnSpilled.mock.calls[0][3]).toEqual({
      dropKind: "chestSpill",
      dropIndex: indexWithGear,
      stageTimeMs: MINI_STAGE_TIME_MS,
    })
  })

  it("spills a mini-boss chest's materials as visual drops, once per unit, before its report (feature 025, FR-015)", () => {
    const indexWithMaterials = (() => {
      for (let index = 0; index < 5_000; index++) {
        if (Object.keys(chestMaterials(rollFor(index))).length > 0) return index
      }
      throw new Error("no mini chest with materials found")
    })()
    const { director, options } = createMiniDirector(indexWithMaterials)
    director.setStageTime(MINI_STAGE_TIME_MS)
    director.dropMiniChest(7, 9)

    director.completeOpeningNow()

    const materials = chestMaterials(rollFor(indexWithMaterials))
    const expectedCalls = Object.entries(materials).flatMap(([materialId, count]) =>
      Array.from({ length: count }, () => [
        7,
        9,
        materialId,
        { dropKind: "chestSpill", dropIndex: indexWithMaterials, stageTimeMs: MINI_STAGE_TIME_MS },
      ])
    )
    expect(expectedCalls.length).toBeGreaterThan(0)
    expect(options.spawnSpilledMaterial.mock.calls).toEqual(expectedCalls)
    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected.mock.calls[0][0].materials).toEqual(materials)
    expect(
      options.spawnSpilledMaterial.mock.invocationCallOrder[expectedCalls.length - 1]
    ).toBeLessThan(options.onLootCollected.mock.invocationCallOrder[0])
  })

  it("saves and restores the mini chest counter and a saved mini chest's identity", () => {
    const first = createMiniDirector()
    first.director.setStageTime(MINI_STAGE_TIME_MS)
    first.director.dropMiniChest(0, 0)
    const saved = first.director.getNextMiniChestIndex()

    const resumed = createMiniDirector(saved)
    resumed.director.spawnChest(5, 5, { chestIndex: 0, stageTimeMs: 99, chestKind: "mini" })

    expect(resumed.director.getNextMiniChestIndex()).toBe(1)
    expect(collectChestIdentities(resumed.director)).toEqual([
      { chestIndex: 0, stageTimeMs: 99, chestKind: "mini" },
    ])
  })
})

// Feature 021 T015 (FR-014; research R7): a chest never lands inside a rock.
describe("BossDirector and obstacles", () => {
  const ROCK: ObstaclePiece = {
    frame: "rock",
    weight: 1,
    shape: { offsetX: 0, offsetY: 0, halfWidth: 30, halfHeight: 20, cornerRadius: 6 },
  }
  // A 60 x 40 rounded rectangle centred on (1000, 1000).
  const rockField = () =>
    createObstacleField([{ x: 1000, y: 1000, pieceIndex: 0, flipX: false }], [ROCK])
  const distanceToRock = (point: { x: number; y: number }): number => {
    const dx = Math.max(Math.abs(point.x - 1000) - 24, 0)
    const dy = Math.max(Math.abs(point.y - 1000) - 14, 0)
    return Math.hypot(dx, dy) - 6
  }
  const expectClear = (director: BossDirectorType): void => {
    const chests = collectChests(director)
    expect(chests).toHaveLength(1)
    expect(distanceToRock(chests[0])).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX - 0.01)
  }

  it("lands a mini chest dropped inside a rock outside it", () => {
    const { director } = createDirector()
    director.setObstacles(rockField())
    director.dropMiniChest(1004, 1003)
    expectClear(director)
  })

  it("lands a boss chest dropped inside a rock outside it", () => {
    const { director } = createDirector()
    director.setObstacles(rockField())
    director.setStageTime(bossTimesMs(STAGE_NUMBER)[0])
    director.spawnBoss(1, 0, 0)
    const boss = director.allBosses.filter((candidate) => candidate.alive)[0]

    director.onBossKilled(boss, 1004, 1003)

    expectClear(director)
  })

  it("lands a hydrated chest (spawnChest) inside a rock outside it", () => {
    const { director } = createDirector()
    director.setObstacles(rockField())
    director.spawnChest(1004, 1003, { chestIndex: 0, stageTimeMs: 5, chestKind: "boss" })
    expectClear(director)
  })

  it("keeps a chest in the open where it is, and with no field", () => {
    const { director } = createDirector()
    director.spawnChest(120, -45)
    director.setObstacles(rockField())
    director.spawnChest(-300, 40)
    expect(collectChests(director)).toEqual([
      { x: 120, y: -45 },
      { x: -300, y: 40 },
    ])
  })

  it("resolveObstacles() moves an unopened chest out of an obstacle that came back", () => {
    const { director } = createDirector()
    const field = rockField()
    setArenaState(field, true, 1000, 1000, 200)
    director.setObstacles(field)
    director.spawnChest(1004, 1003)
    expect(collectChests(director)).toEqual([{ x: 1004, y: 1003 }])

    setArenaState(field, false, 1000, 1000, 200)
    director.resolveObstacles()

    expectClear(director)
  })

  it("resolveObstacles() does nothing with no field or an inactive obstacle", () => {
    const { director } = createDirector()
    director.spawnChest(1004, 1003)
    director.resolveObstacles()
    expect(collectChests(director)).toEqual([{ x: 1004, y: 1003 }])

    const field = rockField()
    setArenaState(field, true, 1000, 1000, 200)
    director.setObstacles(field)
    director.resolveObstacles()
    expect(collectChests(director)).toEqual([{ x: 1004, y: 1003 }])
  })
})
