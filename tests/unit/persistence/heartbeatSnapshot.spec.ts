import { describe, it, expect, vi } from "vitest"
import {
  buildHeartbeatSnapshot,
  createSnapshotScratch,
  type HeartbeatSnapshotContext,
} from "@/game/util/buildHeartbeatSnapshot"
import { SNAPSHOT_MAX_GEMS, SNAPSHOT_MAX_REGULAR_ENEMIES } from "@/data/crowd.config"
import { toStageId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { MaterialId } from "@/types/material"
import type { ItemId } from "@/types/ids"
import type { GearDropKind } from "@/types/save"
import { createRunRandom } from "@/data/runRandom"
import { TEST_RUN_SEED } from "../../helpers/runRandomFixture"
import { LevelUpDirector } from "@/game/systems/LevelUpDirector"
import { SkillChestSystem } from "@/game/systems/SkillChestSystem"
import { HealPickupSystem } from "@/game/systems/HealPickupSystem"
import { DEFAULT_HEAL_SCHEDULE } from "@/data/healing.config"
import type { ActiveRunRecordV1, MidRunSnapshot } from "@/types/save"
import { normalizeActiveRunRecord } from "@/composables/usePersistence"
import { runXpRequired } from "@/data/runLevel.rules"
import { phaserBridge } from "@/game/PhaserBridge"
import type { Player } from "@/game/entities/Player"
import type * as Phaser from "phaser"
import { createPlayerStub, createSceneStub } from "../../helpers/phaserStub"
import { ActiveSkillSystem } from "@/game/systems/ActiveSkillSystem"
import { makeActiveContext } from "../../helpers/activeSkillHarness"
import {
  MAGE_COOLDOWN_MS,
  makeSystem as makeSpecialSkillSystem,
} from "../../helpers/specialSkillHarness"
import {
  CHEST_PIECE_IDENTITY,
  buildItem,
  createSystem,
  gearPiece,
  materialPiece,
} from "../systems/helpers/gearDropSystemHarness"

// ─── Helpers ──────────────────────────────────────────────────────────────────

const makeContext = (
  overrides: Partial<HeartbeatSnapshotContext> = {}
): HeartbeatSnapshotContext => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 30000,
  runGold: 75,
  // Feature 037 Revision 2: no kill coin pile alive and an empty purse unless a test sets them.
  coinGold: 0,
  purseGold: 0,
  currentWeaponInfo: { weaponType: "bow", damage: 12, cooldown: 800, range: 300 },

  player: {
    hp: 80,
    getWorldPosition: vi.fn(() => ({ x: 400, y: 300 })),
  },

  levelUpDir: {
    getCurrentXp: vi.fn(() => 45),
    getCurrentLevel: vi.fn(() => 3),
    getActiveUpgradesSnapshot: vi.fn(() => [
      "base_arrow_dmg",
      "base_arrow_count",
      "base_arrow_dmg",
    ]),
    getPendingChoiceKeys: vi.fn(() => null),
  },

  // Feature 015 T019: waves replaced by the stage clock (FR-049).
  stageDir: {
    stageTimeMs: 125_000,
    phase: "playing",
    bossIndex: 0,
    bossesKilled: 0,
    spawnedRegular: 412,
    forcedEntryCount: 2,
  },

  arena: { centreX: 0, centreY: 0 },
  kills: 96,
  firedEventCount: 3,

  // Feature 038: every enemy carries its spawn-time strength (maxHp, damage, moveSpeed).
  enemies: {
    all: [
      {
        alive: true,
        archetypeId: "orc_warrior",
        isElite: false,
        sprite: { x: 200, y: 150 },
        hp: 8,
        maxHp: 12,
        damage: 6,
        moveSpeed: 70,
      },
      {
        alive: false,
        archetypeId: "orc_warrior",
        isElite: false,
        sprite: { x: 0, y: 0 },
        hp: 0,
        maxHp: 12,
        damage: 6,
        moveSpeed: 70,
      }, // dead — should be excluded
      {
        alive: true,
        archetypeId: "orc_shaman",
        isElite: true,
        sprite: { x: 350, y: 250 },
        hp: 20,
        maxHp: 40,
        damage: 22,
        moveSpeed: 75,
      },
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
      nextStoneDropIndex: 2,
      nextPurityDropIndex: 1,
      nextScrollDropIndex: 4,
    })),
    forEachAliveStoneDrop: vi.fn(),
    forEachAliveScrollDrop: vi.fn(),
    forEachAliveSpilledMaterial: vi.fn(),
    forEachAliveChestPiece: vi.fn(),
    forEachAliveDrop: vi.fn(
      (
        cb: (
          item: Item,
          x: number,
          y: number,
          dropKind: GearDropKind,
          dropIndex: number,
          stageTimeMs: number
        ) => void
      ) => {
        const fakeItem: Item = {
          id: "item-drop-1" as ItemId,
          baseId: "iron_sword",
          slot: "weapon",
          rarity: "common",
          level: 1,
          baseStats: {
            atk: 5,
            def: 0,
            moveSpeed: 0,
            hp: 0,
            attackSpeed: 0,
            critChance: 0,
            critDmg: 0,
          },
          investedDiamonds: 0,
          weaponType: "sword",
        }
        cb(fakeItem, 300, 180, "gear", 4, 3_000)
      }
    ),
  },

  bossDir: {
    getNextChestIndex: vi.fn(() => 2),
    getNextMiniChestIndex: vi.fn(() => 5),
    forEachAliveChest: vi.fn(),
    forEachAliveBoss: vi.fn(),
  },

  skillChests: { snapshot: vi.fn(() => []) },

  healPickups: { snapshot: vi.fn(() => []) },

  ledger: {
    toSnapshot: vi.fn(() => ({ items: [], gold: 0, diamonds: 0 })),
  },

  runRandom: createRunRandom(TEST_RUN_SEED),

  // Feature 038: the special skill is ready and no active skill casts on a cooldown unless a test
  // sets them.
  specialSkills: { savedCooldownMs: 0 },
  activeSkills: { forEachCooldown: vi.fn() },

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

  it("captures the stage clock, the kill count and the regular stream position", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    expect(snap.stageTimeMs).toBe(125_000)
    expect(snap.phase).toEqual({ kind: "playing" })
    expect(snap.bossIndex).toBe(0)
    expect(snap.bossesKilled).toBe(0)
    expect(snap.kills).toBe(96)
    expect(snap.firedEventCount).toBe(3)
    expect(snap.spawnedRegular).toBe(412)
    // feature 016 T015: the director's forced-entry counter is saved
    expect(snap.forcedEntryCount).toBe(2)
  })

  it("holds no wave fields", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    expect(snap).not.toHaveProperty("currentWave")
    expect(snap).not.toHaveProperty("spawnedThisWave")
    expect(snap).not.toHaveProperty("nextEliteDropIndex")
  })

  it("saves the boss fight phase with its arena centre", () => {
    const snap = buildHeartbeatSnapshot(
      makeContext({
        stageDir: {
          stageTimeMs: 300_000,
          phase: "bossFight",
          bossIndex: 1,
          bossesKilled: 0,
          spawnedRegular: 700,
          forcedEntryCount: 0,
        },
        arena: { centreX: 120, centreY: -80 },
      })
    )
    expect(snap.phase).toEqual({ kind: "bossFight", bossIndex: 1, arenaX: 120, arenaY: -80 })
    expect(snap.bossIndex).toBe(1)
  })

  it("includes only alive enemies and preserves all fields", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    // Only the 2 alive enemies, not the dead one
    expect(snap.enemies).toHaveLength(2)
    expect(snap.enemies[0]).toMatchObject({
      archetypeId: "orc_warrior",
      isElite: false,
      x: 200,
      y: 150,
      hp: 8,
    })
    expect(snap.enemies[1]).toMatchObject({
      archetypeId: "orc_shaman",
      isElite: true,
      x: 350,
      y: 250,
      hp: 20,
    })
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
      dropKind: "gear",
      dropIndex: 4,
      stageTimeMs: 3_000,
    })
  })

  it("writes every alive chest into loot", () => {
    const snap = buildHeartbeatSnapshot(
      makeContext({
        bossDir: {
          getNextChestIndex: vi.fn(() => 0),
          getNextMiniChestIndex: vi.fn(() => 0),
          forEachAliveChest: vi.fn(
            (
              cb: (
                x: number,
                y: number,
                chestIndex: number,
                stageTimeMs: number,
                chestKind: "boss" | "mini"
              ) => void
            ) => {
              cb(500, 600, 0, 300_000, "boss")
              cb(-40, 70, 1, 130_000, "mini")
            }
          ),
          forEachAliveBoss: vi.fn(),
        },
      })
    )
    const chests = snap.loot.filter((entry) => entry.type === "chest")
    expect(chests).toEqual([
      { type: "chest", x: 500, y: 600, chestIndex: 0, stageTimeMs: 300_000, chestKind: "boss" },
      { type: "chest", x: -40, y: 70, chestIndex: 1, stageTimeMs: 130_000, chestKind: "mini" },
    ])
  })

  it("writes every alive boss into enemies after the regular enemies", () => {
    const snap = buildHeartbeatSnapshot(
      makeContext({
        bossDir: {
          getNextChestIndex: vi.fn(() => 0),
          getNextMiniChestIndex: vi.fn(() => 0),
          forEachAliveChest: vi.fn(),
          forEachAliveBoss: vi.fn((cb: (x: number, y: number, hp: number) => void) => {
            cb(640, -120, 450)
          }),
        },
      })
    )
    expect(snap.enemies).toHaveLength(3)
    expect(snap.enemies[2]).toEqual({
      archetypeId: "boss",
      isElite: false,
      x: 640,
      y: -120,
      hp: 450,
    })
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
    expect(snap.equippedWeapon).toEqual({
      weaponType: "bow",
      damage: 12,
      cooldown: 800,
      range: 300,
    })
  })

  it("sets equippedWeapon to undefined when currentWeaponInfo is null", () => {
    const snap = buildHeartbeatSnapshot(makeContext({ currentWeaponInfo: null }))
    expect(snap.equippedWeapon).toBeUndefined()
  })

  it("preserves pendingLevelUpChoices when modal is open", () => {
    const ctx = makeContext()
    ;(ctx.levelUpDir.getPendingChoiceKeys as ReturnType<typeof vi.fn>).mockReturnValue([
      "card_a",
      "card_b",
      "card_c",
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
    const snap = buildHeartbeatSnapshot(
      makeContext({
        enemies: { all: [] },
        xpSystem: { forEachAliveGem: vi.fn() },
        gearDrops: {
          getDropIndices: vi.fn(() => ({
            nextGearDropIndex: 0,
            nextStoneDropIndex: 0,
            nextPurityDropIndex: 0,
            nextScrollDropIndex: 0,
          })),
          forEachAliveDrop: vi.fn(),
          forEachAliveStoneDrop: vi.fn(),
          forEachAliveScrollDrop: vi.fn(),
          forEachAliveSpilledMaterial: vi.fn(),
          forEachAliveChestPiece: vi.fn(),
        },
        bossDir: {
          getNextChestIndex: vi.fn(() => 0),
          getNextMiniChestIndex: vi.fn(() => 0),
          forEachAliveChest: vi.fn(),
          forEachAliveBoss: vi.fn(),
        },
      })
    )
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
    expect(snap.nextChestIndex).toBe(2)
    expect(snap.nextMiniChestIndex).toBe(5)
  })

  it("collects base run fields from context", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    expect(snap.stageId).toBe("stage_1")
    expect(snap.difficulty).toBe("normal")
    expect(snap.elapsedTime).toBe(30000)
    expect(snap.collectedGold).toBe(75)
  })

  // Feature 037 Revision 2 T019 (research R14; FR-026): a reload never loses kill gold. The gold of
  // the piles on the ground or flying and of the kills since the last pile is saved as collected.
  it("saves collectedGold = runGold + the alive coin piles' gold + the purse's gold", () => {
    const snap = buildHeartbeatSnapshot(makeContext({ runGold: 75, coinGold: 40, purseGold: 13 }))

    expect(snap.collectedGold).toBe(75 + 40 + 13)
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
              stageTimeMs: number
            ) => void
          ) => {
            cb("enhancementStone", 10, 20, "stone", 1, 5_000)
            cb("purityStone", -3, 4, "purity", 0, 6_000)
          }
        ),
      },
    }
  }

  it("writes every alive stone drop into loot with its identity and no item", () => {
    const snap = buildHeartbeatSnapshot(stoneContext())

    const stones = snap.loot.filter((entry) => entry.type === "stone")
    expect(stones).toEqual([
      {
        type: "stone",
        material: "enhancementStone",
        x: 10,
        y: 20,
        dropIndex: 1,
        stageTimeMs: 5_000,
      },
      { type: "stone", material: "purityStone", x: -3, y: 4, dropIndex: 0, stageTimeMs: 6_000 },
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
          (cb: (x: number, y: number, dropIndex: number, stageTimeMs: number) => void) => {
            cb(10, 20, 3, 5_000)
            cb(-3, 4, 4, 6_000)
          }
        ),
      },
    }
  }

  it("writes every alive scroll drop into loot as { type: scroll, dropIndex, stageTimeMs, x, y }", () => {
    const snap = buildHeartbeatSnapshot(scrollContext())

    expect(snap.loot.filter((entry) => entry.type === "scroll")).toEqual([
      { type: "scroll", dropIndex: 3, stageTimeMs: 5_000, x: 10, y: 20 },
      { type: "scroll", dropIndex: 4, stageTimeMs: 6_000, x: -3, y: 4 },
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

// Feature 025 T019 (research R9): a spilled stone or scroll on the ground is saved, so a resume
// shows it again; it is written next to the stones and scrolls, which stay as they were. Feature
// 037: only the DEV showcase's `display` drops are saved this way (chest pieces have their own
// entries).
describe("buildHeartbeatSnapshot spilled materials", () => {
  const spilledContext = (): HeartbeatSnapshotContext => {
    const base = makeContext()
    return {
      ...base,
      gearDrops: {
        ...base.gearDrops,
        forEachAliveScrollDrop: vi.fn(
          (cb: (x: number, y: number, dropIndex: number, stageTimeMs: number) => void) => {
            cb(10, 20, 3, 5_000)
          }
        ),
        forEachAliveSpilledMaterial: vi.fn(
          (
            cb: (
              material: MaterialId,
              chestIndex: number,
              stageTimeMs: number,
              x: number,
              y: number
            ) => void
          ) => {
            cb("scroll_high", 2, 9_000, 40, 50)
            cb("enhancement_stone", 2, 9_000, -7, 8)
          }
        ),
      },
    }
  }

  it("writes one spilledMaterial entry per alive spilled material, at its landing point", () => {
    const snap = buildHeartbeatSnapshot(spilledContext())

    expect(snap.loot.filter((entry) => entry.type === "spilledMaterial")).toEqual([
      { type: "spilledMaterial", material: "scroll_high", chestIndex: 2, stageTimeMs: 9_000, x: 40, y: 50 },
      { type: "spilledMaterial", material: "enhancement_stone", chestIndex: 2, stageTimeMs: 9_000, x: -7, y: 8 },
    ])
  })

  it("still writes the scrolls as before", () => {
    const snap = buildHeartbeatSnapshot(spilledContext())

    expect(snap.loot.filter((entry) => entry.type === "scroll")).toEqual([
      { type: "scroll", dropIndex: 3, stageTimeMs: 5_000, x: 10, y: 20 },
    ])
  })

  it("writes none when nothing was spilled, and round-trips through JSON", () => {
    expect(buildHeartbeatSnapshot(makeContext()).loot.some((entry) => entry.type === "spilledMaterial")).toBe(false)
    const snap = buildHeartbeatSnapshot(spilledContext())
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap)
  })
})

// Feature 037 (T007; FR-006, research R7): an unpicked chest piece is saved once, by its identity
// only, as a `chestPiece` entry (its landing point while it flies); never as a gear, stone or
// scroll entry. A picked piece is not in the snapshot.
describe("buildHeartbeatSnapshot chest pieces (feature 037)", () => {
  const MINI_PIECE = { ...CHEST_PIECE_IDENTITY, chestKind: "mini", dropIndex: 6, piece: 2 } as const

  /** A context whose drop iterators are a real GearDropSystem's. */
  const contextWith = (gearDrops: HeartbeatSnapshotContext["gearDrops"]) =>
    makeContext({ gearDrops })

  it("saves a chest gear piece exactly once, as a chestPiece entry and never as a gear entry", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system } = createSystem()
    const item = buildItem()
    system.spawnChestPiece(100, 100, gearPiece(item), CHEST_PIECE_IDENTITY)
    const [drop] = system.drops.filter((candidate) => candidate.alive)

    const snap = buildHeartbeatSnapshot(contextWith(system))

    expect(snap.loot.filter((entry) => entry.type === "gear")).toEqual([])
    expect(snap.loot.filter((entry) => entry.type === "chestPiece")).toEqual([
      {
        type: "chestPiece",
        chestKind: "boss",
        chestIndex: 4,
        piece: 0,
        stageTimeMs: 10,
        x: drop.landingX,
        y: drop.landingY,
      },
    ])
    expect(JSON.stringify(snap.loot)).not.toContain(item.id)
    vi.restoreAllMocks()
  })

  it("saves material, gold and diamond pieces as chestPiece entries, not as stones, scrolls or display drops", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system } = createSystem()
    system.spawnChestPiece(0, 0, materialPiece("enhancement_stone"), MINI_PIECE)
    system.spawnChestPiece(0, 0, materialPiece("scroll_high"), { ...MINI_PIECE, piece: 3 })
    system.spawnChestPiece(0, 0, { kind: "gold", amount: 50 }, { ...MINI_PIECE, piece: 4 })
    system.spawnChestPiece(0, 0, { kind: "diamonds", amount: 2 }, { ...MINI_PIECE, piece: 5 })
    scene.tweens.__completeHeld()

    const snap = buildHeartbeatSnapshot(contextWith(system))

    expect(
      snap.loot.filter((entry) => ["stone", "scroll", "spilledMaterial", "gear"].includes(entry.type))
    ).toEqual([])
    const pieces = snap.loot.flatMap((entry) => (entry.type === "chestPiece" ? [entry] : []))
    expect(pieces.map((entry) => entry.piece)).toEqual([2, 3, 4, 5])
    for (const entry of pieces) {
      expect(entry).toMatchObject({ chestKind: "mini", chestIndex: 6, stageTimeMs: 10 })
    }
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap)
    vi.restoreAllMocks()
  })

  it("leaves a picked piece out of the snapshot", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { scene, system, player } = createSystem()
    system.spawnChestPiece(0, 0, { kind: "gold", amount: 50 }, CHEST_PIECE_IDENTITY)
    system.spawnChestPiece(1000, 0, materialPiece("purity_stone"), {
      ...CHEST_PIECE_IDENTITY,
      piece: 1,
    })
    const [picked] = system.drops.filter((candidate) => candidate.alive)
    scene.tweens.__completeHeld()
    system.update(1_001)
    player.container.x = picked.sprite.x
    player.container.y = picked.sprite.y
    player.pickupRadius = 1
    system.update(16)

    const snap = buildHeartbeatSnapshot(contextWith(system))

    expect(picked.state).toBe("collected")
    expect(
      snap.loot.flatMap((entry) => (entry.type === "chestPiece" ? [entry.piece] : []))
    ).toEqual([1])
    vi.restoreAllMocks()
  })

  it("writes no chestPiece entry when no chest piece is on the ground", () => {
    expect(buildHeartbeatSnapshot(makeContext()).loot.some((entry) => entry.type === "chestPiece")).toBe(
      false
    )
  })
})

