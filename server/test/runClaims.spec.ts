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
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import { createItem } from "@/data/itemFactory"
import { getItemBase } from "@/data/items.catalog"
import { chestMaterials, rollChestLoot, rollGearDrop } from "@/data/loot.rules"
import { materialDropScales, rollScrollRank, stageWaveTable } from "@/data/materialDrops.rules"
import { applyGoldBonus } from "@/data/itemOptions.rules"
import { createRng, deriveSeed } from "@/data/rng"
import {
  bossesInWave,
  bossesUpToWave,
  isEliteClaimWave,
  maxEliteDrops,
  maxGearDrops,
  maxPurityDrops,
  maxScrollDrops,
  maxStoneDrops,
  minMsToReachWave,
} from "@/data/runLimits"
import { stageNumberOf } from "@/data/stages.config"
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
// the server decides what a drop contains and whether the run could have made it.

const START = new Date("2026-10-15T10:00:00.000Z")
const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"
const OTHER_DEVICE_KEY = "6f1d7a52-3c0b-4a58-8b8e-0d2f4c6a8e10"
const STAGE_1 = toStageId("stage_1")
const STAGE_11 = toStageId("stage_11")
const STAGE_41 = toStageId("stage_41")
const STAGE_5 = toStageId("stage_5")
const STAGE_20 = toStageId("stage_20")
const STAGE_21 = toStageId("stage_21")

/** The rank the server draws for a kill scroll: the run's seed, the claim index and the stage. */
const scrollRankOf = (seed: string, index: number, stageId = STAGE_1) =>
  rollScrollRank(createRng(deriveSeed(seed, `scroll:${index}`)).next, stageNumberOf(stageId))

/** The chest the server rolls for a seed: the run's stage and stored material factor (T014). */
const chestRoll = (
  seed: string,
  wave: number,
  stageId = STAGE_1,
  factor = 1,
  index = 0,
  forceGear = false
) =>
  rollChestLoot(
    wave,
    createRng(deriveSeed(seed, `chest:${index}`)).next,
    materialDropScales(stageNumberOf(stageId), stageWaveTable(stageId, "normal"), "normal", factor),
    stageNumberOf(stageId),
    bossesInWave(stageId, wave, "normal"),
    forceGear
  )

/** A run seed whose first chest at `wave` holds an item with drop options (feature 014). */
const seedWithDropOptions = (wave: number, stageId = STAGE_1): string => {
  for (let candidate = 1; candidate < 500_000; candidate++) {
    const seed = candidate.toString(16).padStart(32, "0")
    if (chestRoll(seed, wave, stageId).items[0]?.dropOptions) return seed
  }
  throw new Error("no seed found")
}

