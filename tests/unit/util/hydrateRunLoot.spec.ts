import { describe, it, expect, vi } from "vitest"
import { hydrateRunLoot } from "@/game/util/hydrateRunLoot"
import type { RunLootInputs } from "@/game/util/hydrateRunLoot"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { LootCollectedCallback, LootSnapshot, MidRunSnapshot } from "@/types/save"
import { RunLootLedger } from "@/game/systems/RunLootLedger"
import { createLootCollectedHandler } from "@/game/util/createLootCollectedHandler"
import type * as Phaser from "phaser"
import { GearDropSystem } from "@/game/systems/GearDropSystem"
import { chestPieceContent } from "@/game/util/chestPieceContent"
import type { ChestPieceContent } from "@/game/util/chestPieceContent"
import { applyGoldBonus } from "@/data/itemOptions.rules"
import { chestPieces, rollChestByIdentity } from "@/data/loot.rules"
import type { ChestPiece } from "@/data/loot.rules"
import { materialDropScales } from "@/data/materialDrops.rules"
import { CHEST_SPILL_REST_MS } from "@/data/groundLoot.config"
import { createSceneStub } from "../../helpers/phaserStub"
import { TEST_RUN_SEED, makeTestRng } from "../../helpers/runRandomFixture"

const item: Item = {
  id: toItemId("hydrated"),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 5 },
  investedDiamonds: 0,
  weaponType: "sword",
}

const STAGE_NUMBER = 3
// Feature 037 (T007): the hydrate re-rolls chest pieces, so it takes the run's chest inputs.
const INPUTS: RunLootInputs = {
  runSeed: TEST_RUN_SEED,
  materialFactor: 1,
  stageNumber: STAGE_NUMBER,
  goldBonus: 0,
}

const makeTargets = () => ({
  xpSystem: { spawnGem: vi.fn() },
  gearDrops: {
    spawnDropFromSave: vi.fn(),
    spawnStoneDropFromSave: vi.fn(),
    spawnScrollDropFromSave: vi.fn(),
    spawnSpilledMaterialFromSave: vi.fn(),
    spawnChestPieceFromSave: vi.fn(),
  },
  bossDir: { spawnChest: vi.fn() },
  skillChest: { restore: vi.fn() },
  healPickups: { restore: vi.fn() },
})

