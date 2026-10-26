import { describe, it, expect, vi } from "vitest"
import { buildHeartbeatSnapshot, type HeartbeatSnapshotContext } from "@/game/util/buildHeartbeatSnapshot"
import { toStageId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { ItemId } from "@/types/ids"
import type { GearDropKind } from "@/types/save"
import { createRunRandom } from "@/data/runRandom"
import { TEST_RUN_SEED } from "../../helpers/runRandomFixture"

// ─── Helpers ──────────────────────────────────────────────────────────────────

const makeContext = (overrides: Partial<HeartbeatSnapshotContext> = {}): HeartbeatSnapshotContext => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 30000,
  runGold: 75,
  currentWeaponInfo: { weaponType: "bow", damage: 12, cooldown: 800, range: 300 },

  player: {
    hp: 80,
    getWorldPosition: vi.fn(() => ({ x: 400, y: 300 })),
  },

  levelUpDir: {
    getCurrentXp: vi.fn(() => 45),
    getCurrentLevel: vi.fn(() => 3),
    getActiveUpgradesSnapshot: vi.fn(() => ["base_arrow_dmg", "base_arrow_count", "base_arrow_dmg"]),
    getPendingChoiceKeys: vi.fn(() => null),
  },

  spawner: {
    currentWave: 4,
    spawnedInWave: 17,
  },

  enemies: {
    all: [
      { alive: true,  archetypeId: "orc_warrior", isElite: false, sprite: { x: 200, y: 150 }, hp: 8 },
      { alive: false, archetypeId: "orc_warrior", isElite: false, sprite: { x: 0, y: 0 }, hp: 0 }, // dead — should be excluded
      { alive: true,  archetypeId: "orc_shaman",  isElite: true,  sprite: { x: 350, y: 250 }, hp: 20 },
    ],
  },

  xpSystem: {
    forEachAliveGem: vi.fn((cb) => {
      cb(100, 200, 5)
      cb(120, 210, 10)
    }),
  },

  gearDrops: {
    getDropIndices: vi.fn(() => ({
      nextGearDropIndex: 3,
      nextEliteDropIndex: 1,
      nextStoneDropIndex: 2,
      nextPurityDropIndex: 1,
      nextScrollDropIndex: 4,
    })),
    forEachAliveStoneDrop: vi.fn(),
    forEachAliveScrollDrop: vi.fn(),
    forEachAliveDrop: vi.fn((cb: (item: Item, x: number, y: number, dropKind: GearDropKind, dropIndex: number, wave: number) => void) => {
      const fakeItem: Item = {
        id: "item-drop-1" as ItemId,
        baseId: "iron_sword",
        slot: "weapon",
        rarity: "common",
        level: 1,
        baseStats: { atk: 5, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
        investedDiamonds: 0,
        weaponType: "sword",
      }
      cb(fakeItem, 300, 180, "elite", 4, 3)
    }),
  },

  bossDir: {
    getNextChestIndex: vi.fn(() => 2),
    forEachAliveChest: vi.fn(),
    forEachAliveBoss: vi.fn(),
  },

  ledger: {
    toSnapshot: vi.fn(() => ({ items: [], gold: 0, diamonds: 0 })),
  },

  runRandom: createRunRandom(TEST_RUN_SEED),

  ...overrides,
})

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("buildHeartbeatSnapshot", () => {
  it("captures player hp and world position", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    expect(snap.currentHp).toBe(80)
    expect(snap.heroPosition).toEqual({ x: 400, y: 300 })
  })

  it("captures levelUpDir state", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    expect(snap.currentXp).toBe(45)
    expect(snap.currentLevel).toBe(3)
    expect(snap.activeUpgrades).toEqual(["base_arrow_dmg", "base_arrow_count", "base_arrow_dmg"])
  })

  it("captures spawner wave", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    expect(snap.currentWave).toBe(4)
  })

  // feature 013: a resume continues spawning the rest of the wave
  it("captures how many enemies of the wave had spawned", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    expect(snap.spawnedThisWave).toBe(17)
  })

  it("includes only alive enemies and preserves all fields", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    // Only the 2 alive enemies, not the dead one
    expect(snap.enemies).toHaveLength(2)
    expect(snap.enemies[0]).toMatchObject({ archetypeId: "orc_warrior", isElite: false, x: 200, y: 150, hp: 8 })
    expect(snap.enemies[1]).toMatchObject({ archetypeId: "orc_shaman", isElite: true, x: 350, y: 250, hp: 20 })
  })

  it("includes both xp gem and gear drop loot in order", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    expect(snap.loot).toHaveLength(3) // 2 gems + 1 gear drop
    expect(snap.loot[0]).toEqual({ type: "xp", value: 5, x: 100, y: 200 })
    expect(snap.loot[1]).toEqual({ type: "xp", value: 10, x: 120, y: 210 })
    expect(snap.loot[2]).toMatchObject({
      type: "gear",
      x: 300,
      y: 180,
      dropKind: "elite",
      dropIndex: 4,
      wave: 3,
    })
  })

  it("writes every alive chest into loot", () => {
    const snap = buildHeartbeatSnapshot(
      makeContext({
        bossDir: {
          getNextChestIndex: vi.fn(() => 0),
          forEachAliveChest: vi.fn((cb: (x: number, y: number, chestIndex: number, wave: number) => void) => {
            cb(500, 600, 0, 10)
            cb(-40, 70, 1, 20)
          }),
          forEachAliveBoss: vi.fn(),
        },
      })
    )
    const chests = snap.loot.filter((entry) => entry.type === "chest")
    expect(chests).toEqual([
      { type: "chest", x: 500, y: 600, chestIndex: 0, wave: 10 },
      { type: "chest", x: -40, y: 70, chestIndex: 1, wave: 20 },
    ])
  })

  it("writes every alive boss into enemies after the regular enemies", () => {
    const snap = buildHeartbeatSnapshot(
      makeContext({
        bossDir: {
          getNextChestIndex: vi.fn(() => 0),
          forEachAliveChest: vi.fn(),
          forEachAliveBoss: vi.fn((cb: (x: number, y: number, hp: number) => void) => {
            cb(640, -120, 450)
          }),
        },
      })
    )
    expect(snap.enemies).toHaveLength(3)
    expect(snap.enemies[2]).toEqual({ archetypeId: "boss", isElite: false, x: 640, y: -120, hp: 450 })
  })

  it("copies the ledger snapshot into collectedLoot", () => {
    const item: Item = {
      id: "item-got-1" as ItemId,
      baseId: "iron_sword",
      slot: "weapon",
      rarity: "common",
      level: 1,
      baseStats: { atk: 5 },
      investedDiamonds: 0,
      weaponType: "sword",
    }
    const collected = { items: [item], gold: 40, diamonds: 3 }
    const snap = buildHeartbeatSnapshot(
      makeContext({ ledger: { toSnapshot: vi.fn(() => collected) } })
    )
    expect(snap.collectedLoot).toEqual(collected)
  })

  it("preserves equippedWeapon from context", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    expect(snap.equippedWeapon).toEqual({ weaponType: "bow", damage: 12, cooldown: 800, range: 300 })
  })

  it("sets equippedWeapon to undefined when currentWeaponInfo is null", () => {
    const snap = buildHeartbeatSnapshot(makeContext({ currentWeaponInfo: null }))
    expect(snap.equippedWeapon).toBeUndefined()
  })

  it("preserves pendingLevelUpChoices when modal is open", () => {
    const ctx = makeContext()
    ;(ctx.levelUpDir.getPendingChoiceKeys as ReturnType<typeof vi.fn>).mockReturnValue([
      "card_a", "card_b", "card_c",
    ])
    const snap = buildHeartbeatSnapshot(ctx)
    expect(snap.pendingLevelUpChoices).toEqual(["card_a", "card_b", "card_c"])
  })

  it("sets pendingLevelUpChoices null when no modal is open", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    expect(snap.pendingLevelUpChoices).toBeNull()
  })

  it("round-trips through JSON.stringify/parse without data loss", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    const restored = JSON.parse(JSON.stringify(snap))
    expect(restored.currentHp).toBe(snap.currentHp)
    expect(restored.currentLevel).toBe(snap.currentLevel)
    expect(restored.enemies).toHaveLength(snap.enemies.length)
    expect(restored.loot).toHaveLength(snap.loot.length)
    expect(restored.activeUpgrades).toEqual(Array.from(snap.activeUpgrades))
    expect(restored.equippedWeapon.weaponType).toBe("bow")
  })

  it("handles an empty enemy pool and empty loot systems gracefully", () => {
    const snap = buildHeartbeatSnapshot(makeContext({
      enemies: { all: [] },
      xpSystem: { forEachAliveGem: vi.fn() },
      gearDrops: {
        getDropIndices: vi.fn(() => ({
          nextGearDropIndex: 0,
          nextEliteDropIndex: 0,
          nextStoneDropIndex: 0,
          nextPurityDropIndex: 0,
          nextScrollDropIndex: 0,
        })),
        forEachAliveDrop: vi.fn(),
        forEachAliveStoneDrop: vi.fn(),
        forEachAliveScrollDrop: vi.fn(),
      },
      bossDir: {
        getNextChestIndex: vi.fn(() => 0),
        forEachAliveChest: vi.fn(),
        forEachAliveBoss: vi.fn(),
      },
    }))
    expect(snap.enemies).toHaveLength(0)
    expect(snap.loot).toHaveLength(0)
  })

  it("saves the random stream states and the drop and chest counters", () => {
    const runRandom = createRunRandom(TEST_RUN_SEED)
    runRandom.streams.spawn()
    runRandom.streams.combat()
    const snap = buildHeartbeatSnapshot(makeContext({ runRandom }))

    expect(snap.rngState).toEqual(runRandom.snapshot())
    expect(snap.nextGearDropIndex).toBe(3)
    expect(snap.nextEliteDropIndex).toBe(1)
    expect(snap.nextChestIndex).toBe(2)
  })

  it("collects base run fields from context", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    expect(snap.stageId).toBe("stage_1")
    expect(snap.difficulty).toBe("normal")
    expect(snap.elapsedTime).toBe(30000)
    expect(snap.collectedGold).toBe(75)
  })
})

