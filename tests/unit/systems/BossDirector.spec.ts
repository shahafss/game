import { beforeAll, describe, it, expect, vi } from "vitest"
import type { Item } from "@/types/item"
import type { ChestKind, GearDropIdentity, LootReport } from "@/types/save"
import type { BossDirector as BossDirectorType } from "@/game/systems/BossDirector"
import type { ChestPieceContent } from "@/game/util/chestPieceContent"
import type * as LootRules from "@/data/loot.rules"
import { chestMaterials, rollMiniChestLoot } from "@/data/loot.rules"
import type { ChestDrop, ChestPiece, ChestRoll, ItemRoll } from "@/data/loot.rules"
import type { MaterialId, ScrollRank } from "@/types/material"
import { createPlayerStub, createSceneStub } from "../../helpers/phaserStub"
import type { Player } from "@/game/entities/Player"
import type * as Phaser from "phaser"
import { bossStats } from "@/data/enemies.config"
import { bossTimesMs } from "@/data/stages.config"
import { createRng, deriveSeed } from "@/data/rng"
import { applyGoldBonus } from "@/data/itemOptions.rules"
import { TEST_RUN_SEED } from "../../helpers/runRandomFixture"
import { createObstacleField, setArenaState } from "@/data/obstacleCollision.rules"
import { DROP_CLEARANCE_PX } from "@/data/stageLooks.config"
import type { ObstaclePiece } from "@/types/stageLooks"

// Feature 037 (reason: the chest is rolled by the shared rule `rollChestByIdentity`, research R2):
// the chest roll is mocked at that rule. Before, `rollChestLoot` was mocked and BossDirector built
// the stream itself; the rule now does both, so its stream and arguments are checked through it.
vi.mock("@/data/loot.rules", async (importOriginal) => ({
  ...(await importOriginal<typeof LootRules>()),
  rollChestByIdentity: vi.fn(),
}))

// Feature 015 T017: waves replaced by stage time. A chest names {chestIndex, stageTimeMs, chestKind};
// chest index k is boss k + 1's chest; bosses come from `bossStats(bossIndex, s, d)`.

// tests/setup.ts imports PhaserBridge -> RunScene -> BossDirector -> loot.rules, so the real
// modules are already cached when this file's mock is registered. Reset the module cache and
// load BossDirector (and the mocked rollChestByIdentity) fresh.
let BossDirector: typeof BossDirectorType
let rollChestByIdentity: typeof LootRules.rollChestByIdentity
let actualRules: typeof LootRules

beforeAll(async () => {
  vi.resetModules()
  BossDirector = (await import("@/game/systems/BossDirector")).BossDirector
  rollChestByIdentity = (await import("@/data/loot.rules")).rollChestByIdentity
  actualRules = await vi.importActual<typeof LootRules>("@/data/loot.rules")
})

// The rules return rolls, not items: BossDirector creates the items and gives each its own id.
// feature 026 T005: the chest roll carries a level; ROLL_B is an upgraded piece.
const ROLL_A = { baseId: "dex_sword", rarity: "rare", level: 0 } as const
const ROLL_B = { baseId: "dex_ring", rarity: "epic", level: 2 } as const
const SPILLED_ITEM_A = expect.objectContaining({ baseId: ROLL_A.baseId, rarity: ROLL_A.rarity })
const SPILLED_ITEM_B = expect.objectContaining({
  baseId: ROLL_B.baseId,
  rarity: ROLL_B.rarity,
  level: ROLL_B.level,
})
const CHEST_GOLD = 90
const CHEST_DIAMONDS = 3
const FRAME_MS = 16
// Feature 011 T015: the run's stage number reaches the chest roll. Feature 026 (reason: "chests roll
// with the run's material factor, not the scales"): so does the run's material factor.
const STAGE_NUMBER = 3
const MATERIAL_FACTOR = 0.75

// feature 026: a chest roll is a list of drops
const gearDrop = (item: ItemRoll): ChestDrop => ({ kind: "gear", item })
const materialDrop = (material: MaterialId): ChestDrop => ({ kind: "material", material })
const dropsRoll = (drops: ChestDrop[]): ChestRoll => ({
  drops,
  gold: CHEST_GOLD,
  diamonds: CHEST_DIAMONDS,
})
/** A chest roll of gear pieces and the given materials (one scroll of `scrollRank`, stones). */
const rollOf = (
  gear: Array<typeof ROLL_A | typeof ROLL_B>,
  materials: {
    scrollRank?: ScrollRank | null
    enhancementStones?: number
    purityStones?: number
  } = {}
): ChestRoll =>
  dropsRoll([
    ...gear.map((item) => gearDrop(item)),
    ...(materials.scrollRank ? [materialDrop(`scroll_${materials.scrollRank}`)] : []),
    ...Array.from({ length: materials.enhancementStones ?? 0 }, () =>
      materialDrop("enhancement_stone")
    ),
    ...Array.from({ length: materials.purityStones ?? 0 }, () => materialDrop("purity_stone")),
  ])

type SpawnChestPiece = (
  x: number,
  y: number,
  content: ChestPieceContent,
  identity: GearDropIdentity
) => boolean

