import { describe, it, expect, vi } from "vitest"
import { hydrateRunLoot } from "@/game/util/hydrateRunLoot"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { LootCollectedCallback, LootSnapshot, MidRunSnapshot } from "@/types/save"
import { RunLootLedger } from "@/game/systems/RunLootLedger"
import { createLootCollectedHandler } from "@/game/util/createLootCollectedHandler"
import type * as Phaser from "phaser"
import { GearDropSystem } from "@/game/systems/GearDropSystem"
import { materialDropScales } from "@/data/materialDrops.rules"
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

const makeTargets = () => ({
  xpSystem: { spawnGem: vi.fn() },
  gearDrops: {
    spawnDropFromSave: vi.fn(),
    spawnStoneDropFromSave: vi.fn(),
    spawnScrollDropFromSave: vi.fn(),
    spawnSpilledMaterialFromSave: vi.fn(),
  },
  bossDir: { spawnChest: vi.fn() },
  skillChest: { restore: vi.fn() },
})

describe("hydrateRunLoot", () => {
  it("re-spawns xp gems, gear drops and chests through their systems", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "xp", x: 1, y: 2, value: 7 },
      { type: "gear", x: 3, y: 4, item, dropKind: "gear", dropIndex: 7, stageTimeMs: 12_000 },
      { type: "chest", x: 5, y: 6, chestIndex: 2, stageTimeMs: 10_000, chestKind: "boss" },
    ]

    hydrateRunLoot(saved, targets)

    expect(targets.xpSystem.spawnGem).toHaveBeenCalledWith(1, 2, 7)
    expect(targets.gearDrops.spawnDropFromSave).toHaveBeenCalledWith(3, 4, item, {
      dropKind: "gear",
      dropIndex: 7,
      stageTimeMs: 12_000,
    })
    expect(targets.bossDir.spawnChest).toHaveBeenCalledWith(5, 6, { chestIndex: 2, stageTimeMs: 10_000, chestKind: "boss" })
  })

  it("passes a chest spill's identity through, so it can be pulled without a claim", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "gear", x: 1, y: 1, item, dropKind: "chestSpill", dropIndex: 3, stageTimeMs: 10_000 },
    ]

    hydrateRunLoot(saved, targets)

    expect(targets.gearDrops.spawnDropFromSave).toHaveBeenCalledWith(1, 1, item, {
      dropKind: "chestSpill",
      dropIndex: 3,
      stageTimeMs: 10_000,
    })
  })

  // Feature 011 T017: a saved stone drop has no item; it keeps its kind, index and stageTimeMs.
  it("re-spawns a saved stone and a saved Purity drop with their identity and no item", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "stone", material: "enhancementStone", x: 1, y: 2, dropIndex: 2, stageTimeMs: 4 },
      { type: "stone", material: "purityStone", x: 5, y: 6, dropIndex: 0, stageTimeMs: 7 },
    ]

    hydrateRunLoot(saved, targets)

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

    hydrateRunLoot(saved, targets)

    expect(targets.gearDrops.spawnScrollDropFromSave).toHaveBeenCalledTimes(1)
    expect(targets.gearDrops.spawnScrollDropFromSave).toHaveBeenCalledWith(1, 2, {
      dropKind: "scroll",
      dropIndex: 3,
      stageTimeMs: 8,
    })
    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
    expect(targets.gearDrops.spawnStoneDropFromSave).not.toHaveBeenCalled()
  })

  // Feature 025 T019 (research R9): a saved chest-spilled material comes back as a chest spill.
  it("re-spawns a saved spilled material through spawnSpilledMaterialFromSave as a chest spill", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      {
        type: "spilledMaterial",
        material: "scroll_medium",
        chestIndex: 2,
        stageTimeMs: 9_000,
        x: 11,
        y: 12,
      },
    ]

    hydrateRunLoot(saved, targets)

    expect(targets.gearDrops.spawnSpilledMaterialFromSave).toHaveBeenCalledTimes(1)
    expect(targets.gearDrops.spawnSpilledMaterialFromSave).toHaveBeenCalledWith(
      11,
      12,
      "scroll_medium",
      { dropKind: "chestSpill", dropIndex: 2, stageTimeMs: 9_000 }
    )
    expect(targets.gearDrops.spawnScrollDropFromSave).not.toHaveBeenCalled()
    expect(targets.gearDrops.spawnStoneDropFromSave).not.toHaveBeenCalled()
  })

  // Feature 028 T023 (research R9): a saved skill chest goes to the skill-chest target, not to BossDirector.
  it("hands a saved skillChest entry to the skill-chest target", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "skillChest", x: 7, y: 8 },
      { type: "skillChest", x: -1, y: 2 },
    ]

    hydrateRunLoot(saved, targets)

    expect(targets.skillChest.restore).toHaveBeenCalledTimes(1)
    expect(targets.skillChest.restore).toHaveBeenCalledWith(saved)
    expect(targets.bossDir.spawnChest).not.toHaveBeenCalled()
  })

  it("does not call the skill-chest target when none was saved", () => {
    const targets = makeTargets()

    hydrateRunLoot([{ type: "xp", x: 1, y: 2, value: 7 }], targets)

    expect(targets.skillChest.restore).not.toHaveBeenCalled()
  })

  it("skips a gear entry without an item", () => {
    const targets = makeTargets()
    const saved = [{ type: "gear", x: 3, y: 4, dropKind: "gear", dropIndex: 0, stageTimeMs: 1 }] as unknown as LootSnapshot[]

    hydrateRunLoot(saved, targets)

    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
  })

  it("calls nothing for an empty array", () => {
    const targets = makeTargets()

    hydrateRunLoot([], targets)

    expect(targets.xpSystem.spawnGem).not.toHaveBeenCalled()
    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
    expect(targets.bossDir.spawnChest).not.toHaveBeenCalled()
  })
})