describe("hydrateRunLoot", () => {
  it("re-spawns xp gems, gear drops and chests through their systems", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "xp", x: 1, y: 2, value: 7 },
      { type: "gear", x: 3, y: 4, item, dropKind: "gear", dropIndex: 7, stageTimeMs: 12_000 },
      { type: "chest", x: 5, y: 6, chestIndex: 2, stageTimeMs: 10_000, chestKind: "boss" },
    ]

    hydrateRunLoot(saved, targets, INPUTS)

    expect(targets.xpSystem.spawnGem).toHaveBeenCalledWith(1, 2, 7)
    expect(targets.gearDrops.spawnDropFromSave).toHaveBeenCalledWith(3, 4, item, {
      dropKind: "gear",
      dropIndex: 7,
      stageTimeMs: 12_000,
    })
    expect(targets.bossDir.spawnChest).toHaveBeenCalledWith(5, 6, { chestIndex: 2, stageTimeMs: 10_000, chestKind: "boss" })
  })

  it("re-spawns a saved debug item drop with its identity", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "gear", x: 1, y: 1, item, dropKind: "debug", dropIndex: 0, stageTimeMs: 5 },
    ]

    hydrateRunLoot(saved, targets, INPUTS)

    expect(targets.gearDrops.spawnDropFromSave).toHaveBeenCalledWith(1, 1, item, {
      dropKind: "debug",
      dropIndex: 0,
      stageTimeMs: 5,
    })
  })

  // Feature 037 (research R7; reason: the visual-only chest spill is gone): an old save's spilled
  // chest item is not migrated (data may be wiped); restore skips the entry it cannot place.
  // Before, it was restored as a `chestSpill` drop that reported its item with no claim.
  it("skips a gear entry of an old save's visual-only chest spill", () => {
    const targets = makeTargets()
    const saved = [
      { type: "gear", x: 1, y: 1, item, dropKind: "chestSpill", dropIndex: 3, stageTimeMs: 10_000 },
    ] as unknown as LootSnapshot[]

    hydrateRunLoot(saved, targets, INPUTS)

    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
    expect(targets.gearDrops.spawnChestPieceFromSave).not.toHaveBeenCalled()
  })

  // Feature 011 T017: a saved stone drop has no item; it keeps its kind, index and stageTimeMs.
  it("re-spawns a saved stone and a saved Purity drop with their identity and no item", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "stone", material: "enhancementStone", x: 1, y: 2, dropIndex: 2, stageTimeMs: 4 },
      { type: "stone", material: "purityStone", x: 5, y: 6, dropIndex: 0, stageTimeMs: 7 },
    ]

    hydrateRunLoot(saved, targets, INPUTS)

    expect(targets.gearDrops.spawnStoneDropFromSave).toHaveBeenCalledTimes(2)
    expect(targets.gearDrops.spawnStoneDropFromSave).toHaveBeenNthCalledWith(1, 1, 2, {
      dropKind: "stone",
      dropIndex: 2,
      stageTimeMs: 4,
    })
    expect(targets.gearDrops.spawnStoneDropFromSave).toHaveBeenNthCalledWith(2, 5, 6, {
      dropKind: "purity",
      dropIndex: 0,
      stageTimeMs: 7,
    })
    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
  })

  // Feature 012 T016: a saved scroll drop keeps its index, so its rank (derived from the seed and
  // the index) is the same after a resume.
  it("re-spawns a saved scroll drop with its identity and no item", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [{ type: "scroll", x: 1, y: 2, dropIndex: 3, stageTimeMs: 8 }]

    hydrateRunLoot(saved, targets, INPUTS)

    expect(targets.gearDrops.spawnScrollDropFromSave).toHaveBeenCalledTimes(1)
    expect(targets.gearDrops.spawnScrollDropFromSave).toHaveBeenCalledWith(1, 2, {
      dropKind: "scroll",
      dropIndex: 3,
      stageTimeMs: 8,
    })
    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
    expect(targets.gearDrops.spawnStoneDropFromSave).not.toHaveBeenCalled()
  })

  // Feature 025 T019 (research R9); feature 037: a saved spilled material is a DEV showcase drop and
  // comes back as a `display` drop (before, as a visual-only `chestSpill`).
  it("re-spawns a saved spilled material through spawnSpilledMaterialFromSave as a display drop", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      {
        type: "spilledMaterial",
        material: "scroll_medium",
        chestIndex: 0,
        stageTimeMs: 9_000,
        x: 11,
        y: 12,
      },
    ]

    hydrateRunLoot(saved, targets, INPUTS)

    expect(targets.gearDrops.spawnSpilledMaterialFromSave).toHaveBeenCalledTimes(1)
    expect(targets.gearDrops.spawnSpilledMaterialFromSave).toHaveBeenCalledWith(
      11,
      12,
      "scroll_medium",
      { dropKind: "display", dropIndex: 0, stageTimeMs: 9_000 }
    )
    expect(targets.gearDrops.spawnScrollDropFromSave).not.toHaveBeenCalled()
    expect(targets.gearDrops.spawnStoneDropFromSave).not.toHaveBeenCalled()
    expect(targets.gearDrops.spawnChestPieceFromSave).not.toHaveBeenCalled()
  })

  // Feature 028 T023 (research R9): a saved skill chest goes to the skill-chest target, not to BossDirector.
  it("hands a saved skillChest entry to the skill-chest target", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "skillChest", x: 7, y: 8 },
      { type: "skillChest", x: -1, y: 2 },
    ]

    hydrateRunLoot(saved, targets, INPUTS)

    expect(targets.skillChest.restore).toHaveBeenCalledTimes(1)
    expect(targets.skillChest.restore).toHaveBeenCalledWith(saved)
    expect(targets.bossDir.spawnChest).not.toHaveBeenCalled()
  })

  it("does not call the skill-chest target when none was saved", () => {
    const targets = makeTargets()

    hydrateRunLoot([{ type: "xp", x: 1, y: 2, value: 7 }], targets, INPUTS)

    expect(targets.skillChest.restore).not.toHaveBeenCalled()
  })

  // Feature 043 (FR-017): saved healing pickups go to the heal system, not to any other target.
  it("hands the saved heal entries to the heal target", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "heal", kind: "meat", x: 7, y: 8 },
      { type: "xp", x: 1, y: 2, value: 7 },
      { type: "heal", kind: "elixir", x: -1, y: 2 },
    ]

    hydrateRunLoot(saved, targets, INPUTS)

    expect(targets.healPickups.restore).toHaveBeenCalledTimes(1)
    expect(targets.healPickups.restore).toHaveBeenCalledWith([saved[0], saved[2]])
    expect(targets.skillChest.restore).not.toHaveBeenCalled()
    expect(targets.bossDir.spawnChest).not.toHaveBeenCalled()
  })

  it("a save made before the feature has no heal entries and restores none", () => {
    const targets = makeTargets()

    hydrateRunLoot([{ type: "xp", x: 1, y: 2, value: 7 }], targets, INPUTS)

    expect(targets.healPickups.restore).not.toHaveBeenCalled()
  })

  it("skips a gear entry without an item", () => {
    const targets = makeTargets()
    const saved = [{ type: "gear", x: 3, y: 4, dropKind: "gear", dropIndex: 0, stageTimeMs: 1 }] as unknown as LootSnapshot[]

    hydrateRunLoot(saved, targets, INPUTS)

    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
  })

  it("calls nothing for an empty array", () => {
    const targets = makeTargets()

    hydrateRunLoot([], targets, INPUTS)

    expect(targets.xpSystem.spawnGem).not.toHaveBeenCalled()
    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
    expect(targets.bossDir.spawnChest).not.toHaveBeenCalled()
  })
})

