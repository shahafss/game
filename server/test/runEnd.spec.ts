import { randomUUID } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import type { Test } from "supertest"
import { loadoutEffects } from "../src/runs/loadout-effects"
import { AccessTokensService } from "../src/auth/access-tokens.service"
import { DEV_TOOLS_FLAG } from "../src/common/dev-tools-flag"
import { items, ledgerEntries, playerStates, reviewFlags, runClaims, runs } from "../src/db/schema"
import { createMovableClock } from "./helpers/fixtures"
import { assertLedgerBalanced } from "./helpers/ledger"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import {
  DEFAULT_HERO_ID,
  heroLevelFromXp,
  heroXpForRun,
  xpForLevel,
} from "@/data/heroes.config"
import { maxKillGold, minMsForVictory, minMsToReachWave } from "@/data/runLimits"
import type {
  ApiErrorBody,
  EndRunResponse,
  PlayerStateDto,
  RunClaim,
  RunClaimResponse,
  RunEndOutcome,
  StartRunResponse,
} from "@/types/api"
import { toStageId } from "@/types/ids"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"

// Feature 007 T032 (contracts/player-api.md "POST /runs/:runId/end", research R5, R6): the end
// report grants today's `applyRunOutcome` / `applySurrender` rewards, within what the stage,
// difficulty and server time allow.

const START = new Date("2026-10-15T10:00:00.000Z")
const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"
const OTHER_DEVICE_KEY = "6f1d7a52-3c0b-4a58-8b8e-0d2f4c6a8e10"
const STAGE_1 = toStageId("stage_1")
const STAGE_2 = toStageId("stage_2")
const STAGE_3 = toStageId("stage_3")
const STAGE_4 = toStageId("stage_4")
const STAGE_5 = toStageId("stage_5")
const STAGE_41 = toStageId("stage_41")
const STAGE_50 = toStageId("stage_50")

// These tests send 60 to 300 requests in a row; a loaded machine needs more than the default 5 s.
const RATE_LIMIT_TEST_TIMEOUT_MS = 60_000

