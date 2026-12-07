import { randomUUID } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { and, eq } from "drizzle-orm"
import type { Test } from "supertest"
import { loadoutEffects } from "../src/runs/loadout-effects"
import { AccessTokensService } from "../src/auth/access-tokens.service"
import { DEV_TOOLS_FLAG } from "../src/common/dev-tools-flag"
import { items, ledgerEntries, playerStates, reviewFlags, runClaims, runs } from "../src/db/schema"
import { createMovableClock } from "./helpers/fixtures"
import { assertLedgerBalanced } from "./helpers/ledger"
import { markNormalWon } from "./helpers/normalWins"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import { createItem } from "@/data/itemFactory"
import { getItemBase } from "@/data/items.catalog"
import {
  chestItems,
  chestMaterials,
  chestPieces,
  rollChestByIdentity,
  rollChestLoot,
  rollGearDrop,
  rollMiniChestLoot,
} from "@/data/loot.rules"
import type { ChestPiece, ChestRoll } from "@/data/loot.rules"
import { addMaterials } from "@/data/materials.rules"
import { gearRarityOdds } from "@/data/gearRarity.rules"
import { rollScrollRank } from "@/data/materialDrops.rules"
import { applyGoldBonus } from "@/data/itemOptions.rules"
import { createRng, deriveSeed } from "@/data/rng"
import {
  MAX_STAGE_TIME_MS,
  maxGearDrops,
  maxMiniChests,
  maxPurityDrops,
  maxScrollDrops,
  maxStageTimeFor,
  maxStoneDrops,
} from "@/data/runLimits"
import { STAGE_LENGTH_MS, bossTimesMs, bossesReachedBy, stageNumberOf } from "@/data/stages.config"
import { miniBossesBy, stageTimeline } from "@/data/timeline.rules"
import type {
  ApiErrorBody,
  PlayerStateDto,
  RunClaim,
  RunClaimResponse,
  RunResultDto,
  StartRunResponse,
} from "@/types/api"
import { toItemId, toStageId } from "@/types/ids"
import type { EquipSlot } from "@/types/item"
import type { Difficulty } from "@/types/stages"

// Feature 007 T030 (contracts/player-api.md "POST /runs/:runId/claims", research R3, R5, R6):
// the server decides what a drop contains and whether the run could have made it. Feature 015
// T015 (contracts/api.md, research R7): rewritten on stage time, because waves no longer exist.
// The wave rules (wave beyond the stage, wave not reachable, no elite in the wave, no boss in the
// wave, chests over bosses per wave) are replaced by the stage-time rules (beyond the stage, not
// reachable, chest index over the bosses reached, mini-boss chest index over miniBossesBy); the
// elite claim kind is replaced by the miniChest kind.

const START = new Date("2026-10-15T10:00:00.000Z")
const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"
const OTHER_DEVICE_KEY = "6f1d7a52-3c0b-4a58-8b8e-0d2f4c6a8e10"
const STAGE_1 = toStageId("stage_1")
const STAGE_41 = toStageId("stage_41")
const STAGE_5 = toStageId("stage_5")
const STAGE_20 = toStageId("stage_20")
const STAGE_21 = toStageId("stage_21")

/** The rank the server draws for a kill scroll: the run's seed, the claim index and the stage. */
const scrollRankOf = (seed: string, index: number, stageId = STAGE_1) =>
  rollScrollRank(createRng(deriveSeed(seed, `scroll:${index}`)).next, stageNumberOf(stageId))

/**
 * The chest the server rolls for a seed: the run's stage and stored material factor. Chest index k
 * is boss k + 1's chest (feature 015, research R6). Feature 026: `rollChestLoot(boss, rng, factor,
 * stage)` (reason: "chests hold 1-3 drops, rolled with the run's material factor").
 */
const chestRoll = (seed: string, stageId = STAGE_1, factor = 1, index = 0) =>
  rollChestLoot(
    index + 1,
    createRng(deriveSeed(seed, `chest:${index}`)).next,
    factor,
    stageNumberOf(stageId)
  )

/** The small chest the server rolls for a mini-boss that started at `stageTimeMs`. */
const miniChestRoll = (
  seed: string,
  stageTimeMs: number,
  index = 0,
  stageId = STAGE_1,
  factor = 1
) =>
  rollMiniChestLoot(
    stageTimeMs,
    createRng(deriveSeed(seed, `miniChest:${index}`)).next,
    factor,
    stageNumberOf(stageId)
  )

/** The first scroll rank in a chest roll, or null (a chest can hold two scrolls, feature 026). */
const chestScrollRank = (roll: ChestRoll): string | null => {
  const key = Object.keys(chestMaterials(roll)).find((material) => material.startsWith("scroll_"))
  return key === undefined ? null : key.slice("scroll_".length)
}

/** The first seed (from a counter) for which `accept` holds. */
const findSeed = (accept: (seed: string) => boolean, limit = 400_000): string => {
  for (let candidate = 1; candidate < limit; candidate++) {
    const seed = candidate.toString(16).padStart(32, "0")
    if (accept(seed)) return seed
  }
  throw new Error("no seed found")
}

/** A run seed whose first chest holds an item with drop options (feature 014). */
const seedWithDropOptions = (stageId = STAGE_1): string =>
  findSeed((seed) => chestItems(chestRoll(seed, stageId)).some((item) => item.dropOptions))

/** A run seed whose first chest (boss 1) holds exactly `gearPieces` gear pieces (feature 026). */
const seedWithChestGear = (gearPieces: number, stageId = STAGE_1): string =>
  findSeed((seed) => chestItems(chestRoll(seed, stageId)).length === gearPieces)

/**
 * A run seed whose first small chest, rolled at `stageTimeMs`, holds a gear piece and at least one
 * material (feature 026: every small chest holds gear; a second drop may be a material).
 */
const seedWithMiniChestMaterial = (stageTimeMs: number, stageId = STAGE_1): string =>
  findSeed((seed) => {
    const roll = miniChestRoll(seed, stageTimeMs, 0, stageId)
    return Object.keys(chestMaterials(roll)).length > 0
  })

/**
 * A run seed whose kill gear drop `gear:0` is Rare on stage 20 (feature 026: a stage-1 roll can never
 * be Rare, so a claim that used the wrong stage would show) and carries a level above 0.
 */
const seedWithRareUpgradedKillGear = (stageNumber: number): string => {
  for (let candidate = 1; candidate < 200_000; candidate++) {
    const seed = candidate.toString(16).padStart(32, "0")
    const roll = rollGearDrop(createRng(deriveSeed(seed, "gear:0")).next, stageNumber)
    if (roll.rarity === "rare" && roll.level > 0) return seed
  }
  throw new Error("no seed found")
}

// These tests send 60 to 300 requests in a row; a loaded machine needs more than the default 5 s.
const RATE_LIMIT_TEST_TIMEOUT_MS = 60_000