/** What a piece holds, comparable whatever the item's display id. */
const comparable = (content: ChestPieceContent | ChestPiece): unknown =>
  content.kind === "gear"
    ? {
        kind: "gear",
        baseId: content.item.baseId,
        rarity: content.item.rarity,
        level: content.item.level,
        dropOptions: content.item.dropOptions,
      }
    : content

// Feature 037 (T007; FR-006, research R7): a saved chest piece is restored by its identity: the
// chest is re-rolled with the shared rule and that one piece spawned, grounded.
describe("hydrateRunLoot chest pieces (feature 037)", () => {
  const BOSS_CHEST = { kind: "chest", index: 1, stageTimeMs: 0 } as const
  const bossPieces = chestPieces(
    rollChestByIdentity(TEST_RUN_SEED, "chest", BOSS_CHEST.index, 0, 1, STAGE_NUMBER)
  )
  const entryOf = (
    piece: number,
    overrides: Partial<Extract<LootSnapshot, { type: "chestPiece" }>> = {}
  ): LootSnapshot => ({
    type: "chestPiece",
    chestKind: "boss",
    chestIndex: BOSS_CHEST.index,
    piece,
    stageTimeMs: 0,
    x: 10 + piece,
    y: 20,
    ...overrides,
  })

  it("re-rolls each saved piece with rollChestByIdentity + chestPieces and spawns that piece with its identity", () => {
    const targets = makeTargets()
    const saved = bossPieces.map((_piece, piece) => entryOf(piece))

    hydrateRunLoot(saved, targets, INPUTS)

    const calls = targets.gearDrops.spawnChestPieceFromSave.mock.calls
    expect(calls).toHaveLength(bossPieces.length)
    calls.forEach(([x, y, content, identity], piece) => {
      expect(x).toBe(10 + piece)
      expect(y).toBe(20)
      expect(comparable(content as ChestPieceContent)).toEqual(comparable(bossPieces[piece]))
      expect(identity).toEqual({
        dropKind: "chestPiece",
        dropIndex: BOSS_CHEST.index,
        chestKind: "boss",
        piece,
        stageTimeMs: 0,
      })
    })
    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
  })

  it("shows a restored gold pile with applyGoldBonus(amount, goldBonus)", () => {
    const targets = makeTargets()
    const goldPiece = bossPieces.findIndex((piece) => piece.kind === "gold")
    const raw = bossPieces[goldPiece]
    expect(raw.kind).toBe("gold")

    hydrateRunLoot([entryOf(goldPiece)], targets, { ...INPUTS, goldBonus: 0.4 })

    const [[, , content]] = targets.gearDrops.spawnChestPieceFromSave.mock.calls
    expect(content).toEqual({
      kind: "gold",
      amount: applyGoldBonus(raw.kind === "gold" ? raw.amount : 0, 0.4),
    })
  })

  it("re-rolls a mini chest piece with its stage time and the run's material factor", () => {
    const targets = makeTargets()
    const stageTimeMs = 130_000
    const factor = 0.5
    const expected = chestPieces(
      rollChestByIdentity(TEST_RUN_SEED, "miniChest", 4, stageTimeMs, factor, STAGE_NUMBER)
    )
    const last = expected.length - 1

    hydrateRunLoot(
      [entryOf(last, { chestKind: "mini", chestIndex: 4, stageTimeMs })],
      targets,
      { ...INPUTS, materialFactor: factor }
    )

    const [[, , content, identity]] = targets.gearDrops.spawnChestPieceFromSave.mock.calls
    expect(comparable(content as ChestPieceContent)).toEqual(comparable(expected[last]))
    expect(identity).toEqual({
      dropKind: "chestPiece",
      dropIndex: 4,
      chestKind: "mini",
      piece: last,
      stageTimeMs,
    })
  })

  it("skips a chest piece entry it cannot place", () => {
    const targets = makeTargets()
    const saved = [
      entryOf(bossPieces.length), // beyond the chest's pieces
      entryOf(-1),
      entryOf(0.5),
      entryOf(0, { chestIndex: -2 }),
      entryOf(0, { chestKind: "huge" as "boss" }),
      entryOf(0, { stageTimeMs: Number.NaN }),
    ]

    hydrateRunLoot(saved, targets, INPUTS)

    expect(targets.gearDrops.spawnChestPieceFromSave).not.toHaveBeenCalled()
  })
})