/** A run seed whose first chest at `wave` holds an item (or none), found by search (feature 013). */
const seedWithChestItem = (wave: number, wantItem: boolean, stageId = STAGE_1): string => {
  for (let candidate = 1; candidate < 100_000; candidate++) {
    const seed = candidate.toString(16).padStart(32, "0")
    if ((chestRoll(seed, wave, stageId).items.length === 1) === wantItem) return seed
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

  /** Moves the clock to just enough server time for the player to be on `wave`. */
  const advanceToWave = (
    stageId: ReturnType<typeof toStageId>,
    difficulty: Difficulty,
    wave: number
  ) =>
    // feature 013: the earliest time can be fractional (stage scaling), so round it up to a whole ms
    time.set(new Date(START.getTime() + Math.ceil(minMsToReachWave(stageId, difficulty, wave))))

  const endRunDirectly = (
    runId: string,
    options: { endedAt: Date; survivedWaves: number; outcome?: "victory" | "death" | "surrender" }
  ) => {
    const outcome = options.outcome ?? "death"
    const result: RunResultDto = {
      outcome,
      survivedWaves: options.survivedWaves,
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
      const expected = rollGearDrop(createRng(deriveSeed(run.seed, "gear:3")).next, "regular", 1)

      const body = await granted(run.runId, { kind: "gear", index: 3, wave: 1 })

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
        rarity: "common",
        level: 0,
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
      expect(ledger[0].details).toMatchObject({ kind: "gear", index: 3, wave: 1 })
      expect(await claimRows(run.runId)).toMatchObject([
        {
          kind: "gear",
          claimKey: 3,
          wave: 1,
          granted: { itemIds: [item.id], gold: 0, diamonds: 0 },
        },
      ])
    })

    it("grants the elite drop that the seed gives for its index (common on stage 1)", async () => {
      const run = await startRun()
      advanceToWave(STAGE_1, "normal", 5)
      expect(isEliteClaimWave(STAGE_1, 5)).toBe(true)
      const expected = rollGearDrop(createRng(deriveSeed(run.seed, "elite:0")).next, "elite", 1)

      const body = await granted(run.runId, { kind: "elite", index: 0, wave: 5 })

      expect(body.items).toHaveLength(1)
      expect(body.items[0]).toEqual(createItem({ id: body.items[0].id, ...expected }))
      // feature 013: stages 1-7 drop only common gear, elites too (FR-008)
      expect(body.items[0].rarity).toBe("common")
      const [row] = await itemsOf()
      expect(row.source).toBe("gear_drop")
    })

    it("keeps the regular and the elite streams apart: the same index gives different rolls", async () => {
      const run = await startRun()
      advanceToWave(STAGE_1, "normal", 5)

      // The rolls are fixed by the seed; the claim has to follow the kind it was made for.
      const gear = await granted(run.runId, { kind: "gear", index: 0, wave: 5 })
      const elite = await granted(run.runId, { kind: "elite", index: 0, wave: 5 })

      expect(gear.items[0].rarity).toBe("common")
      expect(elite.items[0].rarity).toBe("common") // feature 013: no better tier on stage 1
      expect(gear.items[0].baseId).not.toBeUndefined()
      expect(await itemsOf()).toHaveLength(2)
    })

    // Feature 013 T008 (FR-008, FR-010, FR-011, research R3, R4): the rarity follows the run's stage.
    describe("rarity bands and the chest gear chance (feature 013)", () => {
      const setSeed = (runId: string, seed: string) =>
        testApp.db.update(runs).set({ seed }).where(eq(runs.id, runId))

      it("grants the rarity rollGearDrop gives on a stage-20 run for a regular claim", async () => {
        await unlockAllStages()
        const run = await startRun({ stageId: STAGE_20 })
        const expected = rollGearDrop(createRng(deriveSeed(run.seed, "gear:0")).next, "regular", 20)

        const body = await granted(run.runId, { kind: "gear", index: 0, wave: 1 })

        expect(["uncommon", "rare"]).toContain(expected.rarity)
        expect(body.items[0]).toEqual(createItem({ id: body.items[0].id, ...expected }))
      })

      it("grants the rarity rollGearDrop gives on a stage-20 run for an elite claim", async () => {
        await unlockAllStages()
        const run = await startRun({ stageId: STAGE_20 })
        advanceToWave(STAGE_20, "normal", 5)
        const expected = rollGearDrop(createRng(deriveSeed(run.seed, "elite:0")).next, "elite", 20)

        const body = await granted(run.runId, { kind: "elite", index: 0, wave: 5 })

        expect(body.items[0]).toEqual(createItem({ id: body.items[0].id, ...expected }))
      })

      it.each([true, false])(
        "grants exactly the items of the chest roll (an item: %s)",
        async (wantItem) => {
          await unlockAllStages()
          const seed = seedWithChestItem(10, wantItem, STAGE_20)
          const run = await startRun({ stageId: STAGE_20 })
          await setSeed(run.runId, seed)
          advanceToWave(STAGE_20, "normal", 10)
          const expected = chestRoll(seed, 10, STAGE_20)
          expect(expected.items.length).toBe(wantItem ? 1 : 0)
          const before = await stateOf()

          const body = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

          expect(body.items).toHaveLength(expected.items.length)
          body.items.forEach((item, position) => {
            expect(item).toEqual(createItem({ id: item.id, ...expected.items[position] }))
            expect(item.rarity).toBe("rare") // the chest odds of stage 20
          })
          expect(body.gold).toBe(expected.gold)
          expect(body.diamonds).toBe(expected.diamonds)
          const after = await stateOf()
          expect(after.gold).toBe(before.gold + expected.gold)
          expect(after.diamonds).toBe(before.diamonds + expected.diamonds)
        }
      )

      // Feature 014 T003 (FR-001, FR-005): a chest item with drop options is stored and returned
      // with exactly the rolled options, and the ledger's created entry lists them. A gear or elite
      // claim never has them.
      it("grants a chest item with the drop options of the roll and lists them in the ledger", async () => {
        await unlockAllStages()
        const seed = seedWithDropOptions(10, STAGE_20)
        const run = await startRun({ stageId: STAGE_20 })
        // The seed search rolls at material factor 1, so the run uses it too (the factor decides
        // whether a scroll rank is drawn, which moves the draws after it).
        await testApp.db.update(runs).set({ seed, materialFactor: 1 }).where(eq(runs.id, run.runId))
        advanceToWave(STAGE_20, "normal", 10)
        const expected = chestRoll(seed, 10, STAGE_20).items[0].dropOptions

        const body = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

        expect(expected?.length).toBeGreaterThan(0)
        expect(body.items[0].dropOptions).toEqual(expected)
        const [row] = await itemsOf()
        expect(row.dropOptions).toEqual(expected)
        const created = (await ledgerOf()).find((entry) => entry.itemChange === "created")
        expect(created?.details).toMatchObject({ dropOptions: expected })
      })

      it("never gives a gear or an elite claim drop options", async () => {
        await unlockAllStages()
        const run = await startRun({ stageId: STAGE_20 })
        advanceToWave(STAGE_20, "normal", 5)

        const gear = await granted(run.runId, { kind: "gear", index: 0, wave: 1 })
        const elite = await granted(run.runId, { kind: "elite", index: 0, wave: 5 })

        for (const item of [...gear.items, ...elite.items]) {
          expect("dropOptions" in item).toBe(false)
        }
        for (const row of await itemsOf()) expect(row.dropOptions).toEqual([])
      })

      // Hard has 5x the kills but the stage's hard factor (about 0.27) as the chance, so its limit is
      // a little above normal's (not 5x as before): an index between the two limits is granted on
      // hard and refused on normal, and the hard limit itself refuses.
      const wave = 10
      const normalLimit = maxGearDrops(STAGE_1, "normal", wave)
      const hardLimit = maxGearDrops(STAGE_1, "hard", wave)
      const between = Math.ceil(normalLimit)

      it("grants a hard run an index between the two limits and refuses the hard limit itself", async () => {
        expect(between).toBeLessThan(Math.ceil(hardLimit))
        expect(hardLimit).toBeLessThan(normalLimit * 2)
        const run = await startRun({ difficulty: "hard" })
        advanceToWave(STAGE_1, "hard", wave)

        expect((await granted(run.runId, { kind: "gear", index: between, wave })).repeat).toBe(
          false
        )
        await expectRefused(
          run.runId,
          { kind: "gear", index: Math.ceil(hardLimit), wave },
          "claim_over_limit"
        )
      })

      it("refuses the same index on a normal run", async () => {
        const run = await startRun()
        advanceToWave(STAGE_1, "normal", wave)

        await expectRefused(run.runId, { kind: "gear", index: between, wave }, "claim_over_limit")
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
      advanceToWave(STAGE_1, "normal", 10)
      const before = await stateOf()
      const expected = chestRoll(run.seed, 10)
      const expectedGold = applyGoldBonus(expected.gold, 0.4)

      const body = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })
      const repeat = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

      expect(body.gold).toBe(expectedGold)
      expect(body.diamonds).toBe(expected.diamonds)
      expect(repeat).toMatchObject({ repeat: true, gold: expectedGold })
      expect((await stateOf()).gold).toBe(before.gold + expectedGold)
      const ledger = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
      expect(ledger.reduce((total, entry) => total + entry.goldDelta, 0)).toBe(expectedGold)
    })

    it("grants the whole chest at once: all its items, gold and diamonds", async () => {
      const run = await startRun()
      advanceToWave(STAGE_1, "normal", 10)
      const before = await stateOf()
      const expected = chestRoll(run.seed, 10)

      const body = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

      expect(body.repeat).toBe(false)
      expect(body.gold).toBe(expected.gold)
      expect(body.diamonds).toBe(expected.diamonds)
      expect(body.materials).toEqual(chestMaterials(expected)) // feature 012: the rank is the roll's
      expect(body.items).toHaveLength(expected.items.length)
      body.items.forEach((item, position) => {
        expect(item).toEqual(createItem({ id: item.id, ...expected.items[position] }))
      })
      const after = await stateOf()
      expect(after.gold).toBe(before.gold + expected.gold)
      expect(after.diamonds).toBe(before.diamonds + expected.diamonds)
      expect(after.inventory).toHaveLength(expected.items.length)
      expect(after.version).toBe(before.version + 1)
      expect((await itemsOf()).every((row) => row.source === "chest")).toBe(true)
      const ledger = (await ledgerOf()).filter((entry) => entry.reason === "run_loot")
      expect(ledger.filter((entry) => entry.itemChange === "created")).toHaveLength(
        expected.items.length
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
      const seedWithScroll = (wave: number, wantScroll: boolean, rank?: string): string => {
        for (let candidate = 1; candidate < 100_000; candidate++) {
          const seed = candidate.toString(16).padStart(32, "0")
          const roll = chestRoll(seed, wave, STAGE_41)
          if (
            (roll.scrollRank !== null) === wantScroll &&
            (rank === undefined || roll.scrollRank === rank)
          ) {
            return seed
          }
        }
        throw new Error("no seed found")
      }

      const startStage41Run = async (seed: string): Promise<StartRunResponse> => {
        await unlockAllStages()
        const run = await startRun({ stageId: STAGE_41 })
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
        advanceToWave(STAGE_41, "normal", 20)
        return run
      }

      it.each(["low", "medium", "high"] as const)(
        "grants the scroll_%s the roll drew with the chest's gold and diamonds in one ledger entry",
        async (rank) => {
          const seed = seedWithScroll(20, true, rank)
          const run = await startStage41Run(seed)
          const expected = chestRoll(seed, 20, STAGE_41)
          expect(expected.scrollRank).toBe(rank)
          const material = `scroll_${rank}` as const
          const before = await stateOf()

          const body = await granted(run.runId, { kind: "chest", index: 0, wave: 20 })

          expect(body.materials).toEqual(chestMaterials(expected))
          expect(body.materials[material]).toBe(1)
          expect(body.gold).toBe(expected.gold)
          expect(body.diamonds).toBe(expected.diamonds)
          const after = await stateOf()
          expect(after.materials[material] ?? 0).toBe((before.materials[material] ?? 0) + 1)
          const currencyEntries = (await ledgerOf()).filter(
            (entry) => entry.reason === "run_loot" && entry.itemChange === null
          )
          expect(currencyEntries).toHaveLength(1)
          expect(currencyEntries[0]).toMatchObject({
            goldDelta: expected.gold,
            diamondsDelta: expected.diamonds,
          })
          expect(currencyEntries[0].materialDeltas[material]).toBe(1)
          const [stored] = await claimRows(run.runId)
          expect(stored.granted.materials?.[material]).toBe(1)
        }
      )

      it("rolls a wave-10 chest's scroll too (every boss chest is on the budget)", async () => {
        let seed = ""
        for (let candidate = 1; seed === "" && candidate < 100_000; candidate++) {
          const probe = candidate.toString(16).padStart(32, "0")
          if (chestRoll(probe, 10).scrollRank !== null) seed = probe
        }
        expect(seed).not.toBe("")
        const run = await startRun()
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
        advanceToWave(STAGE_1, "normal", 10)

        const body = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

        expect(body.materials).toEqual(chestMaterials(chestRoll(seed, 10)))
        expect(Object.keys(body.materials).some((key) => key.startsWith("scroll_"))).toBe(true)
      })

      it("rolls with the run's stored factor: a chest that hit at 1 can miss at 0.1, never the reverse", async () => {
        let hitAtOneOnly = ""
        let hitAtTenth = 0
        for (let candidate = 1; candidate < 20_000; candidate++) {
          const probe = candidate.toString(16).padStart(32, "0")
          const atOne = chestRoll(probe, 10, STAGE_1, 1).scrollRank
          const atTenth = chestRoll(probe, 10, STAGE_1, 0.1).scrollRank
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
        advanceToWave(STAGE_1, "normal", 10)

        const body = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

        expect(body.materials).toEqual(chestMaterials(chestRoll(hitAtOneOnly, 10, STAGE_1, 0.1)))
        expect(Object.keys(body.materials).some((key) => key.startsWith("scroll_"))).toBe(false)
      })

      it("answers a repeat with the stored value and grants nothing more", async () => {
        const run = await startStage41Run(seedWithScroll(20, true))
        const first = await granted(run.runId, { kind: "chest", index: 0, wave: 20 })
        const stateAfterFirst = await stateOf()
        const ledgerCount = (await ledgerOf()).length

        const repeat = await granted(run.runId, { kind: "chest", index: 0, wave: 20 })

        expect(repeat.repeat).toBe(true)
        expect(repeat.materials).toEqual(first.materials)
        expect((await stateOf()).materials).toEqual(stateAfterFirst.materials)
        expect(await ledgerOf()).toHaveLength(ledgerCount)
      })

      it("grants no scroll when the seeded roll says none", async () => {
        const run = await startStage41Run(seedWithScroll(20, false))

        const body = await granted(run.runId, { kind: "chest", index: 0, wave: 20 })

        expect(Object.keys(body.materials).some((key) => key.startsWith("scroll_"))).toBe(false)
        expect(
          Object.keys((await stateOf()).materials).some((key) => key.startsWith("scroll_"))
        ).toBe(false)
      })

      it("answers a repeat of a claim written before 012 (old counters only) with no materials", async () => {
        const run = await startStage41Run(seedWithScroll(20, true))
        await granted(run.runId, { kind: "chest", index: 0, wave: 20 })
        const [row] = await claimRows(run.runId)
        const { itemIds, gold, diamonds } = row.granted
        await testApp.db
          .update(runClaims)
          .set({
            granted: { itemIds, gold, diamonds, rareScrolls: 1, enhancementStones: 1 } as never,
          })
          .where(eq(runClaims.runId, run.runId))

        const repeat = await granted(run.runId, { kind: "chest", index: 0, wave: 20 })

        expect(repeat.repeat).toBe(true)
        expect(repeat.materials).toEqual({})
      })

      it("grants no materials for gear claims", async () => {
        const run = await startRun()
        const body = await granted(run.runId, { kind: "gear", index: 0, wave: 1 })
        expect(body.materials).toEqual({})
      })
    })

    // Feature 011 T016 (research R6, R7, contracts/player-api.md "claims"), moved to materials by
    // 012 T005: stone and purity claims grant one material each, with no roll; a boss chest may
    // hold one of each, drawn last.
    describe("stones", () => {
      it("grants 1 Enhancement Stone for a stone claim, with a run_loot ledger entry", async () => {
        const run = await startRun()
        advanceToWave(STAGE_1, "normal", 3)
        const before = await stateOf()

        const body = await granted(run.runId, { kind: "stone", index: 0, wave: 3 })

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
          details: { kind: "stone", index: 0, wave: 3 },
        })
        const [stored] = await claimRows(run.runId)
        expect(stored.granted).toMatchObject({ itemIds: [], materials: { enhancement_stone: 1 } })
      })

      it("grants 1 Purity Stone for a purity claim", async () => {
        const run = await startRun()
        advanceToWave(STAGE_1, "normal", 3)

        const body = await granted(run.runId, { kind: "purity", index: 0, wave: 3 })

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
          details: { kind: "purity", index: 0, wave: 3 },
        })
      })

      it.each(["stone", "purity"] as const)(
        "answers a repeat of a %s claim with the stored grant and grants nothing more",
        async (kind) => {
          const run = await startRun()
          advanceToWave(STAGE_1, "normal", 3)
          const first = await granted(run.runId, { kind, index: 0, wave: 3 })
          const stateAfterFirst = await stateOf()
          const ledgerCount = (await ledgerOf()).length

          const repeat = await granted(run.runId, { kind, index: 0, wave: 3 })

          expect(repeat).toEqual({ ...first, repeat: true })
          const after = await stateOf()
          expect(after.materials).toEqual(stateAfterFirst.materials)
          expect(after.version).toBe(stateAfterFirst.version)
          expect(await ledgerOf()).toHaveLength(ledgerCount)
        }
      )

      it("counts the kinds apart: stone 0, purity 0 and gear 0 are three claims", async () => {
        const run = await startRun()
        await granted(run.runId, { kind: "stone", index: 0, wave: 1 })
        await granted(run.runId, { kind: "purity", index: 0, wave: 1 })
        const gear = await granted(run.runId, { kind: "gear", index: 0, wave: 1 })

        expect(gear.repeat).toBe(false)
        expect(gear.materials).toEqual({})
        expect(await claimRows(run.runId)).toHaveLength(3)
      })

      // A chest holds a stone only when the seeded roll says so; the tests pick a seed that does.
      const seedWhere = (hasStone: "enhancementStones" | "purityStones"): string => {
        for (let candidate = 1; candidate < 400_000; candidate++) {
          const seed = candidate.toString(16).padStart(32, "0")
          if (chestRoll(seed, 10)[hasStone] === 1) return seed
        }
        throw new Error("no seed found")
      }

      it.each([
        ["enhancementStones", "enhancement_stone"],
        ["purityStones", "purity_stone"],
      ] as const)(
        "grants a chest's %s with its gold in the same ledger entry",
        async (field, material) => {
          const seed = seedWhere(field)
          const run = await startRun()
          await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
          advanceToWave(STAGE_1, "normal", 10)
          const expected = chestRoll(seed, 10)
          const before = await stateOf()

          const body = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

          expect(body.materials[material]).toBe(1)
          expect(body.gold).toBe(expected.gold)
          const after = await stateOf()
          expect(after.materials[material]).toBe((before.materials[material] ?? 0) + 1)
          const currencyEntries = (await ledgerOf()).filter(
            (entry) => entry.reason === "run_loot" && entry.itemChange === null
          )
          expect(currencyEntries).toHaveLength(1)
          expect(currencyEntries[0]).toMatchObject({
            goldDelta: expected.gold,
            diamondsDelta: expected.diamonds,
          })
          expect(currencyEntries[0].materialDeltas.enhancement_stone ?? 0).toBe(
            expected.enhancementStones
          )
          expect(currencyEntries[0].materialDeltas.purity_stone ?? 0).toBe(expected.purityStones)
          const [stored] = await claimRows(run.runId)
          expect(stored.granted.materials?.[material]).toBe(1)

          const repeat = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })
          expect(repeat.repeat).toBe(true)
          expect(repeat.materials[material]).toBe(1)
          expect((await stateOf()).materials[material]).toBe(after.materials[material])
        }
      )

      it("grants no stone for a chest whose roll holds none", async () => {
        // The run's seed is random; pick one whose chest roll holds no stone.
        let seed = ""
        for (let candidate = 1; seed === "" && candidate < 1000; candidate++) {
          const probe = candidate.toString(16).padStart(32, "0")
          const roll = chestRoll(probe, 10)
          if (roll.enhancementStones + roll.purityStones === 0) seed = probe
        }
        expect(seed).not.toBe("")
        const run = await startRun()
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
        advanceToWave(STAGE_1, "normal", 10)

        const body = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

        expect(body.materials.enhancement_stone).toBeUndefined()
        expect(body.materials.purity_stone).toBeUndefined()
      })

      it("answers a repeat of a claim written before 012 (old stone counters) with no materials", async () => {
        const run = await startRun()
        advanceToWave(STAGE_1, "normal", 3)
        await granted(run.runId, { kind: "stone", index: 0, wave: 3 })
        await testApp.db
          .update(runClaims)
          .set({
            granted: { itemIds: [], gold: 0, diamonds: 0, enhancementStones: 1 } as never,
          })
          .where(eq(runClaims.runId, run.runId))

        const repeat = await granted(run.runId, { kind: "stone", index: 0, wave: 3 })

        expect(repeat).toMatchObject({ repeat: true, materials: {} })
      })

      it("grants no stones for gear and elite claims", async () => {
        const run = await startRun()
        const body = await granted(run.runId, { kind: "gear", index: 0, wave: 1 })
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
        advanceToWave(STAGE_1, "normal", 3)
        const before = await stateOf()

        const body = await granted(run.runId, { kind: "scroll", index: 0, wave: 3 })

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
          details: { kind: "scroll", index: 0, wave: 3, material: "scroll_medium" },
        })
        const [stored] = await claimRows(run.runId)
        expect(stored.granted).toMatchObject({ itemIds: [], materials: { scroll_medium: 1 } })
      })

      it("answers a repeat with the stored grant and adds nothing", async () => {
        const run = await startRun()
        advanceToWave(STAGE_1, "normal", 3)
        const first = await granted(run.runId, { kind: "scroll", index: 0, wave: 3 })
        const stateAfterFirst = await stateOf()
        const ledgerCount = (await ledgerOf()).length

        const repeat = await granted(run.runId, { kind: "scroll", index: 0, wave: 3 })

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
        advanceToWave(STAGE_1, "normal", 3)
        const onStage1 = await granted(stage1.runId, { kind: "scroll", index: 0, wave: 3 })

        const second = await newSession()
        await testApp.db
          .update(playerStates)
          .set({
            unlockedStages: ["stage_1", "stage_2", "stage_3", "stage_4", "stage_5"].map(toStageId),
          })
          .where(eq(playerStates.accountId, second.accountId))
        const stage5 = await startRun({ stageId: STAGE_5, who: second })
        await testApp.db.update(runs).set({ seed }).where(eq(runs.id, stage5.runId))
        // The second run starts at the moved clock, so the wait is relative to its start. Rounded
        // up (feature 013): stage 5's reach time has a fraction and the clock holds whole ms.
        time.advanceMs(Math.ceil(minMsToReachWave(STAGE_5, "normal", 3)))
        const response = await claim(
          stage5.runId,
          { kind: "scroll", index: 0, wave: 3 },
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
        advanceToWave(STAGE_1, "normal", 3)

        const first = await granted(run.runId, { kind: "scroll", index: 0, wave: 3 })
        const second = await granted(run.runId, { kind: "scroll", index: 1, wave: 3 })

        expect(first.materials).toEqual({ [`scroll_${scrollRankOf(seed, 0)}`]: 1 })
        expect(second.materials).toEqual({ [`scroll_${scrollRankOf(seed, 1)}`]: 1 })
        expect(first.materials).not.toEqual(second.materials)
      })

      it("counts the kinds apart: a stone and a scroll with the same index are two claims", async () => {
        const run = await startRun()
        advanceToWave(STAGE_1, "normal", 3)

        const stone = await granted(run.runId, { kind: "stone", index: 0, wave: 3 })
        const scroll = await granted(run.runId, { kind: "scroll", index: 0, wave: 3 })

        expect(stone).toMatchObject({ repeat: false, materials: { enhancement_stone: 1 } })
        expect(scroll.repeat).toBe(false)
        expect(Object.keys(scroll.materials)).toHaveLength(1)
        expect(Object.keys(scroll.materials)[0]).toMatch(/^scroll_/)
        expect(await claimRows(run.runId)).toHaveLength(2)
      })
    })

    it("gives the same chest to the same seed and index whatever else was claimed", async () => {
      const run = await startRun()
      advanceToWave(STAGE_1, "normal", 10)
      await granted(run.runId, { kind: "gear", index: 0, wave: 10 })
      const expected = chestRoll(run.seed, 10)

      const body = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

      expect(body.gold).toBe(expected.gold)
      expect(body.items.map((item) => item.baseId)).toEqual(expected.items.map((i) => i.baseId))
    })

    it("sets last_activity_at on a granted claim", async () => {
      const run = await startRun()
      time.advanceMs(2 * HOUR_MS)

      await granted(run.runId, { kind: "gear", index: 0, wave: 1 })

      const [row] = await testApp.db.select().from(runs).where(eq(runs.id, run.runId))
      expect(row.lastActivityAt).toEqual(time.clock())
    })
  })

  describe("repeats", () => {
    it("answers a repeat of the same kind and index with the stored grant and grants nothing new", async () => {
      const run = await startRun()
      advanceToWave(STAGE_1, "normal", 10)
      const first = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })
      const stateAfterFirst = await stateOf()
      const ledgerCount = (await ledgerOf()).length

      const repeat = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

      expect(repeat.repeat).toBe(true)
      expect(repeat.gold).toBe(first.gold)
      expect(repeat.diamonds).toBe(first.diamonds)
      expect(repeat.items).toEqual(first.items)
      const after = await stateOf()
      expect(after.version).toBe(stateAfterFirst.version)
      expect(after.gold).toBe(stateAfterFirst.gold)
      expect(after.inventory).toHaveLength(stateAfterFirst.inventory.length)
      expect(await ledgerOf()).toHaveLength(ledgerCount)
      expect(await claimRows(run.runId)).toHaveLength(1)
    })

    // Items dismantled since the grant are gone, so a repeat leaves them out. The gold and diamonds
    // of the stored grant are unchanged. The client never adds a repeat's items again. An item of
    // an active run can't be dismantled (FR-010a), so the run ends first; a claim for a run that
    // ended less than 24 hours ago is still answered.
    it("leaves an item dismantled since out of a repeat, with the same gold and diamonds", async () => {
      const run = await startRun()
      await testApp.db
        .update(runs)
        .set({ seed: seedWithChestItem(10, true) })
        .where(eq(runs.id, run.runId))
      advanceToWave(STAGE_1, "normal", 10)
      const first = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })
      // feature 013: a chest holds at most one item; the seed is replaced by one whose chest has it
      expect(first.items.length).toBe(1)
      const ended = await authorized(
        testApp.http.post(`/runs/${run.runId}/end`).send({
          requestId: randomUUID(),
          outcome: "death",
          survivedWaves: 10,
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

      const repeat = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

      expect(repeat.repeat).toBe(true)
      expect(repeat.items.map((item) => item.id)).toEqual(kept.map((item) => item.id))
      expect(repeat.gold).toBe(first.gold)
      expect(repeat.diamonds).toBe(first.diamonds)
      expect(await ledgerOf()).toHaveLength(ledgerCount)
      expect(await itemsOf()).toHaveLength(kept.length)
    })

    it("treats a repeat as a repeat even when its wave differs", async () => {
      const run = await startRun()
      advanceToWave(STAGE_1, "normal", 5)
      const first = await granted(run.runId, { kind: "gear", index: 1, wave: 2 })

      const repeat = await granted(run.runId, { kind: "gear", index: 1, wave: 4 })

      expect(repeat.repeat).toBe(true)
      expect(repeat.items).toEqual(first.items)
      expect(await itemsOf()).toHaveLength(1)
    })

    it("counts kinds separately: gear 0 and elite 0 are two claims", async () => {
      const run = await startRun()
      advanceToWave(STAGE_1, "normal", 5)

      await granted(run.runId, { kind: "gear", index: 0, wave: 5 })
      const elite = await granted(run.runId, { kind: "elite", index: 0, wave: 5 })

      expect(elite.repeat).toBe(false)
      expect(await claimRows(run.runId)).toHaveLength(2)
    })
  })

  describe("the device key", () => {
    it("refuses another device key with RUN_OTHER_DEVICE and grants nothing", async () => {
      const run = await startRun()

      const response = await claim(
        run.runId,
        { kind: "gear", index: 0, wave: 1 },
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
        { kind: "gear", index: 0, wave: 1 },
        {
          deviceKey: null,
        }
      )

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
    })

    it("refuses another device key even for a repeat of a granted claim", async () => {
      const run = await startRun()
      await granted(run.runId, { kind: "gear", index: 0, wave: 1 })

      const response = await claim(
        run.runId,
        { kind: "gear", index: 0, wave: 1 },
        {
          deviceKey: OTHER_DEVICE_KEY,
        }
      )

      expect(errorOf(response).code).toBe("RUN_OTHER_DEVICE")
    })
  })

  describe("validation", () => {
    it.each([
      ["an unknown kind", { kind: "potion", index: 0, wave: 1 }],
      ["a scroll claim with a rank field", { kind: "scroll", index: 0, wave: 1, rank: "highest" }],
      ["a negative index", { kind: "gear", index: -1, wave: 1 }],
      ["a fractional index", { kind: "gear", index: 0.5, wave: 1 }],
      ["wave 0", { kind: "gear", index: 0, wave: 0 }],
      ["a missing wave", { kind: "gear", index: 0 }],
      ["an unknown field", { kind: "gear", index: 0, wave: 1, itemId: "x" }],
    ])("refuses %s with VALIDATION_FAILED", async (_name, body) => {
      const run = await startRun()

      const response = await claim(run.runId, body)

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
    })

    it("refuses a runId that is not a UUID", async () => {
      const response = await claim("not-a-uuid", { kind: "gear", index: 0, wave: 1 })

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
    })
  })

  describe("claims the run could not have made", () => {
    it("refuses a wave beyond the stage", async () => {
      const run = await startRun()
      time.advanceMs(2 * HOUR_MS)

      await expectRefused(run.runId, { kind: "gear", index: 0, wave: 11 }, "claim_rule")
    })

    it("refuses a wave that is not reachable in the elapsed server time", async () => {
      const run = await startRun()

      await expectRefused(run.runId, { kind: "gear", index: 0, wave: 10 }, "claim_rule")
    })

    it("accepts a wave at exactly the earliest time it can be reached and refuses 1 ms before", async () => {
      const early = await startRun()
      time.set(new Date(START.getTime() + minMsToReachWave(STAGE_1, "normal", 10) - 1))
      await expectRefused(early.runId, { kind: "chest", index: 0, wave: 10 }, "claim_rule")

      time.advanceMs(1)
      const body = await granted(early.runId, { kind: "chest", index: 0, wave: 10 })

      expect(body.repeat).toBe(false)
    })

    it("refuses an elite claim at a wave without an elite", async () => {
      const run = await startRun()
      time.advanceMs(2 * HOUR_MS)
      expect(isEliteClaimWave(STAGE_1, 2)).toBe(false)

      await expectRefused(run.runId, { kind: "elite", index: 0, wave: 2 }, "claim_rule")
    })

    // feature 013: stage 11 has 15 waves and only wave 10 is a boss wave
    it("refuses a chest at wave 15 of stage 11, which has no boss", async () => {
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_11 })
      advanceToWave(STAGE_11, "normal", 15)
      expect(bossesInWave(STAGE_11, 15, "normal")).toBe(0)

      await expectRefused(run.runId, { kind: "chest", index: 0, wave: 15 }, "claim_rule")
    })

    it("accepts a gear claim at a boss wave: its company counts as kills", async () => {
      const run = await startRun()
      advanceToWave(STAGE_1, "normal", 10)
      // wave 10 added kills over wave 9, so the limit is higher than at wave 9
      expect(maxGearDrops(STAGE_1, "normal", 10)).toBeGreaterThan(
        maxGearDrops(STAGE_1, "normal", 9)
      )

      const body = await granted(run.runId, { kind: "gear", index: 0, wave: 10 })

      expect(body.repeat).toBe(false)
    })

    it("refuses a chest at a wave without a boss", async () => {
      const run = await startRun()
      time.advanceMs(2 * HOUR_MS)

      await expectRefused(run.runId, { kind: "chest", index: 0, wave: 5 }, "claim_rule")
    })

    it("refuses index 1 at wave 10 on stage 1 by the chest index limit", async () => {
      const run = await startRun()
      advanceToWave(STAGE_1, "normal", 10)
      expect(bossesInWave(STAGE_1, 10, "normal")).toBe(1)
      await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

      // feature 013: index 1 is above the bosses so far (1), so the index limit answers first
      // (FR-017); the count limit itself is tested on stage 21 below, where indexes allow it.
      await expectRefusedBy(
        run.runId,
        { kind: "chest", index: 1, wave: 10 },
        "claim_over_limit",
        "chest_index_over_bosses",
        { limit: 1 }
      )
    })

    it("refuses a regular drop index at or above maxGearDrops", async () => {
      const run = await startRun()
      const limit = maxGearDrops(STAGE_1, "normal", 1)
      const lastAllowed = Math.ceil(limit) - 1

      const accepted = await granted(run.runId, { kind: "gear", index: lastAllowed, wave: 1 })
      expect(accepted.repeat).toBe(false)

      await expectRefused(
        run.runId,
        { kind: "gear", index: Math.ceil(limit), wave: 1 },
        "claim_over_limit"
      )
    })

    it("refuses an elite drop index at or above maxEliteDrops", async () => {
      const run = await startRun()
      advanceToWave(STAGE_1, "normal", 5)
      const limit = maxEliteDrops(STAGE_1, "normal", 5)
      await granted(run.runId, { kind: "elite", index: Math.ceil(limit) - 1, wave: 5 })

      await expectRefused(
        run.runId,
        { kind: "elite", index: Math.ceil(limit), wave: 5 },
        "claim_over_limit"
      )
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
        const limit = limitOf(STAGE_1, "normal", 1, run.materialFactor)

        const accepted = await granted(run.runId, { kind, index: Math.ceil(limit) - 1, wave: 1 })
        expect(accepted.repeat).toBe(false)

        await expectRefused(
          run.runId,
          { kind, index: Math.ceil(limit), wave: 1 },
          "claim_over_limit"
        )
        const flags = await flagsOf()
        expect(flags[flags.length - 1].details).toMatchObject({ rule })
      })

      it("refuses a wave beyond the stage", async () => {
        const run = await startRun()
        time.advanceMs(2 * HOUR_MS)

        await expectRefused(run.runId, { kind, index: 0, wave: 11 }, "claim_rule")
      })

      it("refuses a wave that is not reachable in the elapsed server time", async () => {
        const run = await startRun()

        await expectRefused(run.runId, { kind, index: 0, wave: 10 }, "claim_rule")
      })

      it("refuses a wave above the survivedWaves of an ended run", async () => {
        const run = await startRun()
        time.advanceMs(2 * HOUR_MS)
        await endRunDirectly(run.runId, { endedAt: time.clock(), survivedWaves: 2 })

        await expectRefused(run.runId, { kind, index: 0, wave: 3 }, "claim_rule")
      })

      it("is skipped by a dev run's limits", async () => {
        await testApp.close()
        await open(true)
        const run = await startRun({ dev: true })

        const body = await granted(run.runId, { kind, index: 500_000, wave: 99 })

        expect(body.repeat).toBe(false)
        expect(await flagsOf()).toHaveLength(0)
      })
    })

    // Wave 10 of stage 5 normal is where the factor changes the whole-number limit of both kinds
    // (scroll 6 at factor 1, 4 at 0.1; stone 5 and 4); at wave 1 both round to the same index, so
    // such a test could not fail if the server ignored the run's stored factor. Feature 013 T014
    // (budget per wave played): stage 1 no longer separates the stone limit at any wave, so the
    // test moved from stage 1 wave 9 to stage 5 wave 10. Purity's limits are covered by
    // runLimits.spec.ts.
    describe.each([
      ["scroll", maxScrollDrops],
      ["stone", maxStoneDrops],
    ] as const)("%s claims use the run's stored factor", (kind, limitOf) => {
      const WAVE = 10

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
        const atFull = Math.ceil(limitOf(STAGE_5, "normal", WAVE, 1))
        const atTenth = Math.ceil(limitOf(STAGE_5, "normal", WAVE, 0.1))
        expect(atTenth).toBeLessThan(atFull)
        await unlockUpToStage5()
        const run = await startRun({ stageId: STAGE_5 })
        expect(run.materialFactor).toBe(1)
        advanceToWave(STAGE_5, "normal", WAVE)

        const body = await granted(run.runId, { kind, index: atFull - 1, wave: WAVE })

        expect(body.repeat).toBe(false)
      })

      it("refuses at factor 0.1 the index that factor 1 accepts", async () => {
        const atFull = Math.ceil(limitOf(STAGE_5, "normal", WAVE, 1))
        const atTenth = Math.ceil(limitOf(STAGE_5, "normal", WAVE, 0.1))
        expect(atTenth).toBeLessThan(atFull)
        await unlockUpToStage5()
        const run = await startRun({ stageId: STAGE_5 })
        await testApp.db.update(runs).set({ materialFactor: 0.1 }).where(eq(runs.id, run.runId))
        advanceToWave(STAGE_5, "normal", WAVE)

        await granted(run.runId, { kind, index: atTenth - 1, wave: WAVE })
        await expectRefused(run.runId, { kind, index: atFull - 1, wave: WAVE }, "claim_over_limit")
      })
    })

    it("writes no review flag for a claim that is granted", async () => {
      const run = await startRun()

      await granted(run.runId, { kind: "gear", index: 0, wave: 1 })

      expect(await flagsOf()).toHaveLength(0)
    })

    it("does not make a refused claim a repeat: a later valid claim for the same index still works", async () => {
      const run = await startRun()
      await expectRefused(run.runId, { kind: "chest", index: 0, wave: 10 }, "claim_rule")
      advanceToWave(STAGE_1, "normal", 10)

      const body = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

      expect(body.repeat).toBe(false)
    })
  })

  describe("normal play passes", () => {
    it("accepts the 3rd regular drop and the 1st elite drop in stage 41, wave 15", async () => {
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_41 })
      advanceToWave(STAGE_41, "normal", 15)
      expect(isEliteClaimWave(STAGE_41, 15)).toBe(true)

      await granted(run.runId, { kind: "gear", index: 0, wave: 15 })
      await granted(run.runId, { kind: "gear", index: 1, wave: 15 })
      const third = await granted(run.runId, { kind: "gear", index: 2, wave: 15 })
      const elite = await granted(run.runId, { kind: "elite", index: 0, wave: 15 })

      expect(third.repeat).toBe(false)
      expect(elite.repeat).toBe(false)
      expect(await flagsOf()).toHaveLength(0)
    })

    it("counts regular and elite drops apart: regular drops never push the elite indices", async () => {
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_41 })
      advanceToWave(STAGE_41, "normal", 15)
      const regularLimit = Math.ceil(maxGearDrops(STAGE_41, "normal", 15))
      for (let index = 0; index < Math.min(regularLimit, 5); index++) {
        await granted(run.runId, { kind: "gear", index, wave: 15 })
      }

      const elite = await granted(run.runId, { kind: "elite", index: 0, wave: 15 })

      expect(elite.repeat).toBe(false)
    })

    it("accepts 5 chests at a boss wave on hard and refuses the 6th", async () => {
      const run = await startRun({ difficulty: "hard" })
      advanceToWave(STAGE_1, "hard", 10)
      expect(bossesInWave(STAGE_1, 10, "hard")).toBe(5)
      for (let index = 0; index < 5; index++) {
        const body = await granted(run.runId, { kind: "chest", index, wave: 10 })
        expect(body.repeat).toBe(false)
      }

      // feature 013: index 5 is at or above the 5 bosses of waves up to 10 (chest index limit, FR-017)
      await expectRefusedBy(
        run.runId,
        { kind: "chest", index: 5, wave: 10 },
        "claim_over_limit",
        "chest_index_over_bosses",
        { limit: 5 }
      )
    })
  })

  // Feature 013 T013 (FR-017, research R7): a chest's index counts boss deaths in order, so an
  // index at or above the bosses up to the claim's wave cannot be real.
  describe("the chest index limit", () => {
    it("on stage 21 normal: 1 boss by wave 10, 3 by wave 20", async () => {
      expect(bossesUpToWave(STAGE_21, 10, "normal")).toBe(1)
      expect(bossesUpToWave(STAGE_21, 20, "normal")).toBe(3)
    })

    it("refuses index 1 at wave 10 although the wave has a boss, with limit 1", async () => {
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_21 })
      advanceToWave(STAGE_21, "normal", 10)
      expect(bossesInWave(STAGE_21, 10, "normal")).toBe(1)

      await expectRefusedBy(
        run.runId,
        { kind: "chest", index: 1, wave: 10 },
        "claim_over_limit",
        "chest_index_over_bosses",
        { limit: 1 }
      )
      expect((await granted(run.runId, { kind: "chest", index: 0, wave: 10 })).repeat).toBe(false)
    })

    it("refuses index 3 and index 1_000 at wave 20, with limit 3", async () => {
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_21 })
      advanceToWave(STAGE_21, "normal", 20)

      for (const index of [3, 1_000]) {
        await expectRefusedBy(
          run.runId,
          { kind: "chest", index, wave: 20 },
          "claim_over_limit",
          "chest_index_over_bosses",
          { limit: 3 }
        )
      }
    })

    it("grants indexes 1 and 2 at wave 20, then refuses a third wave-20 chest by the count limit", async () => {
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_21 })
      advanceToWave(STAGE_21, "normal", 20)

      for (const index of [1, 2]) {
        expect((await granted(run.runId, { kind: "chest", index, wave: 20 })).repeat).toBe(false)
      }

      await expectRefusedBy(
        run.runId,
        { kind: "chest", index: 0, wave: 20 },
        "claim_rule",
        "chests_over_bosses",
        { bosses: 2, claimed: 2 }
      )
    })

    // Feature 013 T014 (research R6): on a 2-boss wave each chest carries half the material chance.
    // Same seed and index give the same materials on both sides, with bossCount 2.
    it("rolls a stage 21 wave 20 chest's materials with bossCount 2, as the client does", async () => {
      const scales = materialDropScales(21, stageWaveTable(STAGE_21, "normal"), "normal", 1)
      const rollWithBosses = (seed: string, bossCount: number) =>
        rollChestLoot(20, createRng(deriveSeed(seed, "chest:1")).next, scales, 21, bossCount)
      // A seed whose chest hits a scroll with the whole chance but misses with the half chance.
      let seed = ""
      for (let candidate = 1; candidate < 100_000 && seed === ""; candidate++) {
        const probe = candidate.toString(16).padStart(32, "0")
        if (
          rollWithBosses(probe, 1).scrollRank !== null &&
          rollWithBosses(probe, 2).scrollRank === null
        ) {
          seed = probe
        }
      }
      expect(seed).not.toBe("")
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_21 })
      await testApp.db.update(runs).set({ seed }).where(eq(runs.id, run.runId))
      advanceToWave(STAGE_21, "normal", 20)

      const body = await granted(run.runId, { kind: "chest", index: 1, wave: 20 })

      expect(body.materials).toEqual(chestMaterials(chestRoll(seed, 20, STAGE_21, 1, 1)))
      expect(body.materials).toEqual(chestMaterials(rollWithBosses(seed, 2)))
      expect(Object.keys(body.materials).some((key) => key.startsWith("scroll_"))).toBe(false)
    })

    it("does not count a repeated claim twice: it returns the stored grant", async () => {
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_21 })
      advanceToWave(STAGE_21, "normal", 20)
      const first = await granted(run.runId, { kind: "chest", index: 1, wave: 20 })
      const repeat = await granted(run.runId, { kind: "chest", index: 1, wave: 20 })
      expect(repeat.repeat).toBe(true)
      expect(repeat.items).toEqual(first.items)

      expect((await granted(run.runId, { kind: "chest", index: 2, wave: 20 })).repeat).toBe(false)
    })

    it("on stage 41 normal, wave 30: grants indexes 2, 3 and 4 and refuses 5", async () => {
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_41 })
      advanceToWave(STAGE_41, "normal", 30)
      expect(bossesUpToWave(STAGE_41, 30, "normal")).toBe(5)

      for (const index of [2, 3, 4]) {
        expect((await granted(run.runId, { kind: "chest", index, wave: 30 })).repeat).toBe(false)
      }

      await expectRefusedBy(
        run.runId,
        { kind: "chest", index: 5, wave: 30 },
        "claim_over_limit",
        "chest_index_over_bosses",
        { limit: 5 }
      )
    })

    it("on hard stage 1, wave 10: grants indexes 0 to 4 and refuses 5", async () => {
      const run = await startRun({ difficulty: "hard" })
      advanceToWave(STAGE_1, "hard", 10)
      for (let index = 0; index < 5; index++) {
        expect((await granted(run.runId, { kind: "chest", index, wave: 10 })).repeat).toBe(false)
      }

      await expectRefusedBy(
        run.runId,
        { kind: "chest", index: 5, wave: 10 },
        "claim_over_limit",
        "chest_index_over_bosses",
        { limit: 5 }
      )
    })

    it("is skipped by a dev run, like the count limit", async () => {
      await testApp.close()
      await open(true)
      const run = await startRun({ dev: true })

      const body = await granted(run.runId, { kind: "chest", index: 1_000, wave: 10 })

      expect(body.repeat).toBe(false)
      expect(await flagsOf()).toHaveLength(0)
    })
  })

  describe("dev runs", () => {
    beforeEach(async () => {
      await testApp.close()
      await open(true)
    })

    it("skip every limit: any wave, any index, any kind, at any time", async () => {
      const run = await startRun({ dev: true })

      const chestAtNonBossWave = await granted(run.runId, { kind: "chest", index: 0, wave: 5 })
      const secondChest = await granted(run.runId, { kind: "chest", index: 1, wave: 5 })
      const eliteAtPlainWave = await granted(run.runId, { kind: "elite", index: 0, wave: 2 })
      const hugeIndex = await granted(run.runId, { kind: "gear", index: 500_000, wave: 1 })
      const beyondStage = await granted(run.runId, { kind: "gear", index: 0, wave: 99 })

      for (const body of [
        chestAtNonBossWave,
        secondChest,
        eliteAtPlainWave,
        hugeIndex,
        beyondStage,
      ]) {
        expect(body.repeat).toBe(false)
      }
      expect(await flagsOf()).toHaveLength(0)
    })

    // Feature 013 T008 (FR-022, research R13): the test-only chest switch. A dev run's chest on a wave
    // without a boss holds one item; a boss-wave chest follows the normal gear chance. The normal run
    // refuses the same claim ("refuses a chest at a wave without a boss", guard 4).
    it("grants a chest on a wave without a boss exactly one item (forceGear)", async () => {
      const run = await startRun({ dev: true })

      for (let index = 0; index < 20; index++) {
        const body = await granted(run.runId, { kind: "chest", index, wave: 5 })
        const expected = chestRoll(run.seed, 5, STAGE_1, 1, index, true)
        expect(body.items).toHaveLength(1)
        expect(body.items[0]).toEqual(createItem({ id: body.items[0].id, ...expected.items[0] }))
      }
    })

    it("grants a boss-wave chest the normal gear chance, not the switch", async () => {
      const run = await startRun({ dev: true })
      const withoutItem = seedWithChestItem(10, false)
      await testApp.db.update(runs).set({ seed: withoutItem }).where(eq(runs.id, run.runId))

      const body = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

      expect(body.items).toEqual([])
    })

    it("still answer a repeat with the stored grant", async () => {
      const run = await startRun({ dev: true })
      const first = await granted(run.runId, { kind: "gear", index: 0, wave: 9 })

      const repeat = await granted(run.runId, { kind: "gear", index: 0, wave: 9 })

      expect(repeat.repeat).toBe(true)
      expect(repeat.items).toEqual(first.items)
      expect(await itemsOf()).toHaveLength(1)
    })

    it("still check the device key", async () => {
      const run = await startRun({ dev: true })

      const response = await claim(
        run.runId,
        { kind: "gear", index: 0, wave: 1 },
        {
          deviceKey: OTHER_DEVICE_KEY,
        }
      )

      expect(errorOf(response).code).toBe("RUN_OTHER_DEVICE")
    })

    // The rule that an ended run's loot comes from waves it reached is not a plausibility limit,
    // so dev runs keep the refusal, but a dev run never writes a review flag.
    it("still refuse a wave above the survivedWaves of an ended run, without a review flag", async () => {
      const run = await startRun({ dev: true })
      await endRunDirectly(run.runId, {
        endedAt: new Date(START.getTime() + 1_000),
        survivedWaves: 3,
      })

      await expectRefused(run.runId, { kind: "gear", index: 0, wave: 5 }, null)
      expect(await flagsOf()).toHaveLength(0)
      const allowed = await granted(run.runId, { kind: "gear", index: 0, wave: 3 })
      expect(allowed.repeat).toBe(false)
    })

    it("still refuse an abandoned run", async () => {
      const run = await startRun({ dev: true })
      await testApp.db
        .update(runs)
        .set({ status: "abandoned", endReason: "abandoned", endedAt: time.clock() })
        .where(eq(runs.id, run.runId))

      const response = await claim(run.runId, { kind: "gear", index: 0, wave: 1 })

      expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
    })
  })

  describe("the run's status and the time base", () => {
    it("accepts a claim for a run that ended less than 24 hours ago", async () => {
      const run = await startRun()
      const endedAt = new Date(START.getTime() + minMsToReachWave(STAGE_1, "normal", 10) + 1)
      await endRunDirectly(run.runId, { endedAt, survivedWaves: 10 })
      time.set(new Date(endedAt.getTime() + DAY_MS - 1))

      const body = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })

      expect(body.repeat).toBe(false)
    })

    it("answers RUN_NOT_ACTIVE for a run that ended more than 24 hours ago", async () => {
      const run = await startRun()
      const endedAt = new Date(START.getTime() + minMsToReachWave(STAGE_1, "normal", 10) + 1)
      await endRunDirectly(run.runId, { endedAt, survivedWaves: 10 })
      time.set(new Date(endedAt.getTime() + DAY_MS + 1))

      const response = await claim(run.runId, { kind: "gear", index: 0, wave: 1 })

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

      const response = await claim(run.runId, { kind: "gear", index: 0, wave: 1 })

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
      expect(await itemsOf()).toHaveLength(0)
    })

    it("answers RUN_NOT_ACTIVE for a run that expired", async () => {
      const run = await startRun()
      time.advanceMs(DAY_MS + 1)

      const response = await claim(run.runId, { kind: "gear", index: 0, wave: 1 })

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
    })

    it("limits an ended run by the time it lasted, not by the time since: a run that lasted a few seconds can't claim a boss chest a day later", async () => {
      const run = await startRun()
      const endedAt = new Date(START.getTime() + 5_000)
      await endRunDirectly(run.runId, { endedAt, survivedWaves: 10 })
      time.set(new Date(endedAt.getTime() + 23 * HOUR_MS))

      await expectRefused(run.runId, { kind: "chest", index: 0, wave: 10 }, "claim_rule")
    })

    it("refuses a wave above the run's survivedWaves, for an ended run", async () => {
      const run = await startRun()
      const endedAt = new Date(START.getTime() + minMsToReachWave(STAGE_1, "normal", 10) + 1)
      await endRunDirectly(run.runId, { endedAt, survivedWaves: 3 })
      time.set(new Date(endedAt.getTime() + HOUR_MS))

      await expectRefused(run.runId, { kind: "chest", index: 0, wave: 10 }, "claim_rule")
      const allowed = await granted(run.runId, { kind: "gear", index: 0, wave: 3 })
      expect(allowed.repeat).toBe(false)
    })

    it("answers RUN_NOT_ACTIVE for another account's run and for an unknown run", async () => {
      const run = await startRun()
      const stranger = await newSession()

      const foreign = await claim(run.runId, { kind: "gear", index: 0, wave: 1 }, { who: stranger })
      const unknown = await claim(randomUUID(), { kind: "gear", index: 0, wave: 1 })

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
        await granted(run.runId, { kind: "gear", index: 0, wave: 1 })
        for (let attempt = 1; attempt < 300; attempt++) {
          expect((await claim(run.runId, { kind: "gear", index: 0, wave: 1 })).status).toBe(200)
        }

        const limited = await claim(run.runId, { kind: "gear", index: 0, wave: 1 })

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
    // hard limit at wave 10 gives enough indices that a roll of a new slot (3 of 7 slots) exists for
    // any run seed.
    const DIFFICULTY: Difficulty = "hard"

    /** The first regular drop index, within the limit at `wave`, whose roll is a base of a new slot. */
    const newSlotDropIndex = (seed: string, wave: number): number => {
      const limit = maxGearDrops(STAGE_41, DIFFICULTY, wave)
      for (let index = 0; index < limit; index++) {
        const roll = rollGearDrop(createRng(deriveSeed(seed, "gear:" + index)).next, "regular", 41)
        const slot = getItemBase(roll.baseId)?.slot
        if (slot !== undefined && NEW_SLOTS.includes(slot)) return index
      }
      throw new Error("no helmet, gloves or boots drop among the first " + limit + " indices")
    }

    const WAVE = 10

    it("grants an item whose slot and base stats come from the catalog, with a run_loot ledger row", async () => {
      await unlockAllStages()
      const run = await startRun({ stageId: STAGE_41, difficulty: DIFFICULTY })
      advanceToWave(STAGE_41, DIFFICULTY, WAVE)
      const index = newSlotDropIndex(run.seed, WAVE)
      const expected = rollGearDrop(
        createRng(deriveSeed(run.seed, "gear:" + index)).next,
        "regular",
        41
      )
      const base = getItemBase(expected.baseId)
      // feature 013: on stage 41 the item's rarity multiplies the catalog stats
      const expectedStats = createItem({ id: toItemId("x"), ...expected }).baseStats

      const body = await granted(run.runId, { kind: "gear", index, wave: WAVE })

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
      const run = await startRun({ stageId: STAGE_41, difficulty: DIFFICULTY })
      advanceToWave(STAGE_41, DIFFICULTY, WAVE)
      const index = newSlotDropIndex(run.seed, WAVE)
      const body = await granted(run.runId, { kind: "gear", index, wave: WAVE })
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
      // feature 013: a chest may hold no item, so the run gets a seed whose first chest has one
      await testApp.db
        .update(runs)
        .set({ seed: seedWithChestItem(10, true) })
        .where(eq(runs.id, run.runId))
      advanceToWave(STAGE_1, "normal", 10)
      const chest = await granted(run.runId, { kind: "chest", index: 0, wave: 10 })
      const gear = await granted(run.runId, { kind: "gear", index: 0, wave: 10 })

      const ids = await lockedIds()

      expect([...(ids ?? [])].sort()).toEqual(
        [...chest.items, ...gear.items].map((item) => item.id).sort()
      )
      expect((await dismantle(chest.items[0].id)).status).toBe(409)
    })

    it("does not lock a repeat's items twice or an item the claim refused", async () => {
      const run = await startRun()
      const first = await granted(run.runId, { kind: "gear", index: 0, wave: 1 })
      await granted(run.runId, { kind: "gear", index: 0, wave: 1 })
      await claim(run.runId, { kind: "chest", index: 0, wave: 10 })

      expect(await lockedIds()).toEqual([first.items[0].id])
    })

    it("unlocks the items when the run ends", async () => {
      const run = await startRun()
      const gear = await granted(run.runId, { kind: "gear", index: 0, wave: 1 })
      const ended = await authorized(
        testApp.http.post(`/runs/${run.runId}/end`).send({
          requestId: randomUUID(),
          outcome: "death",
          survivedWaves: 1,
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
      const gear = await granted(run.runId, { kind: "gear", index: 0, wave: 1 })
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
      const gear = await granted(run.runId, { kind: "gear", index: 0, wave: 1 })
      time.advanceMs(DAY_MS + 1)

      // The first thing after the expiry is the action itself: it must not see a locked item.
      const response = await dismantle(gear.items[0].id)

      expect(response.status, JSON.stringify(response.body)).toBe(200)
    })
  })

  it("keeps a granted claim and its item after the run is abandoned", async () => {
    const run = await startRun()
    const body = await granted(run.runId, { kind: "gear", index: 0, wave: 1 })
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
