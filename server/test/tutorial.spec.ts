import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import type { Test } from "supertest"
import { AccessTokensService } from "../src/auth/access-tokens.service"
import { ledgerEntries, playerStates, runs } from "../src/db/schema"
import type { RunStatus } from "../src/db/schema"
import { insertAccount } from "./helpers/fixtures"
import { assertLedgerBalanced, grantForTest } from "./helpers/ledger"
import { startRun } from "./helpers/runs"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestAppOptions, TestSession } from "./helpers/testApp"
import { createTestDb } from "./helpers/testDb"
import type { TestDb } from "./helpers/testDb"
import { TUTORIAL_STEPS } from "@/data/tutorial.rules"
import { NO_RUN_EFFECTS, BASE_CHARACTER_STATS } from "@/types/character"
import type { ActionResultDto, PlayerStateDto, StartRunResponse } from "@/types/api"
import { toStageId } from "@/types/ids"
import type { TutorialStep, TutorialTour } from "@/types/tutorial"

// Feature 044 T002 (contracts/server-api.md S1 to S4, research R1 to R4): the account's tutorial
// step, the `tutorial` player action, the run start that moves `tourDone` to `battleStarted`, and
// the backfill of migration 0014.
// Revision 1, T022 (contracts/server-api.md S1a, S2a, S6; research R15, R16): the done side tours
// and migration 0015.

const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"
const OTHER_DEVICE_KEY = "6f1d7a52-3c0b-4a58-8b8e-0d2f4c6a8e10"
const STAGE_1 = toStageId("stage_1")
const STAGE_2 = toStageId("stage_2")

interface ActionBody {
  state: PlayerStateDto
  result: ActionResultDto
}