const createDirector = () => {
  const options = {
    onLootCollected: vi.fn(),
    spawnChestPiece: vi.fn<SpawnChestPiece>(() => true),
    runSeed: TEST_RUN_SEED,
    stageNumber: STAGE_NUMBER,
    difficulty: "normal" as const,
    materialFactor: MATERIAL_FACTOR,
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

/** The identity of piece `piece` of a chest (feature 037). */
const pieceIdentity = (
  piece: number,
  chestIndex = 0,
  stageTimeMs = 0,
  chestKind: ChestKind = "boss"
): GearDropIdentity => ({
  dropKind: "chestPiece",
  dropIndex: chestIndex,
  chestKind,
  piece,
  stageTimeMs,
})

interface SpawnedPieces {
  spawnChestPiece: { mock: { calls: Array<Parameters<SpawnChestPiece>> } }
}
const contentsOf = (options: SpawnedPieces): ChestPieceContent[] =>
  options.spawnChestPiece.mock.calls.map(([, , content]) => content)
const identitiesOf = (options: SpawnedPieces): GearDropIdentity[] =>
  options.spawnChestPiece.mock.calls.map(([, , , identity]) => identity)
const spilledItems = (options: SpawnedPieces): Item[] =>
  contentsOf(options).flatMap((content) => (content.kind === "gear" ? [content.item] : []))
const isGearContent = (content: ChestPieceContent, roll: ItemRoll): boolean =>
  content.kind === "gear" && content.item.baseId === roll.baseId

/** What the director must spill for a rule piece: an item for a gear roll, the rest as is. */
const comparableContent = (content: ChestPieceContent | ChestPiece): unknown =>
  content.kind === "gear"
    ? {
        kind: "gear",
        baseId: content.item.baseId,
        rarity: content.item.rarity,
        level: content.item.level,
        dropOptions: content.item.dropOptions,
      }
    : content

describe("BossDirector chests", () => {
  it("reports a spawned chest at its position and counts it", () => {
    const { director } = createDirector()

    director.spawnChest(120, -45)

    expect(collectChests(director)).toEqual([{ x: 120, y: -45 }])
    expect(director.countAliveChests()).toBe(1)
  })

  // Feature 043 (T006): the heal placement keeps clear of the chests through this accessor.
  it("writes the chest points after `count` points for the heal placement", () => {
    const { director } = createDirector()
    director.spawnChest(120, -45)
    const out = new Float32Array(6)

    const written = director.writeChestPoints(out, 1)

    expect(written).toBe(2)
    expect(Array.from(out.slice(2, 4))).toEqual([120, -45])
    expect(director.writeChestPoints(new Float32Array(2), 1)).toBe(1)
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
      spawnChestPiece: vi.fn<SpawnChestPiece>(() => true),
      runSeed: TEST_RUN_SEED,
      stageNumber,
      difficulty,
      materialFactor: MATERIAL_FACTOR,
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

  // Feature 038 T009 (US4 scenario 3, FR-010; research R8): a boss's strength depends only on its
  // index, so nothing new is saved for it and a restore at any later save time brings back the
  // exact boss the fight spawned.
  it.each([
    [1, "normal"],
    [2, "normal"],
    [3, "hard"],
  ] as const)(
    "restores boss %i (%s) with the maxHp, damage and moveSpeed spawnBoss gave it",
    (bossIndex, difficulty) => {
      const spawner = createDirectorFor(difficulty)
      spawner.setStageTime(bossTimesMs(STAGE_NUMBER)[bossIndex - 1])
      spawner.spawnBoss(bossIndex, 0, 0)
      const restorer = createDirectorFor(difficulty)
      restorer.setStageTime(bossTimesMs(STAGE_NUMBER)[bossIndex - 1] + 40_000)

      expect(restorer.restoreBoss(bossIndex, 0, 0, 1)).toBe(true)

      const strength = (director: BossDirectorType) => {
        const boss = director.allBosses.filter((candidate) => candidate.alive)[0]
        return { maxHp: boss.maxHp, damage: boss.damage, moveSpeed: boss.moveSpeed }
      }
      expect(strength(restorer)).toEqual(strength(spawner))
    }
  )
})

const createHeldDirector = (
  spawnChestPiece: SpawnChestPiece = () => true,
  initialChestIndex?: number,
  stageNumber: number = STAGE_NUMBER
) => {
  vi.mocked(rollChestByIdentity).mockReturnValue(rollOf([ROLL_A, ROLL_B]))
  const scene = createSceneStub({ holdTweens: true })
  const player = createPlayerStub({ container: { x: 0, y: 0 }, pickupRadius: 80 })
  const options = {
    onLootCollected: vi.fn(),
    spawnChestPiece: vi.fn<SpawnChestPiece>(spawnChestPiece),
    runSeed: TEST_RUN_SEED,
    stageNumber,
    difficulty: "normal" as const,
    materialFactor: MATERIAL_FACTOR,
    initialChestIndex,
  }
  const director = new BossDirector(
    scene as unknown as Phaser.Scene,
    player as unknown as Player,
    options
  )
  return { director, options, scene }
}

/** Every chest or mini chest claim of the reports names its piece; none is a whole-chest claim. */
const expectEveryChestClaimHasAPiece = (reports: ReadonlyArray<LootReport>): void => {
  const chestClaims = reports
    .flatMap((report) => report.claims)
    .filter((claim) => claim.kind === "chest" || claim.kind === "miniChest")
  expect(chestClaims.length).toBeGreaterThan(0)
  for (const claim of chestClaims) {
    expect(Number.isInteger(claim.piece), `piece of ${JSON.stringify(claim)}`).toBe(true)
    expect(claim.piece).toBeGreaterThanOrEqual(0)
  }
}

const reportsOf = (options: { onLootCollected: ReturnType<typeof vi.fn> }): LootReport[] =>
  options.onLootCollected.mock.calls.map(([report]) => report as LootReport)

describe("BossDirector chest proximity opening", () => {
  it("starts opening a chest within the pickup radius, without moving it", () => {
    const { director, scene } = createHeldDirector()
    director.spawnChest(60, 0)

    director.update(FRAME_MS)

    expect(scene.tweens.__held).toHaveLength(1)
    expect(collectChests(director)).toEqual([{ x: 60, y: 0 }])
  })

  it("keeps a chest outside the pickup radius closed", () => {
    const { director, scene } = createHeldDirector()
    director.spawnChest(150, 0)

    director.update(FRAME_MS)

    expect(scene.tweens.__held).toHaveLength(0)
  })

  it("reports an opening chest as alive until its pieces spill", () => {
    const { director, scene } = createHeldDirector()
    director.spawnChest(60, 0)
    director.update(FRAME_MS)

    expect(collectChests(director)).toEqual([{ x: 60, y: 0 }])
    expect(director.countAliveChests()).toBe(1)

    scene.tweens.__completeHeld()

    expect(collectChests(director)).toEqual([])
    expect(director.countAliveChests()).toBe(0)
  })

  it("cannot reopen a chest that is already opening", () => {
    const { director, scene } = createHeldDirector()
    director.spawnChest(60, 0)

    director.update(FRAME_MS)
    director.update(FRAME_MS)

    expect(scene.tweens.__held).toHaveLength(1)
  })

  // Feature 037 (FR-001, FR-002; reason: chest loot is owned on pickup): the opening spills every
  // piece and reports nothing. Before, it reported the chest's claim, gold and diamonds at once.
  it("spills every piece at the chest position in chestPieces order after releasing the chest, and reports nothing", () => {
    const { director, options, scene } = createHeldDirector()
    director.spawnChest(60, 0)
    director.update(FRAME_MS)
    const chestsAliveWhenSpilled: number[] = []
    options.spawnChestPiece.mockImplementation(() => {
      chestsAliveWhenSpilled.push(collectChests(director).length)
      return true
    })

    scene.tweens.__completeHeld()

    expect(options.spawnChestPiece.mock.calls).toEqual([
      [60, 0, { kind: "gear", item: SPILLED_ITEM_A }, pieceIdentity(0)],
      [60, 0, { kind: "gear", item: SPILLED_ITEM_B }, pieceIdentity(1)],
      [60, 0, { kind: "gold", amount: CHEST_GOLD }, pieceIdentity(2)],
      [60, 0, { kind: "diamonds", amount: CHEST_DIAMONDS }, pieceIdentity(3)],
    ])
    expect(chestsAliveWhenSpilled).toEqual([0, 0, 0, 0])
    expect(options.onLootCollected).not.toHaveBeenCalled()
  })

  it("spills the gold pile with the more-gold bonus, the rest unchanged (feature 011 T013, FR-008)", () => {
    const { director, options, scene } = createHeldDirector()
    director.setGoldBonus(0.4)
    director.spawnChest(60, 0)
    director.update(FRAME_MS)

    scene.tweens.__completeHeld()

    expect(contentsOf(options)).toEqual([
      { kind: "gear", item: SPILLED_ITEM_A },
      { kind: "gear", item: SPILLED_ITEM_B },
      { kind: "gold", amount: applyGoldBonus(CHEST_GOLD, 0.4) },
      { kind: "diamonds", amount: CHEST_DIAMONDS },
    ])
    expect(options.onLootCollected).not.toHaveBeenCalled()
  })

  // Feature 037 (FR-012): a piece the full drop pool refuses is credited at once with its claim.
  // Before (plan review C1), refused items rode the chest's one report. T012 (reason: the pickup
  // line, FR-015): the report is flagged `direct`.
  it("credits a piece the full drop pool refused at once: one direct report with its claim and content", () => {
    const { director, options, scene } = createHeldDirector(
      (_x, _y, content) => !isGearContent(content, ROLL_B)
    )
    director.spawnChest(60, 0)
    director.update(FRAME_MS)

    scene.tweens.__completeHeld()

    expect(options.spawnChestPiece).toHaveBeenCalledTimes(4)
    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: 0, piece: 1, stageTimeMs: 0 }],
      items: [SPILLED_ITEM_B],
      gold: 0,
      diamonds: 0,
      direct: true,
    })
  })

  // Feature 037 T012 (research R6): BossDirector is the only owner of a refused piece's report, so
  // each refused piece is reported exactly once and a placed piece never.
  it("reports each refused piece exactly once, flagged direct, and never a placed piece", () => {
    const refusedPieces = new Set([0, 3])
    const { director, options } = createHeldDirector(
      (_x, _y, _content, identity) => !refusedPieces.has(identity.piece ?? -1)
    )
    director.spawnChest(1500, -1500)

    director.completeOpeningNow()

    const reports = reportsOf(options)
    expect(reports.map((report) => report.claims.map((claim) => claim.piece))).toEqual([[0], [3]])
    expect(reports.every((report) => report.direct === true)).toBe(true)
  })

  it("credits every refused piece in its own direct report, the gold with the bonus", () => {
    const { director, options, scene } = createHeldDirector(() => false)
    vi.mocked(rollChestByIdentity).mockReturnValue(rollOf([ROLL_A], { scrollRank: "high" }))
    director.setGoldBonus(0.25)
    director.spawnChest(60, 0)
    director.update(FRAME_MS)

    scene.tweens.__completeHeld()

    expect(reportsOf(options)).toEqual([
      {
        claims: [{ kind: "chest", index: 0, piece: 0, stageTimeMs: 0 }],
        items: [SPILLED_ITEM_A],
        gold: 0,
        diamonds: 0,
        direct: true,
      },
      {
        claims: [{ kind: "chest", index: 0, piece: 1, stageTimeMs: 0 }],
        items: [],
        gold: 0,
        diamonds: 0,
        materials: { scroll_high: 1 },
        direct: true,
      },
      {
        claims: [{ kind: "chest", index: 0, piece: 2, stageTimeMs: 0 }],
        items: [],
        gold: applyGoldBonus(CHEST_GOLD, 0.25),
        diamonds: 0,
        direct: true,
      },
      {
        claims: [{ kind: "chest", index: 0, piece: 3, stageTimeMs: 0 }],
        items: [],
        gold: 0,
        diamonds: CHEST_DIAMONDS,
        direct: true,
      },
    ])
  })

  // T006 guidance: a chest claim without a piece would get the client claim key `chest:0:undefined`.
  it("never reports a chest or mini chest claim without its piece, and each piece once", () => {
    const { director, options } = createHeldDirector(() => false)
    vi.mocked(rollChestByIdentity).mockImplementation(actualRules.rollChestByIdentity)
    director.setStageTime(130_000)
    director.spawnChest(500, 500, { chestIndex: 1, stageTimeMs: 130_000, chestKind: "boss" })
    director.dropMiniChest(600, 600)
    director.dropMiniChest(700, 700)

    director.completeOpeningNow()

    const reports = reportsOf(options)
    expectEveryChestClaimHasAPiece(reports)
    const keys = reports.flatMap((report) =>
      report.claims.map((claim) => `${claim.kind}:${claim.index}:${claim.piece}`)
    )
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys).toContain("chest:1:0")
    expect(keys).toContain("miniChest:0:0")
    expect(keys).toContain("miniChest:1:0")
    expect(keys.every((key) => !key.endsWith(":undefined"))).toBe(true)
  })
})