const systemOptionsFor = (
  player: { container: { x: number; y: number }; pickupRadius: number },
  onLootCollected: LootCollectedCallback
) => ({
  player,
  worldMin: -2000,
  worldMax: 2000,
  view: { worldView: { x: -3000, y: -3000, width: 6000, height: 6000 } },
  onLootCollected,
  runSeed: TEST_RUN_SEED,
  dropChance: makeTestRng("dropChance"),
  stoneDrops: makeTestRng("stoneDrops"),
  scrollDrops: makeTestRng("scrollDrops"),
  materialDropScales: materialDropScales(STAGE_NUMBER, "normal", 1),
  stageNumber: STAGE_NUMBER,
  difficulty: "normal" as const,
})

const handlerFor = (ledger: RunLootLedger, emit: (payload: unknown) => void) =>
  createLootCollectedHandler({
    ledger,
    isRunLive: () => true,
    buildSnapshot: () => ({}) as MidRunSnapshot,
    emit,
  })

const savedChestPieces = (system: GearDropSystem): LootSnapshot[] => {
  const saved: LootSnapshot[] = []
  system.forEachAliveChestPiece((chestKind, chestIndex, piece, stageTimeMs, x, y) =>
    saved.push({ type: "chestPiece", chestKind, chestIndex, piece, stageTimeMs, x, y })
  )
  return saved
}