// Feature 015 T030 (research R12; FR-040): the snapshot keeps the nearest regular enemies up to a
// maximum, always keeps bosses and mini-bosses, and sums the XP of the gems it drops.
describe("buildHeartbeatSnapshot enemy and gem caps", () => {
  // The hero stands at (400, 300); an enemy at (400 + distance, 300) is `distance` away.
  const enemyAt = (distance: number, hp: number, isElite = false) => ({
    alive: true,
    archetypeId: isElite ? "elite" : "grunt",
    isElite,
    sprite: { x: 400 + distance, y: 300 },
    hp,
    maxHp: hp,
    damage: 6,
    moveSpeed: 70,
  })

  it("keeps the nearest regular enemies when more than the maximum are alive", () => {
    // Distances 90, 10, 80, 20, 70, 30, 60, 40, 50 -> the nearest five are 10..50.
    const distances = [90, 10, 80, 20, 70, 30, 60, 40, 50]
    const snap = buildHeartbeatSnapshot(
      makeContext({
        enemies: { all: distances.map((distance) => enemyAt(distance, distance)) },
      }),
      { maxRegularEnemies: 5, maxGems: 500 }
    )
    expect(snap.enemies).toHaveLength(5)
    expect(snap.enemies.map((enemy) => enemy.hp).sort((a, b) => a - b)).toEqual([
      10, 20, 30, 40, 50,
    ])
  })

  it("always keeps every mini-boss and boss, outside the regular maximum", () => {
    const farMiniBoss = enemyAt(5_000, 777, true)
    const regulars = [40, 30, 20, 10, 50, 60, 70].map((distance) => enemyAt(distance, distance))
    const snap = buildHeartbeatSnapshot(
      makeContext({
        enemies: { all: [farMiniBoss, ...regulars] },
        bossDir: {
          getNextChestIndex: vi.fn(() => 0),
          getNextMiniChestIndex: vi.fn(() => 0),
          forEachAliveChest: vi.fn(),
          forEachAliveBoss: vi.fn((cb: (x: number, y: number, hp: number) => void) =>
            cb(9_000, 9_000, 123)
          ),
        },
      }),
      { maxRegularEnemies: 3, maxGems: 500 }
    )
    expect(snap.enemies.filter((enemy) => enemy.isElite)).toHaveLength(1)
    expect(snap.enemies.filter((enemy) => enemy.archetypeId === "boss")).toEqual([
      { archetypeId: "boss", isElite: false, x: 9_000, y: 9_000, hp: 123 },
    ])
    const regularHp = snap.enemies
      .filter((enemy) => enemy.archetypeId === "grunt")
      .map((enemy) => enemy.hp)
      .sort((a, b) => a - b)
    expect(regularHp).toEqual([10, 20, 30])
  })

  it("saves every regular enemy when no more than the maximum are alive", () => {
    const snap = buildHeartbeatSnapshot(
      makeContext({ enemies: { all: [enemyAt(5, 1), enemyAt(6, 2), enemyAt(7, 3)] } }),
      { maxRegularEnemies: 3, maxGems: 500 }
    )
    expect(snap.enemies.map((enemy) => enemy.hp)).toEqual([1, 2, 3])
  })

  it("saves only maxGems gems and keeps the sum of all alive gem values", () => {
    const values = [1, 2, 3, 4, 5, 6, 7]
    const snap = buildHeartbeatSnapshot(
      makeContext({
        xpSystem: {
          forEachAliveGem: vi.fn((cb: (x: number, y: number, value: number) => void) => {
            values.forEach((value, index) => cb(index, index, value))
          }),
        },
      }),
      { maxRegularEnemies: 2_000, maxGems: 3 }
    )
    const gems = snap.loot.filter((entry) => entry.type === "xp")
    expect(gems).toHaveLength(3)
    const total = gems.reduce((sum, gem) => sum + (gem.type === "xp" ? gem.value : 0), 0)
    expect(total).toBe(28)
  })

  it("reuses the preallocated buffer between calls", () => {
    const scratch = createSnapshotScratch(16)
    const buffers = [scratch.distances, scratch.order]
    const context = makeContext({
      enemies: { all: Array.from({ length: 12 }, (_, index) => enemyAt(index + 1, index + 1)) },
    })
    buildHeartbeatSnapshot(context, { maxRegularEnemies: 5, maxGems: 500, scratch })
    buildHeartbeatSnapshot(context, { maxRegularEnemies: 5, maxGems: 500, scratch })
    expect(scratch.distances).toBe(buffers[0])
    expect(scratch.order).toBe(buffers[1])
  })

  it("keeps the real limits from crowd.config by default", () => {
    expect(SNAPSHOT_MAX_REGULAR_ENEMIES).toBe(2_000)
    expect(SNAPSHOT_MAX_GEMS).toBe(500)
  })
})

