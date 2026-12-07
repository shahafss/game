import { describe, it, expect } from "vitest"
import { Preferences } from "@capacitor/preferences"
import {
  clearActiveRunRecord,
  isHeroLoadout,
  loadActiveRunRecord,
  saveActiveRunRecord,
} from "@/composables/usePersistence"
import { STAT_KEYS } from "@/types/character"
import type { HeroLoadout } from "@/types/events"
import { ENEMY_ARCHETYPES } from "@/data/enemies.config"
import { toStageId } from "@/types/ids"
import type { ActiveRunRecordV1, EnemySnapshot, MidRunSnapshot } from "@/types/save"
import { buildRunRandomFields, TEST_RUN_SEED } from "../../helpers/runRandomFixture"

// Feature 007 T039 (data-model.md "Client local records", research R6): the one local run record.
// An invalid record is deleted and nothing is resumed; `status` and the pending fields round-trip.

const ACTIVE_RUN_KEY = "gem-survivor.active-run.v1"

const setRaw = (value: string) => Preferences.set({ key: ACTIVE_RUN_KEY, value })
const getRaw = async () => (await Preferences.get({ key: ACTIVE_RUN_KEY })).value

const makeSnapshot = (): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 12000,
  heroPosition: { x: 5, y: 7 },
  currentHp: 80,
  currentXp: 3,
  currentLevel: 2,
  collectedGold: 15,
  activeUpgrades: [],
  stageTimeMs: 125_000,
  phase: { kind: "playing" },
  bossIndex: 0,
  bossesKilled: 0,
  kills: 41,
  firedEventCount: 2,
  spawnedRegular: 90,
  forcedEntryCount: 0,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  ...buildRunRandomFields(),
})

const makeRecord = (overrides: Partial<ActiveRunRecordV1> = {}): ActiveRunRecordV1 => ({
  version: 1,
  accountId: "account-1",
  runId: "run-1",
  seed: TEST_RUN_SEED,
  materialFactor: 1,
  status: "running",
  snapshot: makeSnapshot(),
  pendingClaims: [],
  confirmedClaimKeys: [],
  pendingEnd: null,
  ...overrides,
})

const storeRaw = async (value: unknown): Promise<void> => {
  await setRaw(JSON.stringify(value))
}

// Feature 012 T013 (research R17): the record keeps the run's material factor; an older record
// without it reads 1 and is kept.
describe("ActiveRunRecordV1 material factor", () => {
  it("round-trips the factor", async () => {
    await saveActiveRunRecord(makeRecord({ materialFactor: 0.5625 }))

    expect((await loadActiveRunRecord())?.materialFactor).toBe(0.5625)
  })

  it("reads 1 from a stored record without it, and keeps the record", async () => {
    const older: Partial<ActiveRunRecordV1> = makeRecord()
    delete older.materialFactor
    await storeRaw(older)

    const loaded = await loadActiveRunRecord()

    expect(loaded).not.toBeNull()
    expect(loaded?.materialFactor).toBe(1)
    expect(await getRaw()).not.toBeNull()
  })

  it("reads 1 from a factor that is not a number between 0.1 and 1", async () => {
    await storeRaw({ ...makeRecord(), materialFactor: "0.5" })

    expect((await loadActiveRunRecord())?.materialFactor).toBe(1)
  })
})