describe("POST /runs/:runId/end", () => {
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

  const setUnlocked = (stages: StageId[]) =>
    testApp.db
      .update(playerStates)
      .set({ unlockedStages: stages })
      .where(eq(playerStates.accountId, session.accountId))

  const startRun = async (
    options: { stageId?: StageId; difficulty?: Difficulty; dev?: boolean; who?: TestSession } = {}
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

  interface EndReport {
    outcome: RunEndOutcome
    survivedWaves: number
    killGold: number
  }

  const endRun = (
    runId: string,
    report: Partial<EndReport> & { requestId?: string } = {},
    options: { who?: TestSession; deviceKey?: string | null } = {}
  ): Test =>
    authorized(
      testApp.http.post(`/runs/${runId}/end`).send({
        requestId: report.requestId ?? randomUUID(),
        outcome: report.outcome ?? "death",
        survivedWaves: report.survivedWaves ?? 1,
        killGold: report.killGold ?? 0,
      }),
      options.who ?? session,
      options.deviceKey === null ? undefined : (options.deviceKey ?? DEVICE_KEY)
    )

  const ended = async (
    runId: string,
    report: Partial<EndReport> & { requestId?: string } = {}
  ): Promise<EndRunResponse> => {
    const response = await endRun(runId, report)
    expect(response.status, JSON.stringify(response.body)).toBe(200)
    return response.body as EndRunResponse
  }

  const claim = async (runId: string, body: RunClaim): Promise<RunClaimResponse> => {
    const response = await authorized(
      testApp.http.post(`/runs/${runId}/claims`).send(body),
      session,
      DEVICE_KEY
    )
    expect(response.status, JSON.stringify(response.body)).toBe(200)
    return response.body as RunClaimResponse
  }

  const stateOf = async (who: TestSession = session): Promise<PlayerStateDto> => {
    const response = await authorized(testApp.http.get("/player/state"), who, DEVICE_KEY)
    expect(response.status).toBe(200)
    return response.body as PlayerStateDto
  }

  const runRow = async (runId: string) => {
    const [row] = await testApp.db.select().from(runs).where(eq(runs.id, runId))
    return row
  }

  const ledgerOf = (who: TestSession = session) =>
    testApp.db.select().from(ledgerEntries).where(eq(ledgerEntries.accountId, who.accountId))

  const flagsOf = (who: TestSession = session) =>
    testApp.db.select().from(reviewFlags).where(eq(reviewFlags.accountId, who.accountId))

  const errorOf = (response: { body: unknown }): ApiErrorBody => response.body as ApiErrorBody

  /**
   * Server time since the start, in ms. Rounded up: a Date holds whole ms, and since feature 013
   * the earliest victory time of a stage can have a fraction (0.8 of a spawn time), which a
   * truncated Date would put just under the limit.
   */
  const setElapsed = (elapsedMs: number): void =>
    time.set(new Date(START.getTime() + Math.ceil(elapsedMs)))

  const onWave = (stageId: StageId, difficulty: Difficulty, wave: number): void =>
    setElapsed(minMsToReachWave(stageId, difficulty, wave))

  describe("death", () => {
    it("grants today's applyRunOutcome rewards: highest wave, kill gold, hero XP and the level-ups", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 6)
      const before = await stateOf()

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        survivedWaves: 6,
        killGold: 100,
      })

      const xp = heroXpForRun(1, 6, false)
      expect(result).toEqual({
        outcome: "death",
        survivedWaves: 6,
        heroXp: xp,
        xpFactor: 1,
        killGold: 100,
        // feature 014: one point per level gained, none from the run itself.
        passivePointsEarned: heroLevelFromXp(xp) - 1,
        levelBefore: 1,
        levelAfter: heroLevelFromXp(xp),
        newlyUnlockedStageIds: [],
        loot: { items: [], gold: 0, diamonds: 0, materials: {} },
        capped: false,
      })
      expect(state).toMatchObject({
        highestWave: 6,
        gold: 100,
        heroProgression: {
          [DEFAULT_HERO_ID]: {
            xp,
            level: heroLevelFromXp(xp),
            passivePoints: heroLevelFromXp(xp) - 1,
            highestClearedStage: 0,
          },
        },
        activeRunRef: null,
        hasProgress: true,
        unlockedStages: [STAGE_1],
        selectedStageId: STAGE_1,
      })
      expect(state.version).toBe(before.version + 1)
      expect((await stateOf()).version).toBe(state.version)
    })

    it("stores the result and ends the run at the server's time", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 3)

      const { result } = await ended(run.runId, { outcome: "death", survivedWaves: 3 })

      const row = await runRow(run.runId)
      expect(row).toMatchObject({ status: "ended", endReason: "death", result })
      expect(row.endedAt).toEqual(time.clock())
    })

    it("writes one run_end ledger row with the currency deltas, the run and the request", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 5)
      const requestId = randomUUID()

      await ended(run.runId, { outcome: "death", survivedWaves: 5, killGold: 40, requestId })

      const rows = (await ledgerOf()).filter((entry) => entry.reason === "run_end")
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        goldDelta: 40,
        diamondsDelta: 0,
        // feature 014: a run writes no passive point delta.
        passivePointsDelta: 0,
        runId: run.runId,
        requestId,
      })
    })

    // feature 014 (FR-011): the wave thresholds and the hard bonus are gone; the number is the
    // levels the XP gained, and the points themselves are derived from level and ranks.
    it.each<[string, Difficulty, number]>([
      ["fresh hero, normal", "normal", 0],
      ["fresh hero, hard", "hard", 0],
      ["hero just under a level, normal", "normal", xpForLevel(2) - 1],
      ["hero just under a level, hard", "hard", xpForLevel(2) - 1],
    ])("reports the levels gained, no run bonus (%s)", async (_name, difficulty, xpBefore) => {
      await testApp.db
        .update(playerStates)
        .set({ heroProgression: xpBefore > 0 ? { [DEFAULT_HERO_ID]: { xp: xpBefore } } : {} })
        .where(eq(playerStates.accountId, session.accountId))
      const run = await startRun({ difficulty })
      onWave(STAGE_1, difficulty, 5)

      const { result, state } = await ended(run.runId, { outcome: "death", survivedWaves: 5 })

      const xpAfter = xpBefore + heroXpForRun(1, 5, false)
      expect(result.levelBefore).toBe(heroLevelFromXp(xpBefore))
      expect(result.levelAfter).toBe(heroLevelFromXp(xpAfter))
      expect(result.passivePointsEarned).toBe(result.levelAfter - result.levelBefore)
      expect(state.heroProgression[DEFAULT_HERO_ID].passivePoints).toBe(result.levelAfter - 1)
      const rows = (await ledgerOf()).filter((entry) => entry.reason === "run_end")
      for (const row of rows) expect(row.passivePointsDelta).toBe(0)
    })

    it("never lowers the highest wave", async () => {
      await testApp.db
        .update(playerStates)
        .set({ highestWave: 15 })
        .where(eq(playerStates.accountId, session.accountId))
      const run = await startRun()
      onWave(STAGE_1, "normal", 5)

      const { state } = await ended(run.runId, { outcome: "death", survivedWaves: 5 })

      expect(state.highestWave).toBe(15)
    })

    it("reports the hero level before and after when the XP crosses a level", async () => {
      await testApp.db
        .update(playerStates)
        .set({ heroProgression: { [DEFAULT_HERO_ID]: { xp: xpForLevel(2) - 10 } } })
        .where(eq(playerStates.accountId, session.accountId))
      const run = await startRun()
      onWave(STAGE_1, "normal", 2)

      const { result, state } = await ended(run.runId, { outcome: "death", survivedWaves: 2 })

      expect(result.levelBefore).toBe(1)
      expect(result.levelAfter).toBe(2)
      expect(state.heroProgression[DEFAULT_HERO_ID].xp).toBe(
        xpForLevel(2) - 10 + heroXpForRun(1, 2, false)
      )
    })

    // feature 014 (carried over from T008): passivePointsEarned = levels gained
    it("counts one passive point per level when a run crosses two levels", async () => {
      await testApp.db
        .update(playerStates)
        .set({ heroProgression: { [DEFAULT_HERO_ID]: { xp: xpForLevel(2) - 10 } } })
        .where(eq(playerStates.accountId, session.accountId))
      const run = await startRun()
      onWave(STAGE_1, "normal", 4)

      const { result } = await ended(run.runId, { outcome: "death", survivedWaves: 4 })

      expect(result.levelBefore).toBe(1)
      expect(result.levelAfter).toBe(3)
      expect(result.passivePointsEarned).toBe(2)
    })

    it("gives the XP to the hero the run started with, not the one selected since", async () => {
      const run = await startRun()
      await authorized(
        testApp.http.post("/player/actions").send({
          requestId: randomUUID(),
          action: { type: "selectHero", heroId: "mage" },
        }),
        session,
        DEVICE_KEY
      )
      onWave(STAGE_1, "normal", 4)

      const { state } = await ended(run.runId, { outcome: "death", survivedWaves: 4 })

      expect(state.selectedHeroId).toBe("mage")
      expect(state.heroProgression[DEFAULT_HERO_ID]?.xp).toBe(heroXpForRun(1, 4, false))
      expect(state.heroProgression.mage).toBeUndefined()
    })

    // feature 013: unlock only by clearing (FR-003); the old "highest wave unlocks a stage" case is gone.
    it("unlocks nothing for a death, even at a high wave", async () => {
      await setUnlocked([STAGE_1, STAGE_41])
      const run = await startRun({ stageId: STAGE_41 })
      onWave(STAGE_41, "normal", 30)

      const { result, state } = await ended(run.runId, { outcome: "death", survivedWaves: 30 })

      expect(result.newlyUnlockedStageIds).toEqual([])
      expect(state.unlockedStages).toEqual([STAGE_1, STAGE_41])
    })

    it("unlocks nothing for a death at wave 10 of stage 1", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 10)

      const { result, state } = await ended(run.runId, { outcome: "death", survivedWaves: 10 })

      expect(result.newlyUnlockedStageIds).toEqual([])
      expect(state.unlockedStages).toEqual([STAGE_1])
    })

    it("keeps the selected stage when nothing was unlocked", async () => {
      await setUnlocked([STAGE_1, STAGE_2])
      const run = await startRun({ stageId: STAGE_2 })
      onWave(STAGE_2, "normal", 3)

      const { state } = await ended(run.runId, { outcome: "death", survivedWaves: 3 })

      expect(state.selectedStageId).toBe(STAGE_2)
    })

    it("grants nothing for a run that ends at once", async () => {
      const run = await startRun()

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        survivedWaves: 0,
        killGold: 0,
      })

      expect(result).toMatchObject({ heroXp: 0, killGold: 0, passivePointsEarned: 0, capped: false })
      expect(state).toMatchObject({ gold: 0, highestWave: 0 })
      expect(state.hasProgress).toBe(false)
      expect(state.activeRunRef).toBeNull()
    })
  })

  // Feature 014 T013 (research R6): the run's XP factor and the hero's highest cleared stage.
  describe("xp factor and highest cleared stage", () => {
    const STAGES_1_TO_8 = [1, 2, 3, 4, 5, 6, 7, 8].map((number) => toStageId(`stage_${number}`))

    const setHeroes = async (
      heroProgression: Record<string, { xp: number; highestClearedStage?: number }>,
      stages: StageId[] = STAGES_1_TO_8
    ): Promise<void> => {
      await testApp.db
        .update(playerStates)
        .set({ heroProgression, unlockedStages: stages })
        .where(eq(playerStates.accountId, session.accountId))
    }

    const clearedOf = async (heroId: string): Promise<number | undefined> =>
      (await stateOf()).heroProgression[heroId]?.highestClearedStage

    it("scales the hero XP by the run's factor and reports it", async () => {
      await setHeroes({ warrior: { xp: 0, highestClearedStage: 12 } }, [
        ...STAGES_1_TO_8,
        ...[9, 10, 11, 12].map((number) => toStageId(`stage_${number}`)),
      ])
      const stage8 = toStageId("stage_8")
      const run = await startRun({ stageId: stage8 })
      onWave(stage8, "normal", 4)

      const { result, state } = await ended(run.runId, { outcome: "death", survivedWaves: 4 })

      const expectedXp = Math.round(heroXpForRun(8, 4, false) * 0.5625)
      expect(result.xpFactor).toBeCloseTo(0.5625, 12)
      expect(result.heroXp).toBe(expectedXp)
      expect(state.heroProgression.warrior.xp).toBe(expectedXp)
      expect(result.levelAfter).toBe(heroLevelFromXp(expectedXp))
    })

    it("reports the factor 1 and the full XP for a hero that cleared nothing", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 4)

      const { result } = await ended(run.runId, { outcome: "death", survivedWaves: 4 })

      expect(result.xpFactor).toBe(1)
      expect(result.heroXp).toBe(heroXpForRun(1, 4, false))
    })

    it("sets the highest cleared stage on a victory and keeps the higher one after a lower victory", async () => {
      await setHeroes({
        warrior: { xp: 0, highestClearedStage: 3 },
        archer: { xp: 40, highestClearedStage: 9 },
      })
      const first = await startRun({ stageId: STAGE_5 })
      setElapsed(minMsForVictory(STAGE_5, "normal"))
      await ended(first.runId, { outcome: "victory", survivedWaves: 10 })
      expect(await clearedOf("warrior")).toBe(5)

      const second = await startRun({ stageId: STAGE_2 })
      setElapsed(minMsForVictory(STAGE_2, "normal"))
      await ended(second.runId, { outcome: "victory", survivedWaves: 10 })

      expect(await clearedOf("warrior")).toBe(5)
      // The other heroes' entries are untouched.
      const archer = (await stateOf()).heroProgression.archer
      expect(archer.xp).toBe(40)
      expect(archer.highestClearedStage).toBe(9)
    })

    it("never changes it on a death or a surrender, and a death after a victory keeps it", async () => {
      await setHeroes({ warrior: { xp: 0, highestClearedStage: 2 } })
      const won = await startRun({ stageId: STAGE_5 })
      setElapsed(minMsForVictory(STAGE_5, "normal"))
      await ended(won.runId, { outcome: "victory", survivedWaves: 10 })
      expect(await clearedOf("warrior")).toBe(5)

      const died = await startRun({ stageId: STAGE_5 })
      onWave(STAGE_5, "normal", 6)
      await ended(died.runId, { outcome: "death", survivedWaves: 6 })
      expect(await clearedOf("warrior")).toBe(5)

      const surrendered = await startRun({ stageId: STAGE_5 })
      onWave(STAGE_5, "normal", 3)
      await ended(surrendered.runId, { outcome: "surrender", survivedWaves: 3 })
      expect(await clearedOf("warrior")).toBe(5)
    })

    it("does not record a clear for a victory cut to a death", async () => {
      await setHeroes({ warrior: { xp: 0 } })
      const run = await startRun({ stageId: STAGE_5 })
      setElapsed(minMsForVictory(STAGE_5, "normal") - 1000)

      const { result } = await ended(run.runId, { outcome: "victory", survivedWaves: 10 })

      expect(result.outcome).toBe("death")
      expect(await clearedOf("warrior")).toBe(0)
    })
  })

  describe("victory", () => {
    it("grants the victory XP bonus and unlocks the next stage", async () => {
      const run = await startRun()
      setElapsed(minMsForVictory(STAGE_1, "normal"))

      const { result, state } = await ended(run.runId, {
        outcome: "victory",
        survivedWaves: 10,
        killGold: 25,
      })

      expect(result).toMatchObject({
        outcome: "victory",
        survivedWaves: 10,
        heroXp: heroXpForRun(1, 10, true),
        killGold: 25,
        passivePointsEarned: heroLevelFromXp(heroXpForRun(1, 10, true)) - 1,
        newlyUnlockedStageIds: [STAGE_2],
        capped: false,
      })
      expect(state).toMatchObject({
        highestWave: 10,
        gold: 25,
        unlockedStages: [STAGE_1, STAGE_2],
        selectedStageId: STAGE_2,
      })
      expect(await runRow(run.runId)).toMatchObject({ status: "ended", endReason: "victory" })
    })

    // feature 013: a victory unlocks only the next stage (FR-003); stage 3 has 10 waves.
    it("unlocks exactly the next stage and selects it", async () => {
      await setUnlocked([STAGE_1, STAGE_3, STAGE_5])
      const run = await startRun({ stageId: STAGE_3 })
      setElapsed(minMsForVictory(STAGE_3, "normal"))

      const { result, state } = await ended(run.runId, { outcome: "victory", survivedWaves: 10 })

      expect(result.newlyUnlockedStageIds).toEqual([STAGE_4])
      expect(state.selectedStageId).toBe(STAGE_4)
    })

    it("unlocks nothing after a victory on stage 50", async () => {
      await setUnlocked([STAGE_1, STAGE_50])
      const run = await startRun({ stageId: STAGE_50 })
      setElapsed(minMsForVictory(STAGE_50, "normal"))

      const { result, state } = await ended(run.runId, { outcome: "victory", survivedWaves: 30 })

      expect(result).toMatchObject({ outcome: "victory", newlyUnlockedStageIds: [] })
      expect(state.unlockedStages).toEqual([STAGE_1, STAGE_50])
    })
  })

  describe("surrender", () => {
    it("grants only the kill gold and the XP of the waves, as applySurrender does", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 4)

      const { result, state } = await ended(run.runId, {
        outcome: "surrender",
        survivedWaves: 4,
        killGold: 30,
      })

      expect(result).toMatchObject({
        outcome: "surrender",
        survivedWaves: 4,
        heroXp: heroXpForRun(1, 4, false),
        killGold: 30,
        passivePointsEarned: heroLevelFromXp(heroXpForRun(1, 4, false)) - 1, // feature 014: one per level
        newlyUnlockedStageIds: [],
        capped: false,
      })
      expect(state).toMatchObject({
        gold: 30,
        highestWave: 0,
        unlockedStages: [STAGE_1],
        activeRunRef: null,
        hasProgress: true,
      })
      expect(state.heroProgression[DEFAULT_HERO_ID].xp).toBe(heroXpForRun(1, 4, false))
      const rows = (await ledgerOf()).filter((entry) => entry.reason !== "account_created")
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ reason: "run_surrender", goldDelta: 30, passivePointsDelta: 0 })
      expect(await runRow(run.runId)).toMatchObject({ status: "ended", endReason: "surrender" })
    })

    it("does not record the highest wave or unlock stages, even from a high wave", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 10)

      const { state } = await ended(run.runId, { outcome: "surrender", survivedWaves: 10 })

      expect(state.highestWave).toBe(0)
      expect(state.unlockedStages).toEqual([STAGE_1])
    })
  })

  describe("loot", () => {
    it("totals everything the run's claims granted in the result", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 10)
      const gear = await claim(run.runId, { kind: "gear", index: 0, wave: 3 })
      const chest = await claim(run.runId, { kind: "chest", index: 0, wave: 10 })
      const before = await stateOf()

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        survivedWaves: 10,
        killGold: 60,
      })

      expect(result.loot.items.map((item) => item.id).sort()).toEqual(
        [...gear.items, ...chest.items].map((item) => item.id).sort()
      )
      expect(result.loot.gold).toBe(chest.gold)
      expect(result.loot.diamonds).toBe(chest.diamonds)
      // The claims were granted when they were made; the end adds only its own rewards.
      expect(state.gold).toBe(before.gold + 60)
      expect(state.diamonds).toBe(before.diamonds)
      expect(state.inventory).toHaveLength(before.inventory.length)
    })

    // Feature 012 T005 (research R14): the result sums `granted.materials` over the run's claims.
    it("totals the materials of the run's claims in the result", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 10)
      await claim(run.runId, { kind: "chest", index: 0, wave: 10 })
      // Two chest claims with scrolls are written directly: the stage-1 waves can't reach wave 20.
      const claimRowBase = {
        runId: run.runId,
        kind: "chest" as const,
        wave: 10,
        accountId: session.accountId,
        createdAt: time.clock(),
      }
      await testApp.db.insert(runClaims).values([
        {
          ...claimRowBase,
          claimKey: 7,
          granted: { itemIds: [], gold: 0, diamonds: 0, materials: { scroll_medium: 1 } },
        },
        {
          ...claimRowBase,
          claimKey: 8,
          granted: {
            itemIds: [],
            gold: 0,
            diamonds: 0,
            materials: { scroll_medium: 2, scroll_high: 1 },
          },
        },
      ])

      const { result } = await ended(run.runId, { outcome: "death", survivedWaves: 10 })

      expect(result.loot.materials.scroll_medium).toBe(3)
      expect(result.loot.materials.scroll_high).toBe(1)
    })

    // Feature 012 T015: scroll claims are summed into the result by rank.
    it("totals the scroll claims of the run by rank in the result", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 10)
      const ranks: string[] = []
      for (const index of [0, 1, 2]) {
        const body = await claim(run.runId, { kind: "scroll", index, wave: 5 })
        const [material] = Object.keys(body.materials)
        ranks.push(material)
      }
      const expected: Record<string, number> = {}
      for (const material of ranks) expected[material] = (expected[material] ?? 0) + 1

      const { result } = await ended(run.runId, { outcome: "death", survivedWaves: 10 })

      expect(result.loot.materials).toEqual(expected)
    })

    it("totals the stones of the run's claims and ignores rows written before 012", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 10)
      await claim(run.runId, { kind: "stone", index: 0, wave: 3 })
      await claim(run.runId, { kind: "stone", index: 1, wave: 4 })
      await claim(run.runId, { kind: "purity", index: 0, wave: 4 })
      // A row written before feature 012 carries only the old counters, which add nothing.
      await testApp.db.insert(runClaims).values({
        runId: run.runId,
        kind: "chest",
        claimKey: 9,
        wave: 10,
        accountId: session.accountId,
        createdAt: time.clock(),
        granted: {
          itemIds: [],
          gold: 0,
          diamonds: 0,
          rareScrolls: 4,
          enhancementStones: 5,
          purityStones: 6,
        } as never,
      })

      const { result } = await ended(run.runId, { outcome: "death", survivedWaves: 10 })

      expect(result.loot.materials).toEqual({ enhancement_stone: 2, purity_stone: 1 })
    })

    it("flags claims made at a wave above the reported survivedWaves, and takes nothing back", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 10)
      const chest = await claim(run.runId, { kind: "chest", index: 0, wave: 10 })

      const { result } = await ended(run.runId, { outcome: "death", survivedWaves: 4 })

      expect(result.capped).toBe(false)
      expect(result.loot.items).toHaveLength(chest.items.length)
      const flags = await flagsOf()
      expect(flags).toHaveLength(1)
      expect(flags[0]).toMatchObject({ reason: "end_rule", runId: run.runId })
      expect(flags[0].details).toMatchObject({ survivedWaves: 4 })
      expect(await testApp.db.select().from(items).where(eq(items.accountId, session.accountId)))
        .toHaveLength(chest.items.length)
    })

    it("writes no flag when every claim is at or below the reported wave", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 10)
      await claim(run.runId, { kind: "gear", index: 0, wave: 4 })

      await ended(run.runId, { outcome: "death", survivedWaves: 10 })

      expect(await flagsOf()).toHaveLength(0)
    })
  })

  describe("caps", () => {
    // Feature 011 T014 (US2 AC4): the kill-gold limit grows with the loadout's goldBonus.
    const setGoldBonus = async (runId: string, goldBonus: number | null): Promise<void> => {
      const run = await runRow(runId)
      const { loadout } = run
      const { effects: _dropped, ...withoutEffects } = loadout
      await testApp.db
        .update(runs)
        .set({
          loadout:
            goldBonus === null
              ? withoutEffects
              : { ...withoutEffects, effects: { ...loadoutEffects(run), goldBonus } },
        })
        .where(eq(runs.id, runId))
    }

    it("accepts kill gold up to floor(limit x 1.4) with goldBonus 0.4, with no flag", async () => {
      const run = await startRun()
      await setGoldBonus(run.runId, 0.4)
      onWave(STAGE_1, "normal", 3)
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", 3) * 1.4)

      const accepted = await ended(run.runId, { outcome: "death", survivedWaves: 3, killGold: limit })
      expect(accepted.result).toMatchObject({ killGold: limit, capped: false })
      expect(await flagsOf()).toHaveLength(0)
    })

    it("caps and flags kill gold above floor(limit x 1.4) with goldBonus 0.4", async () => {
      const run = await startRun()
      await setGoldBonus(run.runId, 0.4)
      onWave(STAGE_1, "normal", 3)
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", 3) * 1.4)

      const capped = await ended(run.runId, {
        outcome: "death",
        survivedWaves: 3,
        killGold: limit + 1,
      })
      expect(capped.result).toMatchObject({ killGold: limit, capped: true })
      expect((await flagsOf())[0]).toMatchObject({ reason: "end_over_limit" })
    })

    it("uses the old limit for a run whose stored loadout has no effects", async () => {
      const run = await startRun()
      await setGoldBonus(run.runId, null)
      onWave(STAGE_1, "normal", 3)
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", 3))

      const { result } = await ended(run.runId, {
        outcome: "death",
        survivedWaves: 3,
        killGold: limit + 1,
      })

      expect(result).toMatchObject({ killGold: limit, capped: true })
    })

    it("cuts a killGold above maxKillGold to the limit and flags it", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 3)
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", 3))

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        survivedWaves: 3,
        killGold: limit + 1_000,
      })

      expect(result.killGold).toBe(limit)
      expect(result.capped).toBe(true)
      expect(result.outcome).toBe("death")
      expect(state.gold).toBe(limit)
      const flags = await flagsOf()
      expect(flags).toHaveLength(1)
      expect(flags[0]).toMatchObject({ reason: "end_over_limit", runId: run.runId })
      expect(flags[0].details).toMatchObject({ reported: { killGold: limit + 1_000 } })
    })

    it("accepts a killGold exactly at the limit without a flag", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 3)
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", 3))

      const { result } = await ended(run.runId, {
        outcome: "death",
        survivedWaves: 3,
        killGold: limit,
      })

      expect(result).toMatchObject({ killGold: limit, capped: false })
      expect(await flagsOf()).toHaveLength(0)
    })

    it("treats a victory with fewer waves than the stage has as a death, capped", async () => {
      const run = await startRun()
      setElapsed(minMsForVictory(STAGE_1, "normal"))

      const { result, state } = await ended(run.runId, { outcome: "victory", survivedWaves: 9 })

      expect(result).toMatchObject({
        outcome: "death",
        survivedWaves: 9,
        heroXp: heroXpForRun(1, 9, false),
        newlyUnlockedStageIds: [],
        capped: true,
      })
      expect(state.unlockedStages).toEqual([STAGE_1])
      expect(await runRow(run.runId)).toMatchObject({ status: "ended", endReason: "death" })
      expect(await flagsOf()).toHaveLength(1)
    })

    it("treats a victory faster than the last wave's enemies can spawn as a death, capped", async () => {
      await setUnlocked([STAGE_1, STAGE_2])
      const run = await startRun({ stageId: STAGE_2 })
      setElapsed(minMsForVictory(STAGE_2, "normal") - 1)

      // feature 013: 10 waves on stages 1-10 (stage 2 had 15)
      const { result } = await ended(run.runId, { outcome: "victory", survivedWaves: 10 })

      // The last wave was reachable, but not yet fully spawned: the waves stay, the victory goes.
      expect(result).toMatchObject({
        outcome: "death",
        survivedWaves: 10,
        heroXp: heroXpForRun(2, 10, false),
        newlyUnlockedStageIds: [],
        capped: true,
      })
      const flags = await flagsOf()
      expect(flags).toHaveLength(1)
      expect(flags[0].reason).toBe("duration")
    })

    it("cuts a victory at the last wave of a stage whose boss wave isn't reachable yet", async () => {
      // feature 013: a boss wave has company and a spawn time, so being on it is no longer the
      // victory time (that is later); the time to reach wave 10 is the one to miss here.
      const run = await startRun()
      setElapsed(minMsToReachWave(STAGE_1, "normal", 10) - 1)

      const { result } = await ended(run.runId, { outcome: "victory", survivedWaves: 10 })

      expect(result).toMatchObject({
        outcome: "death",
        survivedWaves: 9,
        heroXp: heroXpForRun(1, 9, false),
        capped: true,
      })
      expect(await flagsOf()).toHaveLength(1)
    })

    it("grants a victory at exactly the earliest possible time", async () => {
      const run = await startRun()
      setElapsed(minMsForVictory(STAGE_1, "normal"))

      const { result } = await ended(run.runId, { outcome: "victory", survivedWaves: 10 })

      expect(result).toMatchObject({ outcome: "victory", capped: false })
      expect(await flagsOf()).toHaveLength(0)
    })

    it("cuts survivedWaves to the most waves the elapsed time allows", async () => {
      const run = await startRun()
      setElapsed(minMsToReachWave(STAGE_1, "normal", 4) + 1)

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        survivedWaves: 9,
        killGold: 0,
      })

      expect(result).toMatchObject({
        outcome: "death",
        survivedWaves: 4,
        heroXp: heroXpForRun(1, 4, false),
        passivePointsEarned: heroLevelFromXp(heroXpForRun(1, 4, false)) - 1,
        capped: true,
      })
      expect(state.highestWave).toBe(4)
      const flags = await flagsOf()
      expect(flags).toHaveLength(1)
      expect(flags[0]).toMatchObject({ reason: "duration", runId: run.runId })
    })

    it("cuts survivedWaves to the stage's wave count", async () => {
      const run = await startRun()
      time.advanceMs(2 * HOUR_MS)

      const { result } = await ended(run.runId, { outcome: "death", survivedWaves: 11 })

      expect(result).toMatchObject({ outcome: "death", survivedWaves: 10, capped: true })
      const flags = await flagsOf()
      expect(flags).toHaveLength(1)
      expect(flags[0].reason).toBe("end_rule")
    })

    it("cuts a surrender at an unreachable wave but keeps it a surrender", async () => {
      const run = await startRun()
      setElapsed(minMsToReachWave(STAGE_1, "normal", 2) + 1)

      const { result, state } = await ended(run.runId, {
        outcome: "surrender",
        survivedWaves: 8,
        killGold: 0,
      })

      expect(result).toMatchObject({
        outcome: "surrender",
        survivedWaves: 2,
        heroXp: heroXpForRun(1, 2, false),
        passivePointsEarned: 0,
        capped: true,
      })
      expect(state.highestWave).toBe(0)
    })

    it("computes the kill gold cap on the cut-back waves", async () => {
      const run = await startRun()
      setElapsed(minMsToReachWave(STAGE_1, "normal", 2) + 1)
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", 2))

      const { result } = await ended(run.runId, {
        outcome: "death",
        survivedWaves: 9,
        killGold: limit + 500,
      })

      expect(result).toMatchObject({ survivedWaves: 2, killGold: limit, capped: true })
      expect((await flagsOf()).map((flag) => flag.reason).sort()).toEqual([
        "duration",
        "end_over_limit",
      ])
    })

    it("uses hard-mode timing for a hard run", async () => {
      const run = await startRun({ difficulty: "hard" })
      setElapsed(minMsForVictory(STAGE_1, "hard"))

      const { result } = await ended(run.runId, { outcome: "victory", survivedWaves: 10 })

      expect(result).toMatchObject({ outcome: "victory", capped: false })
    })
  })

  describe("dev runs", () => {
    beforeEach(async () => {
      await testApp.close()
      await open(true)
    })

    it("grant a victory at wave 1 with no limits applied", async () => {
      const run = await startRun({ dev: true })

      const { result, state } = await ended(run.runId, {
        outcome: "victory",
        survivedWaves: 1,
        killGold: 5_000_000,
      })

      expect(result).toMatchObject({
        outcome: "victory",
        survivedWaves: 1,
        heroXp: heroXpForRun(1, 1, true),
        killGold: 5_000_000,
        newlyUnlockedStageIds: [STAGE_2],
        capped: false,
      })
      expect(state.gold).toBe(5_000_000)
      expect(await flagsOf()).toHaveLength(0)
    })

    // Dev runs skip the duration, victory-wave and gold limits, but a report is still cut to the
    // stage's wave count. It counts as cut back (capped), by the same rule as for other runs, and
    // a dev run never writes a review flag.
    it("cut a report above the stage's wave count to it, capped, without a flag", async () => {
      const run = await startRun({ dev: true })

      const { result, state } = await ended(run.runId, { outcome: "death", survivedWaves: 40 })

      expect(result).toMatchObject({
        outcome: "death",
        survivedWaves: 10,
        heroXp: heroXpForRun(1, 10, false),
        capped: true,
      })
      expect(state.highestWave).toBe(10)
      expect(await flagsOf()).toHaveLength(0)
    })

    it("keep a victory a victory when its report above the wave count is cut", async () => {
      const run = await startRun({ dev: true })

      const { result } = await ended(run.runId, {
        outcome: "victory",
        survivedWaves: 40,
        killGold: 1_000,
      })

      expect(result).toMatchObject({
        outcome: "victory",
        survivedWaves: 10,
        heroXp: heroXpForRun(1, 10, true),
        killGold: 1_000,
        capped: true,
      })
      expect(await flagsOf()).toHaveLength(0)
    })

    it("do not cut a report at or below the wave count", async () => {
      const run = await startRun({ dev: true })

      const { result } = await ended(run.runId, { outcome: "death", survivedWaves: 10 })

      expect(result).toMatchObject({ survivedWaves: 10, capped: false })
    })

    it("still check the device key and the status", async () => {
      const run = await startRun({ dev: true })

      const wrongDevice = await endRun(run.runId, {}, { deviceKey: OTHER_DEVICE_KEY })
      await ended(run.runId)
      const again = await endRun(run.runId)

      expect(errorOf(wrongDevice).code).toBe("RUN_OTHER_DEVICE")
      expect(errorOf(again).code).toBe("RUN_NOT_ACTIVE")
    })
  })

  describe("who may end which run", () => {
    it("refuses another device key with RUN_OTHER_DEVICE and changes nothing", async () => {
      const run = await startRun()
      const before = await stateOf()

      const response = await endRun(run.runId, {}, { deviceKey: OTHER_DEVICE_KEY })

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("RUN_OTHER_DEVICE")
      expect((await runRow(run.runId)).status).toBe("active")
      expect((await stateOf()).version).toBe(before.version)
    })

    it("needs an X-Device-Key", async () => {
      const run = await startRun()

      const response = await endRun(run.runId, {}, { deviceKey: null })

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
    })

    it("answers RUN_NOT_ACTIVE for a run that already ended or was abandoned", async () => {
      const first = await startRun()
      await ended(first.runId)
      const second = await startRun()
      await authorized(
        testApp.http.post(`/runs/${second.runId}/abandon`).send({ requestId: randomUUID() }),
        session
      )

      const afterEnd = await endRun(first.runId)
      const afterAbandon = await endRun(second.runId)

      expect(afterEnd.status).toBe(409)
      expect(errorOf(afterEnd).code).toBe("RUN_NOT_ACTIVE")
      expect(errorOf(afterAbandon).code).toBe("RUN_NOT_ACTIVE")
    })

    it("answers RUN_NOT_ACTIVE for a run that expired", async () => {
      const run = await startRun()
      time.advanceMs(DAY_MS + 1)

      const response = await endRun(run.runId, { survivedWaves: 3 })

      expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
      expect((await stateOf()).gold).toBe(0)
    })

    // Research R17: the end answer says why the run is over, so the client can word its message.
    describe("reason", () => {
      const abandon = (runId: string) =>
        authorized(
          testApp.http.post(`/runs/${runId}/abandon`).send({ requestId: randomUUID() }),
          session
        )

      it("is abandoned for a run that was abandoned", async () => {
        const run = await startRun()
        await abandon(run.runId)

        const response = await endRun(run.runId)

        expect(response.status).toBe(409)
        expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
        expect(errorOf(response).details).toEqual({ reason: "abandoned" })
      })

      it("is expired for a run that expired", async () => {
        const run = await startRun()
        time.advanceMs(DAY_MS + 1)

        const response = await endRun(run.runId)

        expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
        expect(errorOf(response).details).toEqual({ reason: "expired" })
      })

      it("is the outcome for a run that already ended, unless the requestId matches", async () => {
        const run = await startRun()
        const requestId = randomUUID()
        setElapsed(minMsForVictory(STAGE_1, "normal"))
        const first = await ended(run.runId, { outcome: "victory", survivedWaves: 10, requestId })

        const other = await endRun(run.runId, { outcome: "death" })
        const repeat = await ended(run.runId, { outcome: "victory", survivedWaves: 10, requestId })

        expect(other.status).toBe(409)
        expect(errorOf(other).code).toBe("RUN_NOT_ACTIVE")
        expect(errorOf(other).details).toEqual({ reason: "victory" })
        expect(repeat.result).toEqual(first.result)
      })

      it("is absent when no run row matches", async () => {
        const run = await startRun()
        const stranger = await newSession()

        const unknown = await endRun(randomUUID())
        const foreign = await endRun(run.runId, {}, { who: stranger })

        for (const response of [unknown, foreign]) {
          expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
          expect(errorOf(response).details).toBeUndefined()
        }
      })
    })

    it("answers RUN_NOT_ACTIVE for another account's run and for an unknown run", async () => {
      const run = await startRun()
      const stranger = await newSession()

      const foreign = await endRun(run.runId, {}, { who: stranger })
      const unknown = await endRun(randomUUID())

      expect(errorOf(foreign).code).toBe("RUN_NOT_ACTIVE")
      expect(errorOf(unknown).code).toBe("RUN_NOT_ACTIVE")
      expect((await runRow(run.runId)).status).toBe("active")
    })
  })

  describe("repeats", () => {
    it("answers the same requestId with the stored result and the current state, granting nothing twice", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 5)
      const requestId = randomUUID()
      const first = await ended(run.runId, {
        outcome: "death",
        survivedWaves: 5,
        killGold: 50,
        requestId,
      })
      const ledgerCount = (await ledgerOf()).length

      const repeat = await ended(run.runId, {
        outcome: "death",
        survivedWaves: 5,
        killGold: 50,
        requestId,
      })

      expect(repeat.result).toEqual(first.result)
      expect(repeat.state).toEqual(first.state)
      expect(await ledgerOf()).toHaveLength(ledgerCount)
    })

    it("returns the stored result for the request id even when the report differs", async () => {
      const run = await startRun()
      onWave(STAGE_1, "normal", 5)
      const requestId = randomUUID()
      const first = await ended(run.runId, { outcome: "death", survivedWaves: 5, requestId })

      const repeat = await ended(run.runId, { outcome: "death", survivedWaves: 1, requestId })

      expect(repeat.result).toEqual(first.result)
    })

    // A request id belongs to one run: another run's end can't be answered with the stored result.
    it("refuses a requestId that was used to end another run with VALIDATION_FAILED", async () => {
      const first = await startRun()
      const requestId = randomUUID()
      await ended(first.runId, { requestId })
      const second = await startRun()

      const response = await endRun(second.runId, { requestId })

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
      expect((await runRow(second.runId)).status).toBe("active")
    })

    it("does not store a refusal: the same requestId works once the run is fixed", async () => {
      const run = await startRun()
      const requestId = randomUUID()
      const wrongDevice = await endRun(run.runId, { requestId }, { deviceKey: OTHER_DEVICE_KEY })
      expect(wrongDevice.status).toBe(409)

      const retry = await ended(run.runId, { requestId })

      expect(retry.result.outcome).toBe("death")
    })
  })

  describe("validation and limits", () => {
    it.each([
      ["an unknown outcome", { outcome: "draw" }],
      ["negative waves", { survivedWaves: -1 }],
      ["fractional waves", { survivedWaves: 1.5 }],
      ["negative gold", { killGold: -5 }],
      ["a bad requestId", { requestId: "nope" }],
      ["an unknown field", { heroXp: 99_999 }],
    ])("refuses %s with VALIDATION_FAILED", async (_name, override) => {
      const run = await startRun()

      const response = await authorized(
        testApp.http.post(`/runs/${run.runId}/end`).send({
          requestId: randomUUID(),
          outcome: "death",
          survivedWaves: 1,
          killGold: 0,
          ...override,
        }),
        session,
        DEVICE_KEY
      )

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
      expect((await runRow(run.runId)).status).toBe("active")
    })

    it("allows 60 end reports per hour per account and then answers 429 with Retry-After", async () => {
      const run = await startRun()
      await ended(run.runId)
      for (let attempt = 1; attempt < 60; attempt++) {
        expect((await endRun(run.runId)).status).toBe(409)
      }

      const limited = await endRun(run.runId)

      expect(limited.status).toBe(429)
      expect(errorOf(limited).code).toBe("RATE_LIMITED")
      expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0)
    }, RATE_LIMIT_TEST_TIMEOUT_MS)
  })
})