// Feature 011 T017 (research R13): stone drops and their counters are part of the snapshot.
describe("buildHeartbeatSnapshot stones", () => {
  const stoneContext = (): HeartbeatSnapshotContext => {
    const base = makeContext()
    return {
      ...base,
      gearDrops: {
        ...base.gearDrops,
        forEachAliveStoneDrop: vi.fn(
          (
            cb: (
              material: "enhancementStone" | "purityStone",
              x: number,
              y: number,
              dropKind: "stone" | "purity",
              dropIndex: number,
              wave: number
            ) => void
          ) => {
            cb("enhancementStone", 10, 20, "stone", 1, 5)
            cb("purityStone", -3, 4, "purity", 0, 6)
          }
        ),
      },
    }
  }

  it("writes every alive stone drop into loot with its identity and no item", () => {
    const snap = buildHeartbeatSnapshot(stoneContext())

    const stones = snap.loot.filter((entry) => entry.type === "stone")
    expect(stones).toEqual([
      { type: "stone", material: "enhancementStone", x: 10, y: 20, dropIndex: 1, wave: 5 },
      { type: "stone", material: "purityStone", x: -3, y: 4, dropIndex: 0, wave: 6 },
    ])
  })

  it("saves the stone and Purity counters", () => {
    const snap = buildHeartbeatSnapshot(makeContext())

    expect(snap.nextStoneDropIndex).toBe(2)
    expect(snap.nextPurityDropIndex).toBe(1)
  })

  it("round-trips a stone loot entry through JSON", () => {
    const snap = buildHeartbeatSnapshot(stoneContext())

    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap)
  })
})