// Feature 016 T004 (research R12; FR-031): the snapshot knows the new enemy types. A snapshot with
// an unknown type (the removed caster) is discarded, not migrated.
describe("ActiveRunRecordV1 enemy snapshots (feature 016)", () => {
  const enemy = (overrides: Partial<EnemySnapshot> = {}): EnemySnapshot => ({
    archetypeId: "grunt",
    isElite: false,
    x: 10,
    y: 20,
    hp: 50,
    ...overrides,
  })
  const recordWithEnemies = (enemies: unknown[]): ActiveRunRecordV1 =>
    makeRecord({ snapshot: { ...makeSnapshot(), enemies: enemies as EnemySnapshot[] } })

  it("discards a record whose enemies hold an unknown type such as the caster", async () => {
    await storeRaw(recordWithEnemies([enemy(), { ...enemy(), archetypeId: "caster" }]))

    expect(await loadActiveRunRecord()).toBeNull()
    expect(await getRaw()).toBeNull()
  })

  it("discards a record whose enemy has no type or a type that is not a string", async () => {
    await storeRaw(recordWithEnemies([{ isElite: false, x: 1, y: 2, hp: 3 }]))
    expect(await loadActiveRunRecord()).toBeNull()

    await storeRaw(recordWithEnemies([{ ...enemy(), archetypeId: 7 }]))
    expect(await loadActiveRunRecord()).toBeNull()
  })

  it.each(ENEMY_ARCHETYPES)("accepts an enemy of type %s", async (archetypeId) => {
    const record = recordWithEnemies([enemy({ archetypeId })])
    await saveActiveRunRecord(record)

    expect(await loadActiveRunRecord()).toEqual(record)
  })

  it("round-trips a splitterCopy with its XP and gold share", async () => {
    const record = recordWithEnemies([
      enemy({ archetypeId: "splitterCopy", xpValue: 3, goldValue: 2 }),
    ])
    await saveActiveRunRecord(record)

    const loaded = await loadActiveRunRecord()
    expect(loaded).toEqual(record)
    expect(loaded?.snapshot?.enemies[0]).toMatchObject({ xpValue: 3, goldValue: 2 })
  })

  it("discards a record whose enemy has an XP or gold value that is not a finite number", async () => {
    await storeRaw(recordWithEnemies([enemy({ archetypeId: "splitterCopy", xpValue: NaN })]))
    expect(await loadActiveRunRecord()).toBeNull()

    await storeRaw(recordWithEnemies([{ ...enemy(), goldValue: "2" }]))
    expect(await loadActiveRunRecord()).toBeNull()
  })

  it("requires forcedEntryCount as a non-negative integer", async () => {
    const { forcedEntryCount: _removed, ...withoutCount } = makeSnapshot()
    await storeRaw(makeRecord({ snapshot: withoutCount as MidRunSnapshot }))
    expect(await loadActiveRunRecord()).toBeNull()

    for (const invalid of [-1, 1.5, "2", null]) {
      await storeRaw(
        makeRecord({ snapshot: { ...makeSnapshot(), forcedEntryCount: invalid as number } })
      )
      expect(await loadActiveRunRecord(), String(invalid)).toBeNull()
    }

    const valid = makeRecord({ snapshot: { ...makeSnapshot(), forcedEntryCount: 4 } })
    await saveActiveRunRecord(valid)
    expect((await loadActiveRunRecord())?.snapshot?.forcedEntryCount).toBe(4)
  })
})