describe("tutorial step (feature 044)", () => {
  let testApp: TestApp
  let session: TestSession
  const usedAccounts: string[] = []

  const open = async (options: TestAppOptions = {}): Promise<void> => {
    testApp = await createTestApp(options)
    usedAccounts.length = 0
    session = await testApp.createSession("guest")
    usedAccounts.push(session.accountId)
  }

  beforeEach(async () => {
    await open()
  })

  afterEach(async () => {
    for (const accountId of usedAccounts) await assertLedgerBalanced(testApp.db, accountId)
    await testApp.close()
  })

  // A fresh token for every call, like test/helpers/runs.ts, so the session never expires mid-test.
  const authorized = (request: Test, deviceKey: string | null = DEVICE_KEY): Test => {
    const { token } = testApp.app.get(AccessTokensService).issue({
      accountId: session.accountId,
      sessionId: session.sessionId,
      kind: "guest",
    })
    request.set("Authorization", `Bearer ${token}`)
    if (deviceKey !== null) request.set("X-Device-Key", deviceKey)
    return request
  }

  const getState = async (): Promise<PlayerStateDto> => {
    const response = await authorized(testApp.http.get("/player/state"))
    expect(response.status, JSON.stringify(response.body)).toBe(200)
    return response.body as PlayerStateDto
  }

  const postAction = (
    action: unknown,
    options: { requestId?: string; deviceKey?: string } = {}
  ): Test =>
    authorized(
      testApp.http.post("/player/actions").send({
        requestId: options.requestId ?? randomUUID(),
        action,
      }),
      options.deviceKey ?? DEVICE_KEY
    )

  // Sends a `tutorial` action that must succeed and returns its body.
  const sendEvent = async (event: string, requestId?: string): Promise<ActionBody> => {
    const response = await postAction({ type: "tutorial", event }, { requestId })
    expect(response.status, JSON.stringify(response.body)).toBe(200)
    return response.body as ActionBody
  }

  // Puts the account's stored step straight into the row (the test's starting point).
  const setStep = async (step: TutorialStep): Promise<void> => {
    await testApp.db
      .update(playerStates)
      .set({ tutorialStep: step })
      .where(eq(playerStates.accountId, session.accountId))
  }

  // Puts the account's stored done tours straight into the row (Revision 1).
  const setToursDone = async (toursDone: TutorialTour[]): Promise<void> => {
    await testApp.db
      .update(playerStates)
      .set({ tutorialToursDone: toursDone })
      .where(eq(playerStates.accountId, session.accountId))
  }

  const ledgerCount = async (): Promise<number> =>
    (
      await testApp.db
        .select({ id: ledgerEntries.id })
        .from(ledgerEntries)
        .where(eq(ledgerEntries.accountId, session.accountId))
    ).length

  const postRun = (body: Record<string, unknown>): Test =>
    authorized(
      testApp.http.post("/runs").send({
        requestId: randomUUID(),
        stageId: STAGE_1,
        difficulty: "normal",
        ...body,
      })
    )

  describe("S1: the state carries the step", () => {
    it("starts a new account at notStarted", async () => {
      const state = await getState()

      expect(state.tutorialStep).toBe("notStarted")
      const [row] = await testApp.db
        .select()
        .from(playerStates)
        .where(eq(playerStates.accountId, session.accountId))
      expect(row.tutorialStep).toBe("notStarted")
    })
  })

  describe("S2: the tutorial action", () => {
    it("moves notStarted to tourDone, keeps tourDone on a second tourDone, and raises the version by 1 each time", async () => {
      const before = await getState()

      const first = await sendEvent("tourDone")
      const second = await sendEvent("tourDone")

      expect(first.result).toEqual({ kind: "ok" })
      expect(first.state.tutorialStep).toBe("tourDone")
      expect(first.state.version).toBe(before.version + 1)
      expect(second.result).toEqual({ kind: "ok" })
      expect(second.state.tutorialStep).toBe("tourDone")
      expect(second.state.version).toBe(before.version + 2)
      expect((await getState()).tutorialStep).toBe("tourDone")
    })

    it.each(TUTORIAL_STEPS.map((step) => [step]))("finish from %s gives finished", async (step) => {
      await setStep(step)
      const before = await getState()

      const { state, result } = await sendEvent("finish")

      expect(result).toEqual({ kind: "ok" })
      expect(state.tutorialStep).toBe("finished")
      expect(state.version).toBe(before.version + 1)
    })

    it.each(TUTORIAL_STEPS.map((step) => [step]))(
      "restart from %s gives notStarted",
      async (step) => {
        await setStep(step)
        const before = await getState()

        const { state, result } = await sendEvent("restart")

        expect(result).toEqual({ kind: "ok" })
        expect(state.tutorialStep).toBe("notStarted")
        expect(state.version).toBe(before.version + 1)
      }
    )

    it.each([["battleStarted" as const], ["finished" as const]])(
      "tourDone at %s leaves the step (the version still rises, contract S2)",
      async (step) => {
        await setStep(step)
        const before = await getState()

        const { state, result } = await sendEvent("tourDone")

        expect(result).toEqual({ kind: "ok" })
        expect(state.tutorialStep).toBe(step)
        expect(state.version).toBe(before.version + 1)
      }
    )

    it("applies the same requestId once", async () => {
      const before = await getState()
      const requestId = randomUUID()

      const first = await sendEvent("tourDone", requestId)
      const repeat = await sendEvent("tourDone", requestId)

      expect(repeat.result).toEqual(first.result)
      expect(repeat.state.tutorialStep).toBe("tourDone")
      expect(repeat.state.version).toBe(before.version + 1)

      // A repeated finish after a restart answers with the stored result and does not finish again.
      const finishId = randomUUID()
      await sendEvent("finish", finishId)
      const restarted = await sendEvent("restart")
      const finishAgain = await sendEvent("finish", finishId)

      expect(restarted.state.tutorialStep).toBe("notStarted")
      expect(finishAgain.state.tutorialStep).toBe("notStarted")
      expect(finishAgain.state.version).toBe(restarted.state.version)
    })

    it("refuses an unknown event with 400 INVALID_ACTION and changes nothing", async () => {
      const before = await getState()

      const response = await postAction({ type: "tutorial", event: "nope" })

      expect(response.status, JSON.stringify(response.body)).toBe(400)
      expect(response.body).toMatchObject({ code: "INVALID_ACTION" })
      expect(await getState()).toEqual(before)
    })

    it.each([
      ["a missing event", { type: "tutorial" }],
      ["a 65-character event", { type: "tutorial", event: "x".repeat(65) }],
      ["an event that is not a string", { type: "tutorial", event: 7 }],
    ])("refuses %s with 400 VALIDATION_FAILED", async (_label, action) => {
      const before = await getState()

      const response = await postAction(action)

      expect(response.status, JSON.stringify(response.body)).toBe(400)
      expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
      expect(await getState()).toEqual(before)
    })

    it("changes no currency, material, item or ledger entry (FR-039)", async () => {
      await grantForTest(testApp.db, session.accountId, {
        gold: 120,
        diamonds: 9,
        materials: { scroll_low: 2, enhancement_stone: 1 },
        items: [{ baseId: "dex_sword", rarity: "rare" }],
      })

      for (const event of ["tourDone", "finish", "restart"]) {
        const before = await getState()
        const ledgerBefore = await ledgerCount()

        const { state } = await sendEvent(event)

        expect({ ...state, tutorialStep: before.tutorialStep, version: before.version }).toEqual(
          before
        )
        expect(state.version).toBe(before.version + 1)
        expect(await ledgerCount()).toBe(ledgerBefore)
        await assertLedgerBalanced(testApp.db, session.accountId)
      }
    })

    it("refuses the action with 409 RUN_ACTIVE while another device has an active run", async () => {
      const { runId } = await startRun(testApp, session, { deviceKey: DEVICE_KEY })
      const before = await getState()

      const response = await postAction(
        { type: "tutorial", event: "finish" },
        { deviceKey: OTHER_DEVICE_KEY }
      )

      expect(response.status, JSON.stringify(response.body)).toBe(409)
      expect(response.body).toMatchObject({
        code: "RUN_ACTIVE",
        details: { runId, sameDevice: false },
      })
      expect(await getState()).toEqual(before)
    })
  })

  describe("S3: the run start", () => {
    it("moves tourDone to battleStarted in the start answer and the next state, with one version bump", async () => {
      await sendEvent("tourDone")
      const before = await getState()

      const { response } = await startRun(testApp, session, { deviceKey: DEVICE_KEY })

      expect(response.state.tutorialStep).toBe("battleStarted")
      expect(response.state.version).toBe(before.version + 1)
      expect((await getState()).tutorialStep).toBe("battleStarted")
    })

    it.each([["notStarted" as const], ["battleStarted" as const], ["finished" as const]])(
      "leaves %s as it is",
      async (step) => {
        await setStep(step)

        const { response } = await startRun(testApp, session, { deviceKey: DEVICE_KEY })

        expect(response.state.tutorialStep).toBe(step)
        expect((await getState()).tutorialStep).toBe(step)
      }
    )

    it("leaves tourDone after a refused start (locked stage)", async () => {
      await sendEvent("tourDone")
      const before = await getState()

      const response = await postRun({ stageId: STAGE_2 })

      expect(response.status, JSON.stringify(response.body)).toBe(409)
      expect(response.body).toMatchObject({ code: "STAGE_LOCKED" })
      const after = await getState()
      expect(after.tutorialStep).toBe("tourDone")
      expect(after.version).toBe(before.version)
    })

    it("moves tourDone to battleStarted on a dev run too", async () => {
      await testApp.close()
      await open({ config: { devTools: true, nodeEnv: "test" } })
      await sendEvent("tourDone")

      const response = await postRun({ dev: true })

      expect(response.status, JSON.stringify(response.body)).toBe(201)
      expect((response.body as StartRunResponse).state.tutorialStep).toBe("battleStarted")
      expect((await getState()).tutorialStep).toBe("battleStarted")
    })
  })

  describe("the dev reset", () => {
    it("puts a finished account back to notStarted", async () => {
      await testApp.close()
      await open({ config: { devTools: true, nodeEnv: "test" } })
      await sendEvent("finish")

      const response = await authorized(testApp.http.post("/dev/player/reset").send({}))

      expect(response.status, JSON.stringify(response.body)).toBe(200)
      expect((response.body as PlayerStateDto).tutorialStep).toBe("notStarted")
      expect((await getState()).tutorialStep).toBe("notStarted")
    })
  })

  describe("Revision 1: the done side tours (S1a, S2a)", () => {
    it("starts a new account with no done tour", async () => {
      const state = await getState()

      expect(state.tutorialToursDone).toEqual([])
      const [row] = await testApp.db
        .select()
        .from(playerStates)
        .where(eq(playerStates.accountId, session.accountId))
      expect(row.tutorialToursDone).toEqual([])
    })

    it("adds skills, then blacksmith, and a repeat changes nothing but the version", async () => {
      const before = await getState()

      const skills = await sendEvent("skillsTourDone")
      const both = await sendEvent("blacksmithTourDone")
      const repeat = await sendEvent("blacksmithTourDone")

      expect(skills.result).toEqual({ kind: "ok" })
      expect(skills.state.tutorialToursDone).toEqual(["skills"])
      expect(skills.state.version).toBe(before.version + 1)
      expect(both.state.tutorialToursDone).toEqual(["skills", "blacksmith"])
      expect(both.state.version).toBe(before.version + 2)
      expect(repeat.result).toEqual({ kind: "ok" })
      expect(repeat.state).toEqual({ ...both.state, version: before.version + 3 })
      expect((await getState()).tutorialToursDone).toEqual(["skills", "blacksmith"])
    })

    it("keeps the tours in TUTORIAL_TOURS order when blacksmith is done first", async () => {
      const blacksmith = await sendEvent("blacksmithTourDone")
      const both = await sendEvent("skillsTourDone")

      expect(blacksmith.state.tutorialToursDone).toEqual(["blacksmith"])
      expect(both.state.tutorialToursDone).toEqual(["skills", "blacksmith"])
      expect((await getState()).tutorialToursDone).toEqual(["skills", "blacksmith"])
    })

    it.each(
      TUTORIAL_STEPS.flatMap((step) => [
        [step, "skillsTourDone"],
        [step, "blacksmithTourDone"],
      ])
    )("leaves the step %s unchanged on %s", async (step, event) => {
      await setStep(step)
      const before = await getState()

      const { state } = await sendEvent(event)

      expect(state.tutorialStep).toBe(step)
      expect(state.version).toBe(before.version + 1)
      expect((await getState()).tutorialStep).toBe(step)
    })

    it("still moves notStarted to tourDone on tourDone and leaves the list", async () => {
      await setToursDone(["skills"])

      const { state } = await sendEvent("tourDone")

      expect(state.tutorialStep).toBe("tourDone")
      expect(state.tutorialToursDone).toEqual(["skills"])
    })

    it("leaves the list on finish", async () => {
      await setToursDone(["skills", "blacksmith"])

      const { state } = await sendEvent("finish")

      expect(state.tutorialStep).toBe("finished")
      expect(state.tutorialToursDone).toEqual(["skills", "blacksmith"])
    })

    it("empties the list and gives notStarted on restart", async () => {
      await setStep("finished")
      await setToursDone(["skills", "blacksmith"])
      const before = await getState()

      const { state } = await sendEvent("restart")

      expect(state.tutorialStep).toBe("notStarted")
      expect(state.tutorialToursDone).toEqual([])
      expect(state.version).toBe(before.version + 1)
      expect((await getState()).tutorialToursDone).toEqual([])
    })

    it("applies the same requestId once", async () => {
      const before = await getState()
      const requestId = randomUUID()

      const first = await sendEvent("skillsTourDone", requestId)
      const repeat = await sendEvent("skillsTourDone", requestId)

      expect(repeat.result).toEqual(first.result)
      expect(repeat.state.tutorialToursDone).toEqual(["skills"])
      expect(repeat.state.version).toBe(before.version + 1)

      // A repeated tour event after a restart answers with the stored result and adds nothing.
      const restarted = await sendEvent("restart")
      const again = await sendEvent("skillsTourDone", requestId)

      expect(restarted.state.tutorialToursDone).toEqual([])
      expect(again.state.tutorialToursDone).toEqual([])
      expect(again.state.version).toBe(restarted.state.version)
    })

    it("changes no currency, material, item or ledger entry (FR-039)", async () => {
      await grantForTest(testApp.db, session.accountId, {
        gold: 120,
        diamonds: 9,
        materials: { scroll_low: 2, enhancement_stone: 1 },
        items: [{ baseId: "dex_sword", rarity: "rare" }],
      })

      for (const event of ["skillsTourDone", "blacksmithTourDone"]) {
        const before = await getState()
        const ledgerBefore = await ledgerCount()

        const { state } = await sendEvent(event)

        expect({
          ...state,
          tutorialToursDone: before.tutorialToursDone,
          version: before.version,
        }).toEqual(before)
        expect(state.version).toBe(before.version + 1)
        expect(await ledgerCount()).toBe(ledgerBefore)
        await assertLedgerBalanced(testApp.db, session.accountId)
      }
    })

    it("leaves the list on a run start", async () => {
      await sendEvent("tourDone")
      await setToursDone(["blacksmith"])

      const { response } = await startRun(testApp, session, { deviceKey: DEVICE_KEY })

      expect(response.state.tutorialStep).toBe("battleStarted")
      expect(response.state.tutorialToursDone).toEqual(["blacksmith"])
      expect((await getState()).tutorialToursDone).toEqual(["blacksmith"])
    })

    it("empties the list on the dev reset", async () => {
      await testApp.close()
      await open({ config: { devTools: true, nodeEnv: "test" } })
      await sendEvent("skillsTourDone")
      await sendEvent("blacksmithTourDone")

      const response = await authorized(testApp.http.post("/dev/player/reset").send({}))

      expect(response.status, JSON.stringify(response.body)).toBe(200)
      expect((response.body as PlayerStateDto).tutorialToursDone).toEqual([])
      expect((await getState()).tutorialToursDone).toEqual([])
    })
  })
})