// Feature 016 T010 (research R12; FR-031): every enemy keeps its type; only a splitter copy also
// writes its XP and gold share.
describe("buildHeartbeatSnapshot enemy types (feature 016)", () => {
  const typed = (archetypeId: string, xpValue: number, goldValue: number) => ({
    alive: true,
    archetypeId,
    isElite: false,
    sprite: { x: 10, y: 20 },
    hp: 7,
    xpValue,
    goldValue,
    maxHp: 9,
    damage: 5,
    moveSpeed: 100,
  })

  it("writes the archetype of each special type", () => {
    const snap = buildHeartbeatSnapshot(
      makeContext({
        enemies: {
          all: ["swarmer", "shaman", "bomber", "shieldbearer", "splitter"].map((id) =>
            typed(id, 5, 6)
          ),
        },
      })
    )
    expect(snap.enemies.map((enemy) => enemy.archetypeId)).toEqual([
      "swarmer",
      "shaman",
      "bomber",
      "shieldbearer",
      "splitter",
    ])
  })

  it("writes xpValue and goldValue for a splitter copy only", () => {
    const snap = buildHeartbeatSnapshot(
      makeContext({
        enemies: {
          all: [typed("splitterCopy", 3, 2), typed("splitter", 5, 6), typed("grunt", 1, 1)],
        },
      })
    )
    // Updated by feature 038 T009 (reason: FR-010, every non-boss entry now also saves its
    // spawn-time maxHp, damage and moveSpeed); the copy's XP and gold share is unchanged.
    expect(snap.enemies[0]).toEqual({
      archetypeId: "splitterCopy",
      isElite: false,
      x: 10,
      y: 20,
      hp: 7,
      xpValue: 3,
      goldValue: 2,
      maxHp: 9,
      damage: 5,
      moveSpeed: 100,
    })
    expect(snap.enemies[1]).not.toHaveProperty("xpValue")
    expect(snap.enemies[1]).not.toHaveProperty("goldValue")
    expect(snap.enemies[2]).not.toHaveProperty("xpValue")
  })
})