describe("ActiveRunRecordV1 storage", () => {
  it("loads nothing when no record is stored", async () => {
    expect(await loadActiveRunRecord()).toBeNull()
  })

  // Feature 037 T003 (reason: FR-003): a chest claim names its piece, and so does its key.
  it("round-trips a running record with pending claims and confirmed keys", async () => {
    const record = makeRecord({
      pendingClaims: [
        { kind: "gear", index: 3, stageTimeMs: 2000 },
        { kind: "chest", index: 0, piece: 2, stageTimeMs: 5000 },
      ],
      confirmedClaimKeys: ["gear:0", "miniChest:1:0"],
    })

    await saveActiveRunRecord(record)

    expect(await loadActiveRunRecord()).toEqual(record)
  })

  it("round-trips an ending record with its end report", async () => {
    const record = makeRecord({
      status: "ending",
      pendingClaims: [{ kind: "miniChest", index: 1, piece: 0, stageTimeMs: 4000 }],
      pendingEnd: {
        requestId: "request-9",
        outcome: "death",
        stageTimeMs: 240_000,
        bossesKilled: 1,
        killGold: 120,
      },
    })

    await saveActiveRunRecord(record)

    const loaded = await loadActiveRunRecord()
    expect(loaded).toEqual(record)
    expect(loaded?.status).toBe("ending")
    expect(loaded?.pendingEnd?.requestId).toBe("request-9")
  })

  it("accepts a record with no snapshot yet (a run that has not sent a heartbeat)", async () => {
    const record = makeRecord({ snapshot: null })
    await saveActiveRunRecord(record)
    expect(await loadActiveRunRecord()).toEqual(record)
  })

  it("accepts an ending record whose end report was delivered but that still holds claims", async () => {
    const record = makeRecord({
      status: "ending",
      pendingClaims: [{ kind: "gear", index: 7, stageTimeMs: 3000 }],
      pendingEnd: null,
    })
    await saveActiveRunRecord(record)
    expect(await loadActiveRunRecord()).toEqual(record)
  })

  it("accepts a snapshot saved before feature 011, without the stoneDrops and effects streams", async () => {
    const snapshot = makeSnapshot()
    const { stoneDrops: _stones, effects: _effects, ...oldStreams } = snapshot.rngState
    await storeRaw(makeRecord({ snapshot: { ...snapshot, rngState: oldStreams } }))

    expect((await loadActiveRunRecord())?.snapshot?.rngState).toEqual(oldStreams)
  })

  // Feature 011 T017: pending stone and Purity claims must survive a reload (the claim check used
  // to accept only gear, elite and chest), and the new snapshot fields are optional.
  it("keeps pending stone and purity claims", async () => {
    const record = makeRecord({
      pendingClaims: [
        { kind: "stone", index: 0, stageTimeMs: 3000 },
        { kind: "purity", index: 1, stageTimeMs: 4000 },
      ],
      confirmedClaimKeys: ["stone:1"],
    })

    await saveActiveRunRecord(record)

    expect(await loadActiveRunRecord()).toEqual(record)
  })

  it("accepts a snapshot saved before 011, without the stone indices, and one that has them", async () => {
    const old = makeSnapshot()
    delete (old as Partial<MidRunSnapshot>).nextStoneDropIndex
    delete (old as Partial<MidRunSnapshot>).nextPurityDropIndex
    await storeRaw(makeRecord({ snapshot: old }))
    expect((await loadActiveRunRecord())?.snapshot).toEqual(old)

    const current = {
      ...makeSnapshot(),
      nextStoneDropIndex: 3,
      nextPurityDropIndex: 1,
      loot: [
        {
          type: "stone" as const,
          material: "enhancementStone" as const,
          x: 1,
          y: 2,
          dropIndex: 2,
          stageTimeMs: 4000,
        },
      ],
      // A pre-012 record carries the old stone fields; they stay valid and are read on restore.
      collectedLoot: { items: [], gold: 0, diamonds: 0, enhancementStones: 2, purityStones: 1 },
    }
    await storeRaw(makeRecord({ snapshot: current }))
    expect((await loadActiveRunRecord())?.snapshot).toEqual(current)
  })

  // Feature 012 T016 (plan review C1): a pending scroll claim survives a reload, and the scroll
  // counter and scroll drops in the snapshot are optional.
  it("keeps a pending scroll claim", async () => {
    const record = makeRecord({
      pendingClaims: [
        { kind: "scroll", index: 0, stageTimeMs: 3000 },
        { kind: "gear", index: 2, stageTimeMs: 4000 },
      ],
      confirmedClaimKeys: ["scroll:1"],
    })

    await saveActiveRunRecord(record)

    expect(await loadActiveRunRecord()).toEqual(record)
    expect((await loadActiveRunRecord())?.pendingClaims).toContainEqual({
      kind: "scroll",
      index: 0,
      stageTimeMs: 3000,
    })
  })

  // Feature 037 T003 (data-model.md "RunClaim"): two pieces of one chest are two claims.
  it("keeps pending chest piece claims with their pieces", async () => {
    const record = makeRecord({
      pendingClaims: [
        { kind: "chest", index: 1, piece: 0, stageTimeMs: 600_000 },
        { kind: "chest", index: 1, piece: 4, stageTimeMs: 600_000 },
        { kind: "miniChest", index: 3, piece: 1, stageTimeMs: 250_000 },
      ],
    })

    await saveActiveRunRecord(record)

    expect((await loadActiveRunRecord())?.pendingClaims).toEqual(record.pendingClaims)
  })

  it("accepts a mid-run snapshot with and without nextScrollDropIndex", async () => {
    const old = makeSnapshot()
    delete (old as Partial<MidRunSnapshot>).nextScrollDropIndex
    await storeRaw(makeRecord({ snapshot: old }))
    expect((await loadActiveRunRecord())?.snapshot).toEqual(old)

    const current = {
      ...makeSnapshot(),
      nextScrollDropIndex: 5,
      loot: [{ type: "scroll" as const, x: 1, y: 2, dropIndex: 4, stageTimeMs: 6000 }],
      collectedLoot: { items: [], gold: 0, diamonds: 0, materials: { scroll_low: 2 } },
    }
    await storeRaw(makeRecord({ snapshot: current }))
    expect((await loadActiveRunRecord())?.snapshot).toEqual(current)
  })

  it("deletes a record whose scroll counter is not a whole number", async () => {
    await storeRaw(makeRecord({ snapshot: { ...makeSnapshot(), nextScrollDropIndex: -1 } }))

    expect(await loadActiveRunRecord()).toBeNull()
    expect(await getRaw()).toBeNull()
  })

  it("deletes a record whose stone indices are not whole numbers", async () => {
    await storeRaw(makeRecord({ snapshot: { ...makeSnapshot(), nextStoneDropIndex: -1 } }))

    expect(await loadActiveRunRecord()).toBeNull()
    expect(await getRaw()).toBeNull()
  })

  // Feature 015 T014 (data-model.md "Enemy snapshot and run snapshot"): the stage-time fields.
  it("accepts a snapshot at exactly the stage length (the last boss fight)", async () => {
    const record = makeRecord({ snapshot: { ...makeSnapshot(), stageTimeMs: 900_000 } })
    await storeRaw(record)
    expect(await loadActiveRunRecord()).toEqual(record)
  })

  it("round-trips a snapshot in a boss fight, with an end report on stage time", async () => {
    const snapshot: MidRunSnapshot = {
      ...makeSnapshot(),
      stageTimeMs: 300_000,
      phase: { kind: "bossFight", bossIndex: 1, arenaX: 1200, arenaY: -300 },
      bossIndex: 1,
      bossesKilled: 0,
      kills: 410,
      firedEventCount: 7,
      spawnedRegular: 900,
      nextMiniChestIndex: 3,
    }
    const record = makeRecord({
      status: "ending",
      snapshot,
      pendingClaims: [{ kind: "miniChest", index: 2, piece: 1, stageTimeMs: 240_000 }],
      pendingEnd: {
        requestId: "request-1",
        outcome: "victory",
        stageTimeMs: 900_000,
        bossesKilled: 3,
        killGold: 700,
      },
    })

    await saveActiveRunRecord(record)

    expect(await loadActiveRunRecord()).toEqual(record)
  })

  it("clears the record", async () => {
    await saveActiveRunRecord(makeRecord())

    await clearActiveRunRecord()

    expect(await getRaw()).toBeNull()
    expect(await loadActiveRunRecord()).toBeNull()
  })
})