describe("POST /runs/:runId/claims", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>
  let session: TestSession
  const usedAccounts: string[] = []

  const open = async (devTools = false): Promise<void> => {
    time = createMovableClock(START)
    testApp = await createTestApp({
      clock: time.clock,
      overrides: [{ token: DEV_TOOLS_FLAG, value: devTools }],
    })
    usedAccounts.length = 0
    runStartedAtMs = START.getTime()
    session = await newSession()
  }

  beforeEach(async () => {
    await open()
  })

  afterEach(async () => {
    for (const accountId of usedAccounts) await assertLedgerBalanced(testApp.db, accountId)
    await testApp.close()
  })

  const newSession = async (): Promise<TestSession> => {
    const created = await testApp.createSession("guest")
    usedAccounts.push(created.accountId)
    return created
  }

  // The access token lives 10 minutes of the test clock, which these tests move by hours.
  const authorized = (request: Test, who: TestSession, deviceKey?: string): Test => {
    const { token } = testApp.app
      .get(AccessTokensService)
      .issue({ accountId: who.accountId, sessionId: who.sessionId, kind: "guest" })
    request.set("Authorization", `Bearer ${token}`)
    if (deviceKey !== undefined) request.set("X-Device-Key", deviceKey)
    return request
  }

  const unlockAllStages = async (): Promise<void> => {
    await testApp.db
      .update(playerStates)
      .set({
        unlockedStages: [
          "stage_1",
          "stage_2",
          "stage_3",
          "stage_4",
          "stage_5",
          "stage_11",
          "stage_20",
          "stage_21",
          "stage_41",
        ].map(toStageId),
      })
      .where(eq(playerStates.accountId, session.accountId))
  }

  // When the latest run started, on the test clock: the stage time a claim can name is bound to
  // the wall time since then.
  let runStartedAtMs = START.getTime()

  const startRun = async (
    options: {
      stageId?: ReturnType<typeof toStageId>
      difficulty?: Difficulty
      dev?: boolean
      who?: TestSession
    } = {}
  ): Promise<StartRunResponse> => {
    const response = await authorized(
      testApp.http.post("/runs").send({
        requestId: randomUUID(),
        stageId: options.stageId ?? STAGE_1,
        difficulty: options.difficulty ?? "normal",
        ...(options.dev ? { dev: true } : {}),
      }),
      options.who ?? session,
      DEVICE_KEY
    )
    expect(response.status, JSON.stringify(response.body)).toBe(201)
    runStartedAtMs = time.clock().getTime()
    return response.body as StartRunResponse
  }

  const claim = (
    runId: string,
    body: unknown,
    options: { who?: TestSession; deviceKey?: string | null } = {}
  ): Test =>
    authorized(
      testApp.http.post(`/runs/${runId}/claims`).send(body as object),
      options.who ?? session,
      options.deviceKey === null ? undefined : (options.deviceKey ?? DEVICE_KEY)
    )

  const granted = async (runId: string, body: RunClaim): Promise<RunClaimResponse> => {
    const response = await claim(runId, body)
    expect(response.status, JSON.stringify(response.body)).toBe(200)
    return response.body as RunClaimResponse
  }

  /** The pieces of a run's chest, from its stored seed, stage and factor (feature 037). */
  const chestPiecesOf = async (
    runId: string,
    chest: { kind: "chest" | "miniChest"; index: number; stageTimeMs: number }
  ): Promise<ChestPiece[]> => {
    const [row] = await testApp.db.select().from(runs).where(eq(runs.id, runId))
    return chestPieces(
      chest.kind === "chest"
        ? chestRoll(row.seed, row.stageId, row.materialFactor, chest.index)
        : miniChestRoll(row.seed, chest.stageTimeMs, chest.index, row.stageId, row.materialFactor)
    )
  }

  /**
   * Claims every piece of a chest in order and adds the grants up (feature 037 T002, reason:
   * FR-007, a chest is granted piece by piece; the whole-chest claim is gone). The sum is what a
   * whole-chest claim answered before; `repeat` is true only when every piece was a repeat.
   */
  const grantedChest = async (
    runId: string,
    chest: { kind: "chest" | "miniChest"; index: number; stageTimeMs: number }
  ): Promise<RunClaimResponse & { pieces: RunClaimResponse[] }> => {
    const pieces: RunClaimResponse[] = []
    const count = (await chestPiecesOf(runId, chest)).length
    for (let piece = 0; piece < count; piece++) {
      pieces.push(await granted(runId, { ...chest, piece }))
    }
    return {
      items: pieces.flatMap((body) => body.items),
      gold: pieces.reduce((total, body) => total + body.gold, 0),
      diamonds: pieces.reduce((total, body) => total + body.diamonds, 0),
      materials: pieces.reduce<RunClaimResponse["materials"]>(
        (total, body) => addMaterials(total, body.materials),
        {}
      ),
      repeat: pieces.every((body) => body.repeat),
      pieces,
    }
  }

  const stateOf = async (who: TestSession = session): Promise<PlayerStateDto> => {
    const response = await authorized(testApp.http.get("/player/state"), who, DEVICE_KEY)
    expect(response.status).toBe(200)
    return response.body as PlayerStateDto
  }

  const errorOf = (response: { body: unknown }): ApiErrorBody => response.body as ApiErrorBody

  const flagsOf = (who: TestSession = session) =>
    testApp.db.select().from(reviewFlags).where(eq(reviewFlags.accountId, who.accountId))

  const ledgerOf = (who: TestSession = session) =>
    testApp.db.select().from(ledgerEntries).where(eq(ledgerEntries.accountId, who.accountId))

  const itemsOf = (who: TestSession = session) =>
    testApp.db.select().from(items).where(eq(items.accountId, who.accountId))

  const claimRows = (runId: string) =>
    testApp.db.select().from(runClaims).where(eq(runClaims.runId, runId))

  /** Moves the clock to `elapsedMs` of server time since the latest run started. */
  const advanceTo = (elapsedMs: number) => time.set(new Date(runStartedAtMs + Math.ceil(elapsedMs)))

  const endRunDirectly = (
    runId: string,
    options: { endedAt: Date; stageTimeMs: number; outcome?: "victory" | "death" | "surrender" }
  ) => {
    const outcome = options.outcome ?? "death"
    const result: RunResultDto = {
      outcome,
      stageTimeMs: options.stageTimeMs,
      bossesKilled: 0,
      heroXp: 0,
      xpFactor: 1,
      killGold: 0,
      passivePointsEarned: 0,
      levelBefore: 1,
      levelAfter: 1,
      newlyUnlockedStageIds: [],
      loot: { items: [], gold: 0, diamonds: 0, materials: {} },
      capped: false,
    }
    return testApp.db
      .update(runs)
      .set({ status: "ended", endReason: outcome, endedAt: options.endedAt, result })
      .where(eq(runs.id, runId))
  }

  /** Asserts the claim was refused and left no grant, only a review flag. */
  const expectRefused = async (
    runId: string,
    body: RunClaim,
    reason: "claim_rule" | "claim_over_limit" | null
  ): Promise<void> => {
    const before = await stateOf()
    const ledgerBefore = (await ledgerOf()).length
    const itemsBefore = (await itemsOf()).length
    const claimsBefore = (await claimRows(runId)).length
    const flagsBefore = (await flagsOf()).length

    const response = await claim(runId, body)

    expect(response.status, JSON.stringify(response.body)).toBe(409)
    expect(errorOf(response).code).toBe("CLAIM_REFUSED")
    expect(await ledgerOf()).toHaveLength(ledgerBefore)
    expect(await itemsOf()).toHaveLength(itemsBefore)
    expect(await claimRows(runId)).toHaveLength(claimsBefore)
    expect((await stateOf()).version).toBe(before.version)
    const flags = await flagsOf()
    // A dev run is refused without a review flag (`reason` null).
    if (reason === null) {
      expect(flags).toHaveLength(flagsBefore)
      return
    }
    expect(flags).toHaveLength(flagsBefore + 1)
    expect(flags[flags.length - 1]).toMatchObject({
      accountId: session.accountId,
      runId,
      reason,
    })
    expect(flags[flags.length - 1].details).toMatchObject({ claim: body })
  }

  /** A refusal as above, plus the rule and limits the review flag records (feature 013 T013). */
  const expectRefusedBy = async (
    runId: string,
    body: RunClaim,
    reason: "claim_rule" | "claim_over_limit",
    rule: string,
    limits: Record<string, number>
  ): Promise<void> => {
    await expectRefused(runId, body, reason)
    const flags = await flagsOf()
    expect(flags[flags.length - 1].details).toMatchObject({ rule, limits })
  }

  describe("what a claim grants", () => {
    it("grants the regular drop that the seed gives for its index", async () => {
      const run = await startRun()
      const before = await stateOf()
      const expected = rollGearDrop(createRng(deriveSeed(run.seed, "gear:2")).next, 1)

      const body = await granted(run.runId, { kind: "gear", index: 2, stageTimeMs: 0 })

      expect(body).toMatchObject({ gold: 0, diamonds: 0, repeat: false })
      expect(body.items).toHaveLength(1)
      const [item] = body.items
      expect(item).toEqual(createItem({ id: item.id, ...expected }))
      expect(item.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
      const [row] = await itemsOf()
      expect(row).toMatchObject({
        id: item.id,
        accountId: session.accountId,
        baseId: expected.baseId,
        rarity: expected.rarity, // feature 026: unlock bands, the shared roll's rarity
        level: expected.level, // feature 026: the shared roll's level (0-5)
        equippedHeroId: null,
        source: "gear_drop",
      })
      const after = await stateOf()
      expect(after.inventory.map((owned) => owned.id)).toEqual([item.id])
      expect(after.version).toBe(before.version + 1)
      expect(after.hasProgress).toBe(true)
      const ledger = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
      expect(ledger).toHaveLength(1)
      expect(ledger[0]).toMatchObject({
        itemId: item.id,
        itemChange: "created",
        runId: run.runId,
        goldDelta: 0,
        diamondsDelta: 0,
      })
      expect(ledger[0].details).toMatchObject({
        kind: "gear",
        index: 2,
        stageTimeMs: 0,
        level: expected.level, // feature 026: the ledger row names the level
      })
      expect(await claimRows(run.runId)).toMatchObject([
        {
          kind: "gear",
          claimKey: 2,
          stageTimeMs: 0,
          granted: { itemIds: [item.id], gold: 0, diamonds: 0 },
        },
      ])
    })

    it("grants the small chest that the seed gives for its index, rolled at its stage time", async () => {
      const seed = seedWithMiniChestMaterial(200_000)
      const run = await startRun()
      await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
      advanceTo(200_000)
      const expected = miniChestRoll(seed, 200_000)
      expect(chestItems(expected).length).toBeGreaterThanOrEqual(1)
      expect(Object.keys(chestMaterials(expected)).length).toBeGreaterThan(0)
      const before = await stateOf()

      // Feature 037 (reason: FR-007): the chest is claimed piece by piece; the sum is the chest.
      const body = await grantedChest(run.runId, {
        kind: "miniChest",
        index: 0,
        stageTimeMs: 200_000,
      })

      expect(body.repeat).toBe(false)
      expect(body.gold).toBe(expected.gold)
      expect(body.diamonds).toBe(expected.diamonds)
      expect(body.materials).toEqual(chestMaterials(expected))
      expect(body.items).toHaveLength(chestItems(expected).length)
      body.items.forEach((item, position) => {
        expect(item).toEqual(createItem({ id: item.id, ...chestItems(expected)[position] }))
      })
      const after = await stateOf()
      expect(after.gold).toBe(before.gold + expected.gold)
      expect(after.diamonds).toBe(before.diamonds + expected.diamonds)
      for (const [material, count] of Object.entries(chestMaterials(expected))) {
        expect(after.materials[material as keyof typeof after.materials]).toBe(
          (before.materials[material as keyof typeof before.materials] ?? 0) + (count ?? 0)
        )
      }
      expect((await itemsOf()).every((row) => row.source === "chest")).toBe(true)
      const ledger = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
      expect(ledger.reduce((total, entry) => total + entry.goldDelta, 0)).toBe(expected.gold)
      expect(ledger[0].details).toMatchObject({ kind: "miniChest", index: 0, stageTimeMs: 200_000 })
      const rows = (await claimRows(run.runId)).sort((left, right) => left.piece - right.piece)
      expect(rows).toMatchObject(
        Array.from({ length: chestPieces(expected).length }, (_unused, piece) => ({
          kind: "miniChest",
          claimKey: 0,
          piece,
          stageTimeMs: 200_000,
        }))
      )
    })

    // feature 041 T003 (research R5, FR-015): the first mini-boss is at 3:00, so the early chest
    // is claimed at 180,000 ms (60,000 before)
    it("rolls a small chest at its own stage time: gold grows with it", async () => {
      const run = await startRun()
      advanceTo(STAGE_LENGTH_MS)

      const early = await grantedChest(run.runId, {
        kind: "miniChest",
        index: 0,
        stageTimeMs: 180_000,
      })
      const late = await grantedChest(run.runId, {
        kind: "miniChest",
        index: 1,
        stageTimeMs: STAGE_LENGTH_MS,
      })

      expect(early.gold).toBe(miniChestRoll(run.seed, 180_000, 0).gold)
      expect(late.gold).toBe(miniChestRoll(run.seed, STAGE_LENGTH_MS, 1).gold)
    })

    it("keeps the gear and the small chest streams apart: the same index gives different claims", async () => {
      const run = await startRun()
      advanceTo(200_000)

      const gear = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 200_000 })
      const mini = await grantedChest(run.runId, {
        kind: "miniChest",
        index: 0,
        stageTimeMs: 200_000,
      })

      // feature 026: unlock bands, the rarity is the shared roll's for the same seed and index
      expect(gear.items[0].rarity).toBe(
        rollGearDrop(createRng(deriveSeed(run.seed, "gear:0")).next, 1).rarity
      )
      expect(gear.items[0].baseId).not.toBeUndefined()
      expect(mini.repeat).toBe(false)
      // Feature 037: one row for the gear drop and one per piece of the small chest.
      expect(await claimRows(run.runId)).toHaveLength(1 + mini.pieces.length)
    })

    // Feature 013 T008 (FR-008, FR-010, FR-011, research R3, R4): the rarity follows the run's stage.
    describe("rarity bands and chest gear (feature 013, 026)", () => {
      const setSeed = (runId: string, seed: string) =>
        testApp.db.update(runs).set({ seed }).where(eq(runs.id, runId))

      it("grants the rarity and level rollGearDrop gives on a stage-20 run for a regular claim", async () => {
        await unlockAllStages()
        // feature 026: a fixed seed whose stage-20 roll is Rare (never possible on stage 1) and +N.
        const seed = seedWithRareUpgradedKillGear(20)
        const run = await startRun({ stageId: STAGE_20 })
        await setSeed(run.runId, seed)
        const expected = rollGearDrop(createRng(deriveSeed(seed, "gear:0")).next, 20)
        expect(expected.rarity).toBe("rare")
        expect(rollGearDrop(createRng(deriveSeed(seed, "gear:0")).next, 1).rarity).not.toBe("rare")

        const body = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })

        expect(body.items[0]).toEqual(createItem({ id: body.items[0].id, ...expected }))
        expect(body.items[0].rarity).toBe("rare")
        expect(body.items[0].level).toBe(expected.level)
        expect(body.items[0].level).toBeGreaterThan(0)
      })

      it("grants the item the small chest roll gives on a stage-20 run", async () => {
        await unlockAllStages()
        const run = await startRun({ stageId: STAGE_20 })
        advanceTo(200_000)
        // gear is the same at every material factor (replay rule), so the roll at factor 1 names it
        const expected = miniChestRoll(run.seed, 200_000, 0, STAGE_20)

        const body = await grantedChest(run.runId, {
          kind: "miniChest",
          index: 0,
          stageTimeMs: 200_000,
        })

        expect(body.items.length).toBeGreaterThanOrEqual(1)
        expect(body.items).toHaveLength(chestItems(expected).length)
        body.items.forEach((item, position) => {
          expect(item).toEqual(createItem({ id: item.id, ...chestItems(expected)[position] }))
        })
      })

      it.each([1, 2])(
        "grants exactly the items of the chest roll (%i gear pieces)",
        async (gearPieces) => {
          await unlockAllStages()
          const seed = seedWithChestGear(gearPieces, STAGE_20)
          const run = await startRun({ stageId: STAGE_20 })
          await setSeed(run.runId, seed)
          advanceTo(300_000)
          // gear is the same at every material factor (replay rule), so the roll at factor 1
          // names the pieces even though this run has a low factor (it is far below the frontier)
          const expected = chestRoll(seed, STAGE_20)
          expect(chestItems(expected)).toHaveLength(gearPieces)
          const before = await stateOf()

          const body = await grantedChest(run.runId, {
            kind: "chest",
            index: 0,
            stageTimeMs: 300_000,
          })

          expect(body.items).toHaveLength(gearPieces)
          body.items.forEach((item, position) => {
            expect(item).toEqual(createItem({ id: item.id, ...chestItems(expected)[position] }))
            // feature 026: unlock bands - the rarity is one the boss odds of stage 20 allow
            expect(gearRarityOdds("boss", 20)[item.rarity]).toBeGreaterThan(0)
          })
          expect(body.gold).toBe(expected.gold)
          expect(body.diamonds).toBe(expected.diamonds)
          const after = await stateOf()
          expect(after.gold).toBe(before.gold + expected.gold)
          expect(after.diamonds).toBe(before.diamonds + expected.diamonds)
        }
      )

      // Feature 014 T003 (FR-001, FR-005): a chest item with drop options is stored and returned
      // with exactly the rolled options, and the ledger's created entry lists them. A gear claim never
      // has them.
      it("grants a chest item with the drop options of the roll and lists them in the ledger", async () => {
        await unlockAllStages()
        const seed = seedWithDropOptions(STAGE_20)
        const run = await startRun({ stageId: STAGE_20 })
        // The seed search rolls at material factor 1, so the run uses it too (the chest rolls
        // the same gear at every factor; the factor only scales the material slots).
        await testApp.db.update(runs).set({ seed, materialFactor: 1 }).where(eq(runs.id, run.runId))
        advanceTo(300_000)
        const expected = chestItems(chestRoll(seed, STAGE_20)).find(
          (item) => item.dropOptions
        )?.dropOptions

        const body = await grantedChest(run.runId, {
          kind: "chest",
          index: 0,
          stageTimeMs: 300_000,
        })

        expect(expected?.length).toBeGreaterThan(0)
        const withOptions = body.items.find((item) => item.dropOptions)
        expect(withOptions?.dropOptions).toEqual(expected)
        const row = (await itemsOf()).find((candidate) => candidate.id === withOptions?.id)
        expect(row?.dropOptions).toEqual(expected)
        const created = (await ledgerOf()).find(
          (entry) => entry.itemChange === "created" && entry.itemId === withOptions?.id
        )
        expect(created?.details).toMatchObject({ dropOptions: expected })
      })

      // Feature 026 (FR-008, reason: "mini chest pieces roll drop options too"): a kill's gear claim
      // never has options; every gear piece of a small chest rolls them like a boss chest's.
      it("never gives a gear claim drop options; a small chest's pieces carry the roll's", async () => {
        await unlockAllStages()
        const seed = findSeed((candidate) =>
          chestItems(miniChestRoll(candidate, 200_000, 0, STAGE_20)).some(
            (item) => item.dropOptions
          )
        )
        const run = await startRun({ stageId: STAGE_20 })
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
        advanceTo(200_000)
        const expected = chestItems(miniChestRoll(seed, 200_000, 0, STAGE_20))

        const gear = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 120_000 })
        const mini = await grantedChest(run.runId, {
          kind: "miniChest",
          index: 0,
          stageTimeMs: 200_000,
        })

        expect(mini.items).toHaveLength(expected.length)
        mini.items.forEach((item, position) => {
          expect(item.dropOptions).toEqual(expected[position].dropOptions)
        })
        expect(mini.items.some((item) => item.dropOptions !== undefined)).toBe(true)
        for (const item of gear.items) expect("dropOptions" in item).toBe(false)
        for (const row of await itemsOf()) {
          if (gear.items.some((item) => item.id === row.id)) expect(row.dropOptions).toEqual([])
        }
      })

      // Hard has 2.5x the kills but the stage's hard factor as the chance, so its limit is above
      // normal's: an index between the two limits is granted on hard and refused on normal, and
      // the hard limit itself refuses.
      const stageTimeMs = 300_000
      const normalLimit = maxGearDrops(STAGE_1, "normal", stageTimeMs)
      const hardLimit = maxGearDrops(STAGE_1, "hard", stageTimeMs)
      const between = Math.ceil(normalLimit)

      it("grants a hard run an index between the two limits and refuses the hard limit itself", async () => {
        expect(between).toBeLessThan(Math.ceil(hardLimit))
        expect(hardLimit).toBeGreaterThan(normalLimit)
        // Feature 042 (FR-004, research R1): a Hard start needs a Normal win on the stage.
        await markNormalWon(testApp.db, session.accountId, [STAGE_1])
        const run = await startRun({ difficulty: "hard" })
        advanceTo(stageTimeMs)

        expect(
          (await granted(run.runId, { kind: "gear", index: between, stageTimeMs })).repeat
        ).toBe(false)
        await expectRefused(
          run.runId,
          { kind: "gear", index: Math.ceil(hardLimit), stageTimeMs },
          "claim_over_limit"
        )
      })

      it("refuses the same index on a normal run", async () => {
        const run = await startRun()
        advanceTo(stageTimeMs)

        await expectRefused(
          run.runId,
          { kind: "gear", index: between, stageTimeMs },
          "claim_over_limit"
        )
      })
    })

    // Feature 011 T014 (research R4, US2 AC4): chest gold carries the loadout's goldBonus, applied
    // after the roll; the repeat answers the stored amount.
    it("grants the chest gold with the loadout's goldBonus, and a repeat answers the same", async () => {
      const run = await startRun()
      const [row] = await testApp.db.select().from(runs).where(eq(runs.id, run.runId))
      await testApp.db
        .update(runs)
        .set({ loadout: { ...row.loadout, effects: { ...loadoutEffects(row), goldBonus: 0.4 } } })
        .where(eq(runs.id, run.runId))
      advanceTo(300_000)
      const before = await stateOf()
      const expected = chestRoll(run.seed)
      const expectedGold = applyGoldBonus(expected.gold, 0.4)

      const body = await grantedChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })
      const repeat = await grantedChest(run.runId, {
        kind: "chest",
        index: 0,
        stageTimeMs: 300_000,
      })

      expect(body.gold).toBe(expectedGold)
      expect(body.diamonds).toBe(expected.diamonds)
      expect(repeat).toMatchObject({ repeat: true, gold: expectedGold })
      expect((await stateOf()).gold).toBe(before.gold + expectedGold)
      const ledger = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
      expect(ledger.reduce((total, entry) => total + entry.goldDelta, 0)).toBe(expectedGold)
    })

    // Feature 037 (reason: FR-007): "at once" became "piece by piece"; the pieces add up to the
    // whole chest, and each piece is its own grant (one state version each).
    it("grants the whole chest piece by piece: all its items, gold and diamonds", async () => {
      const run = await startRun()
      advanceTo(300_000)
      const before = await stateOf()
      const expected = chestRoll(run.seed)

      const body = await grantedChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })

      expect(body.repeat).toBe(false)
      expect(body.gold).toBe(expected.gold)
      expect(body.diamonds).toBe(expected.diamonds)
      expect(body.materials).toEqual(chestMaterials(expected)) // feature 012: the rank is the roll's
      expect(body.items).toHaveLength(chestItems(expected).length)
      body.items.forEach((item, position) => {
        expect(item).toEqual(createItem({ id: item.id, ...chestItems(expected)[position] }))
      })
      const after = await stateOf()
      expect(after.gold).toBe(before.gold + expected.gold)
      expect(after.diamonds).toBe(before.diamonds + expected.diamonds)
      expect(after.inventory).toHaveLength(chestItems(expected).length)
      expect(after.version).toBe(before.version + chestPieces(expected).length)
      expect((await itemsOf()).every((row) => row.source === "chest")).toBe(true)
      const ledger = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
      expect(ledger.filter((entry) => entry.itemChange === "created")).toHaveLength(
        chestItems(expected).length
      )
      expect(ledger.reduce((total, entry) => total + entry.goldDelta, 0)).toBe(expected.gold)
      expect(ledger.reduce((total, entry) => total + entry.diamondsDelta, 0)).toBe(
        expected.diamonds
      )
      expect(ledger.every((entry) => entry.runId === run.runId)).toBe(true)
    })

    // Feature 010 T009, rewritten for 012 T005 and T014 (reason: "rank now drawn, T014"): a boss
    // chest may hold a scroll of the rank its roll drew, granted in the same run_loot ledger entry
    // as the chest's gold and diamonds. T005's temporary scroll_low mapping is gone.
    describe("chest scrolls", () => {
      // The run's seed is made by the server; the test replaces it with one whose chest roll is known.
      // feature 026: a chest can hold two scrolls; the seeds below hold none, or exactly one
      const seedWithScroll = (wantScroll: boolean, rank?: string): string =>
        findSeed((seed) => {
          const materials = chestMaterials(chestRoll(seed, STAGE_41))
          const scrolls = Object.entries(materials).filter(([material]) =>
            material.startsWith("scroll_")
          )
          if (!wantScroll) return scrolls.length === 0
          return (
            scrolls.length === 1 &&
            scrolls[0][1] === 1 &&
            (rank === undefined || scrolls[0][0] === `scroll_${rank}`)
          )
        }, 100_000)

      const startStage41Run = async (seed: string): Promise<StartRunResponse> => {
        await unlockAllStages()
        const run = await startRun({ stageId: STAGE_41 })
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
        advanceTo(300_000)
        return run
      }

      // Feature 037 (reason: FR-002, FR-007): the scroll is a piece of its own, with its own
      // ledger entry; the gold and the diamonds are pieces of their own.
      it.each(["low", "medium", "high"] as const)(
        "grants the scroll_%s the roll drew as its own piece, with its own ledger entry",
        async (rank) => {
          const seed = seedWithScroll(true, rank)
          const run = await startStage41Run(seed)
          const expected = chestRoll(seed, STAGE_41)
          expect(chestScrollRank(expected)).toBe(rank)
          const material = `scroll_${rank}` as const
          const piece = chestPieces(expected).findIndex(
            (content) => content.kind === "material" && content.material === material
          )
          const before = await stateOf()

          const body = await granted(run.runId, {
            kind: "chest",
            index: 0,
            stageTimeMs: 300_000,
            piece,
          })

          expect(body).toEqual({
            items: [],
            gold: 0,
            diamonds: 0,
            materials: { [material]: 1 },
            repeat: false,
          })
          const after = await stateOf()
          expect(after.materials[material] ?? 0).toBe((before.materials[material] ?? 0) + 1)
          const entries = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
          expect(entries).toHaveLength(1)
          expect(entries[0]).toMatchObject({
            itemChange: null,
            goldDelta: 0,
            diamondsDelta: 0,
            details: { kind: "chest", index: 0, piece },
          })
          expect(entries[0].materialDeltas[material]).toBe(1)
          const [stored] = await claimRows(run.runId)
          expect(stored).toMatchObject({ piece, granted: { materials: { [material]: 1 } } })

          // The other pieces complete the chest: its materials, gold and diamonds.
          const whole = await grantedChest(run.runId, {
            kind: "chest",
            index: 0,
            stageTimeMs: 300_000,
          })
          expect(whole.materials).toEqual(chestMaterials(expected))
          expect(whole.gold).toBe(expected.gold)
          expect(whole.diamonds).toBe(expected.diamonds)
        }
      )

      it("rolls the first boss chest's scroll too (every boss chest is on the budget)", async () => {
        const seed = findSeed((probe) => chestScrollRank(chestRoll(probe)) !== null, 100_000)
        const run = await startRun()
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
        advanceTo(300_000)

        const body = await grantedChest(run.runId, {
          kind: "chest",
          index: 0,
          stageTimeMs: 300_000,
        })

        expect(body.materials).toEqual(chestMaterials(chestRoll(seed)))
        expect(Object.keys(body.materials).some((key) => key.startsWith("scroll_"))).toBe(true)
      })

      it("rolls with the run's stored factor: a chest that hit at 1 can miss at 0.1, never the reverse", async () => {
        let hitAtOneOnly = ""
        let hitAtTenth = 0
        for (let candidate = 1; candidate < 20_000; candidate++) {
          const probe = candidate.toString(16).padStart(32, "0")
          const atOne = chestScrollRank(chestRoll(probe, STAGE_1, 1))
          const atTenth = chestScrollRank(chestRoll(probe, STAGE_1, 0.1))
          if (atTenth !== null) {
            hitAtTenth++
            expect(atOne).not.toBeNull()
          }
          if (atOne !== null && atTenth === null && hitAtOneOnly === "") hitAtOneOnly = probe
        }
        expect(hitAtOneOnly).not.toBe("")
        expect(hitAtTenth).toBeGreaterThan(0)

        const run = await startRun()
        await testApp.db
          .update(runs)
          .set({ seed: hitAtOneOnly, materialFactor: 0.1 })
          .where(eq(runs.id, run.runId))
        advanceTo(300_000)

        const body = await grantedChest(run.runId, {
          kind: "chest",
          index: 0,
          stageTimeMs: 300_000,
        })

        expect(body.materials).toEqual(chestMaterials(chestRoll(hitAtOneOnly, STAGE_1, 0.1)))
        expect(Object.keys(body.materials).some((key) => key.startsWith("scroll_"))).toBe(false)
      })

      it("answers a repeat with the stored value and grants nothing more", async () => {
        const run = await startStage41Run(seedWithScroll(true))
        const first = await grantedChest(run.runId, {
          kind: "chest",
          index: 0,
          stageTimeMs: 300_000,
        })
        const stateAfterFirst = await stateOf()
        const ledgerCount = (await ledgerOf()).length

        const repeat = await grantedChest(run.runId, {
          kind: "chest",
          index: 0,
          stageTimeMs: 300_000,
        })

        expect(repeat.repeat).toBe(true)
        expect(repeat.materials).toEqual(first.materials)
        expect((await stateOf()).materials).toEqual(stateAfterFirst.materials)
        expect(await ledgerOf()).toHaveLength(ledgerCount)
      })

      it("grants no scroll when the seeded roll says none", async () => {
        const run = await startStage41Run(seedWithScroll(false))

        const body = await grantedChest(run.runId, {
          kind: "chest",
          index: 0,
          stageTimeMs: 300_000,
        })

        expect(Object.keys(body.materials).some((key) => key.startsWith("scroll_"))).toBe(false)
        expect(
          Object.keys((await stateOf()).materials).some((key) => key.startsWith("scroll_"))
        ).toBe(false)
      })

      // Feature 037: one piece stands for the chest (each piece is its own claim row).
      it("answers a repeat of a claim written before 012 (old counters only) with no materials", async () => {
        const run = await startStage41Run(seedWithScroll(true))
        const piece = { kind: "chest", index: 0, stageTimeMs: 300_000, piece: 0 } as const
        await granted(run.runId, piece)
        const [row] = await claimRows(run.runId)
        const { itemIds, gold, diamonds } = row.granted
        await testApp.db
          .update(runClaims)
          .set({
            granted: { itemIds, gold, diamonds, rareScrolls: 1, enhancementStones: 1 } as never,
          })
          .where(eq(runClaims.runId, run.runId))

        const repeat = await granted(run.runId, piece)

        expect(repeat.repeat).toBe(true)
        expect(repeat.materials).toEqual({})
      })

      it("grants no materials for gear claims", async () => {
        const run = await startRun()
        const body = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })
        expect(body.materials).toEqual({})
      })
    })

    // Feature 011 T016 (research R6, R7, contracts/player-api.md "claims"), moved to materials by
    // 012 T005: stone and purity claims grant one material each, with no roll; a boss chest may
    // hold one of each, drawn last.
    describe("stones", () => {
      it("grants 1 Enhancement Stone for a stone claim, with a run_loot ledger entry", async () => {
        const run = await startRun()
        advanceTo(120_000)
        const before = await stateOf()

        const body = await granted(run.runId, { kind: "stone", index: 0, stageTimeMs: 120_000 })

        expect(body).toEqual({
          items: [],
          gold: 0,
          diamonds: 0,
          materials: { enhancement_stone: 1 },
          repeat: false,
        })
        const after = await stateOf()
        expect(after.materials.enhancement_stone ?? 0).toBe(
          (before.materials.enhancement_stone ?? 0) + 1
        )
        expect(after.materials.purity_stone).toBe(before.materials.purity_stone)
        expect(after.version).toBe(before.version + 1)
        const entries = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
        expect(entries).toHaveLength(1)
        expect(entries[0]).toMatchObject({
          materialDeltas: { enhancement_stone: 1 },
          goldDelta: 0,
          runId: run.runId,
          details: { kind: "stone", index: 0, stageTimeMs: 120_000 },
        })
        const [stored] = await claimRows(run.runId)
        expect(stored.granted).toMatchObject({ itemIds: [], materials: { enhancement_stone: 1 } })
      })

      it("grants 1 Purity Stone for a purity claim", async () => {
        const run = await startRun()
        advanceTo(120_000)

        const body = await granted(run.runId, { kind: "purity", index: 0, stageTimeMs: 120_000 })

        expect(body).toEqual({
          items: [],
          gold: 0,
          diamonds: 0,
          materials: { purity_stone: 1 },
          repeat: false,
        })
        expect((await stateOf()).materials.purity_stone).toBe(1)
        const entries = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
        expect(entries).toHaveLength(1)
        expect(entries[0]).toMatchObject({
          materialDeltas: { purity_stone: 1 },
          details: { kind: "purity", index: 0, stageTimeMs: 120_000 },
        })
      })

      it.each(["stone", "purity"] as const)(
        "answers a repeat of a %s claim with the stored grant and grants nothing more",
        async (kind) => {
          const run = await startRun()
          advanceTo(120_000)
          const first = await granted(run.runId, { kind, index: 0, stageTimeMs: 120_000 })
          const stateAfterFirst = await stateOf()
          const ledgerCount = (await ledgerOf()).length

          const repeat = await granted(run.runId, { kind, index: 0, stageTimeMs: 120_000 })

          expect(repeat).toEqual({ ...first, repeat: true })
          const after = await stateOf()
          expect(after.materials).toEqual(stateAfterFirst.materials)
          expect(after.version).toBe(stateAfterFirst.version)
          expect(await ledgerOf()).toHaveLength(ledgerCount)
        }
      )

      it("counts the kinds apart: stone 0, purity 0 and gear 0 are three claims", async () => {
        const run = await startRun()
        await granted(run.runId, { kind: "stone", index: 0, stageTimeMs: 0 })
        await granted(run.runId, { kind: "purity", index: 0, stageTimeMs: 0 })
        const gear = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })

        expect(gear.repeat).toBe(false)
        expect(gear.materials).toEqual({})
        expect(await claimRows(run.runId)).toHaveLength(3)
      })

      // A chest holds a stone only when the seeded roll says so; the tests pick a seed that does.
      const seedWhere = (material: "enhancement_stone" | "purity_stone"): string =>
        findSeed((seed) => chestMaterials(chestRoll(seed))[material] === 1)

      // Feature 037 (reason: FR-002, FR-007): the stone is a piece of its own with its own ledger
      // entry, apart from the chest's gold.
      it.each([
        ["enhancement_stone", "enhancement_stone"],
        ["purity_stone", "purity_stone"],
      ] as const)("grants a chest's %s as its own piece", async (field, material) => {
        const seed = seedWhere(field)
        const run = await startRun()
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
        advanceTo(300_000)
        const expected = chestRoll(seed)
        const piece = chestPieces(expected).findIndex(
          (content) => content.kind === "material" && content.material === material
        )
        const stonePiece = { kind: "chest", index: 0, stageTimeMs: 300_000, piece } as const
        const before = await stateOf()

        const body = await granted(run.runId, stonePiece)

        expect(body).toEqual({
          items: [],
          gold: 0,
          diamonds: 0,
          materials: { [material]: 1 },
          repeat: false,
        })
        const after = await stateOf()
        expect(after.materials[material]).toBe((before.materials[material] ?? 0) + 1)
        const entries = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
        expect(entries).toHaveLength(1)
        expect(entries[0]).toMatchObject({
          itemChange: null,
          goldDelta: 0,
          diamondsDelta: 0,
          details: { kind: "chest", index: 0, piece },
        })
        expect(entries[0].materialDeltas).toEqual({ [material]: 1 })
        const [stored] = await claimRows(run.runId)
        expect(stored.granted.materials?.[material]).toBe(1)

        const repeat = await granted(run.runId, stonePiece)
        expect(repeat.repeat).toBe(true)
        expect(repeat.materials[material]).toBe(1)
        expect((await stateOf()).materials[material]).toBe(after.materials[material])
      })

      it("grants no stone for a chest whose roll holds none", async () => {
        // The run's seed is random; pick one whose chest roll holds no stone.
        const seed = findSeed((probe) => {
          const materials = chestMaterials(chestRoll(probe))
          return (materials.enhancement_stone ?? 0) + (materials.purity_stone ?? 0) === 0
        }, 1000)
        const run = await startRun()
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
        advanceTo(300_000)

        const body = await grantedChest(run.runId, {
          kind: "chest",
          index: 0,
          stageTimeMs: 300_000,
        })

        expect(body.materials.enhancement_stone).toBeUndefined()
        expect(body.materials.purity_stone).toBeUndefined()
      })

      it("answers a repeat of a claim written before 012 (old stone counters) with no materials", async () => {
        const run = await startRun()
        advanceTo(120_000)
        await granted(run.runId, { kind: "stone", index: 0, stageTimeMs: 120_000 })
        await testApp.db
          .update(runClaims)
          .set({
            granted: { itemIds: [], gold: 0, diamonds: 0, enhancementStones: 1 } as never,
          })
          .where(eq(runClaims.runId, run.runId))

        const repeat = await granted(run.runId, { kind: "stone", index: 0, stageTimeMs: 120_000 })

        expect(repeat).toMatchObject({ repeat: true, materials: {} })
      })

      it("grants no stones for gear claims", async () => {
        const run = await startRun()
        const body = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })
        expect(body.materials).toEqual({})
      })
    })

    // Feature 012 T015 (research R9, FR-006): a scroll claim grants exactly one scroll whose rank
    // the server derives from the run's seed, the claim index and the stage.
    describe("scroll claims", () => {
      /** A seed whose ranks for the given indexes on stage 1 are not all the same (odds are skewed to Low). */
      const seedWhere = (accept: (seed: string) => boolean): string => {
        for (let candidate = 1; candidate < 100_000; candidate++) {
          const seed = candidate.toString(16).padStart(32, "0")
          if (accept(seed)) return seed
        }
        throw new Error("no seed found")
      }

      it("grants one scroll of the derived rank with a run_loot ledger entry", async () => {
        const seed = seedWhere((candidate) => scrollRankOf(candidate, 0) === "medium")
        const run = await startRun()
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
        advanceTo(120_000)
        const before = await stateOf()

        const body = await granted(run.runId, { kind: "scroll", index: 0, stageTimeMs: 120_000 })

        expect(body).toMatchObject({ repeat: false, items: [], gold: 0, diamonds: 0 })
        expect(body.materials).toEqual({ scroll_medium: 1 })
        const after = await stateOf()
        expect(after.materials.scroll_medium ?? 0).toBe((before.materials.scroll_medium ?? 0) + 1)
        expect(after.version).toBe(before.version + 1)
        const entries = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
        expect(entries).toHaveLength(1)
        expect(entries[0]).toMatchObject({
          runId: run.runId,
          goldDelta: 0,
          diamondsDelta: 0,
          materialDeltas: { scroll_medium: 1 },
          details: { kind: "scroll", index: 0, stageTimeMs: 120_000, material: "scroll_medium" },
        })
        const [stored] = await claimRows(run.runId)
        expect(stored.granted).toMatchObject({ itemIds: [], materials: { scroll_medium: 1 } })
      })

      it("answers a repeat with the stored grant and adds nothing", async () => {
        const run = await startRun()
        advanceTo(120_000)
        const first = await granted(run.runId, { kind: "scroll", index: 0, stageTimeMs: 120_000 })
        const stateAfterFirst = await stateOf()
        const ledgerCount = (await ledgerOf()).length

        const repeat = await granted(run.runId, { kind: "scroll", index: 0, stageTimeMs: 120_000 })

        expect(repeat).toMatchObject({ repeat: true, materials: first.materials })
        expect((await stateOf()).materials).toEqual(stateAfterFirst.materials)
        expect(await ledgerOf()).toHaveLength(ledgerCount)
        expect(await claimRows(run.runId)).toHaveLength(1)
      })

      it("gives the same seed and index a different rank on stage 1 and stage 5 (stage odds)", async () => {
        // Between the two stages' Low edges a draw is Low on stage 1 and Medium on stage 5.
        const seed = seedWhere(
          (candidate) =>
            scrollRankOf(candidate, 0, STAGE_1) === "low" &&
            scrollRankOf(candidate, 0, STAGE_5) !== "low"
        )
        const stage1 = await startRun()
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, stage1.runId))
        advanceTo(120_000)
        const onStage1 = await granted(stage1.runId, {
          kind: "scroll",
          index: 0,
          stageTimeMs: 120_000,
        })

        const second = await newSession()
        await testApp.db
          .update(playerStates)
          .set({
            unlockedStages: ["stage_1", "stage_2", "stage_3", "stage_4", "stage_5"].map(toStageId),
          })
          .where(eq(playerStates.accountId, second.accountId))
        const stage5 = await startRun({ stageId: STAGE_5, who: second })
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, stage5.runId))
        // The second run starts at the moved clock, so the wait is relative to its start.
        advanceTo(120_000)
        const response = await claim(
          stage5.runId,
          { kind: "scroll", index: 0, stageTimeMs: 120_000 },
          { who: second }
        )
        expect(response.status, JSON.stringify(response.body)).toBe(200)
        const onStage5 = response.body as RunClaimResponse

        expect(onStage1.materials).toEqual({ scroll_low: 1 })
        expect(onStage5.materials).toEqual({ [`scroll_${scrollRankOf(seed, 0, STAGE_5)}`]: 1 })
        expect(onStage5.materials).not.toEqual(onStage1.materials)
      })

      it("gives two indices independent ranks", async () => {
        const seed = seedWhere(
          (candidate) => scrollRankOf(candidate, 0) !== scrollRankOf(candidate, 1)
        )
        const run = await startRun()
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
        advanceTo(120_000)

        const first = await granted(run.runId, { kind: "scroll", index: 0, stageTimeMs: 120_000 })
        const second = await granted(run.runId, { kind: "scroll", index: 1, stageTimeMs: 120_000 })

        expect(first.materials).toEqual({ [`scroll_${scrollRankOf(seed, 0)}`]: 1 })
        expect(second.materials).toEqual({ [`scroll_${scrollRankOf(seed, 1)}`]: 1 })
        expect(first.materials).not.toEqual(second.materials)
      })

      it("counts the kinds apart: a stone and a scroll with the same index are two claims", async () => {
        const run = await startRun()
        advanceTo(120_000)

        const stone = await granted(run.runId, { kind: "stone", index: 0, stageTimeMs: 120_000 })
        const scroll = await granted(run.runId, { kind: "scroll", index: 0, stageTimeMs: 120_000 })

        expect(stone).toMatchObject({ repeat: false, materials: { enhancement_stone: 1 } })
        expect(scroll.repeat).toBe(false)
        expect(Object.keys(scroll.materials)).toHaveLength(1)
        expect(Object.keys(scroll.materials)[0]).toMatch(/^scroll_/)
        expect(await claimRows(run.runId)).toHaveLength(2)
      })
    })

    it("gives the same chest to the same seed and index whatever else was claimed", async () => {
      const run = await startRun()
      advanceTo(300_000)
      await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 300_000 })
      const expected = chestRoll(run.seed)

      const body = await grantedChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })

      expect(body.gold).toBe(expected.gold)
      expect(body.items.map((item) => item.baseId)).toEqual(
        chestItems(expected).map((roll) => roll.baseId)
      )
    })

    it("sets last_activity_at on a granted claim", async () => {
      const run = await startRun()
      time.advanceMs(2 * HOUR_MS)

      await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })

      const [row] = await testApp.db.select().from(runs).where(eq(runs.id, run.runId))
      expect(row.lastActivityAt).toEqual(time.clock())
    })
  })

  describe("repeats", () => {
    // Feature 037: a chest's repeat is the repeat of each of its pieces (kind, index and piece).
    it("answers a repeat of the same kind and index with the stored grant and grants nothing new", async () => {
      const run = await startRun()
      advanceTo(300_000)
      const first = await grantedChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })
      const stateAfterFirst = await stateOf()
      const ledgerCount = (await ledgerOf()).length

      const repeat = await grantedChest(run.runId, {
        kind: "chest",
        index: 0,
        stageTimeMs: 300_000,
      })

      expect(repeat.repeat).toBe(true)
      expect(repeat.gold).toBe(first.gold)
      expect(repeat.diamonds).toBe(first.diamonds)
      expect(repeat.items).toEqual(first.items)
      const after = await stateOf()
      expect(after.version).toBe(stateAfterFirst.version)
      expect(after.gold).toBe(stateAfterFirst.gold)
      expect(after.inventory).toHaveLength(stateAfterFirst.inventory.length)
      expect(await ledgerOf()).toHaveLength(ledgerCount)
      expect(await claimRows(run.runId)).toHaveLength(first.pieces.length)
    })

    // Items dismantled since the grant are gone, so a repeat leaves them out. The gold and diamonds
    // of the stored grant are unchanged. The client never adds a repeat's items again. An item of
    // an active run can't be dismantled (FR-010a), so the run ends first; a claim for a run that
    // ended less than 24 hours ago is still answered.
    it("leaves an item dismantled since out of a repeat, with the same gold and diamonds", async () => {
      const run = await startRun()
      await testApp.db
        .update(runs)
        .set({ seed: seedWithChestGear(1) })
        .where(eq(runs.id, run.runId))
      advanceTo(300_000)
      const first = await grantedChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })
      // feature 026: every chest holds gear; the seed is replaced by one whose chest has exactly one
      expect(first.items.length).toBe(1)
      const ended = await authorized(
        testApp.http.post(`/runs/${run.runId}/end`).send({
          requestId: randomUUID(),
          outcome: "death",
          stageTimeMs: 300_000,
          bossesKilled: 1,
          killGold: 0,
        }),
        session,
        DEVICE_KEY
      )
      expect(ended.status, JSON.stringify(ended.body)).toBe(200)
      const [dismantled, ...kept] = first.items
      const dismantle = await authorized(
        testApp.http.post("/player/actions").send({
          requestId: randomUUID(),
          action: { type: "dismantleItem", itemId: dismantled.id },
        }),
        session,
        DEVICE_KEY
      )
      expect(dismantle.status, JSON.stringify(dismantle.body)).toBe(200)
      const ledgerCount = (await ledgerOf()).length

      const repeat = await grantedChest(run.runId, {
        kind: "chest",
        index: 0,
        stageTimeMs: 300_000,
      })

      expect(repeat.repeat).toBe(true)
      expect(repeat.items.map((item) => item.id)).toEqual(kept.map((item) => item.id))
      expect(repeat.gold).toBe(first.gold)
      expect(repeat.diamonds).toBe(first.diamonds)
      expect(await ledgerOf()).toHaveLength(ledgerCount)
      expect(await itemsOf()).toHaveLength(kept.length)
    })

    it("treats a repeat as a repeat even when its stage time differs", async () => {
      const run = await startRun()
      advanceTo(200_000)
      const first = await granted(run.runId, { kind: "gear", index: 1, stageTimeMs: 60_000 })

      const repeat = await granted(run.runId, { kind: "gear", index: 1, stageTimeMs: 150_000 })

      expect(repeat.repeat).toBe(true)
      expect(repeat.items).toEqual(first.items)
      expect(await itemsOf()).toHaveLength(1)
    })

    it("counts kinds separately: gear 0 and miniChest 0 are two claims", async () => {
      const run = await startRun()
      advanceTo(200_000)

      await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 200_000 })
      const mini = await granted(run.runId, {
        kind: "miniChest",
        index: 0,
        stageTimeMs: 200_000,
        piece: 0,
      })

      expect(mini.repeat).toBe(false)
      expect(await claimRows(run.runId)).toHaveLength(2)
    })
  })

  describe("the device key", () => {
    it("refuses another device key with RUN_OTHER_DEVICE and grants nothing", async () => {
      const run = await startRun()

      const response = await claim(
        run.runId,
        { kind: "gear", index: 0, stageTimeMs: 0 },
        {
          deviceKey: OTHER_DEVICE_KEY,
        }
      )

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("RUN_OTHER_DEVICE")
      expect(await itemsOf()).toHaveLength(0)
      expect(await claimRows(run.runId)).toHaveLength(0)
      expect(await flagsOf()).toHaveLength(0)
    })

    it("needs an X-Device-Key", async () => {
      const run = await startRun()

      const response = await claim(
        run.runId,
        { kind: "gear", index: 0, stageTimeMs: 0 },
        {
          deviceKey: null,
        }
      )

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
    })

    it("refuses another device key even for a repeat of a granted claim", async () => {
      const run = await startRun()
      await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })

      const response = await claim(
        run.runId,
        { kind: "gear", index: 0, stageTimeMs: 0 },
        {
          deviceKey: OTHER_DEVICE_KEY,
        }
      )

      expect(errorOf(response).code).toBe("RUN_OTHER_DEVICE")
    })
  })

  describe("validation", () => {
    it.each([
      ["an unknown kind", { kind: "potion", index: 0, stageTimeMs: 0 }],
      ["the removed elite kind", { kind: "elite", index: 0, stageTimeMs: 0 }],
      [
        "a scroll claim with a rank field",
        { kind: "scroll", index: 0, stageTimeMs: 0, rank: "highest" },
      ],
      ["a negative index", { kind: "gear", index: -1, stageTimeMs: 0 }],
      ["a fractional index", { kind: "gear", index: 0.5, stageTimeMs: 0 }],
      ["a negative stage time", { kind: "gear", index: 0, stageTimeMs: -1 }],
      ["a fractional stage time", { kind: "gear", index: 0, stageTimeMs: 1.5 }],
      ["a stage time above a day", { kind: "gear", index: 0, stageTimeMs: MAX_STAGE_TIME_MS + 1 }],
      ["a missing stage time", { kind: "gear", index: 0 }],
      ["the removed wave field", { kind: "gear", index: 0, stageTimeMs: 0, wave: 1 }],
      ["an unknown field", { kind: "gear", index: 0, stageTimeMs: 0, itemId: "x" }],
    ])("refuses %s with VALIDATION_FAILED", async (_name, body) => {
      const run = await startRun()

      const response = await claim(run.runId, body)

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
    })

    it("refuses a runId that is not a UUID", async () => {
      const response = await claim("not-a-uuid", { kind: "gear", index: 0, stageTimeMs: 0 })

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
    })
  })

  describe("claims the run could not have made", () => {
    it("refuses a stage time beyond the stage", async () => {
      const run = await startRun()
      time.advanceMs(2 * HOUR_MS)

      await expectRefusedBy(
        run.runId,
        { kind: "gear", index: 0, stageTimeMs: STAGE_LENGTH_MS + 1 },
        "claim_rule",
        "stage_time_beyond_stage",
        { stageLengthMs: STAGE_LENGTH_MS }
      )
    })

    it("refuses a stage time that is not reachable in the elapsed server time", async () => {
      const run = await startRun()

      await expectRefusedBy(
        run.runId,
        { kind: "gear", index: 0, stageTimeMs: 300_000 },
        "claim_rule",
        "stage_time_not_reachable",
        { elapsedMs: 0 }
      )
    })

    it("accepts a stage time at exactly wall time x 1.02 + 3 s and refuses 1 ms above", async () => {
      const run = await startRun()
      advanceTo(300_000)
      expect(maxStageTimeFor(300_000)).toBe(309_000)

      await expectRefused(run.runId, { kind: "gear", index: 0, stageTimeMs: 309_001 }, "claim_rule")
      const body = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 309_000 })

      expect(body.repeat).toBe(false)
    })

    // US2 AS4: a boss chest before the first boss is refused.
    it("refuses a chest at 04:00, before the first boss, with a 409", async () => {
      const run = await startRun()
      advanceTo(240_000)
      expect(bossesReachedBy(1, 240_000)).toBe(0)

      await expectRefusedBy(
        run.runId,
        { kind: "chest", index: 0, stageTimeMs: 240_000, piece: 0 },
        "claim_over_limit",
        "chest_index_over_bosses",
        { limit: 0 }
      )
    })

    it("accepts the first chest at the time of the first boss and refuses it 1 ms before", async () => {
      const run = await startRun()
      advanceTo(300_000)

      await expectRefused(
        run.runId,
        { kind: "chest", index: 0, stageTimeMs: 299_999, piece: 0 },
        "claim_over_limit"
      )
      const body = await grantedChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })

      expect(body.repeat).toBe(false)
    })

    // feature 041 T003 (research R5, FR-015): the first mini-boss moved from 1:00 to 3:00
    it("refuses a mini-boss chest before the first mini-boss and accepts it at its time", async () => {
      const run = await startRun()
      advanceTo(180_000)
      expect(miniBossesBy(1, "normal", 179_999)).toBe(0)
      expect(miniBossesBy(1, "normal", 180_000)).toBe(1)

      await expectRefused(
        run.runId,
        { kind: "miniChest", index: 0, stageTimeMs: 179_999, piece: 0 },
        "claim_over_limit"
      )
      const body = await grantedChest(run.runId, {
        kind: "miniChest",
        index: 0,
        stageTimeMs: 180_000,
      })

      expect(body.repeat).toBe(false)
    })

    // US2 AS5: an index over miniBossesBy is a 409.
    // feature 041 T003 (research R5, FR-015): stage 1's mini-bosses start at 180 and 270 s, so the
    // check runs at 280,000 ms (200,000 had 2 before and has 1 now)
    it("refuses a mini-boss chest index at or above miniBossesBy with a 409", async () => {
      const run = await startRun()
      advanceTo(280_000)
      const limit = miniBossesBy(1, "normal", 280_000)
      expect(limit).toBeGreaterThan(1)
      expect(maxMiniChests(STAGE_1, "normal", 280_000)).toBe(limit)

      const accepted = await grantedChest(run.runId, {
        kind: "miniChest",
        index: limit - 1,
        stageTimeMs: 280_000,
      })
      expect(accepted.repeat).toBe(false)

      await expectRefusedBy(
        run.runId,
        { kind: "miniChest", index: limit, stageTimeMs: 280_000, piece: 0 },
        "claim_over_limit",
        "mini_chest_index_over_limit",
        { limit }
      )
    })

    it("refuses a regular drop index at or above maxGearDrops", async () => {
      const run = await startRun()
      const limit = maxGearDrops(STAGE_1, "normal", 0)
      const lastAllowed = Math.ceil(limit) - 1

      const accepted = await granted(run.runId, {
        kind: "gear",
        index: lastAllowed,
        stageTimeMs: 0,
      })
      expect(accepted.repeat).toBe(false)

      await expectRefusedBy(
        run.runId,
        { kind: "gear", index: Math.ceil(limit), stageTimeMs: 0 },
        "claim_over_limit",
        "gear_index_over_limit",
        { limit }
      )
    })

    it("refuses the removed elite claim kind with VALIDATION_FAILED", async () => {
      const run = await startRun()

      const response = await claim(run.runId, { kind: "elite", index: 0, stageTimeMs: 0 })

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
    })

    // Feature 011 T016 (research R6): the stone limits, like the gear limits; feature 012 T014: on
    // the run's scales, with its stored material factor; T015 adds the scroll claims.
    describe.each([
      ["scroll", "scroll_index_over_limit", maxScrollDrops],
      ["stone", "stone_index_over_limit", maxStoneDrops],
      ["purity", "purity_index_over_limit", maxPurityDrops],
    ] as const)("%s claims", (kind, rule, limitOf) => {
      it(`refuses an index at or above the limit with ${rule} and accepts the one below`, async () => {
        const run = await startRun()
        const limit = limitOf(STAGE_1, "normal", 0, run.materialFactor)

        const accepted = await granted(run.runId, {
          kind,
          index: Math.ceil(limit) - 1,
          stageTimeMs: 0,
        })
        expect(accepted.repeat).toBe(false)

        await expectRefused(
          run.runId,
          { kind, index: Math.ceil(limit), stageTimeMs: 0 },
          "claim_over_limit"
        )
        const flags = await flagsOf()
        expect(flags[flags.length - 1].details).toMatchObject({ rule })
      })

      it("refuses a stage time beyond the stage", async () => {
        const run = await startRun()
        time.advanceMs(2 * HOUR_MS)

        await expectRefused(
          run.runId,
          { kind, index: 0, stageTimeMs: STAGE_LENGTH_MS + 1 },
          "claim_rule"
        )
      })

      it("refuses a stage time that is not reachable in the elapsed server time", async () => {
        const run = await startRun()

        await expectRefused(run.runId, { kind, index: 0, stageTimeMs: 300_000 }, "claim_rule")
      })

      it("refuses a stage time above the result of an ended run", async () => {
        const run = await startRun()
        time.advanceMs(2 * HOUR_MS)
        await endRunDirectly(run.runId, { endedAt: time.clock(), stageTimeMs: 120_000 })

        await expectRefused(run.runId, { kind, index: 0, stageTimeMs: 180_000 }, "claim_rule")
      })

      it("is skipped by a dev run's limits", async () => {
        await testApp.close()
        await open(true)
        const run = await startRun({ dev: true })

        const body = await granted(run.runId, { kind, index: 500_000, stageTimeMs: 80_000_000 })

        expect(body.repeat).toBe(false)
        expect(await flagsOf()).toHaveLength(0)
      })
    })

    // At the end of stage 5 the factor changes the whole-number limit of both kinds; at stage time 0
    // both round to the same index, so such a test could not fail if the server ignored the run's
    // stored factor. Purity's limits are covered by runLimits.spec.ts.
    describe.each([
      ["scroll", maxScrollDrops],
      ["stone", maxStoneDrops],
    ] as const)("%s claims use the run's stored factor", (kind, limitOf) => {
      const END = STAGE_LENGTH_MS

      // Stages 1-5 only, so stage 5 is the frontier and the run's factor is 1.
      const unlockUpToStage5 = async (): Promise<void> => {
        await testApp.db
          .update(playerStates)
          .set({
            unlockedStages: ["stage_1", "stage_2", "stage_3", "stage_4", "stage_5"].map(toStageId),
          })
          .where(eq(playerStates.accountId, session.accountId))
      }

      it("accepts at factor 1 the index that factor 0.1 refuses", async () => {
        const atFull = Math.ceil(limitOf(STAGE_5, "normal", END, 1))
        const atTenth = Math.ceil(limitOf(STAGE_5, "normal", END, 0.1))
        expect(atTenth).toBeLessThan(atFull)
        await unlockUpToStage5()
        const run = await startRun({ stageId: STAGE_5 })
        expect(run.materialFactor).toBe(1)
        advanceTo(END)

        const body = await granted(run.runId, { kind, index: atFull - 1, stageTimeMs: END })

        expect(body.repeat).toBe(false)
      })

      it("refuses at factor 0.1 the index that factor 1 accepts", async () => {
        const atFull = Math.ceil(limitOf(STAGE_5, "normal", END, 1))
        const atTenth = Math.ceil(limitOf(STAGE_5, "normal", END, 0.1))
        expect(atTenth).toBeLessThan(atFull)
        await unlockUpToStage5()
        const run = await startRun({ stageId: STAGE_5 })
        await testApp.db.update(runs).set({ materialFactor: 0.1 }).where(eq(runs.id, run.runId))
        advanceTo(END)

        await granted(run.runId, { kind, index: atTenth - 1, stageTimeMs: END })
        await expectRefused(
          run.runId,
          { kind, index: atFull - 1, stageTimeMs: END },
          "claim_over_limit"
        )
      })
    })

    it("writes no review flag for a claim that is granted", async () => {
      const run = await startRun()

      await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })

      expect(await flagsOf()).toHaveLength(0)
    })

    it("does not make a refused claim a repeat: a later valid claim for the same index still works", async () => {
      const run = await startRun()
      await expectRefused(
        run.runId,
        { kind: "chest", index: 0, stageTimeMs: 300_000, piece: 0 },
        "claim_rule"
      )
      advanceTo(300_000)

      const body = await grantedChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })

      expect(body.repeat).toBe(false)
    })
  })

  describe("normal play passes", () => {
    it("accepts the 3rd regular drop and the 1st mini-boss chest in stage 41 late in the stage", async () => {
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_41 })
      advanceTo(840_000)

      await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 840_000 })
      await granted(run.runId, { kind: "gear", index: 1, stageTimeMs: 840_000 })
      const third = await granted(run.runId, { kind: "gear", index: 2, stageTimeMs: 840_000 })
      const mini = await grantedChest(run.runId, {
        kind: "miniChest",
        index: 0,
        stageTimeMs: 840_000,
      })

      expect(third.repeat).toBe(false)
      expect(mini.repeat).toBe(false)
      expect(await flagsOf()).toHaveLength(0)
    })

    it("counts regular drops and mini-boss chests apart: gear never pushes the chest indices", async () => {
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_41 })
      advanceTo(840_000)
      const regularLimit = Math.ceil(maxGearDrops(STAGE_41, "normal", 840_000))
      for (let index = 0; index < Math.min(regularLimit, 5); index++) {
        await granted(run.runId, { kind: "gear", index, stageTimeMs: 840_000 })
      }

      const mini = await grantedChest(run.runId, {
        kind: "miniChest",
        index: 0,
        stageTimeMs: 840_000,
      })

      expect(mini.repeat).toBe(false)
    })

    it("accepts every mini-boss chest of a stage and refuses the next one, on hard too", async () => {
      // Feature 042 (FR-004, research R1): a Hard start needs a Normal win on the stage.
      await markNormalWon(testApp.db, session.accountId, [STAGE_1])
      const run = await startRun({ difficulty: "hard" })
      advanceTo(STAGE_LENGTH_MS)
      const total = miniBossesBy(1, "hard", STAGE_LENGTH_MS)
      // feature 041 T003 (research R5, FR-015): 8 mini-bosses from 3:00 (10 from 1:00 before)
      expect(total).toBe(8)
      for (let index = 0; index < total; index++) {
        const body = await grantedChest(run.runId, {
          kind: "miniChest",
          index,
          stageTimeMs: STAGE_LENGTH_MS,
        })
        expect(body.repeat).toBe(false)
      }

      await expectRefusedBy(
        run.runId,
        { kind: "miniChest", index: total, stageTimeMs: STAGE_LENGTH_MS, piece: 0 },
        "claim_over_limit",
        "mini_chest_index_over_limit",
        { limit: total }
      )
    })
  })

  // Feature 015 T015 (contracts/api.md): a chest's index counts boss chests in order, so an index
  // at or above the bosses reached by the claim's stage time cannot be real.
  describe("the chest index limit", () => {
    it("is 0, 1, 2 and 3 bosses at 04:59, 05:00, 10:00 and 15:00 on every stage", () => {
      expect(
        [299_999, 300_000, 600_000, STAGE_LENGTH_MS].map((t) => bossesReachedBy(21, t))
      ).toEqual([0, 1, 2, 3])
    })

    it("refuses index 1 at 05:00 although the first boss is there, with limit 1", async () => {
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_21 })
      advanceTo(300_000)

      await expectRefusedBy(
        run.runId,
        { kind: "chest", index: 1, stageTimeMs: 300_000, piece: 0 },
        "claim_over_limit",
        "chest_index_over_bosses",
        { limit: 1 }
      )
      expect(
        (await grantedChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })).repeat
      ).toBe(false)
    })

    it("grants indexes 0 to 2 at 15:00 and refuses index 3 and index 1_000, with limit 3", async () => {
      const run = await startRun()
      advanceTo(STAGE_LENGTH_MS)

      for (const index of [0, 1, 2]) {
        expect(
          (await grantedChest(run.runId, { kind: "chest", index, stageTimeMs: STAGE_LENGTH_MS }))
            .repeat
        ).toBe(false)
      }

      for (const index of [3, 1_000]) {
        await expectRefusedBy(
          run.runId,
          { kind: "chest", index, stageTimeMs: STAGE_LENGTH_MS, piece: 0 },
          "claim_over_limit",
          "chest_index_over_bosses",
          { limit: 3 }
        )
      }
    })

    it("allows the same three chests on hard", async () => {
      // Feature 042 (FR-004, research R1): a Hard start needs a Normal win on the stage.
      await markNormalWon(testApp.db, session.accountId, [STAGE_1])
      const run = await startRun({ difficulty: "hard" })
      advanceTo(STAGE_LENGTH_MS)
      for (const index of [0, 1, 2]) {
        expect(
          (await grantedChest(run.runId, { kind: "chest", index, stageTimeMs: STAGE_LENGTH_MS }))
            .repeat
        ).toBe(false)
      }

      await expectRefusedBy(
        run.runId,
        { kind: "chest", index: 3, stageTimeMs: STAGE_LENGTH_MS, piece: 0 },
        "claim_over_limit",
        "chest_index_over_bosses",
        { limit: 3 }
      )
    })

    // The chest of index k is boss k + 1's chest (research R6): gold and diamonds grow with it.
    it("rolls chest index 1 as the second boss's chest, and index 2 as the third", async () => {
      const run = await startRun()
      advanceTo(STAGE_LENGTH_MS)

      for (const index of [1, 2]) {
        const body = await grantedChest(run.runId, {
          kind: "chest",
          index,
          stageTimeMs: STAGE_LENGTH_MS,
        })
        const expected = chestRoll(run.seed, STAGE_1, 1, index)
        expect(body.gold).toBe(expected.gold)
        expect(body.diamonds).toBe(expected.diamonds)
        expect(body.materials).toEqual(chestMaterials(expected))
      }
    })

    it("does not count a repeated claim twice: it returns the stored grant", async () => {
      const run = await startRun()
      advanceTo(600_000)
      const first = await grantedChest(run.runId, { kind: "chest", index: 1, stageTimeMs: 600_000 })
      const repeat = await grantedChest(run.runId, {
        kind: "chest",
        index: 1,
        stageTimeMs: 600_000,
      })
      expect(repeat.repeat).toBe(true)
      expect(repeat.items).toEqual(first.items)

      expect(
        (await grantedChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 600_000 })).repeat
      ).toBe(false)
    })

    it("is skipped by a dev run, like the other limits", async () => {
      await testApp.close()
      await open(true)
      const run = await startRun({ dev: true })

      const body = await grantedChest(run.runId, { kind: "chest", index: 1_000, stageTimeMs: 0 })

      expect(body.repeat).toBe(false)
      expect(await flagsOf()).toHaveLength(0)
    })
  })

  describe("dev runs", () => {
    beforeEach(async () => {
      await testApp.close()
      await open(true)
    })

    it("skip every limit: any stage time, any index, any kind, at any time", async () => {
      const run = await startRun({ dev: true })

      const chestBeforeBoss = await grantedChest(run.runId, {
        kind: "chest",
        index: 0,
        stageTimeMs: 0,
      })
      const secondChest = await grantedChest(run.runId, { kind: "chest", index: 1, stageTimeMs: 0 })
      const miniChest = await grantedChest(run.runId, {
        kind: "miniChest",
        index: 5,
        stageTimeMs: 0,
      })
      const hugeIndex = await granted(run.runId, { kind: "gear", index: 500_000, stageTimeMs: 0 })
      const beyondStage = await granted(run.runId, {
        kind: "gear",
        index: 0,
        stageTimeMs: 80_000_000,
      })

      for (const body of [chestBeforeBoss, secondChest, miniChest, hugeIndex, beyondStage]) {
        expect(body.repeat).toBe(false)
      }
      expect(await flagsOf()).toHaveLength(0)
    })

    // Feature 026 (FR-015, reason: "the test-only gear switch is gone"): a dev chest at any index,
    // inside the bosses reached or beyond them, is rolled like any chest of its index (boss index
    // above 3 uses boss 3's row). The normal run refuses the same claim ("refuses a chest at 04:00").
    it("grants a chest beyond the bosses reached like any chest of its index (no forced gear)", async () => {
      const run = await startRun({ dev: true })

      for (let index = 0; index < 20; index++) {
        const body = await grantedChest(run.runId, { kind: "chest", index, stageTimeMs: 0 })
        const expected = chestRoll(run.seed, STAGE_1, 1, index)
        expect(body.items).toHaveLength(chestItems(expected).length)
        expect(body.items.length).toBeGreaterThanOrEqual(1)
        body.items.forEach((item, position) => {
          expect(item).toEqual(createItem({ id: item.id, ...chestItems(expected)[position] }))
        })
        expect(body.materials).toEqual(chestMaterials(expected))
      }
    })

    it("grants a chest within the bosses reached the same rolls, and always some gear", async () => {
      const run = await startRun({ dev: true })

      const body = await grantedChest(run.runId, {
        kind: "chest",
        index: 0,
        stageTimeMs: STAGE_LENGTH_MS,
      })

      expect(body.items.length).toBeGreaterThanOrEqual(1)
      expect(body.items).toHaveLength(chestItems(chestRoll(run.seed)).length)
    })

    it("still answer a repeat with the stored grant", async () => {
      const run = await startRun({ dev: true })
      const first = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 280_000 })

      const repeat = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 280_000 })

      expect(repeat.repeat).toBe(true)
      expect(repeat.items).toEqual(first.items)
      expect(await itemsOf()).toHaveLength(1)
    })

    it("still check the device key", async () => {
      const run = await startRun({ dev: true })

      const response = await claim(
        run.runId,
        { kind: "gear", index: 0, stageTimeMs: 0 },
        {
          deviceKey: OTHER_DEVICE_KEY,
        }
      )

      expect(errorOf(response).code).toBe("RUN_OTHER_DEVICE")
    })

    // The rule that an ended run's loot comes from stage time it reached is not a plausibility
    // limit, so dev runs keep the refusal, but a dev run never writes a review flag.
    it("still refuse a stage time above the result of an ended run, without a review flag", async () => {
      const run = await startRun({ dev: true })
      await endRunDirectly(run.runId, {
        endedAt: new Date(START.getTime() + 1_000),
        stageTimeMs: 120_000,
      })

      await expectRefused(run.runId, { kind: "gear", index: 0, stageTimeMs: 200_000 }, null)
      expect(await flagsOf()).toHaveLength(0)
      const allowed = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 120_000 })
      expect(allowed.repeat).toBe(false)
    })

    it("still refuse an abandoned run", async () => {
      const run = await startRun({ dev: true })
      await testApp.db
        .update(runs)
        .set({ status: "abandoned", endReason: "abandoned", endedAt: time.clock() })
        .where(eq(runs.id, run.runId))

      const response = await claim(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })

      expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
    })
  })

  describe("the run's status and the time base", () => {
    it("accepts a claim for a run that ended less than 24 hours ago", async () => {
      const run = await startRun()
      const endedAt = new Date(START.getTime() + 300_001)
      await endRunDirectly(run.runId, { endedAt, stageTimeMs: 300_000 })
      time.set(new Date(endedAt.getTime() + DAY_MS - 1))

      const body = await grantedChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })

      expect(body.repeat).toBe(false)
    })

    it("answers RUN_NOT_ACTIVE for a run that ended more than 24 hours ago", async () => {
      const run = await startRun()
      const endedAt = new Date(START.getTime() + 300_001)
      await endRunDirectly(run.runId, { endedAt, stageTimeMs: 300_000 })
      time.set(new Date(endedAt.getTime() + DAY_MS + 1))

      const response = await claim(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
      expect(await itemsOf()).toHaveLength(0)
    })

    it("answers RUN_NOT_ACTIVE for an abandoned run, even a minute later", async () => {
      const run = await startRun()
      await authorized(
        testApp.http.post(`/runs/${run.runId}/abandon`).send({ requestId: randomUUID() }),
        session,
        OTHER_DEVICE_KEY
      )
      time.advanceMs(MINUTE_MS)

      const response = await claim(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
      expect(await itemsOf()).toHaveLength(0)
    })

    it("answers RUN_NOT_ACTIVE for a run that expired", async () => {
      const run = await startRun()
      time.advanceMs(DAY_MS + 1)

      const response = await claim(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
    })

    it("limits an ended run by the time it lasted, not by the time since: a run that lasted a few seconds can't claim a boss chest a day later", async () => {
      const run = await startRun()
      const endedAt = new Date(START.getTime() + 5_000)
      await endRunDirectly(run.runId, { endedAt, stageTimeMs: 300_000 })
      time.set(new Date(endedAt.getTime() + 23 * HOUR_MS))

      await expectRefused(
        run.runId,
        { kind: "chest", index: 0, stageTimeMs: 300_000, piece: 0 },
        "claim_rule"
      )
    })

    it("refuses a stage time above the result's stage time, for an ended run", async () => {
      const run = await startRun()
      const endedAt = new Date(START.getTime() + 300_001)
      await endRunDirectly(run.runId, { endedAt, stageTimeMs: 120_000 })
      time.set(new Date(endedAt.getTime() + HOUR_MS))

      await expectRefusedBy(
        run.runId,
        { kind: "chest", index: 0, stageTimeMs: 300_000, piece: 0 },
        "claim_rule",
        "stage_time_above_result",
        { stageTimeMs: 120_000 }
      )
      const allowed = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 120_000 })
      expect(allowed.repeat).toBe(false)
    })

    it("answers RUN_NOT_ACTIVE for another account's run and for an unknown run", async () => {
      const run = await startRun()
      const stranger = await newSession()

      const foreign = await claim(
        run.runId,
        { kind: "gear", index: 0, stageTimeMs: 0 },
        { who: stranger }
      )
      const unknown = await claim(randomUUID(), { kind: "gear", index: 0, stageTimeMs: 0 })

      expect(foreign.status).toBe(409)
      expect(errorOf(foreign).code).toBe("RUN_NOT_ACTIVE")
      expect(errorOf(unknown).code).toBe("RUN_NOT_ACTIVE")
      expect(await itemsOf(stranger)).toHaveLength(0)
      expect(await itemsOf()).toHaveLength(0)
    })
  })

  describe("rate limit", () => {
    it(
      "allows 300 claims per minute per account and then answers 429 with Retry-After",
      async () => {
        const run = await startRun()
        await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })
        for (let attempt = 1; attempt < 300; attempt++) {
          expect((await claim(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })).status).toBe(
            200
          )
        }

        const limited = await claim(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })

        expect(limited.status).toBe(429)
        expect(errorOf(limited).code).toBe("RATE_LIMITED")
        expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0)
      },
      RATE_LIMIT_TEST_TIMEOUT_MS
    )
  })

  // Feature 008 T012 (FR-006, FR-008): the new slots drop and are claimed like any gear. The claim
  // code is slot-generic, so these tests guard it.
  describe("drops of the helmet, gloves and boots slots", () => {
    const NEW_SLOTS: readonly EquipSlot[] = ["helmet", "gloves", "boots"]

    // Feature 013: hard has its own, lower gear chance, so stage 41 (2.5x the kills) is used: its
    // hard limit at 15:00 gives enough indices that a roll of a new slot (3 of 7 slots) exists for
    // any run seed.
    const DIFFICULTY: Difficulty = "hard"

    /** The first regular drop index, within the limit at `stageTimeMs`, whose roll is a base of a new slot. */
    const newSlotDropIndex = (seed: string, stageTimeMs: number): number => {
      const limit = maxGearDrops(STAGE_41, DIFFICULTY, stageTimeMs)
      for (let index = 0; index < limit; index++) {
        const roll = rollGearDrop(createRng(deriveSeed(seed, "gear:" + index)).next, 41)
        const slot = getItemBase(roll.baseId)?.slot
        if (slot !== undefined && NEW_SLOTS.includes(slot)) return index
      }
      throw new Error("no helmet, gloves or boots drop among the first " + limit + " indices")
    }

    const STAGE_TIME = 900_000

    it("grants an item whose slot and base stats come from the catalog, with a run_loot ledger row", async () => {
      await unlockAllStages()
      // Feature 042 (FR-004, research R1): a Hard start needs a Normal win on the stage.
      await markNormalWon(testApp.db, session.accountId, [STAGE_41])
      const run = await startRun({ stageId: STAGE_41, difficulty: DIFFICULTY })
      advanceTo(STAGE_TIME)
      const index = newSlotDropIndex(run.seed, STAGE_TIME)
      const expected = rollGearDrop(createRng(deriveSeed(run.seed, "gear:" + index)).next, 41)
      const base = getItemBase(expected.baseId)
      // feature 013: on stage 41 the item's rarity multiplies the catalog stats
      const expectedStats = createItem({ id: toItemId("x"), ...expected }).baseStats

      const body = await granted(run.runId, { kind: "gear", index, stageTimeMs: STAGE_TIME })

      expect(body.items).toHaveLength(1)
      const [item] = body.items
      expect(NEW_SLOTS).toContain(item.slot)
      expect(item.slot).toBe(base?.slot)
      expect(item.baseId).toBe(expected.baseId)
      expect(item.baseStats).toEqual(expectedStats)
      const state = await stateOf()
      expect(state.inventory.find((owned) => owned.id === item.id)).toMatchObject({
        slot: base?.slot,
        baseStats: expectedStats,
      })
      const ledger = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
      expect(ledger).toHaveLength(1)
      expect(ledger[0]).toMatchObject({ itemId: item.id, itemChange: "created", runId: run.runId })
    })

    it("locks the item while the run is active: equip is refused with ITEM_IN_RUN", async () => {
      await unlockAllStages()
      // Feature 042 (FR-004, research R1): a Hard start needs a Normal win on the stage.
      await markNormalWon(testApp.db, session.accountId, [STAGE_41])
      const run = await startRun({ stageId: STAGE_41, difficulty: DIFFICULTY })
      advanceTo(STAGE_TIME)
      const index = newSlotDropIndex(run.seed, STAGE_TIME)
      const body = await granted(run.runId, { kind: "gear", index, stageTimeMs: STAGE_TIME })
      const [item] = body.items

      expect((await stateOf()).activeRunRef?.lockedItemIds).toEqual([item.id])
      const response = await authorized(
        testApp.http.post("/player/actions").send({
          requestId: randomUUID(),
          action: { type: "equip", itemId: toItemId(item.id), heroId: "warrior" },
        }),
        session,
        DEVICE_KEY
      )

      expect(response.status, JSON.stringify(response.body)).toBe(409)
      expect(errorOf(response).code).toBe("ITEM_IN_RUN")
    })
  })

  // T073 (FR-010a): what a claim grants is locked while the run is active, and free afterwards.
  describe("items granted by the run are locked until it is over", () => {
    const dismantle = (itemId: string) =>
      authorized(
        testApp.http.post("/player/actions").send({
          requestId: randomUUID(),
          action: { type: "dismantleItem", itemId },
        }),
        session,
        DEVICE_KEY
      )

    const lockedIds = async (): Promise<string[] | undefined> =>
      (await stateOf()).activeRunRef?.lockedItemIds

    it("lists every item of a chest, then the items of a later claim too", async () => {
      const run = await startRun()
      // feature 026: the run gets a seed whose first chest holds two gear pieces
      await testApp.db
        .update(runs)
        .set({ seed: seedWithChestGear(2) })
        .where(eq(runs.id, run.runId))
      advanceTo(300_000)
      const chest = await grantedChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })
      const gear = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 300_000 })

      const ids = await lockedIds()

      expect([...(ids ?? [])].sort()).toEqual(
        [...chest.items, ...gear.items].map((item) => item.id).sort()
      )
      expect((await dismantle(chest.items[0].id)).status).toBe(409)
    })

    it("does not lock a repeat's items twice or an item the claim refused", async () => {
      const run = await startRun()
      const first = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })
      await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })
      await claim(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000, piece: 0 })

      expect(await lockedIds()).toEqual([first.items[0].id])
    })

    it("unlocks the items when the run ends", async () => {
      const run = await startRun()
      const gear = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })
      const ended = await authorized(
        testApp.http.post(`/runs/${run.runId}/end`).send({
          requestId: randomUUID(),
          outcome: "death",
          stageTimeMs: 0,
          bossesKilled: 0,
          killGold: 0,
        }),
        session,
        DEVICE_KEY
      )
      expect(ended.status).toBe(200)

      expect((await stateOf()).activeRunRef).toBeNull()
      const response = await dismantle(gear.items[0].id)
      expect(response.status, JSON.stringify(response.body)).toBe(200)
    })

    it("unlocks the items when the run is abandoned", async () => {
      const run = await startRun()
      const gear = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })
      await authorized(
        testApp.http.post(`/runs/${run.runId}/abandon`).send({ requestId: randomUUID() }),
        session,
        OTHER_DEVICE_KEY
      )

      expect((await stateOf()).activeRunRef).toBeNull()
      expect((await dismantle(gear.items[0].id)).status).toBe(200)
    })

    it("unlocks the items when the run expired, without a request about the run", async () => {
      const run = await startRun()
      const gear = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })
      time.advanceMs(DAY_MS + 1)

      // The first thing after the expiry is the action itself: it must not see a locked item.
      const response = await dismantle(gear.items[0].id)

      expect(response.status, JSON.stringify(response.body)).toBe(200)
    })
  })

  // Feature 026 T011 (FR-013, FR-014, FR-015, SC-006; research R8; contracts/claims-and-bridge.md):
  // a chest claim grants every drop of `rollChestLoot` / `rollMiniChestLoot` for the run's seed,
  // the claim's index and the run's stored material factor.
  describe("chest claims (feature 026)", () => {
    const setRun = (runId: string, fields: Partial<typeof runs.$inferInsert>) =>
      testApp.db.update(runs).set(fields).where(eq(runs.id, runId))

    const gearMatches = (granted: { items: RunClaimResponse["items"] }, expected: ChestRoll) => {
      expect(granted.items).toHaveLength(chestItems(expected).length)
      granted.items.forEach((item, position) => {
        expect(item).toEqual(createItem({ id: item.id, ...chestItems(expected)[position] }))
      })
    }

    it("grants every gear piece, the materials, the gold and the diamonds of boss k + 1's roll", async () => {
      const run = await startRun()
      await setRun(run.runId, { materialFactor: 0.5 })
      advanceTo(STAGE_LENGTH_MS)

      for (const index of [0, 1, 2]) {
        const stageTimeMs = bossTimesMs(1)[index]
        const expected = chestRoll(run.seed, STAGE_1, 0.5, index)
        const before = await stateOf()

        const body = await grantedChest(run.runId, { kind: "chest", index, stageTimeMs })

        gearMatches(body, expected)
        expect(body.materials).toEqual(chestMaterials(expected))
        expect(body.gold).toBe(expected.gold)
        expect(body.diamonds).toBe(expected.diamonds)
        const after = await stateOf()
        expect(after.gold).toBe(before.gold + expected.gold)
        expect(after.diamonds).toBe(before.diamonds + expected.diamonds)
        expect(after.inventory).toHaveLength(before.inventory.length + body.items.length)
        // Feature 037 (reason: FR-007): one ledger row per piece, naming it: one per item (with
        // its level and options), one per material unit, one for the gold, one for the diamonds.
        const rows = (await ledgerOf()).filter(
          (entry) =>
            entry.reason === "run_loot" &&
            (entry.details as { kind?: string; index?: number }).kind === "chest" &&
            (entry.details as { index?: number }).index === index
        )
        expect(rows).toHaveLength(chestPieces(expected).length)
        expect(
          rows
            .map((entry) => (entry.details as { piece: number }).piece)
            .sort((left, right) => left - right)
        ).toEqual(chestPieces(expected).map((_content, piece) => piece))
        const created = rows.filter((entry) => entry.itemChange === "created")
        expect(created).toHaveLength(chestItems(expected).length)
        created.forEach((entry, position) => {
          const roll = chestItems(expected)[position]
          expect(entry.details).toMatchObject({
            baseId: roll.baseId,
            rarity: roll.rarity,
            level: roll.level,
            ...(roll.dropOptions ? { dropOptions: roll.dropOptions } : {}),
          })
        })
        const currency = rows.filter((entry) => entry.itemChange === null)
        expect(currency.reduce((total, entry) => total + entry.goldDelta, 0)).toBe(expected.gold)
        expect(currency.reduce((total, entry) => total + entry.diamondsDelta, 0)).toBe(
          expected.diamonds
        )
      }
    })

    it("grants the small chest of rollMiniChestLoot the same way, rolled at its stage time", async () => {
      const run = await startRun()
      await setRun(run.runId, { materialFactor: 0.5 })
      advanceTo(300_000)
      const stageTimeMs = 200_000
      const expected = miniChestRoll(run.seed, stageTimeMs, 0, STAGE_1, 0.5)

      const body = await grantedChest(run.runId, { kind: "miniChest", index: 0, stageTimeMs })

      gearMatches(body, expected)
      expect(body.materials).toEqual(chestMaterials(expected))
      expect(body.gold).toBe(expected.gold)
      expect(body.diamonds).toBe(expected.diamonds)
      const created = (await ledgerOf()).filter((entry) => entry.itemChange === "created")
      expect(created).toHaveLength(chestItems(expected).length)
    })

    it("answers a repeat of a chest claim with the stored grant, items and materials included", async () => {
      const run = await startRun()
      advanceTo(300_000)
      const first = await grantedChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })

      const repeat = await grantedChest(run.runId, {
        kind: "chest",
        index: 0,
        stageTimeMs: 300_000,
      })

      expect(repeat.repeat).toBe(true)
      expect(repeat.items).toEqual(first.items)
      expect(repeat.materials).toEqual(first.materials)
      expect(repeat.gold).toBe(first.gold)
    })

    it("opens the same chest on hard as on normal for the same seed, stage and factor", async () => {
      // Feature 042 (FR-004, research R1): a Hard start needs a Normal win on the stage.
      await markNormalWon(testApp.db, session.accountId, [STAGE_1])
      const run = await startRun({ difficulty: "hard" })
      advanceTo(STAGE_LENGTH_MS)
      for (const index of [0, 1, 2]) {
        const stageTimeMs = bossTimesMs(1)[index]
        const expected = chestRoll(run.seed, STAGE_1, 1, index)

        const body = await grantedChest(run.runId, { kind: "chest", index, stageTimeMs })

        gearMatches(body, expected)
        expect(body.materials).toEqual(chestMaterials(expected))
      }
      const mini = await grantedChest(run.runId, {
        kind: "miniChest",
        index: 0,
        stageTimeMs: 200_000,
      })
      gearMatches(mini, miniChestRoll(run.seed, 200_000, 0, STAGE_1, 1))
    })

    // The factor shrinks the slot's material bands together, so a slot that is a scroll at factor 1
    // can be a stone at 0.3 (research R4): only the material count is capped, not each kind.
    it("grants a run at factor 0.3 the same gear as at factor 1, and no more materials", async () => {
      const materialCount = (materials: RunClaimResponse["materials"]): number =>
        Object.values(materials).reduce((total, count) => total + (count ?? 0), 0)
      // Chest 0 of this seed holds a scroll_low at factor 1 and an Enhancement Stone at 0.3.
      const seed = "4132a1ad4e5bc5274c0f208e3695b72a"
      const run = await startRun()
      await setRun(run.runId, { seed, materialFactor: 0.3 })
      advanceTo(STAGE_LENGTH_MS)
      for (const index of [0, 1, 2]) {
        const stageTimeMs = bossTimesMs(1)[index]
        const full = chestRoll(seed, STAGE_1, 1, index)
        const cut = chestRoll(seed, STAGE_1, 0.3, index)

        const body = await grantedChest(run.runId, { kind: "chest", index, stageTimeMs })

        gearMatches(body, full)
        expect(body.materials).toEqual(chestMaterials(cut))
        expect(materialCount(body.materials)).toBeLessThanOrEqual(
          materialCount(chestMaterials(full))
        )
      }
    })

    it("still refuses a normal run's chest at or above the bosses reached", async () => {
      const run = await startRun()
      advanceTo(STAGE_LENGTH_MS)

      await expectRefusedBy(
        run.runId,
        { kind: "chest", index: 3, stageTimeMs: STAGE_LENGTH_MS, piece: 0 },
        "claim_over_limit",
        "chest_index_over_bosses",
        { limit: 3 }
      )
    })

    // SC-006: what the server grants equals what the game's rule returns for the same seed, index
    // and factor. 64 real claims on PGlite: (small chest, boss 1, 2, 3) x stages 1, 15, 30, 50 x
    // (normal, hard) x factors (1, 0.3). A dev run skips the limits; the claim rows are deleted
    // between claims so one run can claim every combination.
    it("grants on 64 real claims exactly what the shared rule returns (SC-006)", async () => {
      await testApp.close()
      await open(true)
      const run = await startRun({ dev: true })
      const [runRow] = await testApp.db.select().from(runs).where(eq(runs.id, run.runId))
      const goldBonus = loadoutEffects(runRow).goldBonus
      const stages = [1, 15, 30, 50]
      const chests = [
        { kind: "miniChest", index: 0 },
        { kind: "chest", index: 0 },
        { kind: "chest", index: 1 },
        { kind: "chest", index: 2 },
      ] as const
      let combination = 0

      for (const stage of stages) {
        for (const difficulty of ["normal", "hard"] as const) {
          for (const factor of [1, 0.3]) {
            for (const chest of chests) {
              combination++
              const seed = (combination * 7919).toString(16).padStart(32, "0")
              const stageNumber = stage
              await setRun(run.runId, {
                seed,
                stageId: toStageId(`stage_${stage}`),
                difficulty,
                materialFactor: factor,
              })
              const stageTimeMs =
                chest.kind === "chest"
                  ? bossTimesMs(stageNumber)[chest.index]
                  : (stageTimeline(stageNumber, difficulty).find(
                      (event) => event.kind === "miniBoss"
                    )?.startMs ?? 0)
              const expected =
                chest.kind === "chest"
                  ? rollChestLoot(
                      chest.index + 1,
                      createRng(deriveSeed(seed, `chest:${chest.index}`)).next,
                      factor,
                      stageNumber
                    )
                  : rollMiniChestLoot(
                      stageTimeMs,
                      createRng(deriveSeed(seed, `miniChest:${chest.index}`)).next,
                      factor,
                      stageNumber
                    )

              // Feature 037: every piece is claimed; the pieces add up to the chest.
              const body = await grantedChest(run.runId, {
                kind: chest.kind,
                index: chest.index,
                stageTimeMs,
              })

              const label = `${chest.kind} ${chest.index} s${stage} ${difficulty} f${factor}`
              expect(body.items, label).toHaveLength(chestItems(expected).length)
              body.items.forEach((item, position) => {
                expect(item, label).toEqual(
                  createItem({ id: item.id, ...chestItems(expected)[position] })
                )
              })
              expect(body.materials, label).toEqual(chestMaterials(expected))
              expect(body.gold, label).toBe(applyGoldBonus(expected.gold, goldBonus))
              expect(body.diamonds, label).toBe(expected.diamonds)
              await testApp.db.delete(runClaims).where(eq(runClaims.runId, run.runId))
            }
          }
        }
      }
      expect(combination).toBe(64)
    }, 120_000)

    // The claim calls the shared rule with the game's arguments: the stream key `<kind>:<index>`,
    // boss `index + 1` (or the mini-boss's start time), the stage and the run's stored factor.
    // Feature 037 (research R2): the server's `rollChestClaim` moved into the shared rules as
    // `rollChestByIdentity`, which the game calls too.
    it("calls the shared rule with the game's arguments over 200 seeds of the same matrix", () => {
      for (let candidate = 1; candidate <= 200; candidate++) {
        const seed = (candidate * 104729).toString(16).padStart(32, "0")
        for (const stage of [1, 15, 30, 50]) {
          for (const factor of [1, 0.3]) {
            for (const index of [0, 1, 2]) {
              expect(rollChestByIdentity(seed, "chest", index, 0, factor, stage)).toEqual(
                rollChestLoot(
                  index + 1,
                  createRng(deriveSeed(seed, "chest:" + index)).next,
                  factor,
                  stage
                )
              )
            }
            expect(rollChestByIdentity(seed, "miniChest", 3, 123_000, factor, stage)).toEqual(
              rollMiniChestLoot(
                123_000,
                createRng(deriveSeed(seed, "miniChest:3")).next,
                factor,
                stage
              )
            )
          }
        }
      }
    })
  })

  // Feature 037 T002 (contracts/loot-claims.md "POST /runs/:runId/claims"; research R3, R9;
  // FR-003, FR-007): a chest is granted piece by piece. `piece` is the position in
  // `chestPieces(rollChestByIdentity(...))`; a claim is keyed by run, kind, index and piece.
  describe("chest piece claims (feature 037)", () => {
    const setRun = (runId: string, fields: Partial<typeof runs.$inferInsert>) =>
      testApp.db.update(runs).set(fields).where(eq(runs.id, runId))

    const BOSS_CHEST = { kind: "chest", index: 0, stageTimeMs: 300_000 } as const
    const MINI_CHEST = { kind: "miniChest", index: 0, stageTimeMs: 200_000 } as const

    /** A stage-1 run at material factor 1 (and the given seed), its clock at 05:00. */
    const startChestRun = async (seed?: string): Promise<StartRunResponse> => {
      const run = await startRun()
      await setRun(run.runId, { materialFactor: 1, ...(seed === undefined ? {} : { seed }) })
      advanceTo(300_000)
      return run
    }

    describe("validation", () => {
      it.each(["chest", "miniChest"] as const)(
        "refuses a %s claim without a piece with VALIDATION_FAILED",
        async (kind) => {
          const run = await startChestRun()

          const response = await claim(run.runId, { kind, index: 0, stageTimeMs: 200_000 })

          expect(response.status).toBe(400)
          expect(errorOf(response).code).toBe("VALIDATION_FAILED")
          expect(await claimRows(run.runId)).toHaveLength(0)
        }
      )

      it.each(["gear", "stone", "purity", "scroll"] as const)(
        "refuses a %s claim with a piece with VALIDATION_FAILED",
        async (kind) => {
          const run = await startChestRun()

          const response = await claim(run.runId, { kind, index: 0, stageTimeMs: 0, piece: 0 })

          expect(response.status).toBe(400)
          expect(errorOf(response).code).toBe("VALIDATION_FAILED")
          expect(await claimRows(run.runId)).toHaveLength(0)
        }
      )

      it.each([
        ["a negative piece", -1],
        ["a fractional piece", 0.5],
        ["a piece above 15", 16],
        ["a piece sent as a string", "1"],
        ["a null piece", null],
      ])("refuses %s with VALIDATION_FAILED", async (_name, piece) => {
        const run = await startChestRun()

        const response = await claim(run.runId, { ...BOSS_CHEST, piece })

        expect(response.status).toBe(400)
        expect(errorOf(response).code).toBe("VALIDATION_FAILED")
      })
    })

    it("grants a gear piece as one item from the chest, naming the piece in the ledger and the claim row", async () => {
      const run = await startChestRun()
      // A chest's first drop is always a gear piece (feature 026).
      const [first] = chestPieces(chestRoll(run.seed))
      if (first.kind !== "gear") throw new Error("a chest's first piece is gear")
      const before = await stateOf()

      const body = await granted(run.runId, { ...BOSS_CHEST, piece: 0 })

      expect(body).toMatchObject({ gold: 0, diamonds: 0, materials: {}, repeat: false })
      expect(body.items).toHaveLength(1)
      const [item] = body.items
      expect(item).toEqual(createItem({ id: item.id, ...first.item }))
      const after = await stateOf()
      expect(after.inventory.map((owned) => owned.id)).toEqual([item.id])
      expect(after.gold).toBe(before.gold)
      expect(after.diamonds).toBe(before.diamonds)
      expect(after.version).toBe(before.version + 1)
      expect((await itemsOf()).map((row) => row.source)).toEqual(["chest"])
      const ledger = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
      expect(ledger).toHaveLength(1)
      expect(ledger[0]).toMatchObject({
        itemId: item.id,
        itemChange: "created",
        goldDelta: 0,
        diamondsDelta: 0,
        runId: run.runId,
      })
      expect(ledger[0].details).toMatchObject({
        kind: "chest",
        index: 0,
        stageTimeMs: 300_000,
        piece: 0,
        baseId: first.item.baseId,
      })
      expect(await claimRows(run.runId)).toMatchObject([
        {
          kind: "chest",
          claimKey: 0,
          piece: 0,
          stageTimeMs: 300_000,
          granted: { itemIds: [item.id], gold: 0, diamonds: 0, materials: {} },
        },
      ])
    })

    it("grants a material piece as one unit of its material", async () => {
      const seed = findSeed((candidate) =>
        chestPieces(chestRoll(candidate)).some((content) => content.kind === "material")
      )
      const run = await startChestRun(seed)
      const pieces = chestPieces(chestRoll(seed))
      const piece = pieces.findIndex((content) => content.kind === "material")
      const content = pieces[piece]
      if (content.kind !== "material") throw new Error("the seed's chest holds a material")
      const before = await stateOf()

      const body = await granted(run.runId, { ...BOSS_CHEST, piece })

      expect(body).toEqual({
        items: [],
        gold: 0,
        diamonds: 0,
        materials: { [content.material]: 1 },
        repeat: false,
      })
      expect((await stateOf()).materials[content.material] ?? 0).toBe(
        (before.materials[content.material] ?? 0) + 1
      )
      const entries = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
      expect(entries).toHaveLength(1)
      expect(entries[0]).toMatchObject({
        itemChange: null,
        goldDelta: 0,
        diamondsDelta: 0,
        materialDeltas: { [content.material]: 1 },
        details: { kind: "chest", index: 0, stageTimeMs: 300_000, piece },
      })
    })

    it("grants the gold piece with the run's gold bonus and the diamond piece as rolled", async () => {
      const run = await startChestRun()
      const [row] = await testApp.db.select().from(runs).where(eq(runs.id, run.runId))
      await setRun(run.runId, {
        loadout: { ...row.loadout, effects: { ...loadoutEffects(row), goldBonus: 0.4 } },
      })
      const expected = chestRoll(run.seed)
      const pieces = chestPieces(expected)
      // A boss chest always holds gold and at least one diamond, after its drops.
      const goldPiece = expected.drops.length
      const diamondPiece = goldPiece + 1
      expect(pieces[goldPiece]).toEqual({ kind: "gold", amount: expected.gold })
      expect(pieces[diamondPiece]).toEqual({ kind: "diamonds", amount: expected.diamonds })
      const bonusGold = applyGoldBonus(expected.gold, 0.4)
      const before = await stateOf()

      const gold = await granted(run.runId, { ...BOSS_CHEST, piece: goldPiece })
      const diamonds = await granted(run.runId, { ...BOSS_CHEST, piece: diamondPiece })

      expect(gold).toEqual({
        items: [],
        gold: bonusGold,
        diamonds: 0,
        materials: {},
        repeat: false,
      })
      expect(diamonds).toEqual({
        items: [],
        gold: 0,
        diamonds: expected.diamonds,
        materials: {},
        repeat: false,
      })
      const after = await stateOf()
      expect(after.gold).toBe(before.gold + bonusGold)
      expect(after.diamonds).toBe(before.diamonds + expected.diamonds)
      const entries = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
      expect(entries).toHaveLength(2)
      expect(entries.find((entry) => entry.goldDelta !== 0)).toMatchObject({
        goldDelta: bonusGold,
        diamondsDelta: 0,
        details: { kind: "chest", index: 0, piece: goldPiece },
      })
      expect(entries.find((entry) => entry.diamondsDelta !== 0)).toMatchObject({
        goldDelta: 0,
        diamondsDelta: expected.diamonds,
        details: { kind: "chest", index: 0, piece: diamondPiece },
      })
    })

    it("has no diamond piece in a small chest without diamonds: the piece after its gold is refused", async () => {
      const seed = findSeed((candidate) => miniChestRoll(candidate, 200_000).diamonds === 0)
      const run = await startChestRun(seed)
      const expected = miniChestRoll(seed, 200_000)
      const pieces = chestPieces(expected)
      expect(pieces.at(-1)).toEqual({ kind: "gold", amount: expected.gold })

      const gold = await granted(run.runId, { ...MINI_CHEST, piece: pieces.length - 1 })

      expect(gold).toMatchObject({ gold: expected.gold, diamonds: 0, repeat: false })
      await expectRefusedBy(
        run.runId,
        { ...MINI_CHEST, piece: pieces.length },
        "claim_over_limit",
        "chest_piece_out_of_range",
        { pieces: pieces.length }
      )
    })

    it("refuses a piece at or past the chest's piece count with chest_piece_out_of_range", async () => {
      const run = await startChestRun()
      const count = chestPieces(chestRoll(run.seed)).length

      for (const piece of [count, 15]) {
        await expectRefusedBy(
          run.runId,
          { ...BOSS_CHEST, piece },
          "claim_over_limit",
          "chest_piece_out_of_range",
          { pieces: count }
        )
      }
      expect((await granted(run.runId, { ...BOSS_CHEST, piece: count - 1 })).repeat).toBe(false)
    })

    it("still checks the chest index limits first", async () => {
      const run = await startChestRun()

      await expectRefusedBy(
        run.runId,
        { kind: "chest", index: 1, stageTimeMs: 300_000, piece: 15 },
        "claim_over_limit",
        "chest_index_over_bosses",
        { limit: 1 }
      )
    })

    it("refuses an out-of-range piece on a dev run without a review flag", async () => {
      await testApp.close()
      await open(true)
      const run = await startRun({ dev: true })
      const count = chestPieces(chestRoll(run.seed)).length

      await expectRefused(
        run.runId,
        { kind: "chest", index: 0, stageTimeMs: 0, piece: count },
        null
      )
    })

    it("answers a repeat of the same piece with the stored grant and grants nothing more", async () => {
      const run = await startChestRun()
      const first = await granted(run.runId, { ...BOSS_CHEST, piece: 0 })
      const stateAfterFirst = await stateOf()
      const ledgerCount = (await ledgerOf()).length

      const repeat = await granted(run.runId, { ...BOSS_CHEST, piece: 0 })

      expect(repeat).toEqual({ ...first, repeat: true })
      expect((await stateOf()).version).toBe(stateAfterFirst.version)
      expect(await ledgerOf()).toHaveLength(ledgerCount)
      expect(await itemsOf()).toHaveLength(1)
      expect(await claimRows(run.runId)).toHaveLength(1)
    })

    it("grants two pieces of one chest as two grants, and the same piece of another chest apart", async () => {
      const run = await startChestRun()
      const expected = chestRoll(run.seed)
      const goldPiece = expected.drops.length

      const item = await granted(run.runId, { ...BOSS_CHEST, piece: 0 })
      const gold = await granted(run.runId, { ...BOSS_CHEST, piece: goldPiece })
      const mini = await granted(run.runId, { ...MINI_CHEST, piece: 0 })

      expect([item.repeat, gold.repeat, mini.repeat]).toEqual([false, false, false])
      expect(item.items).toHaveLength(1)
      expect(gold.gold).toBe(expected.gold)
      expect(mini.items).toHaveLength(1)
      const rows = await claimRows(run.runId)
      expect(rows).toHaveLength(3)
      expect(
        rows
          .map((row) => `${row.kind}:${row.claimKey}:${row.piece}`)
          .sort((left, right) => left.localeCompare(right))
      ).toEqual(["chest:0:0", `chest:0:${goldPiece}`, "miniChest:0:0"])
    })

    // Research R9: the pieces of one chest come from one roll, so they carry one stage time.
    it("refuses a piece whose stage time differs from a claimed piece of the same chest", async () => {
      const run = await startChestRun()
      await granted(run.runId, { ...MINI_CHEST, piece: 0 })

      await expectRefusedBy(
        run.runId,
        { ...MINI_CHEST, stageTimeMs: 210_000, piece: 1 },
        "claim_rule",
        "chest_piece_time_mismatch",
        { stageTimeMs: 200_000 }
      )
      expect((await granted(run.runId, { ...MINI_CHEST, piece: 1 })).repeat).toBe(false)
    })

    it("pins the stage time per chest: another index or kind keeps its own time", async () => {
      const run = await startChestRun()
      await granted(run.runId, { ...MINI_CHEST, piece: 0 })

      // feature 041 T003 (research R5, FR-015): the second mini-boss starts at 270 s (150 s before),
      // so its chest is claimed at 280,000 ms (250,000 before)
      const otherMini = await granted(run.runId, {
        kind: "miniChest",
        index: 1,
        stageTimeMs: 280_000,
        piece: 0,
      })
      const boss = await granted(run.runId, { ...BOSS_CHEST, piece: 0 })

      expect([otherMini.repeat, boss.repeat]).toEqual([false, false])
      expect(await flagsOf()).toHaveLength(0)
    })

    it("refuses a stage time mismatch on a dev run without a review flag", async () => {
      await testApp.close()
      await open(true)
      const run = await startRun({ dev: true })
      await granted(run.runId, { kind: "chest", index: 0, stageTimeMs: 0, piece: 0 })

      await expectRefused(
        run.runId,
        { kind: "chest", index: 0, stageTimeMs: 5_000, piece: 1 },
        null
      )
    })

    it("answers a repeat of a claimed piece as a repeat even when its stage time differs", async () => {
      const run = await startChestRun()
      const first = await granted(run.runId, { ...MINI_CHEST, piece: 0 })

      const repeat = await granted(run.runId, { ...MINI_CHEST, stageTimeMs: 250_000, piece: 0 })

      expect(repeat).toEqual({ ...first, repeat: true })
      expect(await flagsOf()).toHaveLength(0)
    })
  })

  it("keeps a granted claim and its item after the run is abandoned", async () => {
    const run = await startRun()
    const body = await granted(run.runId, { kind: "gear", index: 0, stageTimeMs: 0 })
    await authorized(
      testApp.http.post(`/runs/${run.runId}/abandon`).send({ requestId: randomUUID() }),
      session,
      DEVICE_KEY
    )

    const state = await stateOf()

    expect(state.inventory.map((item) => item.id)).toEqual([body.items[0].id])
    expect(
      (
        await testApp.db
          .select()
          .from(items)
          .where(and(eq(items.id, body.items[0].id), eq(items.accountId, session.accountId)))
      ).length
    ).toBe(1)
    expect(toItemId(body.items[0].id)).toBe(body.items[0].id)
  })
})