// Feature 043 T007 (FR-017, FR-018, SC-009): the healing pickups are part of the heartbeat loot.
describe("buildHeartbeatSnapshot healing pickups", () => {
  it("round-trips 2 meats and an elixir through the loot array and JSON", () => {
    const pickups = [
      { type: "heal" as const, kind: "meat" as const, x: 10, y: 20 },
      { type: "heal" as const, kind: "elixir" as const, x: -300, y: 40.5 },
      { type: "heal" as const, kind: "meat" as const, x: 0, y: -90 },
    ]
    const snap = buildHeartbeatSnapshot(
      makeContext({ healPickups: { snapshot: vi.fn(() => pickups) } })
    )

    const restored = JSON.parse(JSON.stringify(snap)) as typeof snap
    expect(restored.loot.filter((entry) => entry.type === "heal")).toEqual(pickups)
  })

  it("holds a meat dropped in the frame the stage time passes 2:00 (the same-frame order of RunScene)", () => {
    const scene = createSceneStub() as unknown as Phaser.Scene
    const system = new HealPickupSystem({
      scene,
      schedule: DEFAULT_HEAL_SCHEDULE,
      runSeed: TEST_RUN_SEED,
      worldMin: -1500,
      worldMax: 1500,
      propBoxes: new Float32Array(0),
      overlapsObstacle: () => false,
      collectObjects: () => 0,
      onHealed: vi.fn(),
    })
    system.updateSchedule(119_999, 0, 0)
    expect(buildHeartbeatSnapshot(makeContext({ healPickups: system })).loot).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ type: "heal" })])
    )

    // The frame that passes 2:00: the schedule step runs, then the heartbeat is built.
    system.updateSchedule(120_000, 0, 0)
    const snap = buildHeartbeatSnapshot(makeContext({ healPickups: system }))

    expect(snap.loot.filter((entry) => entry.type === "heal")).toHaveLength(1)
  })

  it("writes none when nothing is on the ground", () => {
    const snap = buildHeartbeatSnapshot(makeContext())
    expect(snap.loot.some((entry) => entry.type === "heal")).toBe(false)
  })

  it("a snapshot without heal entries resumes with none and the cursor rebuilt from stageTimeMs (SC-009)", () => {
    const scene = createSceneStub() as unknown as Phaser.Scene
    const system = new HealPickupSystem({
      scene,
      schedule: DEFAULT_HEAL_SCHEDULE,
      runSeed: TEST_RUN_SEED,
      worldMin: -1500,
      worldMax: 1500,
      propBoxes: new Float32Array(0),
      overlapsObstacle: () => false,
      collectObjects: () => 0,
      onHealed: vi.fn(),
    })
    // A save made before the feature: no heal entries; the stage was at 4:10.
    system.restore([])
    system.setCursorFromStageTime(250_000)
    system.updateSchedule(250_000, 0, 0)
    expect(system.snapshot()).toEqual([])
    // The entry at 7:00 is the next one.
    system.updateSchedule(420_000, 0, 0)
    expect(system.snapshot()).toHaveLength(1)
  })
})