describe("ActiveRunRecordV1 validator: an invalid record is deleted and nothing is resumed", () => {
  const damaged: Array<[string, () => unknown]> = [
    ["a non-object", () => "hello"],
    ["an unknown version", () => ({ ...makeRecord(), version: 2 })],
    ["no account id", () => ({ ...makeRecord(), accountId: undefined })],
    ["an empty run id", () => ({ ...makeRecord(), runId: "" })],
    ["no seed", () => ({ ...makeRecord(), seed: undefined })],
    ["an unknown status", () => ({ ...makeRecord(), status: "paused" })],
    ["pending claims that are not a list", () => ({ ...makeRecord(), pendingClaims: "none" })],
    [
      "a claim of an unknown kind",
      () => ({ ...makeRecord(), pendingClaims: [{ kind: "weapon", index: 0, stageTimeMs: 1000 }] }),
    ],
    [
      "a claim with a negative index",
      () => ({ ...makeRecord(), pendingClaims: [{ kind: "gear", index: -1, stageTimeMs: 1000 }] }),
    ],
    [
      "a claim with a fractional stage time",
      () => ({ ...makeRecord(), pendingClaims: [{ kind: "gear", index: 0, stageTimeMs: 1500.5 }] }),
    ],
    [
      "a claim of the removed elite kind",
      () => ({ ...makeRecord(), pendingClaims: [{ kind: "elite", index: 0, stageTimeMs: 1000 }] }),
    ],
    [
      "a claim with a wave instead of a stage time",
      () => ({ ...makeRecord(), pendingClaims: [{ kind: "gear", index: 0, wave: 3 }] }),
    ],
    // Feature 037 T003: a chest claim needs its piece (an integer >= 0); no other claim has one.
    [
      "a chest claim without a piece",
      () => ({ ...makeRecord(), pendingClaims: [{ kind: "chest", index: 0, stageTimeMs: 1000 }] }),
    ],
    [
      "a mini chest claim without a piece",
      () => ({
        ...makeRecord(),
        pendingClaims: [{ kind: "miniChest", index: 0, stageTimeMs: 1000 }],
      }),
    ],
    [
      "a chest claim with a negative piece",
      () => ({
        ...makeRecord(),
        pendingClaims: [{ kind: "chest", index: 0, piece: -1, stageTimeMs: 1000 }],
      }),
    ],
    [
      "a chest claim with a fractional piece",
      () => ({
        ...makeRecord(),
        pendingClaims: [{ kind: "chest", index: 0, piece: 1.5, stageTimeMs: 1000 }],
      }),
    ],
    [
      "a chest claim with a piece that is not a number",
      () => ({
        ...makeRecord(),
        pendingClaims: [{ kind: "miniChest", index: 0, piece: "1", stageTimeMs: 1000 }],
      }),
    ],
    [
      "a gear claim with a piece",
      () => ({
        ...makeRecord(),
        pendingClaims: [{ kind: "gear", index: 0, piece: 0, stageTimeMs: 1000 }],
      }),
    ],
    [
      "an end report with a survived-waves count instead of a stage time",
      () => ({
        ...makeRecord({ status: "ending" }),
        pendingEnd: { requestId: "r", outcome: "death", survivedWaves: 3, killGold: 0 },
      }),
    ],
    [
      "an end report without bossesKilled",
      () => ({
        ...makeRecord({ status: "ending" }),
        pendingEnd: { requestId: "r", outcome: "death", stageTimeMs: 5000, killGold: 0 },
      }),
    ],
    [
      "an end report with more than three bosses killed",
      () => ({
        ...makeRecord({ status: "ending" }),
        pendingEnd: {
          requestId: "r",
          outcome: "victory",
          stageTimeMs: 5000,
          bossesKilled: 4,
          killGold: 0,
        },
      }),
    ],
    [
      "a snapshot with a wave and no stage time (a pre-015 record, FR-042)",
      () => {
        const { stageTimeMs: _omitted, ...rest } = makeSnapshot()
        return { ...makeRecord(), snapshot: { ...rest, currentWave: 4 } }
      },
    ],
    ...(
      [
        "stageTimeMs",
        "phase",
        "bossIndex",
        "bossesKilled",
        "kills",
        "firedEventCount",
        "spawnedRegular",
      ] as const
    ).map((field): [string, () => unknown] => [
      `a snapshot without ${field}`,
      () => {
        const { [field]: _omitted, ...rest } = makeSnapshot()
        return { ...makeRecord(), snapshot: rest }
      },
    ]),
    [
      "a snapshot with a stage time above the stage length (data-model: 0..L)",
      () => ({ ...makeRecord(), snapshot: { ...makeSnapshot(), stageTimeMs: 900_001 } }),
    ],
    [
      "a snapshot with a stage time above the length of its own stage",
      () => ({
        ...makeRecord(),
        snapshot: { ...makeSnapshot(), stageId: toStageId("stage_30"), stageTimeMs: 1_800_000 },
      }),
    ],
    [
      "a snapshot with a fractional stage time",
      () => ({ ...makeRecord(), snapshot: { ...makeSnapshot(), stageTimeMs: 10.5 } }),
    ],
    [
      "a snapshot with more than three bosses killed",
      () => ({ ...makeRecord(), snapshot: { ...makeSnapshot(), bossesKilled: 4 } }),
    ],
    [
      "a snapshot with an unknown phase kind",
      () => ({ ...makeRecord(), snapshot: { ...makeSnapshot(), phase: { kind: "paused" } } }),
    ],
    [
      "a boss-fight phase with boss index 0",
      () => ({
        ...makeRecord(),
        snapshot: {
          ...makeSnapshot(),
          phase: { kind: "bossFight", bossIndex: 0, arenaX: 1, arenaY: 2 },
        },
      }),
    ],
    [
      "a boss-fight phase with boss index 4",
      () => ({
        ...makeRecord(),
        snapshot: {
          ...makeSnapshot(),
          phase: { kind: "bossFight", bossIndex: 4, arenaX: 1, arenaY: 2 },
        },
      }),
    ],
    [
      "a boss-fight phase without a finite arena centre",
      () => ({
        ...makeRecord(),
        snapshot: {
          ...makeSnapshot(),
          phase: { kind: "bossFight", bossIndex: 1, arenaX: Number.NaN, arenaY: 2 },
        },
      }),
    ],
    [
      "confirmed keys that are not strings",
      () => ({ ...makeRecord(), confirmedClaimKeys: [1, 2] }),
    ],
    [
      "an end report with an unknown outcome",
      () => ({
        ...makeRecord({ status: "ending" }),
        pendingEnd: {
          requestId: "r",
          outcome: "quit",
          stageTimeMs: 1000,
          bossesKilled: 0,
          killGold: 0,
        },
      }),
    ],
    [
      "an end report with no request id",
      () => ({
        ...makeRecord({ status: "ending" }),
        pendingEnd: { outcome: "death", stageTimeMs: 1000, bossesKilled: 0, killGold: 0 },
      }),
    ],
    ["a snapshot that is not an object", () => ({ ...makeRecord(), snapshot: 5 })],
    [
      "a snapshot without rngState",
      () => {
        const { rngState: _omitted, ...withoutRng } = makeSnapshot()
        return { ...makeRecord(), snapshot: withoutRng }
      },
    ],
    [
      "a snapshot with an incomplete rngState",
      () => {
        const snapshot = makeSnapshot()
        const [firstStream] = Object.keys(snapshot.rngState)
        const incomplete = { ...snapshot.rngState } as Record<string, unknown>
        delete incomplete[firstStream]
        return { ...makeRecord(), snapshot: { ...snapshot, rngState: incomplete } }
      },
    ],
    [
      "a snapshot without nextGearDropIndex",
      () => {
        const { nextGearDropIndex: _omitted, ...rest } = makeSnapshot()
        return { ...makeRecord(), snapshot: rest }
      },
    ],
    [
      "a snapshot without nextMiniChestIndex",
      () => {
        const { nextMiniChestIndex: _omitted, ...rest } = makeSnapshot()
        return { ...makeRecord(), snapshot: rest }
      },
    ],
    [
      "a snapshot without nextChestIndex",
      () => {
        const { nextChestIndex: _omitted, ...rest } = makeSnapshot()
        return { ...makeRecord(), snapshot: rest }
      },
    ],
    [
      "a snapshot with a negative drop counter",
      () => ({ ...makeRecord(), snapshot: { ...makeSnapshot(), nextChestIndex: -1 } }),
    ],
  ]

  it.each(damaged)("deletes the record with %s", async (_label, build) => {
    await storeRaw(build())

    expect(await loadActiveRunRecord()).toBeNull()
    expect(await getRaw()).toBeNull()
  })

  it("deletes a record that is not JSON", async () => {
    await setRaw("NOT_JSON{")

    expect(await loadActiveRunRecord()).toBeNull()
    expect(await getRaw()).toBeNull()
  })
})

