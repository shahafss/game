import { afterEach, describe, expect, it, vi } from "vitest"
import type { GearDropSystem } from "@/game/systems/GearDropSystem"
import { LOOT_COLLECT_RADIUS } from "@/data/loot.config"
import { getItemBase } from "@/data/items.catalog"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { hardGearChanceFactor, rollGearDrop } from "@/data/loot.rules"
import { materialDropChance } from "@/data/materialDrops.rules"
import { TEST_RUN_SEED } from "../../helpers/runRandomFixture"
import type { SystemOptions } from "./helpers/gearDropSystemHarness"
import {
  SPILL_IDENTITY,
  FRAME_MS,
  MAX_FRAMES,
  buildItem,
  scalesAt,
  createSystem,
  readDrops,
  readDropIdentities,
  runFrames,
} from "./helpers/gearDropSystemHarness"

afterEach(() => {
  vi.restoreAllMocks()
})

// Balance lock (feature 007 T008, SC-006), rewritten in T036 for seeded randomness: the drop
// chance comes from the injected dropChance stream, the contents from the run seed and the
// drop's index. The chances and the rarity rule are unchanged. Only the visual scatter still
// uses Math.random, pinned to the middle so positions are exact.
describe("GearDropSystem drop rules", () => {
  const SCATTER_NONE = 0.5
  const DROP_TIME_MS = 60_000

  const scriptedChance = (draws: number[]): Rng => {
    let index = 0
    return () => {
      if (index >= draws.length) throw new Error("drop chance sequence exhausted")
      return draws[index++]
    }
  }

  const killWithChance = (chanceDraw: number, systemOptions: SystemOptions = {}) => {
    const { system, onLootCollected } = createSystem({
      dropChance: scriptedChance([chanceDraw]),
      ...systemOptions,
    })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)
    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)
    return { system, drops: readDrops(system), onLootCollected }
  }

  // Feature 013: the rule takes the stage (rarity bands); on stage 1 (feature 026) only common and uncommon drop.
  // Feature 015: the "elite" source is removed; a mini-boss kill rolls no per-kill gear.
  const expectedRoll = (label: string, stageNumber = 1) =>
    rollGearDrop(createRng(deriveSeed(TEST_RUN_SEED, label)).next, stageNumber)

  it("drops a regular item below the 1% chance draw, rolled from the seed and index 0", () => {
    const { drops } = killWithChance(0.0099)

    expect(drops).toHaveLength(1)
    const roll = expectedRoll("gear:0")
    // feature 026: unlock bands - the rarity is the shared roll's, not a fixed 013 tier.
    expect(drops[0].item.rarity).toBe(roll.rarity)
    expect(drops[0].item.baseId).toBe(roll.baseId)
    // feature 026: gear drops carry the rolled level (research R3); the item is createItem of the roll.
    expect(drops[0].item.level).toBe(roll.level)
    expect(drops[0].item.investedDiamonds).toBe(0)
    expect(drops[0].x).toBe(10)
    expect(drops[0].y).toBe(20)
  })

  it("drops nothing from a regular enemy at a chance draw of exactly 1%", () => {
    const { drops, system } = killWithChance(0.01)

    expect(drops).toHaveLength(0)
    expect(system.getDropIndices()).toEqual({
      nextGearDropIndex: 0,
      nextStoneDropIndex: 0,
      nextPurityDropIndex: 0,
      nextScrollDropIndex: 0,
    })
  })

  // Feature 013 T008 (FR-011, FR-008): hard has its own per-kill chance, the rarity follows the stage.
  it("uses 1% x the hard factor for a regular kill on hard", () => {
    const regular = 0.01 * hardGearChanceFactor(1)
    expect(killWithChance(regular - 1e-9, { difficulty: "hard" }).drops).toHaveLength(1)
    expect(killWithChance(regular, { difficulty: "hard" }).drops).toHaveLength(0)
  })

  it("rolls the rarity of the drop with the stage's odds (rollGearDrop with the stage number)", () => {
    for (const stageNumber of [3, 20, 45]) {
      const { drops } = killWithChance(0, { stageNumber })
      const roll = expectedRoll("gear:0", stageNumber)
      expect(drops[0].item.rarity, `stage ${stageNumber}`).toBe(roll.rarity)
      expect(drops[0].item.baseId).toBe(roll.baseId)
      expect(drops[0].item.level, `stage ${stageNumber}`).toBe(roll.level)
    }
    // feature 026: stage 3 unlocks uncommon next to common; nothing above.
    expect(["common", "uncommon"]).toContain(
      killWithChance(0, { stageNumber: 3 }).drops[0].item.rarity
    )
  })

  // feature 026 (FR-009): a drop whose shared roll is +N becomes a +N item.
  it("creates an upgraded item for a drop index whose roll has a level above 0", () => {
    let upgradedIndex = -1
    for (let index = 0; index < 200 && upgradedIndex < 0; index++) {
      if (expectedRoll("gear:" + index).level > 0) upgradedIndex = index
    }
    expect(upgradedIndex).toBeGreaterThanOrEqual(0)
    const { drops } = killWithChance(0, {
      initialDropIndices: {
        nextGearDropIndex: upgradedIndex,
        nextStoneDropIndex: 0,
        nextPurityDropIndex: 0,
        nextScrollDropIndex: 0,
      },
    })
    const roll = expectedRoll("gear:" + upgradedIndex)
    expect(drops[0].item.level).toBe(roll.level)
    expect(drops[0].item.level).toBeGreaterThan(0)
    expect(drops[0].item.baseId).toBe(roll.baseId)
    expect(drops[0].item.rarity).toBe(roll.rarity)
  })

  it("draws exactly once from the drop-chance stream per non-boss kill", () => {
    let draws = 0
    const counting: Rng = () => {
      draws++
      return 0.5
    }
    const { system } = createSystem({ dropChance: counting })
    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS)
    system.tryDropFromEnemy(0, 0, "brute", DROP_TIME_MS)
    expect(draws).toBe(2)
  })

  // Feature 015 T018 (FR-022): the mini-boss ("elite") drops its small chest instead of a per-kill
  // gear or material roll, so none of the three drop streams moves and nothing spawns.
  it("rolls no per-kill drop for an elite (mini-boss) kill: no stream is advanced", () => {
    let draws = 0
    const counting: Rng = () => {
      draws++
      return 0
    }
    const { system } = createSystem({
      dropChance: counting,
      stoneDrops: counting,
      scrollDrops: counting,
    })

    system.tryDropFromEnemy(0, 0, "elite", DROP_TIME_MS)

    expect(draws).toBe(0)
    expect(system.countAlive()).toBe(0)
    expect(system.getDropIndices()).toEqual({
      nextGearDropIndex: 0,
      nextStoneDropIndex: 0,
      nextPurityDropIndex: 0,
      nextScrollDropIndex: 0,
    })
  })

  // Feature 026 (FR-010): a boss chest rolls per slot, so a boss kill rolls nothing here either
  it("rolls no per-kill drop for a boss kill: no stream is advanced", () => {
    let draws = 0
    const counting: Rng = () => {
      draws++
      return 0
    }
    const { system } = createSystem({
      dropChance: counting,
      stoneDrops: counting,
      scrollDrops: counting,
    })

    system.tryDropFromEnemy(0, 0, "boss", DROP_TIME_MS)

    expect(draws).toBe(0)
    expect(system.countAlive()).toBe(0)
  })

  it("rolls a splitter copy's materials at weight 1, like a grunt (the archetype table keeps it)", () => {
    const scales = scalesAt(1)
    for (const kind of ["scroll", "stone", "purity"] as const) {
      expect(materialDropChance(scales, kind, "splitterCopy", DROP_TIME_MS, 1)).toBeCloseTo(
        materialDropChance(scales, kind, "grunt", DROP_TIME_MS, 1),
        14
      )
    }
  })

  it('no longer has an "elite" drop kind or counter', () => {
    const { system } = createSystem()
    expect(system.getDropIndices()).not.toHaveProperty("nextEliteDropIndex")
  })

  it("keeps the same gear threshold and rarity whatever the material factor (FR-012)", () => {
    const atFull = killWithChance(0.0099, { materialFactor: 1, stageNumber: 20 })
    const atTenth = killWithChance(0.0099, { materialFactor: 0.1, stageNumber: 20 })
    expect(atTenth.drops).toHaveLength(1)
    expect(atTenth.drops[0].item.rarity).toBe(atFull.drops[0].item.rarity)
    expect(killWithChance(0.01, { materialFactor: 0.1, stageNumber: 20 }).drops).toHaveLength(0)
  })

  it("counts only successful drops", () => {
    const { system } = createSystem({ dropChance: scriptedChance([0, 0.9, 0]) })
    vi.spyOn(Math, "random").mockReturnValue(SCATTER_NONE)

    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS) // drops: gear 0
    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS) // no drop
    system.tryDropFromEnemy(0, 0, "grunt", DROP_TIME_MS) // drops: gear 1

    expect(system.getDropIndices()).toEqual({
      nextGearDropIndex: 2,
      nextStoneDropIndex: 0,
      nextPurityDropIndex: 0,
      nextScrollDropIndex: 0,
    })
  })

  it("rolls the k-th regular drop from the seed and k, also after a resume", () => {
    const { drops } = killWithChance(0, {
      initialDropIndices: { nextGearDropIndex: 7 },
    })

    expect(drops[0].item.baseId).toBe(expectedRoll("gear:7").baseId)
  })

  // Feature 008 T013 (FR-006): the item of a drop comes from the run seed and the drop index, never
  // from the drop-chance stream, so a helmet, gloves or boots drop is just a different base. The
  // system is base-agnostic, so this test guards it.
  it("drops a helmet, gloves or boots item with the slot and base stats of its catalog entry", () => {
    const newSlots = ["helmet", "gloves", "boots"]
    const SEARCH_LIMIT = 500
    let dropIndex = -1
    for (let index = 0; index < SEARCH_LIMIT && dropIndex < 0; index++) {
      const slot = getItemBase(expectedRoll("gear:" + index).baseId)?.slot
      if (slot !== undefined && newSlots.includes(slot)) dropIndex = index
    }
    expect(
      dropIndex,
      "a new-slot roll among the first " + SEARCH_LIMIT + " indices"
    ).toBeGreaterThanOrEqual(0)
    const roll = expectedRoll("gear:" + dropIndex)
    const base = getItemBase(roll.baseId)

    const { drops } = killWithChance(0, {
      initialDropIndices: { nextGearDropIndex: dropIndex },
    })

    expect(drops).toHaveLength(1)
    expect(newSlots).toContain(drops[0].item.slot)
    expect(drops[0].item.slot).toBe(base?.slot)
    expect(drops[0].item.baseId).toBe(roll.baseId)
    expect(drops[0].item.baseStats).toEqual(base?.baseStats)
  })
})

