import { randomUUID } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { and, eq } from "drizzle-orm"
import type { Test } from "supertest"
import { items, ledgerEntries, playerStates, runs } from "../src/db/schema"
import { LedgerService } from "../src/player-core/ledger.service"
import { ROLL_SOURCE } from "../src/player/roll-source"
import { createMovableClock } from "./helpers/fixtures"
import { assertLedgerBalanced, grantForTest, materialsOf } from "./helpers/ledger"
import { markNormalWon } from "./helpers/normalWins"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import { BASE_CHARACTER_STATS, NO_RUN_EFFECTS } from "@/types/character"
import { computeDismantleRefund } from "@/data/upgrade.config"
import { MAX_ITEM_LEVEL } from "@/types/item"
import type { EquipSlot } from "@/types/item"
import type { ActionResultDto, ApiErrorCode, PlayerAction, PlayerStateDto } from "@/types/api"
import { toItemId, toStageId } from "@/types/ids"
import type { StageId } from "@/types/ids"
import { xpForLevel } from "@/data/heroes.config"
import { ITEM_CATALOG, getItemClassHero } from "@/data/items.catalog"

// Feature 007 T020 (contracts/player-api.md): GET /player/state and POST /player/actions.

const START = new Date("2026-10-15T10:00:00.000Z")
const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"
const OTHER_DEVICE_KEY = "6f1d7a52-3c0b-4a58-8b8e-0d2f4c6a8e10"
const STAGE_1 = toStageId("stage_1")
const STAGE_2 = toStageId("stage_2")

interface ActionBody {
  state: PlayerStateDto
  result: ActionResultDto
}

