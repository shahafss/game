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
import { markNormalWon } from "./helpers/normalWins"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import { DEFAULT_HERO_ID, heroLevelFromXp, heroXpForRun, xpForLevel } from "@/data/heroes.config"
import { FALLBACK_GOLD_BASE } from "@/data/fallbackCards.config"
import { chestPieces, goldForKill, rollChestByIdentity } from "@/data/loot.rules"
import { addMaterials } from "@/data/materials.rules"
import { MAX_STAGE_TIME_MS, maxFallbackGold, maxKillGold, maxStageTimeFor } from "@/data/runLimits"
import { STAGE_LENGTH_MS, stageNumberOf } from "@/data/stages.config"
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
// report grants today's `applyRunOutcome` rewards (a surrender counts exactly like a death), within what the stage,
// difficulty and server time allow. Feature 015 T015 (contracts/api.md, research R7): rewritten on
// stage time and bosses, because waves no longer exist. The old wave-based cases are replaced by
// the stage-time cases below (the wave caps by the time and boss caps, the victory speed rule by
// the victory rules, the claims-above-wave flag by claims-above-stage-time).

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

  const setUnlocked = (stages: StageId[]) =>
    testApp.db
      .update(playerStates)
      .set({ unlockedStages: stages })
      .where(eq(playerStates.accountId, session.accountId))

  // When the latest run started, on the test clock: the stage time a run can have is bound to the
  // wall time since then.
  let runStartedAtMs = START.getTime()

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
    runStartedAtMs = time.clock().getTime()
    return response.body as StartRunResponse
  }

  interface EndReport {
    outcome: RunEndOutcome
    stageTimeMs: number
    bossesKilled: number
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
        stageTimeMs: report.stageTimeMs ?? 0,
        bossesKilled: report.bossesKilled ?? 0,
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

  /** How many pieces the run's chest holds, from its stored seed, stage and factor (feature 037). */
  const pieceCountOf = async (
    runId: string,
    chest: { kind: "chest" | "miniChest"; index: number; stageTimeMs: number }
  ): Promise<number> => {
    const row = await runRow(runId)
    return chestPieces(
      rollChestByIdentity(
        row.seed,
        chest.kind,
        chest.index,
        chest.stageTimeMs,
        row.materialFactor,
        stageNumberOf(row.stageId)
      )
    ).length
  }

  /**
   * Claims the given pieces of a chest (all of them by default) and adds the grants up (feature
   * 037 T002, reason: FR-007, a chest is granted piece by piece).
   */
  const claimChest = async (
    runId: string,
    chest: { kind: "chest" | "miniChest"; index: number; stageTimeMs: number },
    pieces?: number[]
  ): Promise<RunClaimResponse> => {
    const count = await pieceCountOf(runId, chest)
    const wanted = pieces ?? Array.from({ length: count }, (_unused, piece) => piece)
    const bodies: RunClaimResponse[] = []
    for (const piece of wanted) bodies.push(await claim(runId, { ...chest, piece }))
    return {
      items: bodies.flatMap((body) => body.items),
      gold: bodies.reduce((total, body) => total + body.gold, 0),
      diamonds: bodies.reduce((total, body) => total + body.diamonds, 0),
      materials: bodies.reduce<RunClaimResponse["materials"]>(
        (total, body) => addMaterials(total, body.materials),
        {}
      ),
      repeat: bodies.every((body) => body.repeat),
    }
  }

  const ledgerOf = (who: TestSession = session) =>
    testApp.db.select().from(ledgerEntries).where(eq(ledgerEntries.accountId, who.accountId))

  const flagsOf = (who: TestSession = session) =>
    testApp.db.select().from(reviewFlags).where(eq(reviewFlags.accountId, who.accountId))

  const errorOf = (response: { body: unknown }): ApiErrorBody => response.body as ApiErrorBody

  /**
   * Server time since the latest run started, in ms. Rounded up: a Date holds whole ms. A run that plays at
   * the clock's pace has a stage time equal to this wall time, which the limits always allow.
   */
  const onTime = (elapsedMs: number): void =>
    time.set(new Date(runStartedAtMs + Math.ceil(elapsedMs)))

  /** The report of an honest victory: the whole stage and all three bosses. */
  const honestVictory = (): Partial<EndReport> => ({
    outcome: "victory",
    stageTimeMs: STAGE_LENGTH_MS,
    bossesKilled: 3,
  })

  describe("death", () => {
    it("grants the XP of the stage time played, the kill gold and the best stage time", async () => {
      const run = await startRun()
      onTime(300_000)
      const before = await stateOf()

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 300_000,
        bossesKilled: 0,
        killGold: 100,
      })

      const xp = heroXpForRun(300_000, false)
      expect(result).toEqual({
        outcome: "death",
        stageTimeMs: 300_000,
        bossesKilled: 0,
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
      // Feature 035: only the run's stage and difficulty get a best time.
      expect(state.bestStageTimes).toEqual({ [STAGE_1]: { normal: 300_000 } })
      expect(state).toMatchObject({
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
      onTime(180_000)

      const { result } = await ended(run.runId, { outcome: "death", stageTimeMs: 180_000 })

      const row = await runRow(run.runId)
      expect(row).toMatchObject({ status: "ended", endReason: "death", result })
      expect(row.endedAt).toEqual(time.clock())
    })

    it("writes one run_end ledger row with the currency deltas, the run, the request and the stage time", async () => {
      const run = await startRun()
      onTime(300_000)
      const requestId = randomUUID()

      await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 300_000,
        bossesKilled: 1,
        killGold: 40,
        requestId,
      })

      const rows = (await ledgerOf()).filter((entry) => entry.reason === "run_end")
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        goldDelta: 40,
        diamondsDelta: 0,
        // feature 014: a run writes no passive point delta.
        passivePointsDelta: 0,
        runId: run.runId,
        requestId,
        details: { outcome: "death", stageTimeMs: 300_000, bossesKilled: 1, capped: false },
      })
    })

    // feature 014 (FR-011): the number is the levels the XP gained, and the points themselves are
    // derived from level and ranks.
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
      // Feature 042 (FR-004, research R1): a Hard start needs a Normal win on the stage.
      if (difficulty === "hard") await markNormalWon(testApp.db, session.accountId, [STAGE_1])
      const run = await startRun({ difficulty })
      onTime(300_000)

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 300_000,
        bossesKilled: 1,
      })

      const xpAfter = xpBefore + heroXpForRun(300_000, false)
      expect(result.levelBefore).toBe(heroLevelFromXp(xpBefore))
      expect(result.levelAfter).toBe(heroLevelFromXp(xpAfter))
      expect(result.passivePointsEarned).toBe(result.levelAfter - result.levelBefore)
      expect(state.heroProgression[DEFAULT_HERO_ID].passivePoints).toBe(result.levelAfter - 1)
      const rows = (await ledgerOf()).filter((entry) => entry.reason === "run_end")
      for (const row of rows) expect(row.passivePointsDelta).toBe(0)
    })

    // Feature 035 (FR-001, FR-002; contract C2): one best time per stage and difficulty, replacing
    // the single account-wide best time these cases checked before.
    it("keeps the stage's best time after a shorter run and raises it after a longer one", async () => {
      const first = await startRun()
      onTime(300_000)
      const { state } = await ended(first.runId, { outcome: "death", stageTimeMs: 300_000 })
      expect(state.bestStageTimes).toEqual({ [STAGE_1]: { normal: 300_000 } })

      const shorter = await startRun()
      onTime(120_000)
      const { state: kept } = await ended(shorter.runId, { outcome: "death", stageTimeMs: 120_000 })
      expect(kept.bestStageTimes).toEqual({ [STAGE_1]: { normal: 300_000 } })

      const longer = await startRun()
      onTime(660_000)
      const { state: raised } = await ended(longer.runId, {
        outcome: "death",
        stageTimeMs: 660_000,
        bossesKilled: 1,
      })
      expect(raised.bestStageTimes).toEqual({ [STAGE_1]: { normal: 660_000 } })
    })

    it("never lowers a stored best time", async () => {
      await testApp.db
        .update(playerStates)
        .set({ bestStageTimes: { [STAGE_1]: { normal: 600_000 } } })
        .where(eq(playerStates.accountId, session.accountId))
      const run = await startRun()
      onTime(300_000)

      const { state } = await ended(run.runId, { outcome: "death", stageTimeMs: 300_000 })

      expect(state.bestStageTimes).toEqual({ [STAGE_1]: { normal: 600_000 } })
    })

    it("sets the hard best time of a hard run and leaves the normal one", async () => {
      await testApp.db
        .update(playerStates)
        .set({ bestStageTimes: { [STAGE_1]: { normal: 600_000 } } })
        .where(eq(playerStates.accountId, session.accountId))
      // Feature 042 (FR-004, research R1): a Hard start needs a Normal win on the stage.
      await markNormalWon(testApp.db, session.accountId, [STAGE_1])
      const run = await startRun({ difficulty: "hard" })
      onTime(180_000)

      const { state } = await ended(run.runId, { outcome: "death", stageTimeMs: 180_000 })

      expect(state.bestStageTimes).toEqual({ [STAGE_1]: { normal: 600_000, hard: 180_000 } })
    })

    it("sets the best time of the run's own stage and leaves other stages", async () => {
      await setUnlocked([STAGE_1, STAGE_2])
      await testApp.db
        .update(playerStates)
        .set({ bestStageTimes: { [STAGE_1]: { normal: 600_000 } } })
        .where(eq(playerStates.accountId, session.accountId))
      const run = await startRun({ stageId: STAGE_2 })
      onTime(700_000)

      const { state } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 700_000,
        bossesKilled: 1,
      })

      expect(state.bestStageTimes).toEqual({
        [STAGE_1]: { normal: 600_000 },
        [STAGE_2]: { normal: 700_000 },
      })
    })

    it("reports the hero level before and after when the XP crosses a level", async () => {
      await testApp.db
        .update(playerStates)
        .set({ heroProgression: { [DEFAULT_HERO_ID]: { xp: xpForLevel(2) - 10 } } })
        .where(eq(playerStates.accountId, session.accountId))
      const run = await startRun()
      onTime(60_000)

      const { result, state } = await ended(run.runId, { outcome: "death", stageTimeMs: 60_000 })

      expect(result.levelBefore).toBe(1)
      expect(result.levelAfter).toBe(2)
      expect(state.heroProgression[DEFAULT_HERO_ID].xp).toBe(
        xpForLevel(2) - 10 + heroXpForRun(60_000, false)
      )
    })

    // feature 014 (carried over from T008): passivePointsEarned = levels gained
    it("counts one passive point per level when a run crosses two levels", async () => {
      await testApp.db
        .update(playerStates)
        .set({ heroProgression: { [DEFAULT_HERO_ID]: { xp: xpForLevel(2) - 10 } } })
        .where(eq(playerStates.accountId, session.accountId))
      const run = await startRun()
      onTime(600_000)

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 600_000,
        bossesKilled: 1,
      })

      expect(result.levelBefore).toBe(1)
      expect(result.levelAfter).toBe(
        heroLevelFromXp(xpForLevel(2) - 10 + heroXpForRun(600_000, false))
      )
      expect(result.passivePointsEarned).toBe(result.levelAfter - 1)
      expect(result.passivePointsEarned).toBeGreaterThanOrEqual(2)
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
      onTime(240_000)

      const { state } = await ended(run.runId, { outcome: "death", stageTimeMs: 240_000 })

      expect(state.selectedHeroId).toBe("mage")
      expect(state.heroProgression[DEFAULT_HERO_ID]?.xp).toBe(heroXpForRun(240_000, false))
      expect(state.heroProgression.mage).toBeUndefined()
    })

    // feature 013: unlock only by clearing (FR-003).
    it("unlocks nothing for a death, even late in a high stage", async () => {
      await setUnlocked([STAGE_1, STAGE_41])
      const run = await startRun({ stageId: STAGE_41 })
      onTime(840_000)

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 840_000,
        bossesKilled: 2,
      })

      expect(result.newlyUnlockedStageIds).toEqual([])
      expect(state.unlockedStages).toEqual([STAGE_1, STAGE_41])
    })

    it("keeps the selected stage when nothing was unlocked", async () => {
      await setUnlocked([STAGE_1, STAGE_2])
      const run = await startRun({ stageId: STAGE_2 })
      onTime(120_000)

      const { state } = await ended(run.runId, { outcome: "death", stageTimeMs: 120_000 })

      expect(state.selectedStageId).toBe(STAGE_2)
    })

    it("grants nothing for a run that ends at once", async () => {
      const run = await startRun()

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 0,
        killGold: 0,
      })

      expect(result).toMatchObject({
        heroXp: 0,
        killGold: 0,
        passivePointsEarned: 0,
        capped: false,
      })
      expect(state).toMatchObject({ gold: 0 })
      // A 0 s run never creates a best time (feature 035).
      expect(state.bestStageTimes).toEqual({})
      expect(state.hasProgress).toBe(false)
      expect(state.activeRunRef).toBeNull()
    })

    // The run_end row marks progress; it is written from one second of stage time (was: a wave).
    it("writes the run_end row from one second of stage time, and none below it without gold", async () => {
      const short = await startRun()
      onTime(900)
      await ended(short.runId, { outcome: "death", stageTimeMs: 900 })
      expect((await ledgerOf()).filter((entry) => entry.reason === "run_end")).toHaveLength(0)

      const long = await startRun()
      onTime(1_000)
      await ended(long.runId, { outcome: "death", stageTimeMs: 1_000 })
      expect((await ledgerOf()).filter((entry) => entry.reason === "run_end")).toHaveLength(1)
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
      onTime(240_000)

      const { result, state } = await ended(run.runId, { outcome: "death", stageTimeMs: 240_000 })

      const expectedXp = Math.round(heroXpForRun(240_000, false) * 0.5625)
      expect(result.xpFactor).toBeCloseTo(0.5625, 12)
      expect(result.heroXp).toBe(expectedXp)
      expect(state.heroProgression.warrior.xp).toBe(expectedXp)
      expect(result.levelAfter).toBe(heroLevelFromXp(expectedXp))
    })

    it("reports the factor 1 and the full XP for a hero that cleared nothing", async () => {
      const run = await startRun()
      onTime(240_000)

      const { result } = await ended(run.runId, { outcome: "death", stageTimeMs: 240_000 })

      expect(result.xpFactor).toBe(1)
      expect(result.heroXp).toBe(heroXpForRun(240_000, false))
    })

    it("sets the highest cleared stage on a victory and keeps the higher one after a lower victory", async () => {
      await setHeroes({
        warrior: { xp: 0, highestClearedStage: 3 },
        archer: { xp: 40, highestClearedStage: 9 },
      })
      const first = await startRun({ stageId: STAGE_5 })
      onTime(STAGE_LENGTH_MS)
      await ended(first.runId, honestVictory())
      expect(await clearedOf("warrior")).toBe(5)

      const second = await startRun({ stageId: STAGE_2 })
      onTime(STAGE_LENGTH_MS)
      await ended(second.runId, honestVictory())

      expect(await clearedOf("warrior")).toBe(5)
      // The other heroes' entries are untouched.
      const archer = (await stateOf()).heroProgression.archer
      expect(archer.xp).toBe(40)
      expect(archer.highestClearedStage).toBe(9)
    })

    it("never changes it on a death or a surrender, and a death after a victory keeps it", async () => {
      await setHeroes({ warrior: { xp: 0, highestClearedStage: 2 } })
      const won = await startRun({ stageId: STAGE_5 })
      onTime(STAGE_LENGTH_MS)
      await ended(won.runId, honestVictory())
      expect(await clearedOf("warrior")).toBe(5)

      const died = await startRun({ stageId: STAGE_5 })
      onTime(360_000)
      await ended(died.runId, { outcome: "death", stageTimeMs: 360_000, bossesKilled: 1 })
      expect(await clearedOf("warrior")).toBe(5)

      const surrendered = await startRun({ stageId: STAGE_5 })
      onTime(180_000)
      await ended(surrendered.runId, { outcome: "surrender", stageTimeMs: 180_000 })
      expect(await clearedOf("warrior")).toBe(5)
    })

    it("does not record a clear for a victory cut to a death", async () => {
      await setHeroes({ warrior: { xp: 0 } })
      const run = await startRun({ stageId: STAGE_5 })
      onTime(STAGE_LENGTH_MS - 60_000)

      const { result } = await ended(run.runId, {
        outcome: "victory",
        stageTimeMs: STAGE_LENGTH_MS - 60_000,
        bossesKilled: 2,
      })

      expect(result.outcome).toBe("death")
      expect(await clearedOf("warrior")).toBe(0)
    })
  })

  // US2 AS1: an honest 15:00 / 3-boss victory after at least 15 minutes of wall time.
  describe("victory", () => {
    it("grants the doubled XP and unlocks the next stage", async () => {
      const run = await startRun()
      onTime(STAGE_LENGTH_MS)

      const { result, state } = await ended(run.runId, { ...honestVictory(), killGold: 25 })

      expect(result).toMatchObject({
        outcome: "victory",
        stageTimeMs: STAGE_LENGTH_MS,
        bossesKilled: 3,
        heroXp: heroXpForRun(STAGE_LENGTH_MS, true),
        killGold: 25,
        passivePointsEarned: heroLevelFromXp(heroXpForRun(STAGE_LENGTH_MS, true)) - 1,
        newlyUnlockedStageIds: [STAGE_2],
        capped: false,
      })
      // Doubled: a victory gives twice the XP of a death at the same stage time.
      expect(heroXpForRun(STAGE_LENGTH_MS, true)).toBe(2 * heroXpForRun(STAGE_LENGTH_MS, false))
      expect(state.bestStageTimes).toEqual({ [STAGE_1]: { normal: STAGE_LENGTH_MS } })
      expect(state).toMatchObject({
        gold: 25,
        unlockedStages: [STAGE_1, STAGE_2],
        selectedStageId: STAGE_2,
      })
      expect(await runRow(run.runId)).toMatchObject({ status: "ended", endReason: "victory" })
      expect(await flagsOf()).toHaveLength(0)
    })

    // feature 013: a victory unlocks only the next stage (FR-003).
    it("unlocks exactly the next stage and selects it", async () => {
      await setUnlocked([STAGE_1, STAGE_3, STAGE_5])
      const run = await startRun({ stageId: STAGE_3 })
      onTime(STAGE_LENGTH_MS)

      const { result, state } = await ended(run.runId, honestVictory())

      expect(result.newlyUnlockedStageIds).toEqual([STAGE_4])
      expect(state.selectedStageId).toBe(STAGE_4)
    })

    it("unlocks nothing after a victory on stage 50", async () => {
      await setUnlocked([STAGE_1, STAGE_50])
      const run = await startRun({ stageId: STAGE_50 })
      onTime(STAGE_LENGTH_MS)

      const { result, state } = await ended(run.runId, honestVictory())

      expect(result).toMatchObject({ outcome: "victory", newlyUnlockedStageIds: [] })
      expect(state.unlockedStages).toEqual([STAGE_1, STAGE_50])
    })
  })

  // Feature 042 (FR-001, SC-001, contract C3, research R1, R3): only a server-accepted Normal
  // victory records the stage as won on Normal, which opens Hard on it.
  describe("Normal wins", () => {
    const normalWonOf = async (): Promise<StageId[]> => {
      const [row] = await testApp.db
        .select({ normalWonStages: playerStates.normalWonStages })
        .from(playerStates)
        .where(eq(playerStates.accountId, session.accountId))
      return row.normalWonStages
    }

    it("records the stage of a Normal victory, in the state and on the row", async () => {
      const run = await startRun()
      onTime(STAGE_LENGTH_MS)

      const { state } = await ended(run.runId, honestVictory())

      expect(state.normalWonStages).toEqual([STAGE_1])
      expect(await normalWonOf()).toEqual([STAGE_1])
      expect(state.unlockedStages).toEqual([STAGE_1, STAGE_2])
    })

    it("records a stage once: a second Normal victory on it leaves one entry", async () => {
      const first = await startRun()
      onTime(STAGE_LENGTH_MS)
      await ended(first.runId, honestVictory())

      const second = await startRun()
      onTime(STAGE_LENGTH_MS)
      const { state } = await ended(second.runId, honestVictory())

      expect(state.normalWonStages).toEqual([STAGE_1])
    })

    it("keeps the order the stages were won in and never removes one", async () => {
      const first = await startRun()
      onTime(STAGE_LENGTH_MS)
      await ended(first.runId, honestVictory())
      const second = await startRun({ stageId: STAGE_2 })
      onTime(STAGE_LENGTH_MS)
      await ended(second.runId, honestVictory())

      const lost = await startRun()
      onTime(120_000)
      const { state } = await ended(lost.runId, { outcome: "death", stageTimeMs: 120_000 })

      expect(state.normalWonStages).toEqual([STAGE_1, STAGE_2])
    })

    it("records nothing for a Normal death or a Normal surrender, even late in the stage", async () => {
      const died = await startRun()
      onTime(840_000)
      const { state: afterDeath } = await ended(died.runId, {
        outcome: "death",
        stageTimeMs: 840_000,
        bossesKilled: 2,
      })
      expect(afterDeath.normalWonStages).toEqual([])

      const surrendered = await startRun()
      onTime(840_000)
      const { state: afterSurrender } = await ended(surrendered.runId, {
        outcome: "surrender",
        stageTimeMs: 840_000,
        bossesKilled: 2,
      })
      expect(afterSurrender.normalWonStages).toEqual([])
    })

    it("records nothing for a victory cut to a death", async () => {
      const run = await startRun()
      onTime(STAGE_LENGTH_MS - 60_000)

      const { result, state } = await ended(run.runId, {
        outcome: "victory",
        stageTimeMs: STAGE_LENGTH_MS - 60_000,
        bossesKilled: 2,
      })

      expect(result.outcome).toBe("death")
      expect(state.normalWonStages).toEqual([])
    })

    // A Hard run always starts on a stage already won on Normal, so the list is emptied by hand
    // after the start: the end must not add the run's stage back.
    it("records nothing for a Hard victory", async () => {
      await markNormalWon(testApp.db, session.accountId, [STAGE_1])
      const run = await startRun({ difficulty: "hard" })
      await testApp.db
        .update(playerStates)
        .set({ normalWonStages: [] })
        .where(eq(playerStates.accountId, session.accountId))
      onTime(STAGE_LENGTH_MS)

      const { result, state } = await ended(run.runId, honestVictory())

      expect(result.outcome).toBe("victory")
      expect(state.normalWonStages).toEqual([])
    })

    it("counts the Normal victory of a dev run", async () => {
      await testApp.close()
      await open(true)
      const run = await startRun({ dev: true })

      const { state } = await ended(run.runId, {
        outcome: "victory",
        stageTimeMs: 60_000,
        bossesKilled: 0,
      })

      expect(state.normalWonStages).toEqual([STAGE_1])
    })

    it("records stage 50, which has no next stage to unlock", async () => {
      await setUnlocked([STAGE_1, STAGE_50])
      const run = await startRun({ stageId: STAGE_50 })
      onTime(STAGE_LENGTH_MS)

      const { result, state } = await ended(run.runId, honestVictory())

      expect(result.newlyUnlockedStageIds).toEqual([])
      expect(state.normalWonStages).toEqual([STAGE_50])
    })

    it("does not add the stage again for a repeated end request", async () => {
      const run = await startRun()
      onTime(STAGE_LENGTH_MS)
      const requestId = randomUUID()
      const first = await ended(run.runId, { ...honestVictory(), requestId })

      const repeat = await ended(run.runId, { ...honestVictory(), requestId })

      expect(repeat.result).toEqual(first.result)
      expect(repeat.state.normalWonStages).toEqual([STAGE_1])
      expect(await normalWonOf()).toEqual([STAGE_1])
    })

    // A guard (research R3 point 3): with the lock in place a Hard victory cannot newly unlock a
    // stage in normal play, so the state is set up by hand: stage 1 won, stage 2 still locked.
    it("stores Normal when a victory auto-selects a newly unlocked stage while Hard is stored", async () => {
      await markNormalWon(testApp.db, session.accountId, [STAGE_1])
      const run = await startRun({ difficulty: "hard" })
      expect(run.state.selectedDifficulty).toBe("hard")
      onTime(STAGE_LENGTH_MS)

      const { result, state } = await ended(run.runId, honestVictory())

      expect(result.newlyUnlockedStageIds).toEqual([STAGE_2])
      expect(state.selectedStageId).toBe(STAGE_2)
      expect(state.selectedDifficulty).toBe("normal")
      expect(state.normalWonStages).toEqual([STAGE_1])
      const [row] = await testApp.db
        .select()
        .from(playerStates)
        .where(eq(playerStates.accountId, session.accountId))
      expect(row).toMatchObject({ selectedStageId: STAGE_2, selectedDifficulty: "normal" })
    })

    it("keeps a stored Hard when a Hard victory unlocks nothing and the selection stays", async () => {
      await setUnlocked([STAGE_1, STAGE_2])
      await markNormalWon(testApp.db, session.accountId, [STAGE_1])
      const run = await startRun({ difficulty: "hard" })
      onTime(STAGE_LENGTH_MS)

      const { result, state } = await ended(run.runId, honestVictory())

      expect(result.newlyUnlockedStageIds).toEqual([])
      expect(state.selectedStageId).toBe(STAGE_1)
      expect(state.selectedDifficulty).toBe("hard")
    })
  })

  describe("surrender", () => {
    it("counts like a death: kill gold, XP, the best time and a run_end row", async () => {
      const run = await startRun()
      onTime(240_000)

      const { result, state } = await ended(run.runId, {
        outcome: "surrender",
        stageTimeMs: 240_000,
        killGold: 30,
      })

      expect(result).toMatchObject({
        outcome: "surrender",
        stageTimeMs: 240_000,
        heroXp: heroXpForRun(240_000, false),
        killGold: 30,
        passivePointsEarned: heroLevelFromXp(heroXpForRun(240_000, false)) - 1, // feature 014: one per level
        newlyUnlockedStageIds: [],
        capped: false,
      })
      expect(state.bestStageTimes).toEqual({ [STAGE_1]: { normal: 240_000 } })
      expect(state).toMatchObject({
        gold: 30,
        unlockedStages: [STAGE_1],
        activeRunRef: null,
        hasProgress: true,
      })
      expect(state.heroProgression[DEFAULT_HERO_ID].xp).toBe(heroXpForRun(240_000, false))
      const rows = (await ledgerOf()).filter((entry) => entry.reason !== "account_created")
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        reason: "run_end",
        goldDelta: 30,
        passivePointsDelta: 0,
        details: { outcome: "surrender" },
      })
      expect(rows.some((entry) => entry.reason === "run_surrender")).toBe(false)
      expect(await runRow(run.runId)).toMatchObject({ status: "ended", endReason: "surrender" })
    })

    it("with no kill gold and a second of stage time still writes the run_end row and gives progress", async () => {
      const run = await startRun()
      onTime(5_000)

      const { result, state } = await ended(run.runId, {
        outcome: "surrender",
        stageTimeMs: 5_000,
        killGold: 0,
      })

      expect(result).toMatchObject({ outcome: "surrender", killGold: 0 })
      expect(state.hasProgress).toBe(true)
      expect(state.bestStageTimes).toEqual({ [STAGE_1]: { normal: 5_000 } })
      const rows = (await ledgerOf()).filter((entry) => entry.reason !== "account_created")
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        reason: "run_end",
        goldDelta: 0,
        details: { outcome: "surrender" },
      })
    })

    it("raises the best stage time, keeps a higher one, and never unlocks a stage, even late in the stage", async () => {
      await testApp.db
        .update(playerStates)
        .set({ bestStageTimes: { [STAGE_1]: { normal: 100_000 } } })
        .where(eq(playerStates.accountId, session.accountId))
      const run = await startRun()
      onTime(840_000)

      const { state } = await ended(run.runId, {
        outcome: "surrender",
        stageTimeMs: 840_000,
        bossesKilled: 2,
      })

      expect(state.bestStageTimes).toEqual({ [STAGE_1]: { normal: 840_000 } })
      expect(state.unlockedStages).toEqual([STAGE_1])
      expect(state.heroProgression[DEFAULT_HERO_ID].highestClearedStage ?? 0).toBe(0)

      const shorter = await startRun()
      onTime(60_000)
      const { state: after } = await ended(shorter.runId, {
        outcome: "surrender",
        stageTimeMs: 60_000,
      })
      expect(after.bestStageTimes).toEqual({ [STAGE_1]: { normal: 840_000 } })
    })
  })

  describe("loot", () => {
    it("totals everything the run's claims granted in the result", async () => {
      const run = await startRun()
      onTime(600_000)
      const gear = await claim(run.runId, { kind: "gear", index: 0, stageTimeMs: 120_000 })
      // Feature 037 (reason: FR-007): the chest is claimed piece by piece; the result sums them.
      const chest = await claimChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })
      const before = await stateOf()

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 600_000,
        bossesKilled: 1,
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

    // feature 041 T003 (research R5, FR-015): the first mini-boss is at 3:00, so its chest is
    // claimed at 180,000 ms (60,000 before)
    it("totals a mini-boss chest with the others in the result", async () => {
      const run = await startRun()
      onTime(300_000)
      const mini = await claimChest(run.runId, {
        kind: "miniChest",
        index: 0,
        stageTimeMs: 180_000,
      })

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 300_000,
        bossesKilled: 1,
      })

      expect(result.loot.gold).toBe(mini.gold)
      expect(result.loot.diamonds).toBe(mini.diamonds)
      expect(result.loot.items.map((item) => item.id)).toEqual(mini.items.map((item) => item.id))
    })

    // Feature 037 T002 (FR-003, FR-004, FR-007): the result sums the chest pieces that were
    // claimed, one row each; a piece never picked up (never claimed) is not in it.
    it("totals the claimed pieces of a chest and leaves out the pieces never claimed", async () => {
      const run = await startRun()
      onTime(300_000)
      const chest = { kind: "chest", index: 0, stageTimeMs: 300_000 } as const
      const count = await pieceCountOf(run.runId, chest)
      // A boss chest's last two pieces are its gold and its diamonds; the first is gear.
      const picked = await claimChest(run.runId, chest, [0, count - 2])

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 300_000,
        bossesKilled: 1,
      })

      expect(picked.items).toHaveLength(1)
      expect(picked.gold).toBeGreaterThan(0)
      expect(picked.diamonds).toBe(0)
      expect(result.loot.items.map((item) => item.id)).toEqual(picked.items.map((item) => item.id))
      expect(result.loot.gold).toBe(picked.gold)
      expect(result.loot.diamonds).toBe(0)
      expect(
        await testApp.db.select().from(runClaims).where(eq(runClaims.runId, run.runId))
      ).toHaveLength(2)
    })

    // Feature 012 T005 (research R14): the result sums `granted.materials` over the run's claims.
    it("totals the materials of the run's claims in the result", async () => {
      const run = await startRun()
      onTime(300_000)
      await claimChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })
      // Two chest claims with scrolls are written directly: stage 1 has only one chest at 5:00.
      const claimRowBase = {
        runId: run.runId,
        kind: "chest" as const,
        stageTimeMs: 300_000,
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

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 300_000,
        bossesKilled: 1,
      })

      expect(result.loot.materials.scroll_medium).toBe(3)
      expect(result.loot.materials.scroll_high).toBe(1)
    })

    // Feature 012 T015: scroll claims are summed into the result by rank.
    it("totals the scroll claims of the run by rank in the result", async () => {
      const run = await startRun()
      onTime(300_000)
      const ranks: string[] = []
      for (const index of [0, 1, 2]) {
        const body = await claim(run.runId, { kind: "scroll", index, stageTimeMs: 200_000 })
        const [material] = Object.keys(body.materials)
        ranks.push(material)
      }
      const expected: Record<string, number> = {}
      for (const material of ranks) expected[material] = (expected[material] ?? 0) + 1

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 300_000,
        bossesKilled: 1,
      })

      expect(result.loot.materials).toEqual(expected)
    })

    it("totals the stones of the run's claims and ignores rows written before 012", async () => {
      const run = await startRun()
      onTime(300_000)
      await claim(run.runId, { kind: "stone", index: 0, stageTimeMs: 120_000 })
      await claim(run.runId, { kind: "stone", index: 1, stageTimeMs: 150_000 })
      await claim(run.runId, { kind: "purity", index: 0, stageTimeMs: 150_000 })
      // A row written before feature 012 carries only the old counters, which add nothing.
      await testApp.db.insert(runClaims).values({
        runId: run.runId,
        kind: "chest",
        claimKey: 9,
        stageTimeMs: 300_000,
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

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 300_000,
        bossesKilled: 1,
      })

      expect(result.loot.materials).toEqual({ enhancement_stone: 2, purity_stone: 1 })
    })

    it("flags claims made at a stage time above the accepted one, and takes nothing back", async () => {
      const run = await startRun()
      onTime(300_000)
      const chest = await claimChest(run.runId, { kind: "chest", index: 0, stageTimeMs: 300_000 })

      const { result } = await ended(run.runId, { outcome: "death", stageTimeMs: 240_000 })

      expect(result.capped).toBe(false)
      expect(result.loot.items).toHaveLength(chest.items.length)
      const flags = await flagsOf()
      expect(flags).toHaveLength(1)
      expect(flags[0]).toMatchObject({ reason: "end_rule", runId: run.runId })
      expect(flags[0].details).toMatchObject({
        rule: "claims_above_stage_time",
        stageTimeMs: 240_000,
      })
      expect(
        await testApp.db.select().from(items).where(eq(items.accountId, session.accountId))
      ).toHaveLength(chest.items.length)
    })

    it("writes no flag when every claim is at or below the reported stage time", async () => {
      const run = await startRun()
      onTime(300_000)
      await claim(run.runId, { kind: "gear", index: 0, stageTimeMs: 120_000 })

      await ended(run.runId, { outcome: "death", stageTimeMs: 300_000, bossesKilled: 1 })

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

    const flagRules = async (): Promise<string[]> =>
      (await flagsOf()).map((flag) => (flag.details as { rule: string }).rule).sort()

    it("accepts kill gold up to floor(limit x 1.4) with goldBonus 0.4, with no flag", async () => {
      const run = await startRun()
      await setGoldBonus(run.runId, 0.4)
      onTime(180_000)
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", 180_000) * 1.4)

      const accepted = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 180_000,
        killGold: limit,
      })
      expect(accepted.result).toMatchObject({ killGold: limit, capped: false })
      expect(await flagsOf()).toHaveLength(0)
    })

    it("caps and flags kill gold above floor(limit x 1.4) with goldBonus 0.4", async () => {
      const run = await startRun()
      await setGoldBonus(run.runId, 0.4)
      onTime(180_000)
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", 180_000) * 1.4)

      const capped = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 180_000,
        killGold: limit + 1,
      })
      expect(capped.result).toMatchObject({ killGold: limit, capped: true })
      expect((await flagsOf())[0]).toMatchObject({ reason: "end_over_limit" })
    })

    it("uses the old limit for a run whose stored loadout has no effects", async () => {
      const run = await startRun()
      await setGoldBonus(run.runId, null)
      onTime(180_000)
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", 180_000))

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 180_000,
        killGold: limit + 1,
      })

      expect(result).toMatchObject({ killGold: limit, capped: true })
    })

    // Feature 028 T006 (SC-008): gold cards raise the limit by maxFallbackGold.
    it("keeps in full a killGold of the old limit plus one gold card", async () => {
      const run = await startRun()
      onTime(180_000)
      const goldCard = goldForKill(FALLBACK_GOLD_BASE, 1, 180_000)
      const oldLimit = Math.floor(
        maxKillGold(STAGE_1, "normal", 180_000) - 1.25 * maxFallbackGold(STAGE_1, "normal", 180_000)
      )
      expect(oldLimit + goldCard).toBeLessThanOrEqual(
        Math.floor(maxKillGold(STAGE_1, "normal", 180_000))
      )

      const kept = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 180_000,
        killGold: oldLimit + goldCard,
      })
      expect(kept.result).toMatchObject({ killGold: oldLimit + goldCard, capped: false })
      expect(await flagsOf()).toHaveLength(0)
    })

    it("caps a killGold one above the new limit with kill_gold_over_limit", async () => {
      const run = await startRun()
      onTime(180_000)
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", 180_000))

      const capped = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 180_000,
        killGold: limit + 1,
      })
      expect(capped.result).toMatchObject({ killGold: limit, capped: true })
      expect((await flagsOf())[0].details).toMatchObject({ rule: "kill_gold_over_limit" })
    })

    // US2 AS4: gold over the limit is cut and flagged.
    it("cuts a killGold above maxKillGold to the limit and flags it", async () => {
      const run = await startRun()
      onTime(180_000)
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", 180_000))

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 180_000,
        killGold: limit + 1_000,
      })

      expect(result.killGold).toBe(limit)
      expect(result.capped).toBe(true)
      expect(result.outcome).toBe("death")
      expect(state.gold).toBe(limit)
      const flags = await flagsOf()
      expect(flags).toHaveLength(1)
      expect(flags[0]).toMatchObject({ reason: "end_over_limit", runId: run.runId })
      expect(flags[0].details).toMatchObject({
        rule: "kill_gold_over_limit",
        reported: { killGold: limit + 1_000 },
      })
    })

    it("accepts a killGold exactly at the limit without a flag", async () => {
      const run = await startRun()
      onTime(180_000)
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", 180_000))

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 180_000,
        killGold: limit,
      })

      expect(result).toMatchObject({ killGold: limit, capped: false })
      expect(await flagsOf()).toHaveLength(0)
    })

    // US2 AS2: two bosses is a death, flagged.
    it("treats a victory with fewer than three bosses as a death, capped and flagged", async () => {
      const run = await startRun()
      onTime(STAGE_LENGTH_MS)

      const { result, state } = await ended(run.runId, {
        outcome: "victory",
        stageTimeMs: STAGE_LENGTH_MS,
        bossesKilled: 2,
      })

      expect(result).toMatchObject({
        outcome: "death",
        stageTimeMs: STAGE_LENGTH_MS,
        bossesKilled: 2,
        heroXp: heroXpForRun(STAGE_LENGTH_MS, false),
        newlyUnlockedStageIds: [],
        capped: true,
      })
      expect(state.unlockedStages).toEqual([STAGE_1])
      expect(state.bestStageTimes).toEqual({ [STAGE_1]: { normal: STAGE_LENGTH_MS } })
      expect(await runRow(run.runId)).toMatchObject({ status: "ended", endReason: "death" })
      expect(await flagRules()).toEqual(["victory_without_bosses"])
      expect((await flagsOf())[0].reason).toBe("end_rule")
    })

    it("treats a victory before the end of the stage as a death, capped and flagged", async () => {
      const run = await startRun()
      onTime(STAGE_LENGTH_MS - 1_000)

      const { result } = await ended(run.runId, {
        outcome: "victory",
        stageTimeMs: STAGE_LENGTH_MS - 1_000,
        bossesKilled: 2,
      })

      expect(result).toMatchObject({ outcome: "death", capped: true, newlyUnlockedStageIds: [] })
      expect(await flagRules()).toEqual(["victory_before_stage_end"])
    })

    it("grants a victory at exactly the end of the stage with three bosses, with no flag", async () => {
      const run = await startRun()
      onTime(STAGE_LENGTH_MS)

      const { result } = await ended(run.runId, honestVictory())

      expect(result).toMatchObject({ outcome: "victory", capped: false })
      expect(await flagsOf()).toHaveLength(0)
    })

    // US2 AS3: an inflated time is cut to what the wall time allows, and flagged.
    it("cuts an inflated stage time to wall time x 1.02 + 3 s and flags it", async () => {
      const run = await startRun()
      onTime(300_000)

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 800_000,
        bossesKilled: 0,
      })

      const allowed = Math.floor(maxStageTimeFor(300_000))
      expect(allowed).toBe(309_000)
      expect(result).toMatchObject({
        outcome: "death",
        stageTimeMs: allowed,
        heroXp: heroXpForRun(allowed, false),
        capped: true,
      })
      expect(state.bestStageTimes).toEqual({ [STAGE_1]: { normal: allowed } })
      const flags = await flagsOf()
      expect(flags).toHaveLength(1)
      expect(flags[0]).toMatchObject({ reason: "duration", runId: run.runId })
      expect(flags[0].details).toMatchObject({ rule: "stage_time_not_reachable" })
    })

    it("accepts a stage time exactly at the allowed limit", async () => {
      const run = await startRun()
      onTime(300_000)

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 309_000,
        bossesKilled: 1,
      })

      expect(result).toMatchObject({ stageTimeMs: 309_000, capped: false })
      expect(await flagsOf()).toHaveLength(0)
    })

    it("cuts a stage time above the stage length to it, flagged as beyond the stage", async () => {
      const run = await startRun()
      time.advanceMs(2 * HOUR_MS)

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: STAGE_LENGTH_MS + 5_000,
        bossesKilled: 2,
      })

      expect(result).toMatchObject({ outcome: "death", stageTimeMs: STAGE_LENGTH_MS, capped: true })
      const flags = await flagsOf()
      expect(flags).toHaveLength(1)
      expect(flags[0].reason).toBe("end_rule")
      expect(flags[0].details).toMatchObject({ rule: "stage_time_beyond_stage" })
    })

    it("cuts bossesKilled to the bosses the stage time has reached and flags it", async () => {
      const run = await startRun()
      onTime(200_000)

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 200_000,
        bossesKilled: 1,
      })

      expect(result).toMatchObject({ stageTimeMs: 200_000, bossesKilled: 0, capped: true })
      expect(await flagRules()).toEqual(["bosses_over_reached"])
    })

    it("cuts both the time and the bosses of an inflated victory, and makes it a death without a third flag", async () => {
      const run = await startRun()
      onTime(400_000)

      const { result, state } = await ended(run.runId, honestVictory())

      expect(result).toMatchObject({
        outcome: "death",
        stageTimeMs: 411_000,
        bossesKilled: 1,
        newlyUnlockedStageIds: [],
        capped: true,
      })
      expect(state.unlockedStages).toEqual([STAGE_1])
      expect(await flagRules()).toEqual(["bosses_over_reached", "stage_time_not_reachable"])
    })

    it("keeps a surrender a surrender when its stage time is cut, and records the allowed time", async () => {
      const run = await startRun()
      onTime(120_000)

      const { result, state } = await ended(run.runId, {
        outcome: "surrender",
        stageTimeMs: 600_000,
        killGold: 0,
      })

      const allowed = Math.floor(maxStageTimeFor(120_000))
      expect(result).toMatchObject({
        outcome: "surrender",
        stageTimeMs: allowed,
        heroXp: heroXpForRun(allowed, false),
        passivePointsEarned: heroLevelFromXp(heroXpForRun(allowed, false)) - 1,
        capped: true,
      })
      expect(state.bestStageTimes).toEqual({ [STAGE_1]: { normal: allowed } })
    })

    it("computes the kill gold cap on the cut-back stage time", async () => {
      const run = await startRun()
      onTime(120_000)
      const allowed = Math.floor(maxStageTimeFor(120_000))
      const limit = Math.floor(maxKillGold(STAGE_1, "normal", allowed))

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 500_000,
        killGold: limit + 500,
      })

      expect(result).toMatchObject({ stageTimeMs: allowed, killGold: limit, capped: true })
      expect((await flagsOf()).map((flag) => flag.reason).sort()).toEqual([
        "duration",
        "end_over_limit",
      ])
    })

    it("uses the hard gold limit for a hard run", async () => {
      // Feature 042 (FR-004, research R1): a Hard start needs a Normal win on the stage.
      await markNormalWon(testApp.db, session.accountId, [STAGE_1])
      const run = await startRun({ difficulty: "hard" })
      onTime(180_000)
      const limit = Math.floor(maxKillGold(STAGE_1, "hard", 180_000))
      expect(limit).toBeGreaterThan(Math.floor(maxKillGold(STAGE_1, "normal", 180_000)))

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 180_000,
        killGold: limit,
      })

      expect(result).toMatchObject({ killGold: limit, capped: false })
    })

    it("grants a hard victory like a normal one", async () => {
      // Feature 042 (FR-004, research R1): a Hard start needs a Normal win on the stage.
      await markNormalWon(testApp.db, session.accountId, [STAGE_1])
      const run = await startRun({ difficulty: "hard" })
      onTime(STAGE_LENGTH_MS)

      const { result } = await ended(run.runId, honestVictory())

      expect(result).toMatchObject({ outcome: "victory", capped: false })
    })
  })

  // US2 AS5 (gate decision 1): a dev run skips the plausibility limits.
  describe("dev runs", () => {
    beforeEach(async () => {
      await testApp.close()
      await open(true)
    })

    it("grant a victory at stage time 1:00 with no bosses and no limits applied", async () => {
      const run = await startRun({ dev: true })

      const { result, state } = await ended(run.runId, {
        outcome: "victory",
        stageTimeMs: 60_000,
        bossesKilled: 0,
        killGold: 5_000_000,
      })

      expect(result).toMatchObject({
        outcome: "victory",
        stageTimeMs: 60_000,
        bossesKilled: 0,
        heroXp: heroXpForRun(60_000, true),
        killGold: 5_000_000,
        newlyUnlockedStageIds: [STAGE_2],
        capped: false,
      })
      expect(state.gold).toBe(5_000_000)
      expect(await flagsOf()).toHaveLength(0)
    })

    // Dev runs skip the duration, bosses and gold limits, but a report is still cut to the stage
    // length. It counts as cut back (capped), and a dev run never writes a review flag.
    it("cut a stage time above the stage length to it, capped, without a flag", async () => {
      const run = await startRun({ dev: true })

      const { result, state } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 5_000_000,
      })

      expect(result).toMatchObject({
        outcome: "death",
        stageTimeMs: STAGE_LENGTH_MS,
        heroXp: heroXpForRun(STAGE_LENGTH_MS, false),
        capped: true,
      })
      expect(state.bestStageTimes).toEqual({ [STAGE_1]: { normal: STAGE_LENGTH_MS } })
      expect(await flagsOf()).toHaveLength(0)
    })

    it("keep a victory a victory when its report above the stage length is cut", async () => {
      const run = await startRun({ dev: true })

      const { result } = await ended(run.runId, {
        outcome: "victory",
        stageTimeMs: 5_000_000,
        bossesKilled: 3,
        killGold: 1_000,
      })

      expect(result).toMatchObject({
        outcome: "victory",
        stageTimeMs: STAGE_LENGTH_MS,
        heroXp: heroXpForRun(STAGE_LENGTH_MS, true),
        killGold: 1_000,
        capped: true,
      })
      expect(await flagsOf()).toHaveLength(0)
    })

    it("do not cut a report at or below the stage length, nor one that outruns the wall time", async () => {
      const run = await startRun({ dev: true })

      const { result } = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: STAGE_LENGTH_MS,
        bossesKilled: 3,
      })

      expect(result).toMatchObject({ stageTimeMs: STAGE_LENGTH_MS, bossesKilled: 3, capped: false })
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

      const response = await endRun(run.runId, { stageTimeMs: 180_000 })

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
        onTime(STAGE_LENGTH_MS)
        const first = await ended(run.runId, { ...honestVictory(), requestId })

        const other = await endRun(run.runId, { outcome: "death" })
        const repeat = await ended(run.runId, { ...honestVictory(), requestId })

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
      onTime(300_000)
      const requestId = randomUUID()
      const first = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 300_000,
        bossesKilled: 1,
        killGold: 50,
        requestId,
      })
      const ledgerCount = (await ledgerOf()).length

      const repeat = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 300_000,
        bossesKilled: 1,
        killGold: 50,
        requestId,
      })

      expect(repeat.result).toEqual(first.result)
      expect(repeat.state).toEqual(first.state)
      expect(await ledgerOf()).toHaveLength(ledgerCount)
    })

    it("returns the stored result for the request id even when the report differs", async () => {
      const run = await startRun()
      onTime(300_000)
      const requestId = randomUUID()
      const first = await ended(run.runId, {
        outcome: "death",
        stageTimeMs: 300_000,
        bossesKilled: 1,
        requestId,
      })

      const repeat = await ended(run.runId, { outcome: "death", stageTimeMs: 60_000, requestId })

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
      ["a negative stage time", { stageTimeMs: -1 }],
      ["a fractional stage time", { stageTimeMs: 1.5 }],
      ["a stage time above a day", { stageTimeMs: MAX_STAGE_TIME_MS + 1 }],
      ["negative bosses", { bossesKilled: -1 }],
      ["more than three bosses", { bossesKilled: 4 }],
      ["fractional bosses", { bossesKilled: 1.5 }],
      ["the removed survivedWaves field", { survivedWaves: 3 }],
      ["negative gold", { killGold: -5 }],
      ["a bad requestId", { requestId: "nope" }],
      ["an unknown field", { heroXp: 99_999 }],
    ])("refuses %s with VALIDATION_FAILED", async (_name, override) => {
      const run = await startRun()

      const response = await authorized(
        testApp.http.post(`/runs/${run.runId}/end`).send({
          requestId: randomUUID(),
          outcome: "death",
          stageTimeMs: 0,
          bossesKilled: 0,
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

    it(
      "allows 60 end reports per hour per account and then answers 429 with Retry-After",
      async () => {
        const run = await startRun()
        await ended(run.runId)
        for (let attempt = 1; attempt < 60; attempt++) {
          expect((await endRun(run.runId)).status).toBe(409)
        }

        const limited = await endRun(run.runId)

        expect(limited.status).toBe(429)
        expect(errorOf(limited).code).toBe("RATE_LIMITED")
        expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0)
      },
      RATE_LIMIT_TEST_TIMEOUT_MS
    )
  })
})