describe("BossDirector victory opening", () => {
  it("openAllChests starts every closed chest regardless of distance, once", () => {
    const { director, scene } = createHeldDirector()
    director.spawnChest(60, 0)
    director.spawnChest(1500, -1500)
    director.update(FRAME_MS)
    expect(scene.tweens.__held).toHaveLength(1)

    director.openAllChests()

    expect(scene.tweens.__held).toHaveLength(2)
    expect(director.countAliveChests()).toBe(2)
  })

  // Feature 037 (FR-005): the victory opening spills the pieces (the collector then pulls them in or
  // credits them at its limit); before, it granted each chest in one report.
  it("completeOpeningNow finishes opening and closed chests at once, spilling each exactly once", () => {
    const { director, options, scene } = createHeldDirector()
    director.spawnChest(60, 0)
    director.spawnChest(1500, -1500)
    director.update(FRAME_MS)
    scene.tweens.killTweensOf.mockClear()

    director.completeOpeningNow()

    expect(scene.tweens.killTweensOf).toHaveBeenCalled()
    expect(director.countAliveChests()).toBe(0)
    expect(options.spawnChestPiece).toHaveBeenCalledTimes(8)
    expect(options.onLootCollected).not.toHaveBeenCalled()

    // The killed open tween must not spill the first chest a second time.
    scene.tweens.__completeHeld()
    expect(options.spawnChestPiece).toHaveBeenCalledTimes(8)
  })

  it("completeOpeningNow credits the pieces the drop pool refused, flagged direct", () => {
    const { director, options } = createHeldDirector(
      (_x, _y, content) => !isGearContent(content, ROLL_B)
    )
    director.spawnChest(1500, -1500)

    director.completeOpeningNow()

    expect(options.onLootCollected).toHaveBeenCalledTimes(1)
    expect(options.onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "chest", index: 0, piece: 1, stageTimeMs: 0 }],
      items: [SPILLED_ITEM_B],
      gold: 0,
      diamonds: 0,
      direct: true,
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

  it("rolls the first boss chest with the shared rule and the run's seed, factor and stage, and creates real items", () => {
    const { director, options, scene } = createHeldDirector()

    openChestAt(director, scene)

    expect(rollChestByIdentity).toHaveBeenLastCalledWith(
      TEST_RUN_SEED,
      "chest",
      0, // chest index 0 is boss 1's chest
      0,
      MATERIAL_FACTOR, // the run's factor, not the scales
      STAGE_NUMBER
    )
    const spilled = spilledItems(options)
    expect(spilled).toHaveLength(2)
    expect(spilled[0]).toMatchObject({
      baseId: ROLL_A.baseId,
      slot: "weapon",
      rarity: ROLL_A.rarity,
      level: 0,
    })
  })

  // Feature 037 (SC-005, FR-014): the pieces are exactly the shared rule's for the chest's identity,
  // the roll itself unchanged (the stream key `chest:<index>`, boss chest index k rolled as boss k + 1).
  it("spills exactly the shared rule's pieces for the run's seed, index and factor", () => {
    const { director, options, scene } = createHeldDirector(() => true, 2)
    vi.mocked(rollChestByIdentity).mockImplementation(actualRules.rollChestByIdentity)

    openChestAt(director, scene)

    const expectedRoll = actualRules.rollChestLoot(
      3, // chest index 2 is boss 3's chest
      createRng(deriveSeed(TEST_RUN_SEED, "chest:2")).next,
      MATERIAL_FACTOR,
      STAGE_NUMBER
    )
    const expected = actualRules.chestPieces(expectedRoll)
    expect(expected.length).toBeGreaterThanOrEqual(2)
    expect(contentsOf(options).map(comparableContent)).toEqual(expected.map(comparableContent))
    expect(identitiesOf(options)).toEqual(expected.map((_piece, piece) => pieceIdentity(piece, 2)))
  })

  // feature 026 (FR-007, FR-013): every gear piece spills, with its level; feature 037: each is a piece
  it("spills every gear piece of the chest with its level and its own piece number", () => {
    const { director, options, scene } = createHeldDirector()
    vi.mocked(rollChestByIdentity).mockReturnValue(rollOf([ROLL_B, ROLL_A, ROLL_B]))

    openChestAt(director, scene)

    expect(spilledItems(options).map((item) => item.level)).toEqual([2, 0, 2])
    expect(identitiesOf(options)).toEqual([0, 1, 2, 3, 4].map((piece) => pieceIdentity(piece)))
  })

  // Feature 014 T004 (research R2): the item the chest spills carries the roll's drop options, so
  // the run's copy matches what the server grants for the same seed and chest index.
  it("passes the drop options of the roll to the spilled item", () => {
    const rollAt = (chestIndex: number) =>
      actualRules.rollChestByIdentity(
        TEST_RUN_SEED,
        "chest",
        chestIndex,
        0,
        MATERIAL_FACTOR,
        STAGE_NUMBER
      )
    let chestIndex = 0
    while (!actualRules.chestItems(rollAt(chestIndex)).some((piece) => piece.dropOptions)) {
      chestIndex++
      if (chestIndex > 500_000) throw new Error("no chest index with drop options found")
    }
    const expectedPieces = actualRules.chestItems(rollAt(chestIndex))
    const { director, options, scene } = createHeldDirector(() => true, chestIndex)
    vi.mocked(rollChestByIdentity).mockImplementation(actualRules.rollChestByIdentity)

    openChestAt(director, scene)

    const spilled = spilledItems(options)
    expect(spilled).toHaveLength(expectedPieces.length)
    expect(spilled.map((item) => item.dropOptions)).toEqual(
      expectedPieces.map((piece) => piece.dropOptions)
    )
  })

  // Feature 037 (FR-002; reason: chest loot is owned on pickup): the gear, the materials, the gold
  // and the diamonds all spill as pieces. Before, the materials, gold and diamonds were reported
  // with the chest's claim at the opening.
  it("spills a chest's gear, materials, gold and diamonds as pieces in roll order", () => {
    const { director, options, scene } = createHeldDirector()
    vi.mocked(rollChestByIdentity).mockReturnValue(
      rollOf([ROLL_A], { scrollRank: "low", enhancementStones: 1 })
    )
    director.setStageTime(BOSS_1_MS)

    openChestAt(director, scene)

    expect(contentsOf(options)).toEqual([
      { kind: "gear", item: SPILLED_ITEM_A },
      { kind: "material", material: "scroll_low" },
      { kind: "material", material: "enhancement_stone" },
      { kind: "gold", amount: CHEST_GOLD },
      { kind: "diamonds", amount: CHEST_DIAMONDS },
    ])
    expect(identitiesOf(options)).toEqual(
      [0, 1, 2, 3, 4].map((piece) => pieceIdentity(piece, 0, BOSS_1_MS))
    )
    expect(options.onLootCollected).not.toHaveBeenCalled()
  })

  it("spills no diamond for a chest with 0 diamonds (FR-002)", () => {
    const { director, options, scene } = createHeldDirector()
    vi.mocked(rollChestByIdentity).mockReturnValue({ ...rollOf([ROLL_A]), diamonds: 0 })

    openChestAt(director, scene)

    expect(contentsOf(options).map((content) => content.kind)).toEqual(["gear", "gold"])
  })

  // Feature 026 (FR-015): the test-only gear switch is gone; a dev chest is rolled like any chest
  // of its index. Feature 037: through the shared rule, with the chest's identity.
  describe("developer chests (feature 026, FR-015)", () => {
    const rolledArgsOf = (chestIndex: number, stageTimeMs: number): unknown[] => {
      const { director, scene } = createHeldDirector()
      director.spawnChest(60, 0, { chestIndex, stageTimeMs, chestKind: "boss" })
      director.update(FRAME_MS)
      scene.tweens.__completeHeld()
      return vi.mocked(rollChestByIdentity).mock.calls.at(-1) as unknown[]
    }

    it.each([
      [2, BOSS_2_MS], // after 2 bosses a dev chest has index 2 and rolls as boss 3's chest
      [0, 0], // at the very start of the stage
      [0, BOSS_1_MS], // a real boss's chest
      [3, bossTimesMs(STAGE_NUMBER)[2]], // beyond the three bosses
    ])("rolls chest %i at %i ms with its identity and no forcing flag", (chestIndex, time) => {
      expect(rolledArgsOf(chestIndex, time)).toEqual([
        TEST_RUN_SEED,
        "chest",
        chestIndex,
        time,
        MATERIAL_FACTOR,
        STAGE_NUMBER,
      ])
    })
  })

  // Feature 015 T017: a dev chest after 3 bosses has index 3 (boss 4): the material time is the
  // last boss's, so no chance is undefined or NaN.
  it("rolls a dev chest beyond boss 3 with finite amounts (clamped to the last boss time)", () => {
    const { director, options, scene } = createHeldDirector()
    vi.mocked(rollChestByIdentity).mockImplementation(actualRules.rollChestByIdentity)
    director.spawnChest(60, 0, {
      chestIndex: 3,
      stageTimeMs: bossTimesMs(STAGE_NUMBER)[2],
      chestKind: "boss",
    })
    director.update(FRAME_MS)
    scene.tweens.__completeHeld()

    const contents = contentsOf(options)
    expect(contents[0].kind).toBe("gear") // drop 1 is gear
    for (const content of contents) {
      if (content.kind === "gold" || content.kind === "diamonds") {
        expect(Number.isFinite(content.amount)).toBe(true)
      }
    }
    expect(contents.some((content) => content.kind === "gold")).toBe(true)
  })

  it("rolls the k-th chest by its index and counts the chests", () => {
    const { director, scene } = createHeldDirector()
    expect(director.getNextChestIndex()).toBe(0)

    openChestAt(director, scene)
    openChestAt(director, scene)

    expect(director.getNextChestIndex()).toBe(2)
    expect(
      vi
        .mocked(rollChestByIdentity)
        .mock.calls.slice(-2)
        .map((args) => args[2])
    ).toEqual([0, 1])
  })

  it("continues the chest counter from initialChestIndex on a resume", () => {
    const { director, scene } = createHeldDirector(() => true, 3)
    expect(director.getNextChestIndex()).toBe(3)

    openChestAt(director, scene)

    expect(director.getNextChestIndex()).toBe(4)
    expect(vi.mocked(rollChestByIdentity).mock.calls.at(-1)?.[2]).toBe(3)
  })

  it("gives every item from one chest a distinct, non-empty id", () => {
    const { director, options, scene } = createHeldDirector()
    vi.mocked(rollChestByIdentity).mockReturnValue(rollOf([ROLL_A, ROLL_A, ROLL_A]))

    openChestAt(director, scene)

    const ids = spilledItems(options).map((item) => item.id as string)
    expect(ids).toHaveLength(3)
    expect(ids.every((id) => id.length > 0)).toBe(true)
    expect(new Set(ids).size).toBe(3)
  })

  it("gives the items of two chests distinct ids", () => {
    const { director, options, scene } = createHeldDirector()

    openChestAt(director, scene)
    openChestAt(director, scene)

    const ids = spilledItems(options).map((item) => item.id as string)
    expect(ids).toHaveLength(4)
    expect(new Set(ids).size).toBe(4)
  })
})

// Feature 007 T037: a chest gets its index and the stage time its boss died at when it drops, and
// its pieces name that chest, not whatever time the run is at later (research R3; feature 037).
describe("BossDirector chest identity", () => {
  const killBossAt = (director: BossDirectorType, bossIndex: 1 | 2 | 3) => {
    director.setStageTime(bossTimesMs(STAGE_NUMBER)[bossIndex - 1])
    director.spawnBoss(bossIndex, 0, 0)
    const boss = director.allBosses.filter((candidate) => candidate.alive)[0]
    director.onBossKilled(boss, 300, 300)
  }

  it("stores chestIndex = k, the death stage time and kind boss when the boss dies", () => {
    const { director } = createHeldDirector()

    killBossAt(director, 1)
    killBossAt(director, 2)

    expect(collectChestIdentities(director)).toEqual([
      { chestIndex: 0, stageTimeMs: BOSS_1_MS, chestKind: "boss" },
      { chestIndex: 1, stageTimeMs: BOSS_2_MS, chestKind: "boss" },
    ])
    expect(director.getNextChestIndex()).toBe(2)
  })

  it("holds the chests of all three bosses plus more (the pool holds 20)", () => {
    const { director } = createHeldDirector()
    for (let chest = 0; chest < 20; chest++) director.spawnChest(chest, 0)
    expect(director.countAliveChests()).toBe(20)
    director.spawnChest(99, 0)
    expect(director.countAliveChests()).toBe(20)
  })

  it("rolls and spills with the death stage time and index, not the time at opening", () => {
    const { director, options, scene } = createHeldDirector(() => true, 5)
    killBossAt(director, 1)
    director.setStageTime(BOSS_1_MS + 120_000)
    scene.tweens.killTweensOf.mockClear()

    director.openAllChests()
    scene.tweens.__completeHeld()

    expect(rollChestByIdentity).toHaveBeenLastCalledWith(
      TEST_RUN_SEED,
      "chest",
      5, // a resumed counter
      BOSS_1_MS,
      MATERIAL_FACTOR,
      STAGE_NUMBER
    )
    expect(identitiesOf(options)).toEqual(
      [0, 1, 2, 3].map((piece) => pieceIdentity(piece, 5, BOSS_1_MS))
    )
    expect(options.onLootCollected).not.toHaveBeenCalled()
  })

  it("spills each chest exactly once, however it opens", () => {
    const { director, options } = createHeldDirector()
    killBossAt(director, 1)

    director.completeOpeningNow()
    director.completeOpeningNow()

    expect(options.spawnChestPiece).toHaveBeenCalledTimes(4)
  })

  it("spills pieces of the chest's index and stage time", () => {
    const { director, options } = createHeldDirector(() => true, 2)
    killBossAt(director, 1)
    director.setStageTime(BOSS_1_MS + 5_000)

    director.completeOpeningNow()

    expect(identitiesOf(options)).toEqual(
      [0, 1, 2, 3].map((piece) => pieceIdentity(piece, 2, BOSS_1_MS))
    )
  })

  it("restores a saved chest with its identity without moving the counter", () => {
    const { director, options } = createHeldDirector(() => true, 8)

    director.spawnChest(10, 10, { chestIndex: 3, stageTimeMs: 123_000, chestKind: "boss" })

    expect(collectChestIdentities(director)).toEqual([
      { chestIndex: 3, stageTimeMs: 123_000, chestKind: "boss" },
    ])
    expect(director.getNextChestIndex()).toBe(8)
    director.completeOpeningNow()
    expect(identitiesOf(options)[0]).toEqual(pieceIdentity(0, 3, 123_000))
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
// rolled (its scroll by rank and its stones). Feature 037 (FR-002; reason: chest loot is owned on
// pickup): each material unit spills as its own piece; before, they were reported with the chest's
// claim and also spilled as visual-only drops (feature 025).
describe("BossDirector chest materials", () => {
  // feature 026: a chest roll lists its drops; the materials are counted from them
  const rollOnlyOf = (
    stones: { enhancementStones: number; purityStones: number },
    scrollRank: ScrollRank | null = null
  ) => rollOf([], { ...stones, scrollRank })
  const openWith = (roll: ChestRoll) => {
    const { director, options, scene } = createHeldDirector()
    vi.mocked(rollChestByIdentity).mockReturnValue(roll)
    director.setStageTime(BOSS_1_MS)
    director.spawnChest(60, 0)
    director.update(FRAME_MS)
    scene.tweens.__completeHeld()
    return options
  }
  const materialsSpilled = (options: SpawnedPieces): MaterialId[] =>
    contentsOf(options).flatMap((content) =>
      content.kind === "material" ? [content.material] : []
    )

  it("spills the chest's Enhancement and Purity Stone as one material piece each, and reports nothing", () => {
    const options = openWith(rollOnlyOf({ enhancementStones: 1, purityStones: 1 }))

    expect(materialsSpilled(options)).toEqual(["enhancement_stone", "purity_stone"])
    expect(identitiesOf(options).slice(0, 2)).toEqual([
      pieceIdentity(0, 0, BOSS_1_MS),
      pieceIdentity(1, 0, BOSS_1_MS),
    ])
    expect(options.onLootCollected).not.toHaveBeenCalled()
  })

  it.each(["low", "medium", "high", "highest"] as const)(
    "spills the chest's scroll of rank %s as a scroll_<rank> piece (feature 012 T014/T016)",
    (rank) => {
      const options = openWith(rollOnlyOf({ enhancementStones: 1, purityStones: 0 }, rank))

      expect(materialsSpilled(options)).toEqual([`scroll_${rank}`, "enhancement_stone"])
    }
  )

  // feature 026 (FR-006, FR-013): a chest can hold two scrolls; each spills on its own
  it("spills two scrolls of one rank as two pieces", () => {
    const options = openWith(
      dropsRoll([gearDrop(ROLL_A), materialDrop("scroll_low"), materialDrop("scroll_low")])
    )

    expect(materialsSpilled(options)).toEqual(["scroll_low", "scroll_low"])
    expect(identitiesOf(options).map((identity) => identity.piece)).toEqual([0, 1, 2, 3, 4])
  })

  it("spills one unit per piece: the counts equal chestMaterials of the roll", () => {
    const roll = rollOf([ROLL_A], { scrollRank: "high", enhancementStones: 2, purityStones: 1 })
    const options = openWith(roll)

    const counts: Partial<Record<MaterialId, number>> = {}
    for (const material of materialsSpilled(options)) {
      counts[material] = (counts[material] ?? 0) + 1
    }
    expect(counts).toEqual(chestMaterials(roll))
  })

  it("spills no material piece for a chest without scroll or stones", () => {
    const options = openWith(rollOnlyOf({ enhancementStones: 0, purityStones: 0 }))

    expect(materialsSpilled(options)).toEqual([])
  })

  it("maps the roll to counts with chestMaterials", () => {
    expect(chestMaterials(rollOnlyOf({ enhancementStones: 1, purityStones: 0 }, "high"))).toEqual({
      scroll_high: 1,
      enhancement_stone: 1,
    })
  })
})

// Feature 015 T023 (research R6; FR-022): the small chest of a mini-boss.
describe("BossDirector mini-boss chests", () => {
  const MINI_STAGE_TIME_MS = 130_000

  const createMiniDirector = (initialMiniChestIndex?: number) => {
    vi.mocked(rollChestByIdentity).mockImplementation(actualRules.rollChestByIdentity)
    const scene = createSceneStub({ holdTweens: true })
    const player = createPlayerStub({ container: { x: 0, y: 0 }, pickupRadius: 80 })
    const options = {
      onLootCollected: vi.fn(),
      spawnChestPiece: vi.fn<SpawnChestPiece>(() => true),
      runSeed: TEST_RUN_SEED,
      stageNumber: STAGE_NUMBER,
      difficulty: "normal" as const,
      materialFactor: MATERIAL_FACTOR,
      initialMiniChestIndex,
    }
    const director = new BossDirector(
      scene as unknown as Phaser.Scene,
      player as unknown as Player,
      options
    )
    return { director, options, scene }
  }

  // The mini chest roll as it was before the shared rule (SC-005: the roll is unchanged).
  const rollFor = (index: number) =>
    rollMiniChestLoot(
      MINI_STAGE_TIME_MS,
      createRng(deriveSeed(TEST_RUN_SEED, "miniChest:" + index)).next,
      MATERIAL_FACTOR,
      STAGE_NUMBER
    )

  // feature 026: every mini chest holds gear; pick one with materials to see every kind of piece
  const indexWithMaterials = (() => {
    for (let index = 0; index < 5_000; index++) {
      if (Object.keys(chestMaterials(rollFor(index))).length > 0) return index
    }
    throw new Error("no mini chest with materials found")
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

  it("rolls the mini chest from its miniChest identity and spills its pieces as mini chest pieces, reporting nothing", () => {
    const { director, options } = createMiniDirector(indexWithMaterials)
    director.setStageTime(MINI_STAGE_TIME_MS)
    director.dropMiniChest(7, 9)

    director.completeOpeningNow()

    expect(rollChestByIdentity).toHaveBeenLastCalledWith(
      TEST_RUN_SEED,
      "miniChest",
      indexWithMaterials,
      MINI_STAGE_TIME_MS,
      MATERIAL_FACTOR,
      STAGE_NUMBER
    )
    const expected = actualRules.chestPieces(rollFor(indexWithMaterials))
    expect(contentsOf(options).map(comparableContent)).toEqual(expected.map(comparableContent))
    expect(identitiesOf(options)).toEqual(
      expected.map((_piece, piece) =>
        pieceIdentity(piece, indexWithMaterials, MINI_STAGE_TIME_MS, "mini")
      )
    )
    expect(options.spawnChestPiece.mock.calls.every(([x, y]) => x === 7 && y === 9)).toBe(true)
    expect(options.onLootCollected).not.toHaveBeenCalled()
  })

  it("credits a refused mini chest piece with a miniChest claim and its piece", () => {
    const { director, options } = createMiniDirector(indexWithMaterials)
    options.spawnChestPiece.mockImplementation(() => false)
    director.setStageTime(MINI_STAGE_TIME_MS)
    director.dropMiniChest(0, 0)

    director.completeOpeningNow()

    const expected = actualRules.chestPieces(rollFor(indexWithMaterials))
    const reports = reportsOf(options)
    expect(reports).toHaveLength(expected.length)
    expect(reports.map((report) => report.claims)).toEqual(
      expected.map((_piece, piece) => [
        { kind: "miniChest", index: indexWithMaterials, piece, stageTimeMs: MINI_STAGE_TIME_MS },
      ])
    )
    expectEveryChestClaimHasAPiece(reports)
    expect(reports.every((report) => report.direct === true)).toBe(true)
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