describe("GET /player/state and POST /player/actions", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>
  let session: TestSession
  // The upgrade rolls the next requests will use, in order. Using one that was not scripted fails.
  let scriptedRolls: number[]
  const usedAccounts: string[] = []

  beforeEach(async () => {
    time = createMovableClock(START)
    scriptedRolls = []
    testApp = await createTestApp({
      clock: time.clock,
      overrides: [
        {
          token: ROLL_SOURCE,
          value: () => {
            const roll = scriptedRolls.shift()
            if (roll === undefined) throw new Error("An upgrade roll was drawn but not scripted")
            return roll
          },
        },
      ],
    })
    usedAccounts.length = 0
    session = await newSession()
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

  const authorized = (request: Test, who: TestSession, deviceKey?: string): Test => {
    request.set("Authorization", `Bearer ${who.accessToken}`)
    if (deviceKey !== undefined) request.set("X-Device-Key", deviceKey)
    return request
  }

  const getState = (who: TestSession = session, deviceKey?: string): Test =>
    authorized(testApp.http.get("/player/state"), who, deviceKey)

  const postAction = (
    action: unknown,
    options: { requestId?: string; who?: TestSession; deviceKey?: string } = {}
  ): Test =>
    authorized(
      testApp.http.post("/player/actions").send({
        requestId: options.requestId ?? randomUUID(),
        action,
      }),
      options.who ?? session,
      options.deviceKey
    )

  // Sends an action that must succeed and returns its body.
  const act = async (
    action: PlayerAction,
    options: { requestId?: string; who?: TestSession } = {}
  ): Promise<ActionBody> => {
    const response = await postAction(action, options)
    expect(response.status, JSON.stringify(response.body)).toBe(200)
    return response.body as ActionBody
  }

  const expectRefused = async (
    action: unknown,
    status: number,
    code: ApiErrorCode
  ): Promise<void> => {
    const response = await postAction(action)
    expect(response.status, JSON.stringify(response.body)).toBe(status)
    expect(response.body).toMatchObject({ code })
  }

  const grant = (spec: Parameters<typeof grantForTest>[2], who: TestSession = session) =>
    grantForTest(testApp.db, who.accountId, spec, time.clock)

  const ledgerOf = async (who: TestSession = session) =>
    testApp.db.select().from(ledgerEntries).where(eq(ledgerEntries.accountId, who.accountId))

  const stateRow = async (who: TestSession = session) => {
    const [row] = await testApp.db
      .select()
      .from(playerStates)
      .where(eq(playerStates.accountId, who.accountId))
    return row
  }

  const itemRow = async (itemId: string) => {
    const [row] = await testApp.db.select().from(items).where(eq(items.id, itemId))
    return row
  }

  /** Marks stages as won on Normal on the player row (feature 042: Hard opens only there). */
  const markWon = (stageIds: StageId[], who: TestSession = session) =>
    markNormalWon(testApp.db, who.accountId, stageIds)

  describe("GET /player/state", () => {
    it("refuses a request without an access token", async () => {
      const response = await testApp.http.get("/player/state")

      expect(response.status).toBe(401)
      expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
    })

    it("answers with the starting state of a new account", async () => {
      const response = await getState()

      expect(response.status).toBe(200)
      expect(response.body).toEqual({
        gold: 0,
        diamonds: 0,
        // Feature 012 T005: scrolls and stones travel as one materials map.
        materials: {},
        bestStageTimes: {},
        selectedHeroId: "warrior",
        selectedStageId: "stage_1",
        selectedDifficulty: "normal",
        unlockedStages: ["stage_1"],
        normalWonStages: [],
        heroProgression: {},
        skillTree: {},
        inventory: [],
        heroEquipment: {},
        activeRunRef: null,
        hasProgress: false,
        // feature 044 adds the tutorial step/action: a new account has not started the tutorial.
        tutorialStep: "notStarted",
        // Revision 1 (feature 044) adds the done side tours: a new account has done none.
        tutorialToursDone: [],
        version: 0,
      })
    })

    it("reports hasProgress once the account earned or spent anything", async () => {
      await grant({ diamonds: 3 })

      const response = await getState()

      expect((response.body as PlayerStateDto).hasProgress).toBe(true)
    })

    describe("activeRunRef and X-Device-Key", () => {
      let runId: string

      beforeEach(async () => {
        runId = randomUUID()
        await testApp.db.insert(runs).values({
          id: runId,
          accountId: session.accountId,
          status: "active",
          heroId: "warrior",
          loadout: {
            heroId: "warrior",
            stats: BASE_CHARACTER_STATS,
            inventory: [],
            equipped: {},
            effects: NO_RUN_EFFECTS,
          },
          stageId: toStageId("stage_1"),
          difficulty: "normal",
          seed: "0123456789abcdef0123456789abcdef",
          deviceKey: DEVICE_KEY,
          dev: false,
          startedAt: START,
          lastActivityAt: START,
        })
      })

      it("is sameDevice when the header equals the run's device key", async () => {
        const response = await getState(session, DEVICE_KEY)

        expect((response.body as PlayerStateDto).activeRunRef).toEqual({
          runId,
          sameDevice: true,
          lockedItemIds: [],
        })
      })

      it("is not sameDevice for another device key", async () => {
        const response = await getState(session, OTHER_DEVICE_KEY)

        expect((response.body as PlayerStateDto).activeRunRef).toEqual({
          runId,
          sameDevice: false,
          lockedItemIds: [],
        })
      })

      it("is not sameDevice without the header", async () => {
        const response = await getState()

        expect(response.status).toBe(200)
        expect((response.body as PlayerStateDto).activeRunRef).toEqual({
          runId,
          sameDevice: false,
          lockedItemIds: [],
        })
      })

      it("also tells sameDevice in the state an action returns", async () => {
        // Feature 042 (FR-001, research R3): Hard is selectable only on a stage won on Normal.
        await markWon([STAGE_1])
        const response = await postAction(
          { type: "selectDifficulty", difficulty: "hard" },
          {
            deviceKey: DEVICE_KEY,
          }
        )

        expect((response.body as ActionBody).state.activeRunRef).toEqual({
          runId,
          sameDevice: true,
          lockedItemIds: [],
        })
      })
    })

    it.each([
      ["a word", "not-a-uuid"],
      ["a uuid with an extra character", "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5cX"],
      ["an empty value", ""],
    ])("rejects an X-Device-Key that is %s with 400 VALIDATION_FAILED", async (_label, key) => {
      const response = await getState(session, key)

      expect(response.status).toBe(400)
      expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
    })

    it("accepts a request with no X-Device-Key", async () => {
      expect((await getState()).status).toBe(200)
    })
  })

  describe("request validation", () => {
    it("refuses a request without an access token", async () => {
      const response = await testApp.http
        .post("/player/actions")
        .send({ requestId: randomUUID(), action: { type: "selectHero", heroId: "mage" } })

      expect(response.status).toBe(401)
    })

    it("rejects an X-Device-Key that is not a uuid with 400 VALIDATION_FAILED", async () => {
      const response = await postAction(
        { type: "selectHero", heroId: "mage" },
        { deviceKey: "not-a-uuid" }
      )

      expect(response.status).toBe(400)
      expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
    })

    it.each([
      ["no requestId", { action: { type: "selectHero", heroId: "mage" } }],
      [
        "a requestId that is not a uuid",
        { requestId: "r-1", action: { type: "selectHero", heroId: "mage" } },
      ],
      ["no action", { requestId: randomUUID() }],
      [
        "an unknown field",
        { requestId: randomUUID(), action: { type: "selectHero", heroId: "mage" }, extra: 1 },
      ],
      ["an action without a type", { requestId: randomUUID(), action: { heroId: "mage" } }],
      [
        "an unknown action type",
        { requestId: randomUUID(), action: { type: "sellItem", itemId: randomUUID() } },
      ],
      [
        "an action with a field of another type",
        {
          requestId: randomUUID(),
          action: { type: "selectHero", heroId: "mage", itemId: randomUUID() },
        },
      ],
      [
        "a missing action field",
        { requestId: randomUUID(), action: { type: "equip", heroId: "mage" } },
      ],
      [
        "an itemId that is not a uuid",
        { requestId: randomUUID(), action: { type: "upgradeItem", itemId: "item-1" } },
      ],
      [
        "a heroId that is not a string",
        { requestId: randomUUID(), action: { type: "selectHero", heroId: 7 } },
      ],
    ])("rejects %s with 400 VALIDATION_FAILED", async (_label, body) => {
      const response = await authorized(testApp.http.post("/player/actions").send(body), session)

      expect(response.status, JSON.stringify(response.body)).toBe(400)
      expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
    })
  })

  describe("selectHero, selectStage and selectDifficulty", () => {
    it("selectHero changes the selected hero", async () => {
      const { state, result } = await act({ type: "selectHero", heroId: "mage" })

      expect(result).toEqual({ kind: "ok" })
      expect(state.selectedHeroId).toBe("mage")
      expect((await stateRow()).selectedHeroId).toBe("mage")
    })

    it("selectHero refuses an unknown hero with 400 INVALID_ACTION", async () => {
      await expectRefused({ type: "selectHero", heroId: "necromancer" }, 400, "INVALID_ACTION")

      expect((await stateRow()).selectedHeroId).toBe("warrior")
    })

    it("selectStage selects an unlocked stage", async () => {
      await testApp.db
        .update(playerStates)
        .set({ unlockedStages: [toStageId("stage_1"), STAGE_2] })
        .where(eq(playerStates.accountId, session.accountId))

      const { state, result } = await act({ type: "selectStage", stageId: STAGE_2 })

      expect(result).toEqual({ kind: "ok" })
      expect(state.selectedStageId).toBe(STAGE_2)
    })

    it("selectStage refuses a locked stage with 409 STAGE_LOCKED", async () => {
      await expectRefused({ type: "selectStage", stageId: STAGE_2 }, 409, "STAGE_LOCKED")

      expect((await stateRow()).selectedStageId).toBe("stage_1")
    })

    it("selectStage refuses an unknown stage with 400 INVALID_ACTION", async () => {
      await expectRefused({ type: "selectStage", stageId: "stage_99" }, 400, "INVALID_ACTION")
    })

    it("selectDifficulty changes the difficulty", async () => {
      // Feature 042 (FR-001, research R3): Hard is selectable only on a stage won on Normal.
      await markWon([STAGE_1])
      const { state, result } = await act({ type: "selectDifficulty", difficulty: "hard" })

      expect(result).toEqual({ kind: "ok" })
      expect(state.selectedDifficulty).toBe("hard")
    })

    // Feature 042 (FR-001, FR-003, contract C4, research R3): the server keeps the stored
    // difficulty consistent with the Hard lock.
    describe("Hard lock", () => {
      const unlockStages1And2 = () =>
        testApp.db
          .update(playerStates)
          .set({ unlockedStages: [STAGE_1, STAGE_2] })
          .where(eq(playerStates.accountId, session.accountId))

      it("selectDifficulty refuses Hard on a selected stage not won on Normal with 409 HARD_LOCKED", async () => {
        const before = await stateRow()

        const response = await postAction({ type: "selectDifficulty", difficulty: "hard" })

        expect(response.status, JSON.stringify(response.body)).toBe(409)
        expect(response.body).toMatchObject({
          code: "HARD_LOCKED",
          message: "Win this stage on Normal first.",
        })
        const after = await stateRow()
        expect(after.selectedDifficulty).toBe("normal")
        expect(after.selectedStageId).toBe(STAGE_1)
        expect(after.version).toBe(before.version)
        expect((await ledgerOf()).map((entry) => entry.reason)).toEqual(["account_created"])
      })

      it("selectDifficulty refuses Hard when only another stage is won", async () => {
        await unlockStages1And2()
        await markWon([STAGE_2])

        await expectRefused({ type: "selectDifficulty", difficulty: "hard" }, 409, "HARD_LOCKED")

        expect((await stateRow()).selectedDifficulty).toBe("normal")
      })

      it("selectDifficulty accepts Hard on a selected stage won on Normal", async () => {
        await markWon([STAGE_1])

        const { state, result } = await act({ type: "selectDifficulty", difficulty: "hard" })

        expect(result).toEqual({ kind: "ok" })
        expect(state.selectedDifficulty).toBe("hard")
        expect((await stateRow()).selectedDifficulty).toBe("hard")
      })

      it("selectDifficulty always accepts Normal, on a stage not won too", async () => {
        await testApp.db
          .update(playerStates)
          .set({ selectedDifficulty: "hard" })
          .where(eq(playerStates.accountId, session.accountId))

        const { state, result } = await act({ type: "selectDifficulty", difficulty: "normal" })

        expect(result).toEqual({ kind: "ok" })
        expect(state.selectedDifficulty).toBe("normal")
      })

      it("selectStage on a stage not won while Hard is stored stores the stage and Normal", async () => {
        await unlockStages1And2()
        await markWon([STAGE_1])
        await act({ type: "selectDifficulty", difficulty: "hard" })

        const { state, result } = await act({ type: "selectStage", stageId: STAGE_2 })

        expect(result).toEqual({ kind: "ok" })
        expect(state.selectedStageId).toBe(STAGE_2)
        expect(state.selectedDifficulty).toBe("normal")
        const row = await stateRow()
        expect(row.selectedStageId).toBe(STAGE_2)
        expect(row.selectedDifficulty).toBe("normal")
      })

      it("selectStage on a stage won on Normal keeps a stored Hard", async () => {
        await unlockStages1And2()
        await markWon([STAGE_1, STAGE_2])
        await act({ type: "selectDifficulty", difficulty: "hard" })

        const { state } = await act({ type: "selectStage", stageId: STAGE_2 })

        expect(state.selectedStageId).toBe(STAGE_2)
        expect(state.selectedDifficulty).toBe("hard")
      })

      it("selectStage keeps Normal on any stage", async () => {
        await unlockStages1And2()
        await markWon([STAGE_2])

        const { state } = await act({ type: "selectStage", stageId: STAGE_2 })

        expect(state.selectedDifficulty).toBe("normal")
      })

      it("a refused selectStage leaves a stored Hard alone", async () => {
        await markWon([STAGE_1])
        await act({ type: "selectDifficulty", difficulty: "hard" })

        await expectRefused({ type: "selectStage", stageId: STAGE_2 }, 409, "STAGE_LOCKED")

        const row = await stateRow()
        expect(row.selectedStageId).toBe(STAGE_1)
        expect(row.selectedDifficulty).toBe("hard")
      })
    })

    it("selectDifficulty refuses an unknown difficulty with 400 INVALID_ACTION", async () => {
      await expectRefused(
        { type: "selectDifficulty", difficulty: "nightmare" },
        400,
        "INVALID_ACTION"
      )
    })

    it("writes no ledger entry for a selection", async () => {
      // Feature 042 (FR-001, research R3): Hard is selectable only on a stage won on Normal.
      await markWon([STAGE_1])
      await act({ type: "selectHero", heroId: "mage" })
      await act({ type: "selectDifficulty", difficulty: "hard" })

      expect((await ledgerOf()).map((entry) => entry.reason)).toEqual(["account_created"])
      expect((await getState()).body.hasProgress).toBe(false)
    })
  })

  describe("equip and unequip", () => {
    const equipped = (state: PlayerStateDto, heroId: string, slot: EquipSlot) =>
      state.heroEquipment[heroId]?.[slot]

    it("equip puts the item on the hero", async () => {
      const [swordId] = await grant({ items: [{ baseId: "dex_sword", rarity: "common" }] })

      const { state, result } = await act({
        type: "equip",
        itemId: toItemId(swordId),
        heroId: "warrior",
      })

      expect(result).toEqual({ kind: "ok" })
      expect(equipped(state, "warrior", "weapon")).toBe(swordId)
      expect((await itemRow(swordId)).equippedHeroId).toBe("warrior")
    })

    // Feature 031: only jewelry can move between heroes now (class gear is refused), so a ring.
    it("equip moves an item that another hero wears", async () => {
      const [ringId] = await grant({ items: [{ baseId: "might_ring", rarity: "common" }] })
      await act({ type: "equip", itemId: toItemId(ringId), heroId: "warrior" })

      const { state } = await act({ type: "equip", itemId: toItemId(ringId), heroId: "mage" })

      expect(equipped(state, "mage", "ring")).toBe(ringId)
      expect(equipped(state, "warrior", "ring")).toBeUndefined()
      expect((await itemRow(ringId)).equippedHeroId).toBe("mage")
    })

    it("equip unequips the hero's previous item in that slot", async () => {
      // Two swords: the bow of the original test is the Archer's (feature 031).
      const [swordId, otherSwordId] = await grant({
        items: [
          { baseId: "dex_sword", rarity: "common" },
          { baseId: "dex_sword", rarity: "rare" },
        ],
      })
      await act({ type: "equip", itemId: toItemId(swordId), heroId: "warrior" })

      const { state } = await act({
        type: "equip",
        itemId: toItemId(otherSwordId),
        heroId: "warrior",
      })

      expect(equipped(state, "warrior", "weapon")).toBe(otherSwordId)
      expect((await itemRow(swordId)).equippedHeroId).toBeNull()
      expect(state.inventory.map((item) => item.id).sort()).toEqual([swordId, otherSwordId].sort())
    })

    it("equip of an item the hero already wears changes nothing", async () => {
      const [swordId] = await grant({ items: [{ baseId: "dex_sword", rarity: "common" }] })
      await act({ type: "equip", itemId: toItemId(swordId), heroId: "warrior" })

      const { state, result } = await act({
        type: "equip",
        itemId: toItemId(swordId),
        heroId: "warrior",
      })

      expect(result).toEqual({ kind: "ok" })
      expect(equipped(state, "warrior", "weapon")).toBe(swordId)
    })

    it("equip refuses an item the account does not own with 409 ITEM_NOT_FOUND", async () => {
      await expectRefused(
        { type: "equip", itemId: randomUUID(), heroId: "warrior" },
        409,
        "ITEM_NOT_FOUND"
      )
    })

    it("equip refuses another account's item with 409 ITEM_NOT_FOUND", async () => {
      const other = await newSession()
      const [foreignItemId] = await grant(
        { items: [{ baseId: "dex_sword", rarity: "common" }] },
        other
      )

      await expectRefused(
        { type: "equip", itemId: foreignItemId, heroId: "warrior" },
        409,
        "ITEM_NOT_FOUND"
      )

      expect((await itemRow(foreignItemId)).equippedHeroId).toBeNull()
    })

    it("equip refuses an unknown hero with 400 INVALID_ACTION", async () => {
      const [swordId] = await grant({ items: [{ baseId: "dex_sword", rarity: "common" }] })

      await expectRefused(
        { type: "equip", itemId: swordId, heroId: "necromancer" },
        400,
        "INVALID_ACTION"
      )

      expect((await itemRow(swordId)).equippedHeroId).toBeNull()
    })

    it("unequip empties the slot", async () => {
      const [swordId] = await grant({ items: [{ baseId: "dex_sword", rarity: "common" }] })
      await act({ type: "equip", itemId: toItemId(swordId), heroId: "warrior" })

      const { state, result } = await act({
        type: "unequip",
        heroId: "warrior",
        slot: "weapon",
      })

      expect(result).toEqual({ kind: "ok" })
      expect(equipped(state, "warrior", "weapon")).toBeUndefined()
      expect(state.inventory).toHaveLength(1)
      expect((await itemRow(swordId)).equippedHeroId).toBeNull()
    })

    it("unequip of an empty slot succeeds with no change", async () => {
      const before = (await getState()).body as PlayerStateDto

      const { state, result } = await act({ type: "unequip", heroId: "warrior", slot: "ring" })

      expect(result).toEqual({ kind: "ok" })
      // Nothing changes but the version, which counts every successful action (T069).
      expect(state).toEqual({ ...before, version: before.version + 1 })
    })

    it("unequip refuses an unknown hero with 400 INVALID_ACTION", async () => {
      await expectRefused(
        { type: "unequip", heroId: "necromancer", slot: "weapon" },
        400,
        "INVALID_ACTION"
      )
    })

    it("unequip refuses an unknown slot with 400 INVALID_ACTION", async () => {
      // Feature 008 made "boots" a real slot (Constitution III): the unknown slot is now "shield".
      const response = await postAction({ type: "unequip", heroId: "warrior", slot: "shield" })

      expect(response.status, JSON.stringify(response.body)).toBe(400)
      expect(response.body).toMatchObject({ code: "INVALID_ACTION", message: "Unknown slot." })
    })

    // Guarding (feature 008, T007): the new slots go through the same slot-generic rule.
    it.each<EquipSlot>(["helmet", "gloves", "boots"])(
      "unequip of an empty %s slot is accepted with no change",
      async (slot) => {
        const before = (await getState()).body as PlayerStateDto

        const { state, result } = await act({ type: "unequip", heroId: "warrior", slot })

        expect(result).toEqual({ kind: "ok" })
        expect(state).toEqual({ ...before, version: before.version + 1 })
      }
    )

    it("writes no ledger entry for equipment changes", async () => {
      const [swordId] = await grant({ items: [{ baseId: "dex_sword", rarity: "common" }] })
      const entriesBefore = (await ledgerOf()).length

      await act({ type: "equip", itemId: toItemId(swordId), heroId: "warrior" })
      await act({ type: "unequip", heroId: "warrior", slot: "weapon" })

      expect(await ledgerOf()).toHaveLength(entriesBefore)
    })

    // Guarding (feature 008, T008): the equip rules are slot-generic, so the new slots work at once.
    describe("helmet, gloves and boots (feature 008)", () => {
      const grantNewSlotGear = async () => {
        const [helmId, glovesId, sandalsId] = await grant({
          items: [
            { baseId: "plate_helm", rarity: "common" },
            { baseId: "plate_gauntlets", rarity: "common" },
            { baseId: "plate_greaves", rarity: "common" },
          ],
        })
        return { helmId, glovesId, sandalsId }
      }

      it("a dev grant of a new base creates an item with the base's slot", async () => {
        const { helmId, glovesId, sandalsId } = await grantNewSlotGear()

        const state = (await getState()).body as PlayerStateDto
        const slotOf = (itemId: string) => state.inventory.find((item) => item.id === itemId)?.slot

        expect(slotOf(helmId)).toBe("helmet")
        expect(slotOf(glovesId)).toBe("gloves")
        expect(slotOf(sandalsId)).toBe("boots")
      })

      it("equip puts a helmet, gloves and boots on the Warrior", async () => {
        const { helmId, glovesId, sandalsId } = await grantNewSlotGear()

        await act({ type: "equip", itemId: toItemId(helmId), heroId: "warrior" })
        await act({ type: "equip", itemId: toItemId(glovesId), heroId: "warrior" })
        const { state } = await act({
          type: "equip",
          itemId: toItemId(sandalsId),
          heroId: "warrior",
        })

        expect(equipped(state, "warrior", "helmet")).toBe(helmId)
        expect(equipped(state, "warrior", "gloves")).toBe(glovesId)
        expect(equipped(state, "warrior", "boots")).toBe(sandalsId)
      })

      // Feature 031: a helmet can no longer move to another class's hero. The rule is still
      // slot-generic: the refusal leaves the helmet on its wearer.
      it("equip does not move a helmet that another hero wears to a hero of another class", async () => {
        const { helmId } = await grantNewSlotGear()
        await act({ type: "equip", itemId: toItemId(helmId), heroId: "warrior" })

        await expectRefused(
          { type: "equip", itemId: toItemId(helmId), heroId: "mage" },
          409,
          "ITEM_WRONG_CLASS"
        )

        expect((await itemRow(helmId)).equippedHeroId).toBe("warrior")
      })

      it("equip of other gloves unequips the old gloves", async () => {
        const [oldGlovesId, newGlovesId] = await grant({
          items: [
            { baseId: "plate_gauntlets", rarity: "common" },
            { baseId: "plate_gauntlets", rarity: "rare" },
          ],
        })
        await act({ type: "equip", itemId: toItemId(oldGlovesId), heroId: "warrior" })

        const { state } = await act({
          type: "equip",
          itemId: toItemId(newGlovesId),
          heroId: "warrior",
        })

        expect(equipped(state, "warrior", "gloves")).toBe(newGlovesId)
        expect((await itemRow(oldGlovesId)).equippedHeroId).toBeNull()
      })

      it("unequip empties the boots slot", async () => {
        const { sandalsId } = await grantNewSlotGear()
        await act({ type: "equip", itemId: toItemId(sandalsId), heroId: "warrior" })

        const { state } = await act({ type: "unequip", heroId: "warrior", slot: "boots" })

        expect(equipped(state, "warrior", "boots")).toBeUndefined()
        expect((await itemRow(sandalsId)).equippedHeroId).toBeNull()
      })

      it("writes no ledger entry for equipping or unequipping them", async () => {
        const { helmId, glovesId, sandalsId } = await grantNewSlotGear()
        const entriesBefore = (await ledgerOf()).length

        await act({ type: "equip", itemId: toItemId(helmId), heroId: "warrior" })
        await act({ type: "equip", itemId: toItemId(glovesId), heroId: "warrior" })
        await act({ type: "equip", itemId: toItemId(sandalsId), heroId: "warrior" })
        await act({ type: "unequip", heroId: "warrior", slot: "helmet" })
        await act({ type: "unequip", heroId: "warrior", slot: "boots" })

        expect(await ledgerOf()).toHaveLength(entriesBefore)
      })
    })
  })

  // Feature 031 T004 (contracts/equip-action.md): the server refuses a wrong-class equip.
  describe("class lock (feature 031)", () => {
    const HEROES = ["warrior", "mage", "archer"] as const
    const CLASS_SLOTS: readonly EquipSlot[] = ["weapon", "armor", "helmet", "gloves", "boots"]
    const classBases = (slot: EquipSlot) =>
      Object.values(ITEM_CATALOG).filter(
        (base) => base.slot === slot && getItemClassHero(base.baseId) !== undefined
      )

    const itemRows = async () =>
      testApp.db.select().from(items).where(eq(items.accountId, session.accountId))
    const wearers = async () =>
      Object.fromEntries((await itemRows()).map((row) => [row.id, row.equippedHeroId]))

    // Sends the equip, expects the class refusal, and checks the rows against `before` in the
    // database (not via GET /player/state, which is rate limited per account).
    const expectWrongClass = async (itemId: string, heroId: string): Promise<void> => {
      const before = await wearers()
      const ledgerBefore = (await ledgerOf()).length
      const response = await postAction({ type: "equip", itemId, heroId })
      expect(response.status, `${heroId} ${itemId}`).toBe(409)
      expect(response.body).toMatchObject({ code: "ITEM_WRONG_CLASS" })
      expect(await wearers()).toEqual(before)
      expect((await ledgerOf()).length).toBe(ledgerBefore)
    }

    it("refuses each hero's two wrong-class weapons (6 pairs)", async () => {
      const [swordId, staffId, bowId] = await grant({
        items: [
          { baseId: "dex_sword", rarity: "common" },
          { baseId: "dex_staff", rarity: "common" },
          { baseId: "dex_bow", rarity: "common" },
        ],
      })

      await expectWrongClass(bowId, "warrior")
      await expectWrongClass(staffId, "warrior")
      await expectWrongClass(swordId, "mage")
      await expectWrongClass(bowId, "mage")
      await expectWrongClass(swordId, "archer")
      await expectWrongClass(staffId, "archer")
    })

    it("refuses every other-class armor, helmet, gloves and boots for every hero (SC-001)", async () => {
      for (const heroId of HEROES) {
        for (const slot of CLASS_SLOTS) {
          const wrongBases = classBases(slot).filter(
            (base) => getItemClassHero(base.baseId) !== heroId
          )
          expect(wrongBases).toHaveLength(2)
          const wrongIds = await grant({
            items: wrongBases.map((base) => ({ baseId: base.baseId, rarity: "common" as const })),
          })
          for (const itemId of wrongIds) await expectWrongClass(itemId, heroId)
        }
      }
    })

    it("lets each hero equip an amulet and a ring, and moves a worn ring between heroes (SC-002)", async () => {
      const [amuletId, ringId] = await grant({
        items: [
          { baseId: "vitality_amulet", rarity: "common" },
          { baseId: "might_ring", rarity: "common" },
        ],
      })

      for (const heroId of HEROES) {
        await act({ type: "equip", itemId: toItemId(amuletId), heroId })
        await act({ type: "equip", itemId: toItemId(ringId), heroId })
        expect((await itemRow(amuletId)).equippedHeroId).toBe(heroId)
        expect((await itemRow(ringId)).equippedHeroId).toBe(heroId)
      }
      await act({ type: "equip", itemId: toItemId(ringId), heroId: "warrior" })
      const { state } = await act({ type: "equip", itemId: toItemId(ringId), heroId: "mage" })
      expect(state.heroEquipment.mage?.ring).toBe(ringId)
      expect(state.heroEquipment.warrior?.ring).toBeUndefined()
    })

    it("refuses a sword worn by the Warrior for the Mage and leaves it on the Warrior", async () => {
      const [swordId] = await grant({ items: [{ baseId: "dex_sword", rarity: "common" }] })
      await act({ type: "equip", itemId: toItemId(swordId), heroId: "warrior" })

      await expectWrongClass(swordId, "mage")

      expect((await itemRow(swordId)).equippedHeroId).toBe("warrior")
    })

    it("still equips own-class items and replaces the slot's item (FR-012)", async () => {
      const [oldHelmId, newHelmId] = await grant({
        items: [
          { baseId: "plate_helm", rarity: "common" },
          { baseId: "plate_helm", rarity: "rare" },
        ],
      })
      await act({ type: "equip", itemId: toItemId(oldHelmId), heroId: "warrior" })

      await act({ type: "equip", itemId: toItemId(newHelmId), heroId: "warrior" })

      expect((await itemRow(newHelmId)).equippedHeroId).toBe("warrior")
      expect((await itemRow(oldHelmId)).equippedHeroId).toBeNull()
    })

    it("keeps a legacy wrong-class item worn and lets it be unequipped (FR-007, FR-008)", async () => {
      const [robeId] = await grant({ items: [{ baseId: "cloth_robe", rarity: "common" }] })
      await testApp.db.update(items).set({ equippedHeroId: "warrior" }).where(eq(items.id, robeId))

      const state = (await getState()).body as PlayerStateDto
      expect(state.heroEquipment.warrior?.armor).toBe(robeId)

      const { state: after } = await act({ type: "unequip", heroId: "warrior", slot: "armor" })
      expect(after.heroEquipment.warrior?.armor).toBeUndefined()
      expect((await itemRow(robeId)).equippedHeroId).toBeNull()
    })
  })

  // Feature 014 T008: a hero's points are derived (level - 1 - ranks); one rank per request.
  describe("rankUpSkillNode", () => {
    // Puts the hero at a level (through its XP) and, optionally, a tree.
    const setHero = async (
      heroId: string,
      level: number,
      ranks?: Record<string, number>
    ): Promise<void> => {
      const row = await stateRow()
      await testApp.db
        .update(playerStates)
        .set({
          heroProgression: { ...row.heroProgression, [heroId]: { xp: xpForLevel(level) } },
          skillTree: ranks ? { ...row.skillTree, [heroId]: ranks } : row.skillTree,
        })
        .where(eq(playerStates.accountId, session.accountId))
    }

    const rankUp = (heroId: string, nodeId: string) =>
      ({ type: "rankUpSkillNode", heroId, nodeId }) as const

    it("adds one rank, derives the points and writes a skill_node entry without deltas", async () => {
      await setHero("warrior", 6)
      const requestId = randomUUID()

      const { state, result } = await act(rankUp("warrior", "vitality"), { requestId })

      expect(result).toEqual({ kind: "ok" })
      expect(state.skillTree).toEqual({ warrior: { vitality: 1 } })
      expect(state.heroProgression.warrior.passivePoints).toBe(4)
      const entry = (await ledgerOf()).find((row) => row.reason === "skill_node")
      expect(entry).toMatchObject({
        passivePointsDelta: 0,
        goldDelta: 0,
        diamondsDelta: 0,
        requestId,
        details: { heroId: "warrior", nodeId: "vitality", rank: 1 },
      })
    })

    it("ranks a child once its parent is at max rank, and a node again up to its max", async () => {
      await setHero("warrior", 8, { vitality: 4 })

      await act(rankUp("warrior", "strength"))
      const { state } = await act(rankUp("warrior", "strength"))

      expect(state.skillTree.warrior).toEqual({ vitality: 4, strength: 2 })
      expect(state.heroProgression.warrior.passivePoints).toBe(1)
    })

    it("lets the Mage take Guard while the Warrior has Might, each on its own points", async () => {
      await setHero("warrior", 8, { vitality: 4, strength: 1 })
      await setHero("mage", 7, { vitality: 4 })

      const { state } = await act(rankUp("mage", "toughness"))

      expect(state.skillTree).toEqual({
        warrior: { vitality: 4, strength: 1 },
        mage: { vitality: 4, toughness: 1 },
      })
      expect(state.heroProgression.mage.passivePoints).toBe(1)
      // Ranking one hero never changes another hero's points: 8 - 1 - 5 = 2.
      expect(state.heroProgression.warrior.passivePoints).toBe(2)
    })

    it("refuses an unknown node and an unknown hero with 400 INVALID_ACTION", async () => {
      await setHero("warrior", 6)

      await expectRefused(rankUp("warrior", "nope"), 400, "INVALID_ACTION")
      await expectRefused(rankUp("necromancer", "vitality"), 400, "INVALID_ACTION")
    })

    it("refuses a node at max rank with 409 NODE_MAXED", async () => {
      await setHero("warrior", 10, { vitality: 4 })

      await expectRefused(rankUp("warrior", "vitality"), 409, "NODE_MAXED")

      expect((await stateRow()).skillTree).toEqual({ warrior: { vitality: 4 } })
    })

    it("refuses the other side of a fork, even deep down, with 409 NODE_FORK_LOCKED", async () => {
      await setHero("warrior", 50, { vitality: 4, strength: 1 })

      await expectRefused(rankUp("warrior", "toughness"), 409, "NODE_FORK_LOCKED")
      // Colossus sits deep under Guard: the lock reports the fork, not the missing parent.
      await expectRefused(rankUp("warrior", "colossus"), 409, "NODE_FORK_LOCKED")

      expect((await stateRow()).skillTree).toEqual({ warrior: { vitality: 4, strength: 1 } })
    })

    it("refuses a node whose parent is not at max rank with 409 NODE_LOCKED", async () => {
      await setHero("warrior", 10, { vitality: 3 })

      await expectRefused(rankUp("warrior", "strength"), 409, "NODE_LOCKED")

      expect((await stateRow()).skillTree).toEqual({ warrior: { vitality: 3 } })
    })

    it("refuses with 409 NOT_ENOUGH_POINTS when the hero has no unspent point", async () => {
      await expectRefused(rankUp("warrior", "vitality"), 409, "NOT_ENOUGH_POINTS")
      await setHero("warrior", 3, { vitality: 2 })
      await expectRefused(rankUp("warrior", "vitality"), 409, "NOT_ENOUGH_POINTS")

      expect((await stateRow()).skillTree).toEqual({ warrior: { vitality: 2 } })
    })

    it("a refusal leaves no ledger entry", async () => {
      await setHero("warrior", 10, { vitality: 3 })
      const entriesBefore = await ledgerOf()

      await expectRefused(rankUp("warrior", "strength"), 409, "NODE_LOCKED")

      expect(await ledgerOf()).toHaveLength(entriesBefore.length)
    })

    it("returns the stored answer of a repeated request and ranks once", async () => {
      await setHero("warrior", 6)
      const requestId = randomUUID()

      const first = await act(rankUp("warrior", "vitality"), { requestId })
      const second = await act(rankUp("warrior", "vitality"), { requestId })

      expect(second.result).toEqual(first.result)
      expect(second.state).toEqual(first.state)
      expect((await stateRow()).skillTree).toEqual({ warrior: { vitality: 1 } })
      expect((await ledgerOf()).filter((row) => row.reason === "skill_node")).toHaveLength(1)
    })
  })

  // Feature 010 T006: the per-level table (gold, diamonds, rare scrolls) and two rolls per attempt
  // (success, then level drop) replace the diamond-only brackets and the single roll. The bracket-era
  // cases below are rewritten against the table; the rolls are scripted as [successRoll, dropRoll].
  describe("upgradeItem", () => {
    it("succeeds at +0 -> +1 with 70 gold and writes the three deltas to the ledger", async () => {
      const [swordId] = await grant({
        gold: 70,
        materials: { scroll_low: 1 },
        items: [{ baseId: "dex_sword", rarity: "common", level: 0 }],
      })
      scriptedRolls = [0.99, 0.99]
      const requestId = randomUUID()

      const { state, result } = await act(
        { type: "upgradeItem", itemId: toItemId(swordId) },
        { requestId }
      )

      expect(result).toEqual({
        kind: "upgrade",
        success: true,
        previousLevel: 0,
        newLevel: 1,
        leveledDown: false,
        spent: { gold: 70, diamonds: 0, scrolls: 1, scrollMaterial: "scroll_low" },
      })
      expect(state.gold).toBe(0)
      expect(state.inventory.find((item) => item.id === swordId)).toMatchObject({
        level: 1,
        investedDiamonds: 0,
      })
      const upgrades = (await ledgerOf()).filter((row) => row.reason === "upgrade")
      expect(upgrades).toHaveLength(1)
      expect(upgrades[0]).toMatchObject({
        goldDelta: -70,
        diamondsDelta: 0,
        materialDeltas: { scroll_low: -1 },
        itemId: swordId,
        itemChange: "upgraded",
        requestId,
        details: { fromLevel: 0, toLevel: 1, successRoll: 0.99, dropRoll: 0.99 },
      })
    })

    it("keeps the level of a +4 item on a failure and spends the gold", async () => {
      const [swordId] = await grant({
        gold: 500,
        materials: { scroll_medium: 1 },
        items: [{ baseId: "dex_sword", rarity: "rare", level: 4 }],
      })
      scriptedRolls = [0.95, 0.0]

      const { state, result } = await act({ type: "upgradeItem", itemId: toItemId(swordId) })

      expect(result).toEqual({
        kind: "upgrade",
        success: false,
        previousLevel: 4,
        newLevel: 4,
        leveledDown: false,
        spent: { gold: 420, diamonds: 0, scrolls: 1, scrollMaterial: "scroll_medium" },
      })
      expect(state.gold).toBe(80)
      expect(state.inventory.find((item) => item.id === swordId)).toMatchObject({ level: 4 })
      const entry = (await ledgerOf()).find((row) => row.reason === "upgrade")
      expect(entry).toMatchObject({
        goldDelta: -420,
        materialDeltas: { scroll_medium: -1 },
        itemChange: "upgrade_failed",
      })
    })

    it("succeeds when the success roll is below the chance and invests the diamonds", async () => {
      const [swordId] = await grant({
        gold: 1000,
        diamonds: 10,
        materials: { scroll_medium: 2 },
        items: [{ baseId: "dex_sword", rarity: "rare", level: 6 }],
      })
      scriptedRolls = [0.5, 0.0]

      const { state, result } = await act({ type: "upgradeItem", itemId: toItemId(swordId) })

      expect(result).toMatchObject({
        kind: "upgrade",
        success: true,
        previousLevel: 6,
        newLevel: 7,
        spent: { gold: 700, diamonds: 4, scrolls: 2, scrollMaterial: "scroll_medium" },
      })
      expect(state.gold).toBe(300)
      expect(state.diamonds).toBe(6)
      expect(state.inventory.find((item) => item.id === swordId)).toMatchObject({
        level: 7,
        investedDiamonds: 4,
      })
    })

    it("keeps the level of a +6 item on a failure (no level drop for targets up to +7)", async () => {
      const [swordId] = await grant({
        gold: 600,
        diamonds: 2,
        materials: { scroll_medium: 2 },
        items: [{ baseId: "dex_sword", rarity: "rare", level: 5 }],
      })
      scriptedRolls = [0.7, 0.0]

      const { state, result } = await act({ type: "upgradeItem", itemId: toItemId(swordId) })

      expect(result).toMatchObject({ success: false, newLevel: 5, leveledDown: false })
      expect(state.gold).toBe(40)
      expect(state.diamonds).toBe(0)
      expect(state.inventory.find((item) => item.id === swordId)).toMatchObject({
        level: 5,
        investedDiamonds: 2,
      })
    })

    it("drops a +9 item to +8 when the +10 attempt fails and the drop roll is below 25%", async () => {
      const [swordId] = await grant({
        gold: 1400,
        diamonds: 11,
        materials: { scroll_high: 2 },
        items: [{ baseId: "dex_sword", rarity: "epic", level: 9 }],
      })
      scriptedRolls = [0.95, 0.1]
      const requestId = randomUUID()

      const { state, result } = await act(
        { type: "upgradeItem", itemId: toItemId(swordId) },
        { requestId }
      )

      expect(result).toEqual({
        kind: "upgrade",
        success: false,
        previousLevel: 9,
        newLevel: 8,
        leveledDown: true,
        spent: { gold: 1400, diamonds: 11, scrolls: 2, scrollMaterial: "scroll_high" },
      })
      expect(state.inventory.find((item) => item.id === swordId)).toMatchObject({
        level: 8,
        investedDiamonds: 11,
      })
      const entry = (await ledgerOf()).find((row) => row.reason === "upgrade")
      expect(entry).toMatchObject({
        goldDelta: -1400,
        diamondsDelta: -11,
        materialDeltas: { scroll_high: -2 },
        itemChange: "downgraded",
        details: { fromLevel: 9, toLevel: 8, successRoll: 0.95, dropRoll: 0.1 },
      })
    })

    it("keeps a +9 item at +9 when the failure's drop roll is 0.9", async () => {
      const [swordId] = await grant({
        gold: 1400,
        diamonds: 11,
        materials: { scroll_high: 2 },
        items: [{ baseId: "dex_sword", rarity: "epic", level: 9 }],
      })
      scriptedRolls = [0.95, 0.9]

      const { result } = await act({ type: "upgradeItem", itemId: toItemId(swordId) })

      expect(result).toMatchObject({ success: false, newLevel: 9, leveledDown: false })
      const entry = (await ledgerOf()).find((row) => row.reason === "upgrade")
      expect(entry).toMatchObject({ itemChange: "upgrade_failed" })
    })

    it("charges gold, diamonds and three scrolls of the item's rank for +10 -> +11", async () => {
      const [swordId] = await grant({
        gold: 1750,
        diamonds: 14,
        materials: { scroll_high: 3 },
        items: [{ baseId: "dex_sword", rarity: "epic", level: 10 }],
      })
      scriptedRolls = [0.1, 0.9]

      const { state, result } = await act({ type: "upgradeItem", itemId: toItemId(swordId) })

      expect(result).toMatchObject({
        success: true,
        newLevel: 11,
        spent: { gold: 1750, diamonds: 14, scrolls: 3, scrollMaterial: "scroll_high" },
      })
      expect(state.gold).toBe(0)
      expect(state.diamonds).toBe(0)
      expect(state.materials).toEqual({})
      const entry = (await ledgerOf()).find((row) => row.reason === "upgrade")
      expect(entry).toMatchObject({
        goldDelta: -1750,
        diamondsDelta: -14,
        materialDeltas: { scroll_high: -3 },
      })
    })

    // Feature 012 FR-002: only the item's own scroll rank is accepted and spent (3 at +10 -> +11).
    it("refuses a rare +10 item with a Low scroll only, and writes nothing", async () => {
      const [swordId] = await grant({
        gold: 1750,
        diamonds: 14,
        materials: { scroll_low: 3 },
        items: [{ baseId: "dex_sword", rarity: "rare", level: 10 }],
      })
      scriptedRolls = [0.1, 0.1]
      const entriesBefore = await ledgerOf()

      await expectRefused({ type: "upgradeItem", itemId: swordId }, 409, "NOT_ENOUGH_SCROLLS")

      expect(scriptedRolls).toEqual([0.1, 0.1])
      expect(await materialsOf(testApp.db, session.accountId)).toEqual({ scroll_low: 3 })
      expect(await stateRow()).toMatchObject({ gold: 1750, diamonds: 14 })
      expect(await ledgerOf()).toHaveLength(entriesBefore.length)
    })

    it("spends exactly three Medium scrolls for a rare +10 item and leaves the Low scroll", async () => {
      const [swordId] = await grant({
        gold: 1750,
        diamonds: 14,
        materials: { scroll_low: 1, scroll_medium: 3 },
        items: [{ baseId: "dex_sword", rarity: "rare", level: 10 }],
      })
      scriptedRolls = [0.1, 0.9]

      const { state, result } = await act({ type: "upgradeItem", itemId: toItemId(swordId) })

      expect(result).toMatchObject({
        spent: { gold: 1750, diamonds: 14, scrolls: 3, scrollMaterial: "scroll_medium" },
      })
      expect(state.materials).toEqual({ scroll_low: 1 })
      const entry = (await ledgerOf()).find((row) => row.reason === "upgrade")
      expect(entry?.materialDeltas).toEqual({ scroll_medium: -3 })
    })

    // Feature 012 T008 (FR-002, FR-003, SC-001): guarding. Every rarity and level pays exactly the
    // table's count of its own rank, and one fewer is refused with nothing changed.
    describe("ranked scroll costs", () => {
      const RANK_BY_RARITY = {
        common: "scroll_low",
        uncommon: "scroll_low",
        rare: "scroll_medium",
        epic: "scroll_high",
        legendary: "scroll_highest",
      } as const
      const ALL_RANKS = ["scroll_low", "scroll_medium", "scroll_high", "scroll_highest"] as const
      const COST_BY_LEVEL = (level: number): number => (level < 5 ? 1 : level < 10 ? 2 : 3)
      const CASES = (Object.keys(RANK_BY_RARITY) as (keyof typeof RANK_BY_RARITY)[]).flatMap(
        (rarity) => [0, 4, 5, 9, 10, 14].map((level) => [rarity, level] as const)
      )

      it.each(CASES)(
        "a %s item at +%i spends exactly its own rank and nothing else",
        async (rarity, level) => {
          const need = COST_BY_LEVEL(level)
          const bystanders = Object.fromEntries(ALL_RANKS.map((rank) => [rank, 1]))
          const [itemId] = await grant({
            gold: 1_000_000,
            diamonds: 10_000,
            materials: { ...bystanders, [RANK_BY_RARITY[rarity]]: need + 1 },
            items: [{ baseId: "dex_sword", rarity, level }],
          })
          scriptedRolls = [0.5, 0.5]

          const { state, result } = await act({ type: "upgradeItem", itemId: toItemId(itemId) })

          expect(result).toMatchObject({
            spent: { scrolls: need, scrollMaterial: RANK_BY_RARITY[rarity] },
          })
          expect(state.materials).toEqual({ ...bystanders, [RANK_BY_RARITY[rarity]]: 1 })
          const entry = (await ledgerOf()).find((row) => row.reason === "upgrade")
          expect(entry?.materialDeltas).toEqual({ [RANK_BY_RARITY[rarity]]: -need })
        }
      )

      it.each(CASES)(
        "a %s item at +%i with one scroll fewer than needed is refused and nothing changes",
        async (rarity, level) => {
          const need = COST_BY_LEVEL(level)
          const [itemId] = await grant({
            gold: 1_000_000,
            diamonds: 10_000,
            materials: { [RANK_BY_RARITY[rarity]]: need - 1 },
            items: [{ baseId: "dex_sword", rarity, level }],
          })
          scriptedRolls = [0.5, 0.5]
          const entriesBefore = await ledgerOf()
          const stateBefore = await stateRow()
          const materialsBefore = await materialsOf(testApp.db, session.accountId)

          await expectRefused({ type: "upgradeItem", itemId }, 409, "NOT_ENOUGH_SCROLLS")

          expect(scriptedRolls).toEqual([0.5, 0.5])
          expect(await stateRow()).toMatchObject({
            gold: stateBefore.gold,
            diamonds: stateBefore.diamonds,
          })
          expect(await materialsOf(testApp.db, session.accountId)).toEqual(materialsBefore)
          expect(await itemRow(itemId)).toMatchObject({ level })
          expect(await ledgerOf()).toHaveLength(entriesBefore.length)
        }
      )

      it("refuses a legendary item with Low, Medium and High scrolls but no Highest (US1 AC3)", async () => {
        const [itemId] = await grant({
          gold: 100_000,
          diamonds: 1_000,
          materials: { scroll_low: 5, scroll_medium: 5, scroll_high: 5 },
          items: [{ baseId: "dex_sword", rarity: "legendary", level: 0 }],
        })

        const refused = await postAction({ type: "upgradeItem", itemId })

        expect(refused.status).toBe(409)
        expect(refused.body).toEqual({
          code: "NOT_ENOUGH_SCROLLS",
          message: "You need 1 Highest scroll.",
        })
      })

      it("spends a Low scroll for both a common and an uncommon item (US1 AC4)", async () => {
        const [commonId, uncommonId] = await grant({
          gold: 1_000,
          materials: { scroll_low: 2 },
          items: [
            { baseId: "dex_sword", rarity: "common", level: 0 },
            { baseId: "dex_bow", rarity: "uncommon", level: 0 },
          ],
        })
        scriptedRolls = [0.5, 0.5, 0.5, 0.5]

        await act({ type: "upgradeItem", itemId: toItemId(commonId) })
        const { state } = await act({ type: "upgradeItem", itemId: toItemId(uncommonId) })

        expect(state.materials).toEqual({})
      })

      it("checks gold first, then diamonds, then scrolls", async () => {
        const [itemId] = await grant({
          items: [{ baseId: "dex_sword", rarity: "rare", level: 5 }],
        })
        await expectRefused({ type: "upgradeItem", itemId }, 409, "NOT_ENOUGH_GOLD")
        await grant({ gold: 560 })
        await expectRefused({ type: "upgradeItem", itemId }, 409, "NOT_ENOUGH_DIAMONDS")
        await grant({ diamonds: 2 })
        await expectRefused({ type: "upgradeItem", itemId }, 409, "NOT_ENOUGH_SCROLLS")
      })

      it("spends once for a repeated requestId (SC-003)", async () => {
        const [itemId] = await grant({
          gold: 100,
          materials: { scroll_low: 3 },
          items: [{ baseId: "dex_sword", rarity: "common", level: 0 }],
        })
        scriptedRolls = [0.5, 0.5]
        const requestId = randomUUID()
        const action: PlayerAction = { type: "upgradeItem", itemId: toItemId(itemId) }

        const first = await act(action, { requestId })
        const repeat = await act(action, { requestId })

        expect(repeat.result).toEqual(first.result)
        expect(repeat.state.materials).toEqual({ scroll_low: 2 })
      })
    })

    it("keeps an equipped item equipped and in the inventory after a failure with a level drop (FR-004)", async () => {
      const [swordId] = await grant({
        gold: 910,
        diamonds: 6,
        materials: { scroll_high: 2 },
        items: [{ baseId: "dex_sword", rarity: "epic", level: 7 }],
      })
      await act({ type: "equip", itemId: toItemId(swordId), heroId: "warrior" })
      scriptedRolls = [0.99, 0.0]

      const { state, result } = await act({ type: "upgradeItem", itemId: toItemId(swordId) })

      expect(result).toMatchObject({ success: false, newLevel: 6, leveledDown: true })
      expect(state.inventory.find((item) => item.id === swordId)).toMatchObject({ level: 6 })
      expect(state.heroEquipment.warrior?.weapon).toBe(swordId)
    })

    it.each([
      ["gold", { gold: 1749, diamonds: 14, materials: { scroll_high: 3 } }, "NOT_ENOUGH_GOLD"],
      [
        "diamonds",
        { gold: 1750, diamonds: 13, materials: { scroll_high: 3 } },
        "NOT_ENOUGH_DIAMONDS",
      ],
      [
        "scrolls",
        { gold: 1750, diamonds: 14, materials: { scroll_high: 2, scroll_low: 5 } },
        "NOT_ENOUGH_SCROLLS",
      ],
    ] as const)(
      "refuses a +11 attempt that is short of %s with 409 %s, draws no roll and writes nothing",
      async (_label, balances, code) => {
        const [swordId] = await grant({
          ...balances,
          items: [{ baseId: "dex_sword", rarity: "epic", level: 10 }],
        })
        scriptedRolls = [0.1, 0.1]
        const entriesBefore = await ledgerOf()
        const stateBefore = await stateRow()
        const materialsBefore = await materialsOf(testApp.db, session.accountId)

        await expectRefused({ type: "upgradeItem", itemId: swordId }, 409, code)

        expect(scriptedRolls).toEqual([0.1, 0.1])
        const stateAfter = await stateRow()
        expect(stateAfter).toMatchObject({
          gold: stateBefore.gold,
          diamonds: stateBefore.diamonds,
        })
        expect(await materialsOf(testApp.db, session.accountId)).toEqual(materialsBefore)
        expect(await itemRow(swordId)).toMatchObject({ level: 10, investedDiamonds: 0 })
        expect(await ledgerOf()).toHaveLength(entriesBefore.length)
      }
    )

    // Feature 008 T014 (FR-007, SC-004): a new item upgrades on the same terms as any other item.
    // The upgrade code is slot-generic, so these tests guard it.
    it.each([
      ["a success", 0.5],
      ["a failure", 0.9],
    ])(
      "charges and rolls leather gloves like a vest of the same rarity and level (%s)",
      async (_label, roll) => {
        const [glovesId, vestId] = await grant({
          gold: 600,
          materials: { scroll_medium: 2 },
          items: [
            { baseId: "leather_gloves", rarity: "rare", level: 3 },
            { baseId: "dex_vest", rarity: "rare", level: 3 },
          ],
        })
        scriptedRolls = [roll, 0.5]
        const gloves = await act({ type: "upgradeItem", itemId: toItemId(glovesId) })
        scriptedRolls = [roll, 0.5]
        const vest = await act({ type: "upgradeItem", itemId: toItemId(vestId) })

        expect(gloves.result).toEqual(vest.result)
        expect(gloves.result).toMatchObject({ kind: "upgrade", success: roll === 0.5 })
        const glovesEntry = (await ledgerOf()).find(
          (row) => row.itemId === glovesId && row.reason === "upgrade"
        )
        const vestEntry = (await ledgerOf()).find(
          (row) => row.itemId === vestId && row.reason === "upgrade"
        )
        expect(glovesEntry).toMatchObject({
          goldDelta: vestEntry?.goldDelta,
          diamondsDelta: vestEntry?.diamondsDelta,
          itemChange: vestEntry?.itemChange,
        })
        expect(glovesEntry?.details).toMatchObject({ successRoll: roll })
      }
    )

    it("shows the new level of a worn helmet in the returned state and keeps it worn", async () => {
      const [helmId] = await grant({
        gold: 70,
        materials: { scroll_low: 1 },
        items: [{ baseId: "plate_helm", rarity: "common", level: 0 }],
      })
      await act({ type: "equip", itemId: toItemId(helmId), heroId: "warrior" })
      scriptedRolls = [0.99, 0.99]

      const { state, result } = await act({ type: "upgradeItem", itemId: toItemId(helmId) })

      expect(result).toMatchObject({ kind: "upgrade", success: true, newLevel: 1 })
      expect(state.inventory.find((item) => item.id === helmId)).toMatchObject({
        slot: "helmet",
        level: 1,
      })
      expect(state.heroEquipment.warrior?.helmet).toBe(helmId)
    })

    it("refuses an item the account does not own with 409 ITEM_NOT_FOUND", async () => {
      await expectRefused({ type: "upgradeItem", itemId: randomUUID() }, 409, "ITEM_NOT_FOUND")
    })

    it("refuses an item at the maximum level with 409 MAX_LEVEL and keeps the balances", async () => {
      const [swordId] = await grant({
        gold: 5000,
        diamonds: 50,
        materials: { scroll_highest: 5 },
        items: [{ baseId: "dex_sword", rarity: "legendary", level: MAX_ITEM_LEVEL }],
      })

      await expectRefused({ type: "upgradeItem", itemId: swordId }, 409, "MAX_LEVEL")

      expect(await stateRow()).toMatchObject({ gold: 5000, diamonds: 50 })
      expect(await materialsOf(testApp.db, session.accountId)).toEqual({ scroll_highest: 5 })
    })
  })

  describe("dismantleItem", () => {
    it("removes the item, pays the refund and writes a dismantle ledger entry", async () => {
      const [swordId] = await grant({
        items: [{ baseId: "dex_sword", rarity: "rare", level: 2 }],
      })
      await testApp.db.update(items).set({ investedDiamonds: 6 }).where(eq(items.id, swordId))
      const refund = computeDismantleRefund("rare", 2, 6)
      const requestId = randomUUID()

      const { state, result } = await act(
        { type: "dismantleItem", itemId: toItemId(swordId) },
        { requestId }
      )

      expect(result).toEqual({ kind: "dismantle", refund })
      expect(refund.diamonds).toBe(4)
      expect(state.gold).toBe(refund.gold)
      expect(state.diamonds).toBe(refund.diamonds)
      expect(state.inventory).toEqual([])
      expect(await itemRow(swordId)).toBeUndefined()
      const entry = (await ledgerOf()).find((row) => row.reason === "dismantle")
      expect(entry).toMatchObject({
        goldDelta: refund.gold,
        diamondsDelta: refund.diamonds,
        itemId: swordId,
        itemChange: "dismantled",
        requestId,
        details: { baseId: "dex_sword", rarity: "rare", level: 2 },
      })
    })

    // Feature 008 T014 (FR-007, SC-004): the refund of a new item is the one of any item of its
    // rarity and level. Guarding: the dismantle code is slot-generic.
    it("refunds plate greaves exactly computeDismantleRefund and records it in the ledger", async () => {
      const [greavesId] = await grant({
        items: [{ baseId: "plate_greaves", rarity: "rare", level: 2 }],
      })
      await testApp.db.update(items).set({ investedDiamonds: 6 }).where(eq(items.id, greavesId))
      const refund = computeDismantleRefund("rare", 2, 6)

      const { state, result } = await act({ type: "dismantleItem", itemId: toItemId(greavesId) })

      expect(result).toEqual({ kind: "dismantle", refund })
      expect(state.gold).toBe(refund.gold)
      expect(state.diamonds).toBe(refund.diamonds)
      expect(state.inventory).toEqual([])
      const entry = (await ledgerOf()).find((row) => row.reason === "dismantle")
      expect(entry).toMatchObject({
        goldDelta: refund.gold,
        diamondsDelta: refund.diamonds,
        itemId: greavesId,
        itemChange: "dismantled",
        details: { baseId: "plate_greaves", rarity: "rare", level: 2 },
      })
    })

    // FR-019a (feature 011) removed the dismantle scroll chance: no roll is drawn, whatever the
    // item, and the refund is gold and diamonds only. (010's scroll tests were rewritten here.)
    it("draws no roll and grants no scroll for a +9 legendary item", async () => {
      const [swordId] = await grant({
        items: [{ baseId: "dex_sword", rarity: "legendary", level: 9 }],
      })
      scriptedRolls = [0.1]
      const refund = computeDismantleRefund("legendary", 9, 0)

      const { state, result } = await act({ type: "dismantleItem", itemId: toItemId(swordId) })

      expect(result).toEqual({ kind: "dismantle", refund })
      expect(Object.keys(refund).sort()).toEqual(["diamonds", "gold"])
      expect(state.materials).toEqual({})
      expect(scriptedRolls).toEqual([0.1])
      const entry = (await ledgerOf()).find((row) => row.reason === "dismantle")
      expect(entry).toMatchObject({ materialDeltas: {}, goldDelta: refund.gold })
      expect(entry?.details).not.toHaveProperty("scrollRoll")
    })

    it("draws no roll when dismantling a +3 common item", async () => {
      const [swordId] = await grant({
        items: [{ baseId: "dex_sword", rarity: "common", level: 3 }],
      })
      scriptedRolls = [0.1]

      const { result } = await act({ type: "dismantleItem", itemId: toItemId(swordId) })

      expect(result).toMatchObject({ kind: "dismantle" })
      expect(scriptedRolls).toEqual([0.1])
      const entry = (await ledgerOf()).find((row) => row.reason === "dismantle")
      expect(entry?.details).not.toHaveProperty("scrollRoll")
      expect(entry?.details).not.toHaveProperty("options")
    })

    it("records the options of an enhanced item in the ledger details and grants nothing for them", async () => {
      const options = [
        { kind: "atkPct", value: 7 },
        { kind: "lifesteal", value: 0.8 },
      ] as const
      const [swordId] = await grant({
        items: [{ baseId: "dex_sword", rarity: "rare", level: 2, options: [...options] }],
      })
      const refund = computeDismantleRefund("rare", 2, 0)

      const { state } = await act({ type: "dismantleItem", itemId: toItemId(swordId) })

      expect(state.gold).toBe(refund.gold)
      expect(state.materials).toEqual({})
      const entry = (await ledgerOf()).find((row) => row.reason === "dismantle")
      expect(entry).toMatchObject({
        details: { baseId: "dex_sword", rarity: "rare", level: 2, options },
        materialDeltas: {},
      })
    })

    it("unequips a dismantled item that a hero wears", async () => {
      const [swordId] = await grant({ items: [{ baseId: "dex_sword", rarity: "common" }] })
      await act({ type: "equip", itemId: toItemId(swordId), heroId: "warrior" })

      const { state } = await act({ type: "dismantleItem", itemId: toItemId(swordId) })

      expect(state.heroEquipment.warrior?.weapon).toBeUndefined()
      expect(state.inventory).toEqual([])
    })

    it("refuses an item that is gone with 409 ITEM_NOT_FOUND", async () => {
      const [swordId] = await grant({ items: [{ baseId: "dex_sword", rarity: "common" }] })
      await act({ type: "dismantleItem", itemId: toItemId(swordId) })

      await expectRefused({ type: "dismantleItem", itemId: swordId }, 409, "ITEM_NOT_FOUND")
    })

    it("refuses another account's item with 409 ITEM_NOT_FOUND", async () => {
      const other = await newSession()
      const [foreignItemId] = await grant(
        { items: [{ baseId: "dex_sword", rarity: "common" }] },
        other
      )

      await expectRefused({ type: "dismantleItem", itemId: foreignItemId }, 409, "ITEM_NOT_FOUND")

      expect(await itemRow(foreignItemId)).toBeDefined()
    })
  })

  // Feature 011 T024 (FR-013, guarding): options stay with the item through upgrades and hero
  // changes, and are lost with it when it is dismantled.
  describe("options stay with the item", () => {
    const options = [
      { kind: "atkPct", value: 7 },
      { kind: "lifesteal", value: 0.8 },
    ] as const

    const grantEnhanced = async (level: number, baseId = "dex_sword"): Promise<string> => {
      const [swordId] = await grant({
        gold: 100_000,
        diamonds: 1_000,
        materials: { scroll_high: 20 },
        items: [{ baseId, rarity: "epic", level, options: [...options] }],
      })
      return swordId
    }

    it("keeps exactly the same options through a success, a failure and a level drop", async () => {
      const swordId = await grantEnhanced(7)
      const attempts = [
        { rolls: [0.0, 0.99], success: true, leveledDown: false },
        { rolls: [0.99, 0.0], success: false, leveledDown: true },
        { rolls: [0.99, 0.0], success: false, leveledDown: true },
        { rolls: [0.99, 0.99], success: false, leveledDown: false },
      ]

      for (const attempt of attempts) {
        scriptedRolls = [...attempt.rolls]
        const { state, result } = await act({ type: "upgradeItem", itemId: toItemId(swordId) })

        expect(result).toMatchObject({
          success: attempt.success,
          leveledDown: attempt.leveledDown,
        })
        expect(state.inventory.find((item) => item.id === swordId)?.options).toEqual(options)
        expect((await itemRow(swordId)).options).toEqual(options)
      }
    })

    // Feature 031: only jewelry moves between heroes, so the enhanced item is a ring (same checks).
    it("keeps the options on the same row when another hero equips the item, and the new hero's run loadout includes them", async () => {
      const swordId = await grantEnhanced(2, "might_ring")
      const startRun = async (): Promise<{
        runId: string
        loadout: { effects: typeof NO_RUN_EFFECTS }
      }> => {
        const response = await authorized(
          testApp.http.post("/runs").send({
            requestId: randomUUID(),
            stageId: "stage_1",
            difficulty: "normal",
          }),
          session,
          DEVICE_KEY
        )
        expect(response.status, JSON.stringify(response.body)).toBe(201)
        return response.body as { runId: string; loadout: { effects: typeof NO_RUN_EFFECTS } }
      }
      const abandon = async (runId: string): Promise<void> => {
        const response = await authorized(
          testApp.http.post(`/runs/${runId}/abandon`).send({ requestId: randomUUID() }),
          session,
          DEVICE_KEY
        )
        expect(response.status, JSON.stringify(response.body)).toBe(200)
      }

      await act({ type: "equip", itemId: toItemId(swordId), heroId: "warrior" })
      await act({ type: "selectHero", heroId: "mage" })
      const withoutItem = await startRun()
      expect(withoutItem.loadout.effects.lifesteal).toBe(0)
      await abandon(withoutItem.runId)
      const rowsBefore = await testApp.db.select().from(items).where(eq(items.id, swordId))

      const { state } = await act({ type: "equip", itemId: toItemId(swordId), heroId: "mage" })

      expect(state.heroEquipment.mage?.ring).toBe(swordId)
      expect(state.inventory.find((item) => item.id === swordId)?.options).toEqual(options)
      const rowsAfter = await testApp.db.select().from(items).where(eq(items.id, swordId))
      expect(rowsAfter).toHaveLength(1)
      expect(rowsAfter[0].id).toBe(rowsBefore[0].id)
      expect(rowsAfter[0].options).toEqual(options)
      const withItem = await startRun()
      expect(withItem.loadout.effects.lifesteal).toBeCloseTo(0.008, 6)
    })

    it("deletes the item with its options when dismantled and grants no stone of either kind and no scroll", async () => {
      const swordId = await grantEnhanced(9)
      const materialsBefore = await materialsOf(testApp.db, session.accountId)

      const { state, result } = await act({ type: "dismantleItem", itemId: toItemId(swordId) })

      expect(await itemRow(swordId)).toBeUndefined()
      expect(state.inventory.find((item) => item.id === swordId)).toBeUndefined()
      expect(state.materials).toEqual(materialsBefore)
      expect(result).toMatchObject({ kind: "dismantle" })
      const entry = (await ledgerOf()).find((row) => row.reason === "dismantle")
      expect(entry).toMatchObject({ materialDeltas: {} })
    })
  })

  // T068: item ids are matched the same way on every action, whatever the case of the UUID.
  describe("upper-case item ids", () => {
    it("are accepted by equip, upgrade and dismantle", async () => {
      const [swordId, bowId] = await grant({
        gold: 280,
        materials: { scroll_medium: 1 },
        items: [
          { baseId: "dex_sword", rarity: "rare", level: 3 },
          { baseId: "dex_sword", rarity: "common" },
        ],
      })
      scriptedRolls = [0.5, 0.5]

      const equipped = await postAction({
        type: "equip",
        itemId: swordId.toUpperCase(),
        heroId: "warrior",
      })
      expect(equipped.status, JSON.stringify(equipped.body)).toBe(200)
      expect((equipped.body as ActionBody).state.heroEquipment.warrior?.weapon).toBe(swordId)

      const upgraded = await postAction({ type: "upgradeItem", itemId: swordId.toUpperCase() })
      expect(upgraded.status, JSON.stringify(upgraded.body)).toBe(200)
      expect((upgraded.body as ActionBody).result).toMatchObject({ kind: "upgrade", newLevel: 4 })

      const dismantled = await postAction({ type: "dismantleItem", itemId: bowId.toUpperCase() })
      expect(dismantled.status, JSON.stringify(dismantled.body)).toBe(200)
      expect(await itemRow(bowId)).toBeUndefined()
    })
  })

  // T069 (spec Clarifications "newest state wins"): every transaction that changes the player's
  // state increases player_states.version by exactly 1, so the client can order answers.
  describe("state version", () => {
    const versionOf = async (): Promise<number> => Number((await stateRow()).version)

    const SWORD = { baseId: "dex_sword", rarity: "rare" as const, level: 3 }

    const unlockStage2 = () =>
      testApp.db
        .update(playerStates)
        .set({ unlockedStages: [toStageId("stage_1"), STAGE_2] })
        .where(eq(playerStates.accountId, session.accountId))

    it("starts at 0 for a new account and is part of GET /player/state", async () => {
      const response = await getState()

      expect(response.status).toBe(200)
      expect((response.body as PlayerStateDto).version).toBe(0)
    })

    it.each([
      [
        "equip",
        async () => {
          const [swordId] = await grant({ items: [SWORD] })
          return { type: "equip", itemId: toItemId(swordId), heroId: "warrior" } as PlayerAction
        },
      ],
      [
        "unequip",
        async () => {
          const [swordId] = await grant({ items: [SWORD] })
          await act({ type: "equip", itemId: toItemId(swordId), heroId: "warrior" })
          return { type: "unequip", heroId: "warrior", slot: "weapon" } as PlayerAction
        },
      ],
      ["selectHero", async () => ({ type: "selectHero", heroId: "mage" }) as PlayerAction],
      [
        "selectStage",
        async () => {
          await unlockStage2()
          return { type: "selectStage", stageId: STAGE_2 } as PlayerAction
        },
      ],
      [
        "selectDifficulty",
        async () => {
          // Feature 042 (FR-001, research R3): Hard is selectable only on a stage won on Normal.
          await markWon([STAGE_1])
          return { type: "selectDifficulty", difficulty: "hard" } as PlayerAction
        },
      ],
      [
        "rankUpSkillNode",
        async () => {
          await testApp.db
            .update(playerStates)
            .set({ heroProgression: { warrior: { xp: xpForLevel(4) } } })
            .where(eq(playerStates.accountId, session.accountId))
          return {
            type: "rankUpSkillNode",
            heroId: "warrior",
            nodeId: "vitality",
          } as PlayerAction
        },
      ],
      [
        "upgradeItem",
        async () => {
          const [swordId] = await grant({
            gold: 280,
            materials: { scroll_medium: 1 },
            items: [SWORD],
          })
          scriptedRolls = [0.5, 0.5]
          return { type: "upgradeItem", itemId: toItemId(swordId) } as PlayerAction
        },
      ],
      [
        "dismantleItem",
        async () => {
          const [swordId] = await grant({ items: [SWORD] })
          return { type: "dismantleItem", itemId: toItemId(swordId) } as PlayerAction
        },
      ],
    ])("%s increases the version by exactly 1 and returns the new one", async (_name, prepare) => {
      const action = await prepare()
      const before = await versionOf()

      const { state } = await act(action)

      expect(await versionOf()).toBe(before + 1)
      expect(state.version).toBe(before + 1)
    })

    it("counts every action one by one", async () => {
      // Feature 042 (FR-001, research R3): Hard is selectable only on a stage won on Normal.
      await markWon([STAGE_1])
      await act({ type: "selectHero", heroId: "mage" })
      await act({ type: "selectHero", heroId: "archer" })
      const { state } = await act({ type: "selectDifficulty", difficulty: "hard" })

      expect(state.version).toBe(3)
    })

    it("a refusal leaves the version alone", async () => {
      const before = await versionOf()

      await expectRefused({ type: "selectHero", heroId: "necromancer" }, 400, "INVALID_ACTION")
      await expectRefused({ type: "selectStage", stageId: STAGE_2 }, 409, "STAGE_LOCKED")

      expect(await versionOf()).toBe(before)
    })

    it("a repeated requestId leaves the version alone and answers with the same version", async () => {
      const requestId = randomUUID()
      const first = await act({ type: "selectHero", heroId: "mage" }, { requestId })

      const repeat = await act({ type: "selectHero", heroId: "mage" }, { requestId })

      expect(repeat.state.version).toBe(first.state.version)
      expect(await versionOf()).toBe(first.state.version)
    })
  })

  describe("repeated requests (idempotency)", () => {
    it("returns the stored result of a repeated upgrade and charges the cost once (SC-004)", async () => {
      const [swordId] = await grant({
        gold: 300,
        materials: { scroll_medium: 1 },
        items: [{ baseId: "dex_sword", rarity: "rare", level: 3 }],
      })
      scriptedRolls = [0.95, 0.5]
      const requestId = randomUUID()
      const action: PlayerAction = { type: "upgradeItem", itemId: toItemId(swordId) }

      const first = await act(action, { requestId })
      const second = await act(action, { requestId })

      expect(second.result).toEqual(first.result)
      expect(second.state).toEqual(first.state)
      expect(scriptedRolls).toEqual([])
      const upgrades = (await ledgerOf()).filter((row) => row.reason === "upgrade")
      expect(upgrades).toHaveLength(1)
      expect((await stateRow()).gold).toBe(20)
    })

    it("returns the stored result with the current state", async () => {
      const [swordId] = await grant({ items: [{ baseId: "dex_sword", rarity: "common" }] })
      const requestId = randomUUID()
      const dismantle: PlayerAction = { type: "dismantleItem", itemId: toItemId(swordId) }
      const first = await act(dismantle, { requestId })
      await act({ type: "selectHero", heroId: "mage" })

      const repeat = await act(dismantle, { requestId })

      expect(repeat.result).toEqual(first.result)
      expect(repeat.state.selectedHeroId).toBe("mage")
      expect(repeat.state.gold).toBe(first.state.gold)
      expect((await ledgerOf()).filter((row) => row.reason === "dismantle")).toHaveLength(1)
    })

    it("does not store a refusal, so the same request can be sent again", async () => {
      const [swordId] = await grant({
        items: [{ baseId: "dex_sword", rarity: "common", level: 0 }],
      })
      const requestId = randomUUID()
      const action: PlayerAction = { type: "upgradeItem", itemId: toItemId(swordId) }
      const refused = await postAction(action, { requestId })
      expect(refused.status).toBe(409)
      await grant({ gold: 70, materials: { scroll_low: 1 } })
      scriptedRolls = [0.1, 0.1]

      const retried = await act(action, { requestId })

      expect(retried.result).toMatchObject({ kind: "upgrade", success: true })
    })

    it("keeps the request ids of two accounts apart", async () => {
      const other = await newSession()
      const requestId = randomUUID()

      await act({ type: "selectHero", heroId: "mage" }, { requestId })
      const second = await act({ type: "selectHero", heroId: "archer" }, { requestId, who: other })

      expect(second.state.selectedHeroId).toBe("archer")
      expect((await stateRow(other)).selectedHeroId).toBe("archer")
    })

    it("only rows for this account exist after a repeat", async () => {
      const [swordId] = await grant({ items: [{ baseId: "dex_sword", rarity: "common" }] })
      const requestId = randomUUID()
      await act({ type: "dismantleItem", itemId: toItemId(swordId) }, { requestId })
      await act({ type: "dismantleItem", itemId: toItemId(swordId) }, { requestId })

      const dismantled = await testApp.db
        .select()
        .from(ledgerEntries)
        .where(
          and(
            eq(ledgerEntries.accountId, session.accountId),
            eq(ledgerEntries.requestId, requestId)
          )
        )
      expect(dismantled).toHaveLength(1)
    })
  })

  // T073 (FR-010a): the items an active run's claims granted are locked until the run is over.
  describe("items granted by an active run", () => {
    // Actions during a run come from the run's device; any other key is refused with RUN_ACTIVE
    // (FR-014b, T081).
    interface ClaimedItem {
      runId: string
      itemId: string
    }

    // Starts a run for `who` and claims one regular drop, which grants one new item.
    const startRunAndClaim = async (who: TestSession = session): Promise<ClaimedItem> => {
      const started = await authorized(
        testApp.http.post("/runs").send({
          requestId: randomUUID(),
          stageId: "stage_1",
          difficulty: "normal",
        }),
        who,
        DEVICE_KEY
      )
      expect(started.status, JSON.stringify(started.body)).toBe(201)
      const runId = (started.body as { runId: string }).runId
      const claimed = await authorized(
        testApp.http.post(`/runs/${runId}/claims`).send({ kind: "gear", index: 0, stageTimeMs: 0 }),
        who,
        DEVICE_KEY
      )
      expect(claimed.status, JSON.stringify(claimed.body)).toBe(200)
      return { runId, itemId: (claimed.body as { items: { id: string }[] }).items[0].id }
    }

    const lockedIdsOf = async (who: TestSession = session): Promise<string[] | undefined> =>
      ((await getState(who, DEVICE_KEY)).body as PlayerStateDto).activeRunRef?.lockedItemIds

    const lockedActions = (itemId: string): PlayerAction[] => [
      { type: "equip", itemId: toItemId(itemId), heroId: "warrior" },
      { type: "upgradeItem", itemId: toItemId(itemId) },
      { type: "dismantleItem", itemId: toItemId(itemId) },
    ]

    it("lists the granted item in activeRunRef.lockedItemIds", async () => {
      const { itemId } = await startRunAndClaim()

      expect(await lockedIdsOf()).toEqual([itemId])
    })

    it("lists nothing for a run that has claimed nothing", async () => {
      await authorized(
        testApp.http.post("/runs").send({
          requestId: randomUUID(),
          stageId: "stage_1",
          difficulty: "normal",
        }),
        session,
        DEVICE_KEY
      )

      expect(await lockedIdsOf()).toEqual([])
    })

    it("refuses equip, upgrade and dismantle of the item with ITEM_IN_RUN and changes nothing", async () => {
      const { itemId } = await startRunAndClaim()
      await grant({ diamonds: 5 })
      const before = (await getState(session, DEVICE_KEY)).body as PlayerStateDto
      const ledgerBefore = (await ledgerOf()).length

      for (const action of lockedActions(itemId)) {
        const response = await postAction(action, { deviceKey: DEVICE_KEY })
        expect(response.status, JSON.stringify(action)).toBe(409)
        expect(response.body).toMatchObject({ code: "ITEM_IN_RUN" })
      }

      const after = (await getState(session, DEVICE_KEY)).body as PlayerStateDto
      expect(after.version).toBe(before.version)
      expect(after.inventory).toEqual(before.inventory)
      expect(after.heroEquipment).toEqual(before.heroEquipment)
      expect(after.diamonds).toBe(5)
      expect(await ledgerOf()).toHaveLength(ledgerBefore)
      expect((await itemRow(itemId)).equippedHeroId).toBeNull()
    })

    // Feature 031 (contracts/equip-action.md, check order): "in a run" is answered before the class.
    it("answers ITEM_IN_RUN, not ITEM_WRONG_CLASS, for a run item that is also wrong-class", async () => {
      const { itemId } = await startRunAndClaim()
      await testApp.db
        .update(items)
        .set({ baseId: "dex_bow", slot: "weapon" })
        .where(eq(items.id, itemId))

      const response = await postAction(
        { type: "equip", itemId: toItemId(itemId), heroId: "warrior" },
        { deviceKey: DEVICE_KEY }
      )

      expect(response.status, JSON.stringify(response.body)).toBe(409)
      expect(response.body).toMatchObject({ code: "ITEM_IN_RUN" })
      expect((await itemRow(itemId)).equippedHeroId).toBeNull()
    })

    it("lets the account's other items be equipped, upgraded and dismantled", async () => {
      const { itemId: lockedId } = await startRunAndClaim()
      // The three items share one fake-clock createdAt, so the inventory order is not stable: each
      // item is picked by its id from the grant. The one to equip is a Warrior sword (feature 031).
      const [toEquip, toUpgrade, toDismantle] = await grant({
        gold: 70,
        materials: { scroll_low: 1 },
        items: [
          { baseId: "dex_sword", rarity: "common" },
          { baseId: "dex_bow", rarity: "common" },
          { baseId: "dex_staff", rarity: "common" },
        ],
      })
      scriptedRolls.push(0, 0)
      expect(lockedId).not.toBe(toEquip)

      expect(
        (
          await postAction(
            { type: "equip", itemId: toEquip, heroId: "warrior" },
            { deviceKey: DEVICE_KEY }
          )
        ).status
      ).toBe(200)
      expect(
        (await postAction({ type: "upgradeItem", itemId: toUpgrade }, { deviceKey: DEVICE_KEY }))
          .status
      ).toBe(200)
      expect(
        (
          await postAction(
            { type: "dismantleItem", itemId: toDismantle },
            { deviceKey: DEVICE_KEY }
          )
        ).status
      ).toBe(200)
    })

    it("leaves unequip and the select actions alone", async () => {
      // Feature 042 (FR-001, research R3): Hard is selectable only on a stage won on Normal.
      await markWon([STAGE_1])
      const { itemId } = await startRunAndClaim()

      const responses = await Promise.all([
        postAction(
          { type: "unequip", heroId: "warrior", slot: "weapon" },
          { deviceKey: DEVICE_KEY }
        ),
        postAction({ type: "selectHero", heroId: "mage" }, { deviceKey: DEVICE_KEY }),
        postAction({ type: "selectStage", stageId: "stage_1" }, { deviceKey: DEVICE_KEY }),
        postAction({ type: "selectDifficulty", difficulty: "hard" }, { deviceKey: DEVICE_KEY }),
      ])

      for (const response of responses) expect(response.status).toBe(200)
      expect(await lockedIdsOf()).toEqual([itemId])
    })

    it("does not lock an item of an earlier run that has ended", async () => {
      const first = await startRunAndClaim()
      await authorized(
        testApp.http.post(`/runs/${first.runId}/end`).send({
          requestId: randomUUID(),
          outcome: "death",
          stageTimeMs: 0,
          bossesKilled: 0,
          killGold: 0,
        }),
        session,
        DEVICE_KEY
      )
      const second = await startRunAndClaim()
      expect(second.itemId).not.toBe(first.itemId)

      expect(await lockedIdsOf()).toEqual([second.itemId])
      expect(
        (
          await postAction(
            { type: "dismantleItem", itemId: toItemId(first.itemId) },
            { deviceKey: DEVICE_KEY }
          )
        ).status
      ).toBe(200)
    })

    it("locks nothing of another account's run", async () => {
      const other = await newSession()
      const { itemId } = await startRunAndClaim(other)
      await grant({ items: [{ baseId: "dex_sword", rarity: "common" }] })
      const [ownSword] = ((await getState(session, DEVICE_KEY)).body as PlayerStateDto).inventory

      expect(await lockedIdsOf()).toBeUndefined()
      expect((await postAction({ type: "dismantleItem", itemId: ownSword.id })).status).toBe(200)
      expect(await lockedIdsOf(other)).toEqual([itemId])
    })

    it("does not list an item that no longer exists", async () => {
      // A locked id must always be in the inventory. Only a dev reset can remove a locked item.
      const { itemId } = await startRunAndClaim()
      await testApp.db.transaction(async (tx) => {
        await testApp.app
          .get(LedgerService)
          .record(tx, [
            { accountId: session.accountId, reason: "dev", itemId, itemChange: "removed" },
          ])
        await tx.delete(items).where(eq(items.id, itemId))
      })

      expect(await lockedIdsOf()).toEqual([])
    })

    it("still reports ITEM_NOT_FOUND, not ITEM_IN_RUN, for an item the account doesn't own", async () => {
      await startRunAndClaim()

      const response = await postAction(
        { type: "dismantleItem", itemId: toItemId(randomUUID()) },
        { deviceKey: DEVICE_KEY }
      )

      expect(response.status).toBe(409)
      expect(response.body).toMatchObject({ code: "ITEM_NOT_FOUND" })
    })
  })

  // Feature 007 T081 (FR-014b, research R17): while an account has an active run, only the run's
  // device may change the account.
  describe("one active device while a run is active", () => {
    const DAY_MS = 24 * 3_600_000

    const startRun = async (deviceKey: string = DEVICE_KEY): Promise<string> => {
      const started = await authorized(
        testApp.http.post("/runs").send({
          requestId: randomUUID(),
          stageId: "stage_1",
          difficulty: "normal",
        }),
        session,
        deviceKey
      )
      expect(started.status, JSON.stringify(started.body)).toBe(201)
      return (started.body as { runId: string }).runId
    }

    const claimItem = async (runId: string): Promise<string> => {
      const claimed = await authorized(
        testApp.http.post(`/runs/${runId}/claims`).send({ kind: "gear", index: 0, stageTimeMs: 0 }),
        session,
        DEVICE_KEY
      )
      expect(claimed.status, JSON.stringify(claimed.body)).toBe(200)
      return (claimed.body as { items: { id: string }[] }).items[0].id
    }

    // One valid action of each of the 8 types, on items the account owns.
    const allActions = async (): Promise<PlayerAction[]> => {
      const [first, second, third] = await grant({
        gold: 100,
        diamonds: 50,
        items: [
          { baseId: "dex_sword", rarity: "common" },
          { baseId: "dex_bow", rarity: "common" },
          { baseId: "dex_staff", rarity: "common" },
        ],
      })
      await testApp.db
        .update(playerStates)
        .set({ heroProgression: { warrior: { xp: xpForLevel(4) } } })
        .where(eq(playerStates.accountId, session.accountId))
      // Feature 042 (FR-001, research R3): Hard is selectable only on a stage won on Normal.
      await markWon([STAGE_1])
      // By id, not by inventory position: the grant shares one createdAt, so the order is random.
      return [
        { type: "equip", itemId: toItemId(first), heroId: "warrior" },
        { type: "unequip", heroId: "warrior", slot: "weapon" },
        { type: "selectHero", heroId: "mage" },
        { type: "selectStage", stageId: toStageId("stage_1") },
        { type: "selectDifficulty", difficulty: "hard" },
        { type: "rankUpSkillNode", heroId: "warrior", nodeId: "vitality" },
        { type: "upgradeItem", itemId: toItemId(second) },
        { type: "dismantleItem", itemId: toItemId(third) },
      ]
    }

    const snapshot = async () => ({
      state: (await getState(session, DEVICE_KEY)).body as PlayerStateDto,
      ledger: (await ledgerOf()).length,
    })

    const expectRunActive = (
      response: Test extends PromiseLike<infer R> ? R : never,
      runId: string
    ) => {
      expect(response.status, JSON.stringify(response.body)).toBe(409)
      expect(response.body).toMatchObject({
        code: "RUN_ACTIVE",
        details: { runId, sameDevice: false },
      })
    }

    it("refuses every action from another device key with RUN_ACTIVE and changes nothing", async () => {
      const actions = await allActions()
      const runId = await startRun()
      const before = await snapshot()

      for (const action of actions) {
        expectRunActive(await postAction(action, { deviceKey: OTHER_DEVICE_KEY }), runId)
      }

      const after = await snapshot()
      expect(after.state).toEqual(before.state)
      expect(after.ledger).toBe(before.ledger)
    })

    it("refuses every action with no X-Device-Key with RUN_ACTIVE and changes nothing", async () => {
      const actions = await allActions()
      const runId = await startRun()
      const before = await snapshot()

      for (const action of actions) expectRunActive(await postAction(action), runId)

      const after = await snapshot()
      expect(after.state).toEqual(before.state)
      expect(after.ledger).toBe(before.ledger)
    })

    it("runs the device check before the action's own checks", async () => {
      const runId = await startRun()

      // Not enough diamonds (the item exists), an unknown item and an unknown hero.
      await grant({ items: [{ baseId: "dex_sword", rarity: "common" }] })
      const [sword] = ((await getState(session, DEVICE_KEY)).body as PlayerStateDto).inventory
      expectRunActive(
        await postAction(
          { type: "upgradeItem", itemId: sword.id },
          { deviceKey: OTHER_DEVICE_KEY }
        ),
        runId
      )
      expectRunActive(
        await postAction(
          { type: "upgradeItem", itemId: toItemId(randomUUID()) },
          { deviceKey: OTHER_DEVICE_KEY }
        ),
        runId
      )
      expectRunActive(
        await postAction(
          { type: "dismantleItem", itemId: toItemId(randomUUID()) },
          { deviceKey: OTHER_DEVICE_KEY }
        ),
        runId
      )
    })

    it("lets the run's own device act, and ITEM_IN_RUN still applies to the run's items", async () => {
      const runId = await startRun()
      const itemId = await claimItem(runId)

      const allowed = await postAction(
        { type: "selectHero", heroId: "mage" },
        { deviceKey: DEVICE_KEY }
      )
      const locked = await postAction(
        { type: "dismantleItem", itemId: toItemId(itemId) },
        { deviceKey: DEVICE_KEY }
      )

      expect(allowed.status, JSON.stringify(allowed.body)).toBe(200)
      expect(locked.status).toBe(409)
      expect(locked.body).toMatchObject({ code: "ITEM_IN_RUN" })
    })

    it("lets the run's own device send every action type without RUN_ACTIVE", async () => {
      const actions = await allActions()
      await startRun()

      for (const action of actions) {
        const response = await postAction(action, { deviceKey: DEVICE_KEY })
        expect(response.body, JSON.stringify(action)).not.toMatchObject({ code: "RUN_ACTIVE" })
      }
    })

    it("does not store a refusal: the same requestId works from the run's device", async () => {
      const runId = await startRun()
      const requestId = randomUUID()
      const action: PlayerAction = { type: "selectHero", heroId: "mage" }

      expectRunActive(await postAction(action, { requestId, deviceKey: OTHER_DEVICE_KEY }), runId)
      const retry = await postAction(action, { requestId, deviceKey: DEVICE_KEY })

      expect(retry.status, JSON.stringify(retry.body)).toBe(200)
      expect((retry.body as ActionBody).state.selectedHeroId).toBe("mage")
    })

    it("still returns the stored result of a repeated requestId from another device", async () => {
      const requestId = randomUUID()
      const first = await act({ type: "selectHero", heroId: "mage" }, { requestId })
      await startRun()

      const repeat = await postAction(
        { type: "selectHero", heroId: "mage" },
        { requestId, deviceKey: OTHER_DEVICE_KEY }
      )

      expect(repeat.status, JSON.stringify(repeat.body)).toBe(200)
      expect((repeat.body as ActionBody).result).toEqual(first.result)
    })

    it("lets another device abandon the run", async () => {
      const runId = await startRun()

      const abandoned = await authorized(
        testApp.http.post(`/runs/${runId}/abandon`).send({ requestId: randomUUID() }),
        session,
        OTHER_DEVICE_KEY
      )

      expect(abandoned.status, JSON.stringify(abandoned.body)).toBe(200)
    })

    it("lets another device act once the run has ended", async () => {
      const runId = await startRun()
      await authorized(
        testApp.http.post(`/runs/${runId}/end`).send({
          requestId: randomUUID(),
          outcome: "death",
          stageTimeMs: 0,
          bossesKilled: 0,
          killGold: 0,
        }),
        session,
        DEVICE_KEY
      )

      const response = await postAction(
        { type: "selectHero", heroId: "mage" },
        { deviceKey: OTHER_DEVICE_KEY }
      )

      expect(response.status, JSON.stringify(response.body)).toBe(200)
    })

    it("lets another device act once the run was abandoned", async () => {
      const runId = await startRun()
      await authorized(
        testApp.http.post(`/runs/${runId}/abandon`).send({ requestId: randomUUID() }),
        session,
        OTHER_DEVICE_KEY
      )

      const response = await postAction(
        { type: "selectHero", heroId: "mage" },
        { deviceKey: OTHER_DEVICE_KEY }
      )

      expect(response.status, JSON.stringify(response.body)).toBe(200)
    })

    it("lets another device act once the run has expired", async () => {
      const runId = await startRun()
      // The test access token is short-lived; age the run directly instead of moving the clock.
      await testApp.db
        .update(runs)
        .set({ lastActivityAt: new Date(START.getTime() - DAY_MS - 1) })
        .where(eq(runs.id, runId))

      const response = await postAction(
        { type: "selectHero", heroId: "mage" },
        { deviceKey: OTHER_DEVICE_KEY }
      )

      expect(response.status, JSON.stringify(response.body)).toBe(200)
    })
  })

  describe("per-account and per-IP rate limits", () => {
    it("refuses the 121st action of a minute with 429 RATE_LIMITED and Retry-After", async () => {
      // Feature 042 (FR-001, research R3): Hard is selectable only on a stage won on Normal.
      await markWon([STAGE_1])
      for (let attempt = 0; attempt < 120; attempt++) {
        const response = await postAction({ type: "selectDifficulty", difficulty: "hard" })
        expect(response.status).toBe(200)
      }

      const refused = await postAction({ type: "selectDifficulty", difficulty: "hard" })

      expect(refused.status).toBe(429)
      expect(refused.body).toMatchObject({ code: "RATE_LIMITED" })
      expect(Number(refused.headers["retry-after"])).toBeGreaterThan(0)
    })

    it("lets the action limit start again when the minute is over", async () => {
      // Feature 042 (FR-001, research R3): Hard is selectable only on a stage won on Normal.
      await markWon([STAGE_1])
      for (let attempt = 0; attempt < 120; attempt++) {
        await postAction({ type: "selectDifficulty", difficulty: "hard" })
      }
      time.advanceMs(61_000)

      const response = await postAction({ type: "selectDifficulty", difficulty: "hard" })

      expect(response.status).toBe(200)
    })

    it("refuses the 61st state read of a minute with 429 RATE_LIMITED", async () => {
      for (let attempt = 0; attempt < 60; attempt++) {
        expect((await getState()).status).toBe(200)
      }

      const refused = await getState()

      expect(refused.status).toBe(429)
      expect(refused.body).toMatchObject({ code: "RATE_LIMITED" })
      expect(Number(refused.headers["retry-after"])).toBeGreaterThan(0)
    })

    it("counts each account on its own", async () => {
      const other = await newSession()
      for (let attempt = 0; attempt < 60; attempt++) await getState()

      expect((await getState()).status).toBe(429)
      expect((await getState(other)).status).toBe(200)
    })

    it("does not refuse 121 requests from one IP in a minute (the IP backstop is 1,200)", async () => {
      const callers = [session, await newSession(), await newSession()]
      let refused = 0
      for (let round = 0; round < 41; round++) {
        for (const caller of callers) {
          const response = await getState(caller).set("X-Forwarded-For", "10.9.9.9")
          if (response.status !== 200) refused += 1
        }
      }

      expect(refused).toBe(0)
    })
  })
})