// Feature 025 T019: snapshot -> hydrate -> pickup, with the real drop system and a real ledger.
describe("spilled material round trip", () => {
  it("restores the drops, grants nothing on pickup and counts the chest's materials once", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const scene = createSceneStub({ holdTweens: true })
    const player = { container: { x: 0, y: 0 }, pickupRadius: 0 }
    const optionsFor = (onLootCollected: LootCollectedCallback) => ({
      player,
      worldMin: -2000,
      worldMax: 2000,
      view: { worldView: { x: -3000, y: -3000, width: 6000, height: 6000 } },
      onLootCollected,
      runSeed: TEST_RUN_SEED,
      dropChance: makeTestRng("dropChance"),
      stoneDrops: makeTestRng("stoneDrops"),
      scrollDrops: makeTestRng("scrollDrops"),
      materialDropScales: materialDropScales(1, "normal", 1),
      stageNumber: 1,
      difficulty: "normal" as const,
    })
    const handlerFor = (ledger: RunLootLedger, emit: (payload: unknown) => void) =>
      createLootCollectedHandler({
        ledger,
        isRunLive: () => true,
        buildSnapshot: () => ({}) as MidRunSnapshot,
        emit,
      })

    // The chest opens: its report is recorded once, and its materials also spill as visual drops.
    const chestMaterialCounts = { scroll_high: 1, purity_stone: 1 }
    const ledger = new RunLootLedger()
    const chestEmit = vi.fn()
    handlerFor(ledger, chestEmit)({
      items: [],
      gold: 40,
      diamonds: 2,
      materials: chestMaterialCounts,
      claims: [{ kind: "chest", index: 5, stageTimeMs: 3_000 }],
    })
    expect(ledger.materials).toEqual(chestMaterialCounts)

    const first = new GearDropSystem(scene as unknown as Phaser.Scene, optionsFor(vi.fn()))
    const identity = { dropKind: "chestSpill", dropIndex: 5, stageTimeMs: 3_000 } as const
    first.spawnSpilledMaterial(300, 0, "scroll_high", identity)
    first.spawnSpilledMaterial(300, 0, "purity_stone", identity)
    const saved: LootSnapshot[] = []
    first.forEachAliveSpilledMaterial((material, chestIndex, stageTimeMs, x, y) =>
      saved.push({ type: "spilledMaterial", material, chestIndex, stageTimeMs, x, y })
    )
    expect(saved).toHaveLength(2)
    const savedLedger = ledger.toSnapshot()

    // A new scene, system and ledger, as after a resume.
    const resumedLedger = new RunLootLedger()
    resumedLedger.seed(savedLedger)
    const resumedEmit = vi.fn()
    const resumed = new GearDropSystem(
      createSceneStub({ holdTweens: true }) as unknown as Phaser.Scene,
      optionsFor(handlerFor(resumedLedger, resumedEmit))
    )
    hydrateRunLoot(saved, {
      xpSystem: { spawnGem: vi.fn() },
      gearDrops: resumed,
      bossDir: { spawnChest: vi.fn() },
      skillChest: { restore: vi.fn() },
    })
    const restored: Array<{ material: string; chestIndex: number }> = []
    resumed.forEachAliveSpilledMaterial((material, chestIndex) =>
      restored.push({ material, chestIndex })
    )
    expect(restored).toEqual([
      { material: "scroll_high", chestIndex: 5 },
      { material: "purity_stone", chestIndex: 5 },
    ])

    // Feature 025 play-test: chest spills rest on the ground until the hero is within the pickup
    // radius (before, a restored spill was pulled without it).
    for (let frame = 0; frame < 200; frame++) resumed.update(16)
    expect(resumed.countAlive()).toBe(2)
    player.container.x = 300
    player.pickupRadius = 80

    for (let frame = 0; frame < 2_000 && resumed.countAlive() > 0; frame++) {
      resumed.update(16)
    }
    expect(resumed.countAlive()).toBe(0)
    expect(resumedEmit).not.toHaveBeenCalled()
    expect(resumedLedger.materials).toEqual(chestMaterialCounts)
    expect(resumedLedger.gold).toBe(40)
    expect(resumedLedger.diamonds).toBe(2)
  })
})