// S6 / research R15: migration 0015 adds the done-tours column with its check and no backfill.
describe("migration 0015 (feature 044 Revision 1)", () => {
  it("follows 0014, adds the column and its check, and backfills nothing", () => {
    const drizzleDirectory = join(__dirname, "..", "drizzle")
    const journal = JSON.parse(
      readFileSync(join(drizzleDirectory, "meta", "_journal.json"), "utf8")
    ) as { entries: { idx: number; tag: string }[] }
    const index0014 = journal.entries.findIndex((item) => item.tag === "0014_pretty_magus")
    const entry = journal.entries[index0014 + 1]

    expect(entry, "a migration follows 0014").toBeDefined()
    expect(entry.tag.startsWith("0015_")).toBe(true)
    const text = readFileSync(join(drizzleDirectory, `${entry.tag}.sql`), "utf8")
    expect(text).toContain(
      `ALTER TABLE "player_states" ADD COLUMN "tutorial_tours_done" jsonb DEFAULT '[]'::jsonb NOT NULL`
    )
    expect(text).toContain("player_states_tutorial_tours_done_check")
    expect(text).toContain(`'["skills","blacksmith"]'::jsonb`)
    expect(text).not.toMatch(/UPDATE/i)
  })
})

// S4 / research R4 (FR-037): accounts that already ended a run have finished the tutorial.
describe("migration 0014 backfill (feature 044)", () => {
  const drizzleDirectory = join(__dirname, "..", "drizzle")
  let testDb: TestDb

  beforeEach(async () => {
    testDb = await createTestDb()
  })

  afterEach(async () => {
    await testDb.close()
  })

  // The backfill statement exactly as the migration file holds it.
  const backfillStatement = (): string => {
    const journal = JSON.parse(
      readFileSync(join(drizzleDirectory, "meta", "_journal.json"), "utf8")
    ) as { entries: { tag: string }[] }
    const entry = journal.entries.find((item) => item.tag.startsWith("0014_"))
    expect(entry, "migration 0014 is in the journal").toBeDefined()
    const text = readFileSync(join(drizzleDirectory, `${entry!.tag}.sql`), "utf8")
    const statements = text
      .split("--> statement-breakpoint")
      .filter((statement) => /UPDATE "player_states"/.test(statement))
    expect(statements, "migration 0014 has one player_states update").toHaveLength(1)
    expect(statements[0]).toContain("'finished'")
    return statements[0]
  }

  const insertPlayer = async (runStatuses: RunStatus[]): Promise<string> => {
    const now = new Date("2026-12-01T00:00:00.000Z")
    const accountId = await insertAccount(testDb.db, "guest", now)
    await testDb.db.insert(playerStates).values({
      accountId,
      gold: 0,
      diamonds: 0,
      selectedHeroId: "warrior",
      selectedStageId: STAGE_1,
      selectedDifficulty: "normal",
      unlockedStages: [STAGE_1],
      heroProgression: {},
      skillTree: {},
      version: 4,
      updatedAt: now,
    })
    for (const status of runStatuses) {
      await testDb.db.insert(runs).values({
        accountId,
        status,
        endReason: status === "ended" ? "death" : status === "abandoned" ? "abandoned" : null,
        heroId: "warrior",
        loadout: {
          heroId: "warrior",
          stats: BASE_CHARACTER_STATS,
          inventory: [],
          equipped: {},
          effects: NO_RUN_EFFECTS,
        },
        stageId: STAGE_1,
        difficulty: "normal",
        seed: "0123456789abcdef0123456789abcdef",
        deviceKey: randomUUID(),
        dev: false,
        startedAt: now,
        lastActivityAt: now,
        endedAt: status === "active" ? null : now,
      })
    }
    return accountId
  }

  it("finishes accounts with an ended or abandoned run and leaves the others", async () => {
    const withEnded = await insertPlayer(["ended"])
    const withAbandoned = await insertPlayer(["abandoned"])
    const withActiveOnly = await insertPlayer(["active"])
    const withNoRun = await insertPlayer([])

    await testDb.client.exec(backfillStatement())

    const rows = await testDb.db
      .select({
        accountId: playerStates.accountId,
        tutorialStep: playerStates.tutorialStep,
        version: playerStates.version,
      })
      .from(playerStates)
    const byAccount = new Map(rows.map((row) => [row.accountId, row]))
    expect(byAccount.get(withEnded)).toMatchObject({ tutorialStep: "finished", version: 5 })
    expect(byAccount.get(withAbandoned)).toMatchObject({ tutorialStep: "finished", version: 5 })
    expect(byAccount.get(withActiveOnly)).toMatchObject({ tutorialStep: "notStarted", version: 4 })
    expect(byAccount.get(withNoRun)).toMatchObject({ tutorialStep: "notStarted", version: 4 })
  })
})