// Feature 028 T023 (FR-022; research R9; plan review C1): a ground skill chest is part of the
// snapshot, and the snapshot taken while a chest opens never lists that chest.
describe("buildHeartbeatSnapshot skill chests", () => {
  it("writes every ground skill chest into loot as { type: skillChest, x, y }", () => {
    const snap = buildHeartbeatSnapshot(
      makeContext({
        skillChests: {
          snapshot: vi.fn(() => [
            { type: "skillChest" as const, x: 10, y: 20 },
            { type: "skillChest" as const, x: -3, y: 4 },
          ]),
        },
      })
    )

    expect(snap.loot.filter((entry) => entry.type === "skillChest")).toEqual([
      { type: "skillChest", x: 10, y: 20 },
      { type: "skillChest", x: -3, y: 4 },
    ])
  })

  it("writes none when no chest is on the ground, and round-trips through JSON", () => {
    const snap = buildHeartbeatSnapshot(makeContext())

    expect(snap.loot.some((entry) => entry.type === "skillChest")).toBe(false)
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap)
  })

  it("the snapshot taken inside openSkillChest holds the 3 upgrades and not the opened chest (C1)", () => {
    const scene = createSceneStub() as unknown as Phaser.Scene
    const player = createPlayerStub({ container: { x: 0, y: 0 }, pickupRadius: 80 })
    let captured: MidRunSnapshot | null = null
    // Created in the order RunScene creates them: the director's hook reads the system below.
    const holder: { chests: SkillChestSystem | null } = { chests: null }
    const registry = {
      addSkill: vi.fn(),
      setSkillLevel: vi.fn(),
    }
    const director = new LevelUpDirector(
      scene,
      Object.assign(player, { setRunPassives: vi.fn(), heal: vi.fn(() => true), def: 0, moveSpeed: 0 }) as unknown as Player,
      registry,
      () => 0,
      1,
      vi.fn(),
      vi.fn(),
      vi.fn(),
      { level: 3, xp: 0, upgrades: ["twin_fang", "fireball", "might"] },
      () => {
        captured = buildHeartbeatSnapshot(
          makeContext({
            levelUpDir: director,
            skillChests: holder.chests as SkillChestSystem,
          })
        )
      }
    )
    const chests = new SkillChestSystem(scene, player as unknown as Player, director)
    holder.chests = chests
    chests.dropForBoss(1, 0, 0)
    expect(chests.snapshot()).toHaveLength(1)

    chests.update()

    expect(captured).not.toBeNull()
    const saved = captured as unknown as MidRunSnapshot
    expect(saved.loot.some((entry) => entry.type === "skillChest")).toBe(false)
    expect([...saved.activeUpgrades].sort()).toEqual([
      "fireball",
      "fireball",
      "might",
      "might",
      "twin_fang",
      "twin_fang",
    ])
  })
})