// Feature 038 T001 (research R2, R8): the record carries the server's loadout and the XP share. A
// malformed new field is dropped, never the record (pending claims live there).
const makeLoadout = (): HeroLoadout => ({
  heroId: "warrior",
  stats: {
    atk: 10,
    hp: 100,
    def: 1,
    moveSpeed: 220,
    attackSpeed: 1,
    critChance: 0.05,
    critDmg: 1.5,
    pickupRadius: 80,
  },
  inventory: [{ id: "item-1" } as never],
  equipped: { weapon: "item-1" } as HeroLoadout["equipped"],
  effects: { lifesteal: 0, freezeChance: 0, goldBonus: 0.1, skillCooldownReduction: 0 },
})

describe("isHeroLoadout", () => {
  it("accepts a full loadout", () => {
    expect(isHeroLoadout(makeLoadout())).toBe(true)
  })

  it("rejects non-objects", () => {
    expect(isHeroLoadout(null)).toBe(false)
    expect(isHeroLoadout("x")).toBe(false)
    expect(isHeroLoadout({})).toBe(false)
  })

  it("rejects an empty hero id", () => {
    expect(isHeroLoadout({ ...makeLoadout(), heroId: "" })).toBe(false)
  })

  it("rejects empty stats", () => {
    expect(isHeroLoadout({ ...makeLoadout(), stats: {} })).toBe(false)
  })

  it.each(STAT_KEYS.map((key) => [key]))("rejects stats missing %s", (key) => {
    const loadout = makeLoadout()
    const stats: Record<string, unknown> = { ...loadout.stats }
    delete stats[key]
    expect(isHeroLoadout({ ...loadout, stats })).toBe(false)
  })

  it("rejects a non-finite stat", () => {
    const loadout = makeLoadout()
    expect(isHeroLoadout({ ...loadout, stats: { ...loadout.stats, atk: null } })).toBe(false)
  })

  it("rejects an inventory that is not an array of items with a string id", () => {
    expect(isHeroLoadout({ ...makeLoadout(), inventory: {} })).toBe(false)
    expect(isHeroLoadout({ ...makeLoadout(), inventory: [{ id: 3 }] })).toBe(false)
    expect(isHeroLoadout({ ...makeLoadout(), inventory: [null] })).toBe(false)
  })

  it("rejects equipped values that are not strings", () => {
    expect(isHeroLoadout({ ...makeLoadout(), equipped: { weapon: 1 } })).toBe(false)
    expect(isHeroLoadout({ ...makeLoadout(), equipped: null })).toBe(false)
  })

  it("rejects empty effects and a missing effect key", () => {
    expect(isHeroLoadout({ ...makeLoadout(), effects: {} })).toBe(false)
    const { goldBonus: _omitted, ...rest } = makeLoadout().effects
    expect(isHeroLoadout({ ...makeLoadout(), effects: rest })).toBe(false)
  })
})