// Feature 012 T016 (plan review C1): a scroll on the ground is part of the snapshot, and so is its
// counter, so a resumed run restores the drop with the same index (and the same rank).
describe("buildHeartbeatSnapshot scrolls", () => {
  const scrollContext = (): HeartbeatSnapshotContext => {
    const base = makeContext()
    return {
      ...base,
      gearDrops: {
        ...base.gearDrops,
        forEachAliveScrollDrop: vi.fn(
          (cb: (x: number, y: number, dropIndex: number, wave: number) => void) => {
            cb(10, 20, 3, 5)
            cb(-3, 4, 4, 6)
          }
        ),
      },
    }
  }

  it("writes every alive scroll drop into loot as { type: scroll, dropIndex, wave, x, y }", () => {
    const snap = buildHeartbeatSnapshot(scrollContext())

    expect(snap.loot.filter((entry) => entry.type === "scroll")).toEqual([
      { type: "scroll", dropIndex: 3, wave: 5, x: 10, y: 20 },
      { type: "scroll", dropIndex: 4, wave: 6, x: -3, y: 4 },
    ])
  })

  it("saves the scroll counter with the other drop indices", () => {
    const snap = buildHeartbeatSnapshot(makeContext())

    expect(snap.nextScrollDropIndex).toBe(4)
    expect(snap.nextStoneDropIndex).toBe(2)
  })

  it("round-trips a scroll loot entry through JSON", () => {
    const snap = buildHeartbeatSnapshot(scrollContext())

    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap)
  })
})