// Feature 037 (FR-006, SC-001): open a chest, pick up one piece, save, resume: the other pieces
// are back on the ground, the picked one is not, and every piece is counted exactly once. Replaces
// the feature 025 round trip of visual-only spilled materials (the chest no longer reports when it
// opens).
describe("chest piece round trip (feature 037)", () => {
  it("restores the unpicked pieces once, never the picked one, and counts every piece once", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const GOLD_BONUS = 0.2
    const chest = { index: 0, stageTimeMs: 0 }
    const pieces = chestPieces(
      rollChestByIdentity(TEST_RUN_SEED, "chest", chest.index, chest.stageTimeMs, 1, STAGE_NUMBER)
    )
    expect(pieces.length).toBeGreaterThanOrEqual(2)

    // The chest opens at (0, 0) and spills its pieces; the hero picks up piece 0 only.
    const player = { container: { x: 0, y: 0 }, pickupRadius: 0 }
    const ledger = new RunLootLedger()
    const firstEmit = vi.fn()
    const scene = createSceneStub({ holdTweens: true })
    const first = new GearDropSystem(
      scene as unknown as Phaser.Scene,
      systemOptionsFor(player, handlerFor(ledger, firstEmit))
    )
    pieces.forEach((piece, position) => {
      first.spawnChestPiece(-1000 + position * 500, 0, chestPieceContent(piece, GOLD_BONUS), {
        dropKind: "chestPiece",
        dropIndex: chest.index,
        chestKind: "boss",
        piece: position,
        stageTimeMs: chest.stageTimeMs,
      })
    })
    scene.tweens.__completeHeld()
    first.update(CHEST_SPILL_REST_MS + 1)
    const [pickedDrop] = first.drops.filter((drop) => drop.alive)
    player.container.x = pickedDrop.sprite.x
    player.container.y = pickedDrop.sprite.y
    player.pickupRadius = 1
    first.update(16)
    expect(firstEmit).toHaveBeenCalledTimes(1)
    expect(firstEmit.mock.calls[0][0].claims).toEqual([
      { kind: "chest", index: 0, piece: 0, stageTimeMs: 0 },
    ])

    const saved = savedChestPieces(first)
    expect(saved.map((entry) => (entry.type === "chestPiece" ? entry.piece : -1))).toEqual(
      pieces.slice(1).map((_piece, position) => position + 1)
    )
    const savedLedger = ledger.toSnapshot()

    // A new scene, system and ledger, as after a resume.
    const resumedPlayer = { container: { x: 0, y: 0 }, pickupRadius: 0 }
    const resumedLedger = new RunLootLedger()
    resumedLedger.seed(savedLedger)
    const resumedEmit = vi.fn()
    const resumed = new GearDropSystem(
      createSceneStub({ holdTweens: true }) as unknown as Phaser.Scene,
      systemOptionsFor(resumedPlayer, handlerFor(resumedLedger, resumedEmit))
    )
    hydrateRunLoot(
      saved,
      {
        xpSystem: { spawnGem: vi.fn() },
        gearDrops: resumed,
        bossDir: { spawnChest: vi.fn() },
        skillChest: { restore: vi.fn() },
        healPickups: { restore: vi.fn() },
      },
      { runSeed: TEST_RUN_SEED, materialFactor: 1, stageNumber: STAGE_NUMBER, goldBonus: GOLD_BONUS }
    )
    expect(savedChestPieces(resumed)).toHaveLength(pieces.length - 1)
    // Restored pieces lie grounded with no rest: the hero picks them up at once.
    for (const drop of resumed.drops.filter((candidate) => candidate.alive)) {
      expect(drop.state).toBe("grounded")
      expect(drop.restRemainingMs).toBe(0)
    }

    resumedPlayer.pickupRadius = 5000
    for (let frame = 0; frame < 2_000 && resumed.countAlive() > 0; frame++) resumed.update(16)
    expect(resumed.countAlive()).toBe(0)

    const claimKeys = [...firstEmit.mock.calls, ...resumedEmit.mock.calls].flatMap(([event]) =>
      (event as { claims: Array<{ kind: string; index: number; piece?: number }> }).claims.map(
        (claim) => `${claim.kind}:${claim.index}:${claim.piece}`
      )
    )
    expect(claimKeys.sort()).toEqual(pieces.map((_piece, position) => `chest:0:${position}`).sort())

    // The ledger counts each piece once: every item, the gold with the bonus, the diamonds.
    const expectedGold = pieces.reduce(
      (sum, piece) => sum + (piece.kind === "gold" ? applyGoldBonus(piece.amount, GOLD_BONUS) : 0),
      0
    )
    const expectedDiamonds = pieces.reduce(
      (sum, piece) => sum + (piece.kind === "diamonds" ? piece.amount : 0),
      0
    )
    const expectedMaterials: Record<string, number> = {}
    for (const piece of pieces) {
      if (piece.kind === "material") {
        expectedMaterials[piece.material] = (expectedMaterials[piece.material] ?? 0) + 1
      }
    }
    expect(resumedLedger.items).toHaveLength(pieces.filter((piece) => piece.kind === "gear").length)
    expect(resumedLedger.gold).toBe(expectedGold)
    expect(resumedLedger.diamonds).toBe(expectedDiamonds)
    expect(resumedLedger.materials).toEqual(expectedMaterials)
    vi.restoreAllMocks()
  })

  it("round-trips a DEV showcase material as a display drop that reports nothing", () => {
    const player = { container: { x: 0, y: 0 }, pickupRadius: 0 }
    const first = new GearDropSystem(
      createSceneStub({ holdTweens: true }) as unknown as Phaser.Scene,
      systemOptionsFor(player, vi.fn())
    )
    first.spawnDisplayMaterialAt(300, 0, "scroll_high", 5)
    const saved: LootSnapshot[] = []
    first.forEachAliveSpilledMaterial((material, chestIndex, stageTimeMs, x, y) =>
      saved.push({ type: "spilledMaterial", material, chestIndex, stageTimeMs, x, y })
    )

    const resumedReports = vi.fn()
    const resumed = new GearDropSystem(
      createSceneStub({ holdTweens: true }) as unknown as Phaser.Scene,
      systemOptionsFor(player, resumedReports)
    )
    hydrateRunLoot(
      saved,
      {
        xpSystem: { spawnGem: vi.fn() },
        gearDrops: resumed,
        bossDir: { spawnChest: vi.fn() },
        skillChest: { restore: vi.fn() },
        healPickups: { restore: vi.fn() },
      },
      INPUTS
    )
    const [drop] = resumed.drops.filter((candidate) => candidate.alive)
    expect(drop).toMatchObject({ dropKind: "display", material: "scroll_high" })

    player.container.x = 300
    player.pickupRadius = 80
    for (let frame = 0; frame < 2_000 && resumed.countAlive() > 0; frame++) resumed.update(16)
    expect(resumed.countAlive()).toBe(0)
    expect(resumedReports).not.toHaveBeenCalled()
  })
})
