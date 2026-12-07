import { randomUUID } from "node:crypto"
import { PgUpdateBase } from "drizzle-orm/pg-core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { eq } from "drizzle-orm"
import type { Test } from "supertest"
import { AccessTokensService } from "../src/auth/access-tokens.service"
import { DEV_TOOLS_FLAG } from "../src/common/dev-tools-flag"
import { items, ledgerEntries, playerStates, runs } from "../src/db/schema"
import { RunExpiryService } from "../src/runs/run-expiry.service"
import { loadoutEffects } from "../src/runs/runs.service"
import { createMovableClock } from "./helpers/fixtures"
import { assertLedgerBalanced, grantForTest } from "./helpers/ledger"
import { markNormalWon } from "./helpers/normalWins"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import { computeCharacterStats } from "@/data/characterStats.rules"
import { DEFAULT_HERO_ID, getHeroConfig, heroLevelBonusFromXp } from "@/data/heroes.config"
import { canHeroEquip } from "@/data/equipment.rules"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { computeItemOptionTotals, computeRunEffects } from "@/data/itemOptions.rules"
import { NO_RUN_EFFECTS } from "@/types/character"
import type { ItemOption } from "@/types/item"
import type {
  ApiErrorBody,
  PlayerActionResponse,
  PlayerStateDto,
  ResumeRunResponse,
  StartRunResponse,
} from "@/types/api"
import { toItemId, toStageId } from "@/types/ids"
import { EQUIP_SLOTS } from "@/types/item"

// Feature 007 T028 (contracts/player-api.md "POST /runs", ping, resume, abandon; research R6):
// server-started runs, their lifecycle outside claims and the end report, and expiry.

const START = new Date("2026-10-15T10:00:00.000Z")
const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"
const OTHER_DEVICE_KEY = "6f1d7a52-3c0b-4a58-8b8e-0d2f4c6a8e10"
const STAGE_1 = toStageId("stage_1")
const STAGE_2 = toStageId("stage_2")
const SEED_PATTERN = /^[0-9a-f]{32}$/

const weaponBaseId = Object.keys(ITEM_CATALOG).find((key) => ITEM_CATALOG[key].slot === "weapon")

// These tests send 60 to 300 requests in a row; a loaded machine needs more than the default 5 s.
const RATE_LIMIT_TEST_TIMEOUT_MS = 60_000