// Feature 036 (T006; FR-009, US2 AS4; research R6): XP above the level's need with a pending offer
// is saved as it is in `currentXp`, passes the stored record's snapshot check unchanged (no format
// change) and, restored, gives the carried XP after the pick.
describe("buildHeartbeatSnapshot carried XP (feature 036)", () => {
  const makeDirectorPlayer = (): Player =>
    Object.assign(createPlayerStub({ container: { x: 0, y: 0 }, pickupRadius: 80 }), {
      setRunPassives: vi.fn(),
      heal: vi.fn(() => true),
      def: 0,
      moveSpeed: 0,
    }) as unknown as Player

  const makeRunDirector = (
    initialState: ConstructorParameters<typeof LevelUpDirector>[8],
    onLevelUpTriggered?: () => void
  ): LevelUpDirector =>
    new LevelUpDirector(
      createSceneStub() as unknown as Phaser.Scene,
      makeDirectorPlayer(),
      { addSkill: vi.fn(), setSkillLevel: vi.fn() },
      () => 0,
      1,
      vi.fn(),
      vi.fn(),
      vi.fn(),
      initialState,
      onLevelUpTriggered
    )

  it("saves XP above the need with the pending offer, and the record check keeps it unchanged", () => {
    const need = runXpRequired(2, 1)
    let saved: MidRunSnapshot | null = null
    const holder: { director: LevelUpDirector | null } = { director: null }
    holder.director = makeRunDirector({ level: 2, xp: 0, upgrades: ["twin_fang"] }, () => {
      saved = buildHeartbeatSnapshot(
        makeContext({ levelUpDir: holder.director as LevelUpDirector, enemies: { all: [] } })
      )
    })

    holder.director.addXp(need + 5)

    expect(saved).not.toBeNull()
    const snapshot = saved as unknown as MidRunSnapshot
    expect(snapshot.currentLevel).toBe(2)
    expect(snapshot.currentXp).toBe(need + 5)
    expect(snapshot.pendingLevelUpChoices).toEqual(holder.director.getPendingChoiceKeys())
    expect(snapshot.pendingLevelUpChoices?.length).toBeGreaterThan(0)

    const record: ActiveRunRecordV1 = {
      version: 1,
      accountId: "account-1",
      runId: "run-1",
      seed: TEST_RUN_SEED,
      materialFactor: 1,
      status: "running",
      snapshot,
      pendingClaims: [],
      confirmedClaimKeys: [],
      pendingEnd: null,
    }
    const checked = normalizeActiveRunRecord(JSON.parse(JSON.stringify(record)))
    expect(checked).not.toBeNull()
    expect(checked?.snapshot).toEqual(snapshot)

    // A reload ends the first scene; restored as RunScene does, the offer comes back and the
    // pick keeps the carried XP.
    holder.director.destroy()
    const restoredSnapshot = checked?.snapshot as MidRunSnapshot
    const restored = makeRunDirector({
      level: restoredSnapshot.currentLevel,
      xp: restoredSnapshot.currentXp,
      upgrades: restoredSnapshot.activeUpgrades,
      pendingChoiceKeys: restoredSnapshot.pendingLevelUpChoices,
    })
    restored.restoreOffer()
    expect(restored.isWaitingForChoice).toBe(true)
    const [firstKey] = restoredSnapshot.pendingLevelUpChoices ?? []
    phaserBridge.emit("cmd:select-levelup-card", { cardKey: firstKey })
    expect(restored.getCurrentLevel()).toBe(3)
    expect(restored.getCurrentXp()).toBe(5)
  })
})