// Feature 007 T037: a drop carries its identity (kind, index, stageTimeMs) from the moment it drops, so
// the claim sent on pickup names the right drop (research R3, R6).
describe("GearDropSystem drop identity and claims", () => {
  const DROP_TIME_MS = 60_000
  const ALWAYS_DROP = (): number => 0

  const dropAndCollect = () => {
    const { system, onLootCollected, player } = createSystem({ dropChance: ALWAYS_DROP })
    vi.spyOn(Math, "random").mockReturnValue(0.5) // visual-only scatter
    player.container.x = 10
    player.container.y = 20
    system.tryDropFromEnemy(10, 20, "grunt", DROP_TIME_MS)
    return { system, onLootCollected }
  }

  it("stores kind, index and stage time on each drop", () => {
    const { system } = createSystem({ dropChance: ALWAYS_DROP })
    vi.spyOn(Math, "random").mockReturnValue(0.5)

    system.tryDropFromEnemy(500, 500, "grunt", 3_000)
    system.tryDropFromEnemy(500, 500, "grunt", 5_000)

    expect(readDropIdentities(system)).toEqual([
      { dropKind: "gear", dropIndex: 0, stageTimeMs: 3_000 },
      { dropKind: "gear", dropIndex: 1, stageTimeMs: 5_000 },
    ])
  })

  it("claims a collected regular drop with its kind, index and drop stage time", () => {
    const { system, onLootCollected } = dropAndCollect()

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected.mock.calls[0][0].claims).toEqual([
      { kind: "gear", index: 0, stageTimeMs: DROP_TIME_MS },
    ])
  })

  it("restores a saved drop with its identity and claims it the same way", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5) // no visual scatter
    const { system, onLootCollected } = createSystem()
    const item = buildItem()
    system.spawnDropFromSave(LOOT_COLLECT_RADIUS - 1, 0, item, {
      dropKind: "gear",
      dropIndex: 9,
      stageTimeMs: 12,
    })
    expect(readDropIdentities(system)).toEqual([
      { dropKind: "gear", dropIndex: 9, stageTimeMs: 12 },
    ])

    system.update(FRAME_MS)

    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [{ kind: "gear", index: 9, stageTimeMs: 12 }],
      items: [item],
      gold: 0,
      diamonds: 0,
    })
  })

  // Feature 025 play-test (T027): chest spills rest on the ground; before, a chest spill was pulled
  // to the hero without the pickup radius as soon as it landed (feature 007).
  const runUntilCollected = (
    system: GearDropSystem,
    onLootCollected: ReturnType<typeof vi.fn>,
    frames = MAX_FRAMES * 20
  ): void => {
    for (let frame = 0; frame < frames && onLootCollected.mock.calls.length === 0; frame++) {
      system.update(FRAME_MS)
    }
  }

  it("keeps a restored chest spill on the ground outside the pickup radius (feature 025 play-test: chest spills rest on the ground)", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, onLootCollected } = createSystem()
    system.spawnDropFromSave(1000, 0, buildItem(), SPILL_IDENTITY)

    runFrames(system, 200)

    expect(onLootCollected).not.toHaveBeenCalled()
    expect(readDrops(system)).toHaveLength(1)
  })

  it("pulls a restored chest spill when the hero comes within the pickup radius, and emits no claim", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, player, onLootCollected } = createSystem()
    const item = buildItem()
    system.spawnDropFromSave(1000, 0, item, SPILL_IDENTITY)
    player.container.x = 1000 - 60

    runUntilCollected(system, onLootCollected)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [],
      items: [item],
      gold: 0,
      diamonds: 0,
    })
  })

  it("leaves a landed chest spill grounded outside the pickup radius, then pulls it when the hero comes in range (feature 025 play-test)", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player, onLootCollected } = createSystem()
    const item = buildItem()
    system.spawnSpilled(1000, 0, item, SPILL_IDENTITY)
    scene.tweens.__completeHeld()
    const [drop] = system.drops.filter((candidate) => candidate.alive)

    runFrames(system, 200)
    expect(drop.state).toBe("grounded")
    expect(onLootCollected).not.toHaveBeenCalled()

    player.container.x = drop.sprite.x - 50
    player.container.y = drop.sprite.y
    runUntilCollected(system, onLootCollected)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [],
      items: [item],
      gold: 0,
      diamonds: 0,
    })
  })

  it("takes a grounded chest spill with the end-of-round pull and reports nothing for it twice", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, onLootCollected } = createSystem()
    const item = buildItem()
    system.spawnSpilled(1000, 0, item, SPILL_IDENTITY)
    scene.tweens.__completeHeld()
    runFrames(system, 20)
    expect(onLootCollected).not.toHaveBeenCalled()

    system.startVictoryPull()
    runUntilCollected(system, onLootCollected)

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    expect(onLootCollected).toHaveBeenCalledWith({
      claims: [],
      items: [item],
      gold: 0,
      diamonds: 0,
    })
  })

  it("hides a grounded chest spill far outside the view like any grounded drop, and shows it again", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, view } = createSystem()
    system.spawnSpilled(1000, 0, buildItem(), SPILL_IDENTITY)
    scene.tweens.__completeHeld()
    const [drop] = system.drops.filter((candidate) => candidate.alive)
    view.worldView = { x: -500, y: -500, width: 200, height: 200 }
    system.update(FRAME_MS)
    expect(drop.sprite.visible).toBe(false)

    view.worldView = { x: drop.sprite.x - 100, y: drop.sprite.y - 100, width: 200, height: 200 }
    system.update(FRAME_MS)
    expect(drop.sprite.visible).toBe(true)
  })

  it("keeps the spill identity for the snapshot", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system } = createSystem()

    system.spawnSpilled(0, 0, buildItem(), SPILL_IDENTITY)

    expect(readDropIdentities(system)).toEqual([
      { dropKind: "chestSpill", dropIndex: 4, stageTimeMs: 10 },
    ])
  })

  it("collectAllNow claims every remaining gear drop but not a spill", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, onLootCollected } = createSystem({ dropChance: ALWAYS_DROP })
    system.tryDropFromEnemy(500, 500, "grunt", 2)
    system.tryDropFromEnemy(500, 500, "grunt", 3)
    system.spawnSpilled(0, 0, buildItem(), SPILL_IDENTITY)

    system.collectAllNow()

    expect(onLootCollected).toHaveBeenCalledTimes(1)
    const report = onLootCollected.mock.calls[0][0]
    expect(report.claims).toEqual([
      { kind: "gear", index: 0, stageTimeMs: 2 },
      { kind: "gear", index: 1, stageTimeMs: 3 },
    ])
    expect(report.items).toHaveLength(3)
  })
})