describe("runs: start, ping, resume, abandon and expiry", () => {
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
    vi.restoreAllMocks()
    vi.useRealTimers()
    for (const accountId of usedAccounts) await assertLedgerBalanced(testApp.db, accountId)
    await testApp.close()
  })

  const newSession = async (): Promise<TestSession> => {
    const created = await testApp.createSession("guest")
    usedAccounts.push(created.accountId)
    return created
  }

  // The access token lives 10 minutes of the test clock, which these tests move by days: every
  // request gets a token issued at the clock's current time.
  const authorized = (
    request: Test,
    who: TestSession,
    deviceKey?: string,
    app: TestApp = testApp
  ): Test => {
    const { token } = app.app
      .get(AccessTokensService)
      .issue({ accountId: who.accountId, sessionId: who.sessionId, kind: "guest" })
    request.set("Authorization", `Bearer ${token}`)
    if (deviceKey !== undefined) request.set("X-Device-Key", deviceKey)
    return request
  }

  const startRun = (
    body: Record<string, unknown> = {},
    options: { who?: TestSession; deviceKey?: string | null } = {}
  ): Test =>
    authorized(
      testApp.http.post("/runs").send({
        requestId: randomUUID(),
        stageId: STAGE_1,
        difficulty: "normal",
        ...body,
      }),
      options.who ?? session,
      options.deviceKey === null ? undefined : (options.deviceKey ?? DEVICE_KEY)
    )

  const started = async (
    body: Record<string, unknown> = {},
    options: { who?: TestSession; deviceKey?: string | null } = {}
  ): Promise<StartRunResponse> => {
    const response = await startRun(body, options)
    expect(response.status, JSON.stringify(response.body)).toBe(201)
    return response.body as StartRunResponse
  }

  const ping = (runId: string, who: TestSession = session, deviceKey: string | null = DEVICE_KEY) =>
    authorized(
      testApp.http.post(`/runs/${runId}/ping`),
      who,
      deviceKey === null ? undefined : deviceKey
    )

  const resume = (
    runId: string,
    who: TestSession = session,
    deviceKey: string | null = DEVICE_KEY
  ) =>
    authorized(
      testApp.http.post(`/runs/${runId}/resume`),
      who,
      deviceKey === null ? undefined : deviceKey
    )

  const abandon = (
    runId: string,
    options: { who?: TestSession; deviceKey?: string; requestId?: string } = {}
  ) =>
    authorized(
      testApp.http
        .post(`/runs/${runId}/abandon`)
        .send({ requestId: options.requestId ?? randomUUID() }),
      options.who ?? session,
      options.deviceKey
    )

  const getState = (who: TestSession = session, deviceKey: string = DEVICE_KEY) =>
    authorized(testApp.http.get("/player/state"), who, deviceKey)

  const stateOf = async (who: TestSession = session): Promise<PlayerStateDto> => {
    const response = await getState(who)
    expect(response.status).toBe(200)
    return response.body as PlayerStateDto
  }

  const runRow = async (runId: string) => {
    const [row] = await testApp.db.select().from(runs).where(eq(runs.id, runId))
    return row
  }

  const playerRow = async (who: TestSession = session) => {
    const [row] = await testApp.db
      .select()
      .from(playerStates)
      .where(eq(playerStates.accountId, who.accountId))
    return row
  }

  const ledgerOf = (who: TestSession = session) =>
    testApp.db.select().from(ledgerEntries).where(eq(ledgerEntries.accountId, who.accountId))

  const errorOf = (response: { body: unknown }): ApiErrorBody => response.body as ApiErrorBody

  describe("POST /runs", () => {
    it("creates an active run with a 32-hex seed, the device key and the start time", async () => {
      const before = await stateOf()

      const body = await started()

      expect(body.seed).toMatch(SEED_PATTERN)
      const row = await runRow(body.runId)
      expect(row).toMatchObject({
        accountId: session.accountId,
        status: "active",
        endReason: null,
        heroId: DEFAULT_HERO_ID,
        stageId: STAGE_1,
        difficulty: "normal",
        seed: body.seed,
        deviceKey: DEVICE_KEY,
        dev: false,
      })
      expect(row.startedAt).toEqual(START)
      expect(row.lastActivityAt).toEqual(START)
      expect(row.endedAt).toBeNull()
      expect(body.state.activeRunRef).toEqual({
        runId: body.runId,
        sameDevice: true,
        lockedItemIds: [],
      })
      expect(body.state.version).toBe(before.version + 1)
    })

    it("gives each run its own seed", async () => {
      const first = await started()
      await abandon(first.runId)
      const second = await started()

      expect(second.seed).not.toBe(first.seed)
    })

    it("snapshots the selected hero's current equipment as the loadout", async () => {
      const [swordId] = await grantForTest(
        testApp.db,
        session.accountId,
        { items: [{ baseId: weaponBaseId ?? "", rarity: "rare", level: 3 }] },
        time.clock
      )
      const equip = await authorized(
        testApp.http.post("/player/actions").send({
          requestId: randomUUID(),
          action: { type: "equip", itemId: swordId, heroId: DEFAULT_HERO_ID },
        }),
        session
      )
      const equipped = (equip.body as PlayerActionResponse).state.inventory[0]

      const body = await started()

      expect(body.loadout.heroId).toBe(DEFAULT_HERO_ID)
      expect(body.loadout.equipped).toEqual({ weapon: toItemId(swordId) })
      expect(body.loadout.inventory).toEqual([equipped])
      expect(body.loadout.stats).toEqual(
        computeCharacterStats({
          inventory: [equipped],
          equipped: { weapon: toItemId(swordId) },
          heroBaseStats: getHeroConfig(DEFAULT_HERO_ID)?.baseStats,
          heroLevelBonus: heroLevelBonusFromXp(DEFAULT_HERO_ID, 0),
        })
      )
      // The snapshot is stored with the run and never changes afterwards.
      expect((await runRow(body.runId)).loadout).toEqual(body.loadout)
    })

    // Feature 031 (reason: feature 031 removes the class set bonus; SC-006): the loadout stats are
    // the plain sum of the worn pieces, computed by the same rule as the lobby panel. Each hero
    // wears pieces of its own class.
    it.each([
      { heroId: "warrior", baseIds: ["dex_sword", "plate_helm"], stat: "hp" as const },
      { heroId: "mage", baseIds: ["dex_staff", "cloth_hood"], stat: "atk" as const },
    ])(
      "the loadout stats of the $heroId include no set bonus",
      async ({ heroId, baseIds, stat }) => {
        const expectedGain = baseIds.reduce(
          (sum, baseId) => sum + (ITEM_CATALOG[baseId].baseStats[stat] ?? 0),
          0
        )
        const itemIds = await grantForTest(
          testApp.db,
          session.accountId,
          {
            items: baseIds.map((baseId) => ({ baseId, rarity: "common" as const, level: 0 })),
          },
          time.clock
        )
        for (const itemId of itemIds) {
          const equip = await authorized(
            testApp.http.post("/player/actions").send({
              requestId: randomUUID(),
              action: { type: "equip", itemId, heroId },
            }),
            session
          )
          expect(equip.status, JSON.stringify(equip.body)).toBe(200)
        }
        const select = await authorized(
          testApp.http.post("/player/actions").send({
            requestId: randomUUID(),
            action: { type: "selectHero", heroId },
          }),
          session
        )
        expect(select.status, JSON.stringify(select.body)).toBe(200)

        const body = await started()

        const bare = computeCharacterStats({
          inventory: [],
          equipped: {},
          heroBaseStats: getHeroConfig(heroId)?.baseStats,
          heroLevelBonus: heroLevelBonusFromXp(heroId, 0),
        })
        expect(body.loadout.heroId).toBe(heroId)
        expect(body.loadout.stats[stat] - bare[stat]).toBeCloseTo(expectedGain, 6)
      }
    )

    // Feature 031 T004 (FR-008): a wrong-class item worn from before the lock still counts.
    it("includes a legacy wrong-class item worn by the Warrior in the run-start loadout stats", async () => {
      const [robeId] = await grantForTest(
        testApp.db,
        session.accountId,
        { items: [{ baseId: "cloth_robe", rarity: "common", level: 0 }] },
        time.clock
      )
      await testApp.db.update(items).set({ equippedHeroId: "warrior" }).where(eq(items.id, robeId))

      const body = await started()

      expect(body.loadout.equipped).toEqual({ armor: toItemId(robeId) })
      const bare = computeCharacterStats({
        inventory: [],
        equipped: {},
        heroBaseStats: getHeroConfig("warrior")?.baseStats,
        heroLevelBonus: heroLevelBonusFromXp("warrior", 0),
      })
      const robe = ITEM_CATALOG["cloth_robe"].baseStats
      expect(body.loadout.stats.hp - bare.hp).toBeCloseTo(robe.hp ?? 0, 6)
    })

    // Feature 011 T008 (SC-003): the server computes the loadout's stats and effects with the same
    // pure functions the lobby uses, so what the Character screen showed is what the run gets.
    it("stores stats and effects of an enhanced hero equal to the client's computation", async () => {
      const options: ItemOption[] = [
        { kind: "atkPct", value: 9 },
        { kind: "lifesteal", value: 1.2 },
        { kind: "goldBonus", value: 7 },
      ]
      const [helmId] = await grantForTest(
        testApp.db,
        session.accountId,
        { items: [{ baseId: "plate_helm", rarity: "rare", level: 2, options }] },
        time.clock
      )
      const equip = await authorized(
        testApp.http.post("/player/actions").send({
          requestId: randomUUID(),
          action: { type: "equip", itemId: helmId, heroId: DEFAULT_HERO_ID },
        }),
        session
      )
      expect(equip.status, JSON.stringify(equip.body)).toBe(200)
      const wornItem = (equip.body as PlayerActionResponse).state.inventory[0]
      expect(wornItem.options).toEqual(options)

      const body = await started()

      const equipped = { helmet: toItemId(helmId) }
      expect(body.loadout.stats).toEqual(
        computeCharacterStats({
          inventory: [wornItem],
          equipped,
          heroBaseStats: getHeroConfig(DEFAULT_HERO_ID)?.baseStats,
          heroLevelBonus: heroLevelBonusFromXp(DEFAULT_HERO_ID, 0),
        })
      )
      const expectedEffects = computeRunEffects(computeItemOptionTotals([wornItem], equipped))
      expect(body.loadout.effects).toEqual(expectedEffects)
      expect(body.loadout.effects.lifesteal).toBeCloseTo(0.012, 6)
      expect(body.loadout.effects.goldBonus).toBeCloseTo(0.07, 6)
      expect((await runRow(body.runId)).loadout.effects).toEqual(expectedEffects)
    })

    it("gives a hero without options no effects", async () => {
      const body = await started()

      expect(body.loadout.effects).toEqual(NO_RUN_EFFECTS)
    })

    it("reads a stored loadout without effects (written before feature 011) as NO_RUN_EFFECTS", async () => {
      const body = await started()
      const row = await runRow(body.runId)
      const { effects: _effects, ...oldLoadout } = row.loadout
      await testApp.db
        .update(runs)
        .set({ loadout: oldLoadout as typeof row.loadout })
        .where(eq(runs.id, body.runId))

      const reloaded = await runRow(body.runId)

      expect(reloaded.loadout.effects).toBeUndefined()
      expect(loadoutEffects(reloaded)).toEqual(NO_RUN_EFFECTS)
      expect(loadoutEffects(row)).toEqual(row.loadout.effects)
    })

    // Guarding (feature 008, T008, FR-005): the loadout snapshot is slot-generic.
    it("puts an item of every one of the seven slots into the loadout", async () => {
      // The first base of each slot that the default hero may wear (feature 031 class lock).
      const baseIds = EQUIP_SLOTS.map((slot) =>
        Object.keys(ITEM_CATALOG).find(
          (key) => ITEM_CATALOG[key].slot === slot && canHeroEquip(DEFAULT_HERO_ID, key)
        )
      )
      const itemIds = await grantForTest(
        testApp.db,
        session.accountId,
        { items: baseIds.map((baseId) => ({ baseId: baseId ?? "", rarity: "common" as const })) },
        time.clock
      )
      for (const itemId of itemIds) {
        const equip = await authorized(
          testApp.http.post("/player/actions").send({
            requestId: randomUUID(),
            action: { type: "equip", itemId, heroId: DEFAULT_HERO_ID },
          }),
          session
        )
        expect(equip.status, JSON.stringify(equip.body)).toBe(200)
      }

      const body = await started()

      expect(body.loadout.equipped).toEqual(
        Object.fromEntries(EQUIP_SLOTS.map((slot, index) => [slot, toItemId(itemIds[index])]))
      )
      expect(body.loadout.inventory).toHaveLength(EQUIP_SLOTS.length)
    })

    it("does not put unequipped items or other heroes' gear into the loadout", async () => {
      await grantForTest(
        testApp.db,
        session.accountId,
        { items: [{ baseId: weaponBaseId ?? "", rarity: "common" }] },
        time.clock
      )

      const body = await started()

      expect(body.loadout.equipped).toEqual({})
      expect(body.loadout.inventory).toEqual([])
    })

    it("sets the selected stage and difficulty to the run's values", async () => {
      await testApp.db
        .update(playerStates)
        .set({ unlockedStages: [STAGE_1, STAGE_2] })
        .where(eq(playerStates.accountId, session.accountId))
      // Feature 042 (FR-004, research R1): a Hard start needs a Normal win on the stage.
      await markNormalWon(testApp.db, session.accountId, [STAGE_2])

      const body = await started({ stageId: STAGE_2, difficulty: "hard" })

      expect(body.state.selectedStageId).toBe(STAGE_2)
      expect(body.state.selectedDifficulty).toBe("hard")
      const row = await playerRow()
      expect(row.selectedStageId).toBe(STAGE_2)
      expect(row.selectedDifficulty).toBe("hard")
      expect((await runRow(body.runId)).stageId).toBe(STAGE_2)
    })

    it("does not set progressed_at: starting a run alone is not progress", async () => {
      await started()

      expect((await playerRow()).progressedAt).toBeNull()
      expect((await stateOf()).hasProgress).toBe(false)
      expect(await ledgerOf()).toHaveLength(1)
    })

    it("refuses an X-Device-Key that is not a UUID with 400", async () => {
      const response = await startRun({}, { deviceKey: "not-a-uuid" })

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
      expect(await testApp.db.select().from(runs)).toHaveLength(0)
    })

    it("needs an X-Device-Key", async () => {
      const response = await startRun({}, { deviceKey: null })

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
    })

    it("refuses a locked stage with STAGE_LOCKED and starts nothing", async () => {
      const before = await stateOf()

      const response = await startRun({ stageId: STAGE_2 })

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("STAGE_LOCKED")
      expect(await testApp.db.select().from(runs)).toHaveLength(0)
      expect((await stateOf()).version).toBe(before.version)
    })

    // Feature 042 (FR-004, contract C2, research R1, R3): Hard opens on a stage only after a
    // server-accepted Normal victory on it.
    describe("Hard lock", () => {
      const unlockStages1And2 = () =>
        testApp.db
          .update(playerStates)
          .set({ unlockedStages: [STAGE_1, STAGE_2] })
          .where(eq(playerStates.accountId, session.accountId))

      it("refuses Hard on a stage not won on Normal with HARD_LOCKED, writing nothing", async () => {
        await unlockStages1And2()
        const before = await stateOf()
        const rowBefore = await playerRow()

        const response = await startRun({ stageId: STAGE_2, difficulty: "hard" })

        expect(response.status, JSON.stringify(response.body)).toBe(409)
        expect(errorOf(response)).toMatchObject({
          code: "HARD_LOCKED",
          message: "Win this stage on Normal first.",
        })
        expect(await testApp.db.select().from(runs)).toHaveLength(0)
        // The start's own selection write never ran: the lobby keeps its stage and difficulty.
        const row = await playerRow()
        expect(row.selectedStageId).toBe(rowBefore.selectedStageId)
        expect(row.selectedStageId).toBe(STAGE_1)
        expect(row.selectedDifficulty).toBe("normal")
        expect(row.version).toBe(rowBefore.version)
        expect((await stateOf()).version).toBe(before.version)
        expect(await ledgerOf()).toHaveLength(1)
      })

      it("starts Hard on a stage once it is won on Normal", async () => {
        await unlockStages1And2()
        await markNormalWon(testApp.db, session.accountId, [STAGE_2])

        const body = await started({ stageId: STAGE_2, difficulty: "hard" })

        expect((await runRow(body.runId)).difficulty).toBe("hard")
        expect(body.state.selectedDifficulty).toBe("hard")
        expect(body.state.normalWonStages).toEqual([STAGE_2])
      })

      it("opens Hard only on the won stage: its neighbour stays locked", async () => {
        await unlockStages1And2()
        await markNormalWon(testApp.db, session.accountId, [STAGE_1])

        const response = await startRun({ stageId: STAGE_2, difficulty: "hard" })

        expect(errorOf(response).code).toBe("HARD_LOCKED")
      })

      it("always starts Normal on an unlocked stage that is not won", async () => {
        await unlockStages1And2()

        const body = await started({ stageId: STAGE_2, difficulty: "normal" })

        expect((await runRow(body.runId)).difficulty).toBe("normal")
      })

      it("checks the stage lock first: Hard on a locked stage is STAGE_LOCKED", async () => {
        const response = await startRun({ stageId: STAGE_2, difficulty: "hard" })

        expect(response.status).toBe(409)
        expect(errorOf(response).code).toBe("STAGE_LOCKED")
      })

      it("checks the Hard lock before the active run: HARD_LOCKED while a run is active", async () => {
        const first = await started()

        const response = await startRun({ difficulty: "hard" })

        expect(response.status).toBe(409)
        expect(errorOf(response).code).toBe("HARD_LOCKED")
        expect((await runRow(first.runId)).status).toBe("active")
      })

      it("applies to dev runs too", async () => {
        await testApp.close()
        await open(true)

        const refused = await startRun({ difficulty: "hard", dev: true })
        expect(refused.status).toBe(409)
        expect(errorOf(refused).code).toBe("HARD_LOCKED")
        expect(await testApp.db.select().from(runs)).toHaveLength(0)

        await markNormalWon(testApp.db, session.accountId, [STAGE_1])
        const body = await started({ difficulty: "hard", dev: true })
        expect(await runRow(body.runId)).toMatchObject({ dev: true, difficulty: "hard" })
      })
    })

    it("refuses a stage that does not exist with INVALID_ACTION", async () => {
      const response = await startRun({ stageId: "stage_99" })

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("INVALID_ACTION")
    })

    // feature 013: there are 50 stages; stage 51 does not exist and stage 12 is locked.
    it("refuses stage_51 with INVALID_ACTION and a locked stage_12 with STAGE_LOCKED", async () => {
      const beyond = await startRun({ stageId: "stage_51" })
      expect(beyond.status).toBe(400)
      expect(errorOf(beyond).code).toBe("INVALID_ACTION")

      const locked = await startRun({ stageId: "stage_12" })
      expect(locked.status).toBe(409)
      expect(errorOf(locked).code).toBe("STAGE_LOCKED")
    })

    it("refuses an unknown difficulty and unknown fields with VALIDATION_FAILED", async () => {
      expect(errorOf(await startRun({ difficulty: "nightmare" })).code).toBe("VALIDATION_FAILED")
      expect(errorOf(await startRun({ heroId: "mage" })).code).toBe("VALIDATION_FAILED")
      expect(errorOf(await startRun({ requestId: "nope" })).code).toBe("VALIDATION_FAILED")
    })

    it("refuses a second start with RUN_ACTIVE and the first run's id", async () => {
      const first = await started()

      const same = await startRun()
      const other = await startRun({}, { deviceKey: OTHER_DEVICE_KEY })

      expect(same.status).toBe(409)
      expect(errorOf(same)).toMatchObject({
        code: "RUN_ACTIVE",
        details: { runId: first.runId, sameDevice: true },
      })
      expect(other.status).toBe(409)
      expect(errorOf(other)).toMatchObject({
        code: "RUN_ACTIVE",
        details: { runId: first.runId, sameDevice: false },
      })
      expect(await testApp.db.select().from(runs)).toHaveLength(1)
    })

    it("returns the same run for a repeated requestId, without another version bump", async () => {
      const requestId = randomUUID()
      const first = await started({ requestId })
      const versionAfterFirst = (await stateOf()).version

      const repeat = await startRun({ requestId })

      expect(repeat.status).toBe(201)
      const repeated = repeat.body as StartRunResponse
      expect(repeated.runId).toBe(first.runId)
      expect(repeated.seed).toBe(first.seed)
      expect(repeated.loadout).toEqual(first.loadout)
      expect(repeated.state.version).toBe(versionAfterFirst)
      expect(await testApp.db.select().from(runs)).toHaveLength(1)
    })

    it("still returns the same run for a repeat after that run was abandoned", async () => {
      const requestId = randomUUID()
      const first = await started({ requestId })
      await abandon(first.runId)

      const repeat = await startRun({ requestId })

      expect(repeat.status).toBe(201)
      expect((repeat.body as StartRunResponse).runId).toBe(first.runId)
      expect(await testApp.db.select().from(runs)).toHaveLength(1)
    })

    it(
      "allows 120 starts per hour per account and then answers 429 with Retry-After",
      async () => {
        await started()
        for (let attempt = 1; attempt < 120; attempt++) {
          expect((await startRun()).status).toBe(409)
        }

        const limited = await startRun()

        expect(limited.status).toBe(429)
        expect(errorOf(limited).code).toBe("RATE_LIMITED")
        expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0)
        // Another account is not affected.
        const other = await newSession()
        expect((await startRun({}, { who: other })).status).toBe(201)
      },
      RATE_LIMIT_TEST_TIMEOUT_MS
    )

    it("refuses dev: true while the dev tools flag is off", async () => {
      const response = await startRun({ dev: true })

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
      expect(await testApp.db.select().from(runs)).toHaveLength(0)
    })

    it("accepts dev: false while the flag is off", async () => {
      const body = await started({ dev: false })

      expect((await runRow(body.runId)).dev).toBe(false)
    })

    it("stores dev = true when the flag is on and the request asks for it", async () => {
      await testApp.close()
      await open(true)

      const body = await started({ dev: true })

      expect((await runRow(body.runId)).dev).toBe(true)
    })

    it("stores dev = false with the flag on when the request does not ask for it", async () => {
      await testApp.close()
      await open(true)

      const body = await started()

      expect((await runRow(body.runId)).dev).toBe(false)
    })
  })

  // Feature 014 T013 (research R6): the hero's replay XP factor is decided at the start.
  describe("xp factor", () => {
    const setHeroes = async (
      heroProgression: Record<string, { xp: number; highestClearedStage?: number }>,
      selectedHeroId: string
    ): Promise<void> => {
      await testApp.db
        .update(playerStates)
        .set({
          heroProgression,
          selectedHeroId,
          unlockedStages: [
            "stage_1",
            "stage_2",
            "stage_3",
            "stage_4",
            "stage_5",
            "stage_6",
            "stage_7",
            "stage_8",
            "stage_9",
          ].map(toStageId),
        })
        .where(eq(playerStates.accountId, session.accountId))
    }

    it("stores and returns the selected hero's factor (Warrior cleared 12, stage 8: 0.5625)", async () => {
      await setHeroes({ warrior: { xp: 0, highestClearedStage: 12 } }, "warrior")

      const body = await started({ stageId: "stage_8" })

      expect(body.xpFactor).toBeCloseTo(0.5625, 12)
      expect((await runRow(body.runId)).xpFactor).toBeCloseTo(0.5625, 12)
    })

    it("gives a hero that cleared nothing the factor 1, whatever the others cleared", async () => {
      await setHeroes({ warrior: { xp: 0, highestClearedStage: 12 } }, "archer")

      const body = await started({ stageId: "stage_8" })

      expect(body.xpFactor).toBe(1)
      expect((await runRow(body.runId)).xpFactor).toBe(1)
    })

    it("leaves the material factor as it was, following the player's unlocks", async () => {
      await setHeroes({ warrior: { xp: 0, highestClearedStage: 12 } }, "warrior")

      const body = await started({ stageId: "stage_8" })

      // Stages 1-9 are unlocked: stage 8 is within the free window of the material factor.
      expect(body.materialFactor).toBe(1)
    })
  })

  // Feature 012 T013 (research R17, FR-005c): the below-frontier factor is decided at the start.
  describe("material factor", () => {
    const FIVE_STAGES = ["stage_1", "stage_2", "stage_3", "stage_4", "stage_5"].map(toStageId)

    const unlock = async (stages = FIVE_STAGES, who: TestSession = session): Promise<void> => {
      await testApp.db
        .update(playerStates)
        .set({ unlockedStages: stages })
        .where(eq(playerStates.accountId, who.accountId))
    }

    it("gives stages 5, 3, 2 and 1 the factors 1, 1, 0.75 and 0.5625 with stages 1-5 unlocked", async () => {
      await unlock()
      const expected: [string, number][] = [
        ["stage_5", 1],
        ["stage_3", 1],
        ["stage_2", 0.75],
        ["stage_1", 0.5625],
      ]
      for (const [stageId, factor] of expected) {
        const body = await started({ stageId })
        expect(body.materialFactor).toBeCloseTo(factor, 12)
        expect((await runRow(body.runId)).materialFactor).toBeCloseTo(factor, 12)
        await abandon(body.runId)
      }
    })

    it("gives a new player on stage 1 the factor 1", async () => {
      const body = await started()

      expect(body.materialFactor).toBe(1)
      expect((await runRow(body.runId)).materialFactor).toBe(1)
    })

    it("resumes with the stored factor, even after a further stage was unlocked", async () => {
      await unlock(FIVE_STAGES.slice(0, 4))
      const body = await started({ stageId: "stage_1" })
      expect(body.materialFactor).toBeCloseTo(0.75, 12)
      await unlock(FIVE_STAGES)

      const response = await resume(body.runId)

      expect(response.status).toBe(200)
      expect((response.body as ResumeRunResponse).materialFactor).toBeCloseTo(0.75, 12)
      expect((await runRow(body.runId)).materialFactor).toBeCloseTo(0.75, 12)
    })

    it("stores the factor of a dev run too", async () => {
      await testApp.close()
      await open(true)
      await unlock()

      const body = await started({ dev: true, stageId: "stage_2" })

      expect(body.materialFactor).toBeCloseTo(0.75, 12)
      expect((await runRow(body.runId)).materialFactor).toBeCloseTo(0.75, 12)
    })

    it("refuses a factor below 0.1 in the database (runs_material_factor_check)", async () => {
      const body = await started()

      let caught: unknown
      try {
        await testApp.db.update(runs).set({ materialFactor: 0.05 }).where(eq(runs.id, body.runId))
      } catch (error) {
        caught = error
      }

      const cause = (caught as { cause?: { code?: string; constraint?: string } } | undefined)
        ?.cause
      expect(cause?.code).toBe("23514")
      expect(cause?.constraint).toBe("runs_material_factor_check")
    })
  })

  describe("POST /runs/:runId/ping", () => {
    it("answers 204 and updates last_activity_at, without touching the player state version", async () => {
      const { runId } = await started()
      const before = await stateOf()
      time.advanceMs(5 * 60_000)

      const response = await ping(runId)

      expect(response.status).toBe(204)
      expect((await runRow(runId)).lastActivityAt).toEqual(time.clock())
      expect((await stateOf()).version).toBe(before.version)
    })

    it("answers RUN_OTHER_DEVICE for another device key", async () => {
      const { runId } = await started()

      const response = await ping(runId, session, OTHER_DEVICE_KEY)

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("RUN_OTHER_DEVICE")
      expect((await runRow(runId)).lastActivityAt).toEqual(START)
    })

    it("needs an X-Device-Key", async () => {
      const { runId } = await started()

      const response = await ping(runId, session, null)

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
    })

    it("answers RUN_NOT_ACTIVE for an abandoned run", async () => {
      const { runId } = await started()
      await abandon(runId)

      const response = await ping(runId)

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
    })

    it("answers RUN_NOT_ACTIVE for an ended run", async () => {
      const { runId } = await started()
      await testApp.db
        .update(runs)
        .set({ status: "ended", endReason: "death", endedAt: time.clock() })
        .where(eq(runs.id, runId))

      const response = await ping(runId)

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
    })

    it("answers RUN_NOT_ACTIVE for another account's run and for an unknown run", async () => {
      const { runId } = await started()
      const stranger = await newSession()

      expect(errorOf(await ping(runId, stranger)).code).toBe("RUN_NOT_ACTIVE")
      expect(errorOf(await ping(randomUUID())).code).toBe("RUN_NOT_ACTIVE")
      expect((await ping("not-a-uuid")).status).toBe(400)
    })

    it("keeps a run alive: a ping resets the 24 hour expiry", async () => {
      const { runId } = await started()
      time.advanceMs(20 * HOUR_MS)
      expect((await ping(runId)).status).toBe(204)
      time.advanceMs(20 * HOUR_MS)

      expect((await stateOf()).activeRunRef).toEqual({
        runId,
        sameDevice: true,
        lockedItemIds: [],
      })
    })
  })

  describe("POST /runs/:runId/resume", () => {
    it("answers 200 with the run id and seed, and updates last_activity_at", async () => {
      const body = await started()
      const before = await stateOf()
      time.advanceMs(HOUR_MS)

      const response = await resume(body.runId)

      expect(response.status).toBe(200)
      expect(response.body as ResumeRunResponse).toEqual({
        runId: body.runId,
        seed: body.seed,
        materialFactor: 1,
      })
      expect((await runRow(body.runId)).lastActivityAt).toEqual(time.clock())
      expect((await stateOf()).version).toBe(before.version)
    })

    it("answers RUN_NOT_RESUMABLE other_device for another device key", async () => {
      const { runId } = await started()

      const response = await resume(runId, session, OTHER_DEVICE_KEY)

      expect(response.status).toBe(409)
      expect(errorOf(response)).toMatchObject({
        code: "RUN_NOT_RESUMABLE",
        details: { reason: "other_device" },
      })
    })

    it("needs an X-Device-Key", async () => {
      const { runId } = await started()

      const response = await resume(runId, session, null)

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
    })

    it("answers RUN_NOT_RESUMABLE ended for an ended run", async () => {
      const { runId } = await started()
      await testApp.db
        .update(runs)
        .set({ status: "ended", endReason: "victory", endedAt: time.clock() })
        .where(eq(runs.id, runId))

      const response = await resume(runId)

      expect(response.status).toBe(409)
      expect(errorOf(response)).toMatchObject({
        code: "RUN_NOT_RESUMABLE",
        details: { reason: "ended" },
      })
    })

    it("answers RUN_NOT_RESUMABLE abandoned for an abandoned run", async () => {
      const { runId } = await started()
      await abandon(runId, { deviceKey: OTHER_DEVICE_KEY })

      const response = await resume(runId)

      expect(response.status).toBe(409)
      expect(errorOf(response)).toMatchObject({
        code: "RUN_NOT_RESUMABLE",
        details: { reason: "abandoned" },
      })
    })

    it("answers RUN_NOT_RESUMABLE expired for a run with no activity for over 24 hours", async () => {
      const { runId } = await started()
      time.advanceMs(DAY_MS + 1)

      const response = await resume(runId)

      expect(response.status).toBe(409)
      expect(errorOf(response)).toMatchObject({
        code: "RUN_NOT_RESUMABLE",
        details: { reason: "expired" },
      })
      expect(await runRow(runId)).toMatchObject({ status: "abandoned", endReason: "expired" })
    })

    // The run is abandoned from another device between resume's check and its write. The write is
    // conditional on the run still being active, so resume must not answer 200.
    it("answers RUN_NOT_RESUMABLE abandoned when the run is abandoned just before the write", async () => {
      const { runId } = await started()
      const abandonDirectly = () =>
        testApp.db
          .update(runs)
          .set({ status: "abandoned", endReason: "abandoned", endedAt: time.clock() })
          .where(eq(runs.id, runId))
      // Runs the abandon once, in front of the first update statement the resume sends.
      let armed = true
      const originalThen = PgUpdateBase.prototype.then
      vi.spyOn(PgUpdateBase.prototype, "then").mockImplementation(function (
        this: unknown,
        onFulfilled?: unknown,
        onRejected?: unknown
      ) {
        const proceed = () =>
          originalThen.call(this as never, onFulfilled as never, onRejected as never)
        if (!armed) return proceed()
        armed = false
        return abandonDirectly().then(proceed)
      } as never)

      const response = await resume(runId)

      expect(response.status).toBe(409)
      expect(errorOf(response)).toMatchObject({
        code: "RUN_NOT_RESUMABLE",
        details: { reason: "abandoned" },
      })
      expect(armed).toBe(false)
    })

    it("hides another account's run: it is not resumable", async () => {
      const { runId } = await started()
      const stranger = await newSession()

      const response = await resume(runId, stranger)

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("RUN_NOT_RESUMABLE")
      expect((await runRow(runId)).status).toBe("active")
    })
  })

  describe("POST /runs/:runId/abandon", () => {
    it("abandons the run from any device key, keeping what was granted and granting nothing", async () => {
      await grantForTest(
        testApp.db,
        session.accountId,
        { gold: 50, diamonds: 4, items: [{ baseId: weaponBaseId ?? "", rarity: "common" }] },
        time.clock
      )
      // A stored best time makes the "abandon leaves best times alone" check meaningful.
      await testApp.db
        .update(playerStates)
        .set({ bestStageTimes: { [STAGE_1]: { normal: 600_000 } } })
        .where(eq(playerStates.accountId, session.accountId))
      const { runId } = await started()
      const before = await stateOf()
      expect(before.bestStageTimes).toEqual({ [STAGE_1]: { normal: 600_000 } })
      const ledgerBefore = await ledgerOf()
      time.advanceMs(HOUR_MS)

      const response = await abandon(runId, { deviceKey: OTHER_DEVICE_KEY })

      expect(response.status).toBe(200)
      const after = (response.body as { state: PlayerStateDto }).state
      expect(after.activeRunRef).toBeNull()
      expect(after.version).toBe(before.version + 1)
      expect(after).toMatchObject({ gold: before.gold, diamonds: before.diamonds })
      expect(after.bestStageTimes).toEqual(before.bestStageTimes)
      expect(after.inventory).toEqual(before.inventory)
      expect(await ledgerOf()).toHaveLength(ledgerBefore.length)
      const row = await runRow(runId)
      expect(row).toMatchObject({ status: "abandoned", endReason: "abandoned" })
      expect(row.endedAt).toEqual(time.clock())
    })

    it("works without an X-Device-Key", async () => {
      const { runId } = await started()

      const response = await abandon(runId)

      expect(response.status).toBe(200)
    })

    // A request id belongs to one run: another run's abandon can't be answered with the stored result.
    it("refuses a requestId that was used to abandon another run with VALIDATION_FAILED", async () => {
      const first = await started()
      const requestId = randomUUID()
      await abandon(first.runId, { requestId })
      const second = await started()

      const response = await abandon(second.runId, { requestId })

      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
      expect((await runRow(second.runId)).status).toBe("active")
    })

    it("answers a repeated requestId with the current state and no further version bump", async () => {
      const { runId } = await started()
      const requestId = randomUUID()
      const first = await abandon(runId, { requestId })
      const afterFirst = (first.body as { state: PlayerStateDto }).state

      const repeat = await abandon(runId, { requestId })

      expect(repeat.status).toBe(200)
      expect((repeat.body as { state: PlayerStateDto }).state.version).toBe(afterFirst.version)
    })

    it("lets a new run start afterwards", async () => {
      const first = await started()
      await abandon(first.runId, { deviceKey: OTHER_DEVICE_KEY })

      const second = await started({}, { deviceKey: OTHER_DEVICE_KEY })

      expect(second.runId).not.toBe(first.runId)
      expect(second.state.activeRunRef).toEqual({
        runId: second.runId,
        sameDevice: true,
        lockedItemIds: [],
      })
    })

    it("answers RUN_NOT_ACTIVE for an ended or already abandoned run", async () => {
      const ended = await started()
      await testApp.db
        .update(runs)
        .set({ status: "ended", endReason: "death", endedAt: time.clock() })
        .where(eq(runs.id, ended.runId))
      expect(errorOf(await abandon(ended.runId)).code).toBe("RUN_NOT_ACTIVE")

      const second = await started()
      await abandon(second.runId)
      const again = await abandon(second.runId)
      expect(again.status).toBe(409)
      expect(errorOf(again).code).toBe("RUN_NOT_ACTIVE")
    })

    it("answers RUN_NOT_ACTIVE for another account's run, which stays active", async () => {
      const { runId } = await started()
      const stranger = await newSession()

      const response = await abandon(runId, { who: stranger })

      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("RUN_NOT_ACTIVE")
      expect((await runRow(runId)).status).toBe("active")
    })
  })

  describe("expiry after 24 hours without activity", () => {
    it("keeps a run that is exactly 24 hours old and expires it 1 ms later", async () => {
      const { runId } = await started()
      const before = await stateOf()
      time.advanceMs(DAY_MS)
      expect((await stateOf()).activeRunRef).toEqual({
        runId,
        sameDevice: true,
        lockedItemIds: [],
      })

      time.advanceMs(1)
      const after = await stateOf()

      expect(after.activeRunRef).toBeNull()
      expect(after.version).toBe(before.version + 1)
      const row = await runRow(runId)
      expect(row).toMatchObject({ status: "abandoned", endReason: "expired" })
      expect(row.endedAt).toEqual(time.clock())
    })

    // The state in an action's answer must not show an expired run as active: the expiry is
    // applied before the action, as its own change.
    it("expires a stale run before a player action: no active run in the answer, version up by 2", async () => {
      // Feature 042 (FR-001, research R3): Hard is selectable only on a stage won on Normal.
      await markNormalWon(testApp.db, session.accountId, [STAGE_1])
      await started()
      const before = await stateOf()
      time.advanceMs(DAY_MS + 1)

      const response = await authorized(
        testApp.http.post("/player/actions").send({
          requestId: randomUUID(),
          action: { type: "selectDifficulty", difficulty: "hard" },
        }),
        session,
        DEVICE_KEY
      )

      expect(response.status, JSON.stringify(response.body)).toBe(200)
      const { state } = response.body as PlayerActionResponse
      expect(state.activeRunRef).toBeNull()
      expect(state.version).toBe(before.version + 2)
    })

    it("expires a run once: asking again changes nothing", async () => {
      await started()
      time.advanceMs(DAY_MS + 1)
      const first = await stateOf()

      const second = await stateOf()

      expect(second.version).toBe(first.version)
    })

    it("grants nothing when it expires a run", async () => {
      await grantForTest(testApp.db, session.accountId, { gold: 5 }, time.clock)
      await started()
      const ledgerBefore = await ledgerOf()
      time.advanceMs(DAY_MS + 1)

      const state = await stateOf()

      expect(state.gold).toBe(5)
      expect(await ledgerOf()).toHaveLength(ledgerBefore.length)
    })

    it("lets a new run start after the old one expired", async () => {
      const old = await started()
      time.advanceMs(DAY_MS + 1)

      const fresh = await started()

      expect(fresh.runId).not.toBe(old.runId)
      expect(await runRow(old.runId)).toMatchObject({ status: "abandoned", endReason: "expired" })
    })

    it("is applied by the hourly sweep to every account, without a request", async () => {
      const first = await started()
      const stranger = await newSession()
      const second = await started({}, { who: stranger })
      time.advanceMs(DAY_MS + 1)
      const recent = await newSession()
      const third = await started({}, { who: recent })

      const expired = await testApp.app.get(RunExpiryService).sweep()

      expect(expired).toBe(2)
      expect(await runRow(first.runId)).toMatchObject({ status: "abandoned", endReason: "expired" })
      expect(await runRow(second.runId)).toMatchObject({ status: "abandoned" })
      expect((await runRow(third.runId)).status).toBe("active")
      expect((await playerRow()).version).toBe(first.state.version + 1)
    })

    it("sweeps every hour and stops the timer on shutdown", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
      const timedTime = createMovableClock(START)
      const timedApp = await createTestApp({ clock: timedTime.clock })
      try {
        const timedSession = await timedApp.createSession("guest")
        const response = await authorized(
          timedApp.http
            .post("/runs")
            .send({ requestId: randomUUID(), stageId: STAGE_1, difficulty: "normal" }),
          timedSession,
          DEVICE_KEY,
          timedApp
        )
        const { runId } = response.body as StartRunResponse
        timedTime.advanceMs(DAY_MS + 1)

        await vi.advanceTimersByTimeAsync(HOUR_MS)

        await vi.waitFor(async () => {
          const [row] = await timedApp.db.select().from(runs).where(eq(runs.id, runId))
          expect(row.status).toBe("abandoned")
        })
        await assertLedgerBalanced(timedApp.db, timedSession.accountId)
      } finally {
        await timedApp.close()
      }
      expect(vi.getTimerCount()).toBe(0)
    })
  })
})