// Feature 038 T008 (FR-008, FR-009; research R6, R7; data-model section 2): the run save carries the
// special skill's remaining cooldown and each active skill's progress toward its next cast, so a
// reload does not refresh the skills.
describe("buildHeartbeatSnapshot skill cooldowns (feature 038)", () => {
  const buildActiveSkills = (): ActiveSkillSystem =>
    new ActiveSkillSystem(makeActiveContext({ scene: createSceneStub() }).context)

  it("saves the special skill's remaining cooldown", () => {
    const snap = buildHeartbeatSnapshot(makeContext({ specialSkills: { savedCooldownMs: 2400 } }))

    expect(snap.specialCooldownMs).toBe(2400)
  })

  it("saves a ready special skill as 0", () => {
    const { system } = makeSpecialSkillSystem("warrior")

    expect(buildHeartbeatSnapshot(makeContext({ specialSkills: system })).specialCooldownMs).toBe(0)
  })

  it("saves the full cooldown while the Mage's Void Blink target is held", () => {
    const { system, useSkill } = makeSpecialSkillSystem("mage")
    useSkill()
    system.update(1000)

    const snap = buildHeartbeatSnapshot(makeContext({ specialSkills: system }))

    expect(snap.specialCooldownMs).toBe(MAGE_COOLDOWN_MS)
  })

  it("saves one entry per active skill with a cast cooldown and none for Golden Ward", () => {
    const activeSkills = buildActiveSkills()
    activeSkills.addSkill("twin_fang")
    activeSkills.addSkill("golden_ward")
    activeSkills.addSkill("toxic_pool")
    activeSkills.update(200)

    const snap = buildHeartbeatSnapshot(makeContext({ activeSkills }))

    expect(snap.activeCooldowns).toEqual({ twin_fang: 200, toxic_pool: 200 })
    expect(snap.activeCooldowns).not.toHaveProperty("golden_ward")
  })

  it("saves no entry when the run holds no active skill with a cast cooldown", () => {
    const activeSkills = buildActiveSkills()
    activeSkills.addSkill("golden_ward")

    const snap = buildHeartbeatSnapshot(makeContext({ activeSkills }))

    expect(snap.activeCooldowns).toEqual({})
  })

  it("keeps both through JSON and the stored record's check", () => {
    const activeSkills = buildActiveSkills()
    activeSkills.addSkill("shuriken")
    activeSkills.update(350)
    // No enemy: the default context's archetypes are not real ones and would fail the record check.
    const snapshot = buildHeartbeatSnapshot(
      makeContext({ specialSkills: { savedCooldownMs: 1800 }, activeSkills, enemies: { all: [] } })
    )
    const record: ActiveRunRecordV1 = {
      version: 1,
      accountId: "account-1",
      runId: "run-1",
      seed: TEST_RUN_SEED,
      materialFactor: 1,
      status: "running",
      snapshot,
      pendingClaims: [],
      confirmedClaimKeys: [],
      pendingEnd: null,
    }

    const checked = normalizeActiveRunRecord(JSON.parse(JSON.stringify(record)))

    expect(checked?.snapshot?.specialCooldownMs).toBe(1800)
    expect(checked?.snapshot?.activeCooldowns).toEqual({ shuriken: 350 })
  })
})