describe("ActiveRunRecordV1 loadout and xpFactor (feature 038)", () => {
  it("round-trips both fields", async () => {
    await saveActiveRunRecord(makeRecord({ loadout: makeLoadout(), xpFactor: 0.5 }))

    const loaded = await loadActiveRunRecord()

    expect(loaded?.loadout).toEqual(makeLoadout())
    expect(loaded?.xpFactor).toBe(0.5)
  })

  it("keeps a record without them", async () => {
    await storeRaw(makeRecord())

    const loaded = await loadActiveRunRecord()

    expect(loaded).not.toBeNull()
    expect(loaded?.loadout).toBeUndefined()
    expect(loaded?.xpFactor).toBeUndefined()
  })

  // A pending claim in the record, so a version that cleared the claims would fail.
  const pendingClaims: ActiveRunRecordV1["pendingClaims"] = [
    { kind: "gear", index: 3, stageTimeMs: 4000 },
  ]

  it("drops a malformed loadout and keeps the record and its claims", async () => {
    await storeRaw({
      ...makeRecord({ pendingClaims }),
      loadout: { ...makeLoadout(), stats: {} },
    })

    const loaded = await loadActiveRunRecord()

    expect(loaded).not.toBeNull()
    expect(loaded?.loadout).toBeUndefined()
    expect(loaded?.runId).toBe("run-1")
    expect(loaded?.pendingClaims).toEqual(pendingClaims)
  })

  it.each([[0], [-1], [1.5], [null], ["1"], [Number.NaN]])(
    "drops xpFactor %s and keeps the record and its claims",
    async (xpFactor) => {
      await storeRaw({ ...makeRecord({ pendingClaims }), xpFactor })

      const loaded = await loadActiveRunRecord()

      expect(loaded).not.toBeNull()
      expect(loaded?.xpFactor).toBeUndefined()
      expect(loaded?.pendingClaims).toEqual(pendingClaims)
    }
  )

  it("accepts xpFactor 1 and 0.1", async () => {
    await storeRaw({ ...makeRecord(), xpFactor: 1 })
    expect((await loadActiveRunRecord())?.xpFactor).toBe(1)
    await storeRaw({ ...makeRecord(), xpFactor: 0.1 })
    expect((await loadActiveRunRecord())?.xpFactor).toBe(0.1)
  })

  it("still loads a snapshot with null or malformed new fields (never checked by the guards)", async () => {
    const enemy = {
      archetypeId: ENEMY_ARCHETYPES[0],
      isElite: false,
      x: 1,
      y: 2,
      hp: 5,
      maxHp: null,
    }
    await storeRaw({
      ...makeRecord(),
      snapshot: {
        ...makeSnapshot(),
        specialCooldownMs: null,
        activeCooldowns: "x",
        enemies: [enemy],
      },
    })

    const loaded = await loadActiveRunRecord()

    expect(loaded).not.toBeNull()
    expect(loaded?.snapshot?.enemies).toHaveLength(1)
  })
})