// Feature 038 T009 (US4, FR-010; research R8; data-model section 3): every regular enemy, elite
// and splitter copy saves the strength it spawned with, so a resume restores it instead of
// re-scaling to the save time. A boss saves nothing new: its strength depends only on its index.
describe("buildHeartbeatSnapshot enemy spawn strength (feature 038)", () => {
  const spawned = (
    archetypeId: string,
    isElite: boolean,
    strength: { maxHp: number; damage: number; moveSpeed: number },
    rewards: { xpValue?: number; goldValue?: number } = {}
  ) => ({
    alive: true,
    archetypeId,
    isElite,
    sprite: { x: 30, y: 40 },
    hp: 1,
    ...strength,
    ...rewards,
  })
  const GRUNT = { maxHp: 40, damage: 7, moveSpeed: 72 }
  const ELITE = { maxHp: 1103, damage: 22, moveSpeed: 75 }
  const COPY = { maxHp: 70, damage: 5, moveSpeed: 100 }
  const BOSS_ENTRY = { archetypeId: "boss", isElite: false, x: 640, y: -120, hp: 450 }

  const contextWith = (all: ReadonlyArray<ReturnType<typeof spawned>>) =>
    makeContext({
      enemies: { all },
      bossDir: {
        getNextChestIndex: vi.fn(() => 0),
        getNextMiniChestIndex: vi.fn(() => 0),
        forEachAliveChest: vi.fn(),
        forEachAliveBoss: vi.fn((cb: (x: number, y: number, hp: number) => void) => {
          cb(BOSS_ENTRY.x, BOSS_ENTRY.y, BOSS_ENTRY.hp)
        }),
      },
    })

  it("writes maxHp, damage and moveSpeed on a regular enemy, an elite and a splitter copy", () => {
    const snap = buildHeartbeatSnapshot(
      contextWith([
        spawned("grunt", false, GRUNT),
        spawned("elite", true, ELITE),
        spawned("splitterCopy", false, COPY, { xpValue: 1, goldValue: 2 }),
      ])
    )

    expect(snap.enemies[0]).toMatchObject({ archetypeId: "grunt", ...GRUNT })
    expect(snap.enemies[1]).toMatchObject({ archetypeId: "elite", isElite: true, ...ELITE })
    expect(snap.enemies[2]).toMatchObject({ archetypeId: "splitterCopy", ...COPY })
  })

  it("writes them on the regular enemies kept by the nearest selection too", () => {
    const snap = buildHeartbeatSnapshot(
      contextWith([
        spawned("grunt", false, GRUNT),
        spawned("grunt", false, GRUNT),
        spawned("elite", true, ELITE),
      ]),
      { maxRegularEnemies: 1, maxGems: 500 }
    )

    const grunts = snap.enemies.filter((enemy) => enemy.archetypeId === "grunt")
    expect(grunts).toHaveLength(1)
    expect(grunts[0]).toMatchObject(GRUNT)
  })

  it("writes none of them on a boss entry", () => {
    const snap = buildHeartbeatSnapshot(contextWith([spawned("grunt", false, GRUNT)]))

    expect(snap.enemies.find((enemy) => enemy.archetypeId === "boss")).toEqual(BOSS_ENTRY)
  })

  it("keeps them through JSON and the stored record's check", () => {
    const snapshot = buildHeartbeatSnapshot(
      contextWith([spawned("grunt", false, GRUNT), spawned("elite", true, ELITE)])
    )
    const record: ActiveRunRecordV1 = {
      version: 1,
      accountId: "account-1",
      runId: "run-1",
      seed: TEST_RUN_SEED,
      materialFactor: 1,
      status: "running",
      snapshot,
      pendingClaims: [],
      confirmedClaimKeys: [],
      pendingEnd: null,
    }

    const checked = normalizeActiveRunRecord(JSON.parse(JSON.stringify(record)))

    expect(checked?.snapshot?.enemies).toEqual([
      expect.objectContaining({ archetypeId: "grunt", ...GRUNT }),
      expect.objectContaining({ archetypeId: "elite", ...ELITE }),
      BOSS_ENTRY,
    ])
  })
})
