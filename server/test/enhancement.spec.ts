import { randomUUID } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import type { Test } from "supertest"
import { items, ledgerEntries, runClaims } from "../src/db/schema"
import { ROLL_SOURCE } from "../src/player/roll-source"
import { createMovableClock } from "./helpers/fixtures"
import { assertLedgerBalanced, grantForTest, materialsOf } from "./helpers/ledger"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import type { ActionResultDto, ApiErrorCode, PlayerAction, PlayerStateDto } from "@/types/api"
import { toItemId } from "@/types/ids"
import type { ItemOption } from "@/types/item"
import type { MaterialId } from "@/types/material"

// Feature 011 T007 (contracts/player-api.md "enhanceItem", research R9): the server rolls an
// item's options with one Enhancement Stone, refusing before any roll is drawn. T019 adds
// "resetItemOptions": one Purity Stone removes all options, with the same refusal discipline.

const START = new Date("2026-10-21T10:00:00.000Z")
const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"
const OTHER_DEVICE_KEY = "6f1d7a52-3c0b-4a58-8b8e-0d2f4c6a8e10"
const EXISTING_OPTIONS: ItemOption[] = [{ kind: "hpPct", value: 5 }]

interface ActionBody {
  state: PlayerStateDto
  result: ActionResultDto
}

describe("POST /player/actions enhancement (enhanceItem, resetItemOptions)", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>
  let session: TestSession
  // The rolls the next requests will draw, in order. Drawing an unscripted roll fails the test, so
  // a refusal that draws is caught.
  let scriptedRolls: number[]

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
            if (roll === undefined) throw new Error("A roll was drawn but not scripted")
            return roll
          },
        },
      ],
    })
    session = await testApp.createSession("guest")
  })

  afterEach(async () => {
    await assertLedgerBalanced(testApp.db, session.accountId)
    await testApp.close()
  })

  const postAction = (
    action: unknown,
    options: { requestId?: string; deviceKey?: string } = {}
  ): Test => {
    const request = testApp.http
      .post("/player/actions")
      .send({ requestId: options.requestId ?? randomUUID(), action })
      .set("Authorization", `Bearer ${session.accessToken}`)
    if (options.deviceKey !== undefined) request.set("X-Device-Key", options.deviceKey)
    return request
  }

  const enhance = (itemId: string): PlayerAction => ({
    type: "enhanceItem",
    itemId: toItemId(itemId),
  })

  const grant = (spec: Parameters<typeof grantForTest>[2]) =>
    grantForTest(testApp.db, session.accountId, spec, time.clock)

  const ledgerOf = () =>
    testApp.db.select().from(ledgerEntries).where(eq(ledgerEntries.accountId, session.accountId))

  const materialCount = async (material: MaterialId): Promise<number> =>
    (await materialsOf(testApp.db, session.accountId))[material] ?? 0

  const itemRow = async (itemId: string) => {
    const [row] = await testApp.db.select().from(items).where(eq(items.id, itemId))
    return row
  }

  const expectRefusedWithoutTrace = async (
    action: PlayerAction,
    code: ApiErrorCode
  ): Promise<void> => {
    const ledgerBefore = (await ledgerOf()).length
    const stonesBefore = await materialCount("enhancement_stone")
    const purityBefore = await materialCount("purity_stone")
    scriptedRolls = [0.1, 0, 0.5]
    const response = await postAction(action)
    expect(response.status, JSON.stringify(response.body)).toBe(409)
    expect(response.body).toMatchObject({ code })
    expect(scriptedRolls, "a refusal must not draw a roll").toEqual([0.1, 0, 0.5])
    expect(await ledgerOf()).toHaveLength(ledgerBefore)
    expect(await materialCount("enhancement_stone")).toBe(stonesBefore)
    expect(await materialCount("purity_stone")).toBe(purityBefore)
  }

  const reset = (itemId: string): PlayerAction => ({
    type: "resetItemOptions",
    itemId: toItemId(itemId),
  })

  // Starts a run on DEVICE_KEY and makes the given item look like the run's drop, so it is
  // locked until the run ends (lockedItemIds reads the active run's claims).
  const lockByActiveRun = async (itemId: string): Promise<void> => {
    const started = await testApp.http
      .post("/runs")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .set("X-Device-Key", DEVICE_KEY)
      .send({ requestId: randomUUID(), stageId: "stage_1", difficulty: "normal" })
    expect(started.status, JSON.stringify(started.body)).toBe(201)
    const runId = (started.body as { runId: string }).runId
    const claimed = await testApp.http
      .post(`/runs/${runId}/claims`)
      .set("Authorization", `Bearer ${session.accessToken}`)
      .set("X-Device-Key", DEVICE_KEY)
      .send({ kind: "gear", index: 0, stageTimeMs: 0 })
    expect(claimed.status, JSON.stringify(claimed.body)).toBe(200)
    const [claim] = await testApp.db.select().from(runClaims).where(eq(runClaims.runId, runId))
    await testApp.db
      .update(runClaims)
      .set({ granted: { ...claim.granted, itemIds: [itemId] } })
      .where(eq(runClaims.runId, runId))
  }

  it("rolls one option of the first kind at its mid value and spends one stone", async () => {
    const [helmetId] = await grant({
      materials: { enhancement_stone: 2 },
      items: [{ baseId: "plate_helm", rarity: "common" }],
    })
    scriptedRolls = [0.1, 0, 0.5]

    const response = await postAction(enhance(helmetId))

    expect(response.status, JSON.stringify(response.body)).toBe(200)
    const body = response.body as ActionBody
    const expected: ItemOption[] = [{ kind: "atkPct", value: 7 }]
    expect(body.result).toEqual({ kind: "enhance", options: expected })
    expect(body.state.materials.enhancement_stone).toBe(1)
    expect(body.state.inventory.find((item) => item.id === helmetId)?.options).toEqual(expected)
    expect((await itemRow(helmetId)).options).toEqual(expected)
    expect(scriptedRolls).toEqual([])

    const entries = (await ledgerOf()).filter((entry) => entry.reason === "enhance")
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      materialDeltas: { enhancement_stone: -1 },
      goldDelta: 0,
      itemId: helmetId,
      itemChange: "enhanced",
      details: { options: expected, rolls: [0.1, 0, 0.5] },
    })
  })

  describe("refusals draw no roll and write nothing", () => {
    it("refuses an unknown item with ITEM_NOT_FOUND", async () => {
      await grant({ materials: { enhancement_stone: 1 } })

      await expectRefusedWithoutTrace(enhance(randomUUID()), "ITEM_NOT_FOUND")
    })

    it("refuses an amulet and a ring with ITEM_NOT_ENHANCEABLE", async () => {
      const [amuletId, ringId] = await grant({
        materials: { enhancement_stone: 1 },
        items: [
          { baseId: "dex_amulet", rarity: "common" },
          { baseId: "dex_ring", rarity: "common" },
        ],
      })

      await expectRefusedWithoutTrace(enhance(amuletId), "ITEM_NOT_ENHANCEABLE")
      await expectRefusedWithoutTrace(enhance(ringId), "ITEM_NOT_ENHANCEABLE")
    })

    it("refuses an item that has options with ITEM_ALREADY_ENHANCED", async () => {
      const [helmetId] = await grant({
        materials: { enhancement_stone: 1 },
        items: [{ baseId: "plate_helm", rarity: "common", options: EXISTING_OPTIONS }],
      })

      await expectRefusedWithoutTrace(enhance(helmetId), "ITEM_ALREADY_ENHANCED")
      expect((await itemRow(helmetId)).options).toEqual(EXISTING_OPTIONS)
    })

    it("refuses with NOT_ENOUGH_STONES when there is no stone", async () => {
      const [helmetId] = await grant({ items: [{ baseId: "plate_helm", rarity: "common" }] })

      await expectRefusedWithoutTrace(enhance(helmetId), "NOT_ENOUGH_STONES")
      expect((await itemRow(helmetId)).options).toEqual([])
    })

    it("checks enhanceability before the stone count: an amulet with options and 0 stones", async () => {
      const [amuletId] = await grant({
        items: [{ baseId: "dex_amulet", rarity: "common", options: EXISTING_OPTIONS }],
      })

      await expectRefusedWithoutTrace(enhance(amuletId), "ITEM_NOT_ENHANCEABLE")
    })

    it("checks that the item is enhanceable before it already has options", async () => {
      const [ringId] = await grant({
        materials: { enhancement_stone: 1 },
        items: [{ baseId: "dex_ring", rarity: "common", options: EXISTING_OPTIONS }],
      })

      await expectRefusedWithoutTrace(enhance(ringId), "ITEM_NOT_ENHANCEABLE")
    })

    it("refuses the item an active run granted with ITEM_IN_RUN", async () => {
      const started = await testApp.http
        .post("/runs")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .set("X-Device-Key", DEVICE_KEY)
        .send({ requestId: randomUUID(), stageId: "stage_1", difficulty: "normal" })
      expect(started.status, JSON.stringify(started.body)).toBe(201)
      const runId = (started.body as { runId: string }).runId
      const claimed = await testApp.http
        .post(`/runs/${runId}/claims`)
        .set("Authorization", `Bearer ${session.accessToken}`)
        .set("X-Device-Key", DEVICE_KEY)
        .send({ kind: "gear", index: 0, stageTimeMs: 0 })
      expect(claimed.status, JSON.stringify(claimed.body)).toBe(200)
      const lockedId = (claimed.body as { items: { id: string }[] }).items[0].id
      await grant({ materials: { enhancement_stone: 1 } })

      scriptedRolls = [0.1, 0, 0.5]
      const response = await postAction(enhance(lockedId), { deviceKey: DEVICE_KEY })

      expect(response.status, JSON.stringify(response.body)).toBe(409)
      expect(response.body).toMatchObject({ code: "ITEM_IN_RUN" })
      expect(scriptedRolls).toEqual([0.1, 0, 0.5])
      expect(await materialCount("enhancement_stone")).toBe(1)
      expect((await itemRow(lockedId)).options).toEqual([])
    })

    // Review follow-ups from T007 (guarding: the order already holds).
    it("checks the options before the stone count: a helmet with options and 0 stones", async () => {
      const [helmetId] = await grant({
        items: [{ baseId: "plate_helm", rarity: "common", options: EXISTING_OPTIONS }],
      })

      await expectRefusedWithoutTrace(enhance(helmetId), "ITEM_ALREADY_ENHANCED")
    })

    it("checks the run lock before enhanceability: a locked amulet", async () => {
      const [amuletId] = await grant({
        materials: { enhancement_stone: 1 },
        items: [{ baseId: "dex_amulet", rarity: "common" }],
      })
      await lockByActiveRun(amuletId)

      scriptedRolls = [0.1, 0, 0.5]
      const response = await postAction(enhance(amuletId), { deviceKey: DEVICE_KEY })

      expect(response.status, JSON.stringify(response.body)).toBe(409)
      expect(response.body).toMatchObject({ code: "ITEM_IN_RUN" })
      expect(scriptedRolls).toEqual([0.1, 0, 0.5])
    })

    it("refuses from another device while a run is active with RUN_ACTIVE", async () => {
      const [helmetId] = await grant({
        materials: { enhancement_stone: 1 },
        items: [{ baseId: "plate_helm", rarity: "common" }],
      })
      const started = await testApp.http
        .post("/runs")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .set("X-Device-Key", DEVICE_KEY)
        .send({ requestId: randomUUID(), stageId: "stage_1", difficulty: "normal" })
      expect(started.status, JSON.stringify(started.body)).toBe(201)

      scriptedRolls = [0.1, 0, 0.5]
      const response = await postAction(enhance(helmetId), { deviceKey: OTHER_DEVICE_KEY })

      expect(response.status, JSON.stringify(response.body)).toBe(409)
      expect(response.body).toMatchObject({ code: "RUN_ACTIVE" })
      expect(scriptedRolls).toEqual([0.1, 0, 0.5])
      expect(await materialCount("enhancement_stone")).toBe(1)
    })
  })

  it("spends one stone for a repeated requestId and returns the stored result (SC-006)", async () => {
    const [helmetId] = await grant({
      materials: { enhancement_stone: 2 },
      items: [{ baseId: "plate_helm", rarity: "common" }],
    })
    scriptedRolls = [0.1, 0, 0.5]
    const requestId = randomUUID()

    const first = await postAction(enhance(helmetId), { requestId })
    const repeat = await postAction(enhance(helmetId), { requestId })

    expect(first.status).toBe(200)
    expect(repeat.status, JSON.stringify(repeat.body)).toBe(200)
    expect((repeat.body as ActionBody).result).toEqual((first.body as ActionBody).result)
    expect((repeat.body as ActionBody).state.materials.enhancement_stone).toBe(1)
    expect(await materialCount("enhancement_stone")).toBe(1)
    expect((await ledgerOf()).filter((entry) => entry.reason === "enhance")).toHaveLength(1)
  })

  it("keeps an enhanced equipped item equipped", async () => {
    const [helmetId] = await grant({
      materials: { enhancement_stone: 1 },
      items: [{ baseId: "plate_helm", rarity: "common" }],
    })
    const equipped = await postAction({
      type: "equip",
      itemId: toItemId(helmetId),
      heroId: "warrior",
    })
    expect(equipped.status, JSON.stringify(equipped.body)).toBe(200)
    scriptedRolls = [0.1, 0, 0.5]

    const response = await postAction(enhance(helmetId))

    expect(response.status, JSON.stringify(response.body)).toBe(200)
    expect((await itemRow(helmetId)).equippedHeroId).toBe("warrior")
    expect((response.body as ActionBody).state.heroEquipment.warrior?.helmet).toBe(helmetId)
  })

  // Feature 014 T003 (research R2, R4; FR-005, FR-006): drop options are a second, permanent group.
  describe("items with drop options", () => {
    const DROP: ItemOption[] = [
      { kind: "atkPct", value: 6 },
      { kind: "hpPct", value: 9 },
    ]

    it("enhances an item with only drop options, never rolls a kind it has and keeps them", async () => {
      const [helmetId] = await grant({
        materials: { enhancement_stone: 1 },
        items: [{ baseId: "plate_helm", rarity: "common", dropOptions: DROP }],
      })
      // Kind draw 0 would be atkPct; with atkPct and hpPct excluded it is defPct.
      scriptedRolls = [0.1, 0, 0.5]

      const response = await postAction(enhance(helmetId))

      expect(response.status, JSON.stringify(response.body)).toBe(200)
      const body = response.body as ActionBody
      expect(body.result).toEqual({ kind: "enhance", options: [{ kind: "defPct", value: 7 }] })
      const row = await itemRow(helmetId)
      expect(row.options).toEqual([{ kind: "defPct", value: 7 }])
      expect(row.dropOptions).toEqual(DROP)
      expect(body.state.inventory.find((item) => item.id === helmetId)?.dropOptions).toEqual(DROP)
    })

    it("still refuses an item with stone options with ITEM_ALREADY_ENHANCED", async () => {
      const [helmetId] = await grant({
        materials: { enhancement_stone: 1 },
        items: [
          { baseId: "plate_helm", rarity: "common", options: EXISTING_OPTIONS, dropOptions: DROP },
        ],
      })

      await expectRefusedWithoutTrace(enhance(helmetId), "ITEM_ALREADY_ENHANCED")
    })

    it("refuses a reset of an item with only drop options with ITEM_NOT_ENHANCED, spending nothing", async () => {
      const [helmetId] = await grant({
        materials: { purity_stone: 1 },
        items: [{ baseId: "plate_helm", rarity: "common", dropOptions: DROP }],
      })

      await expectRefusedWithoutTrace(reset(helmetId), "ITEM_NOT_ENHANCED")
      expect((await itemRow(helmetId)).dropOptions).toEqual(DROP)
    })

    it("resets only the stone options of an item with both groups", async () => {
      const [helmetId] = await grant({
        materials: { purity_stone: 1 },
        items: [
          { baseId: "plate_helm", rarity: "common", options: EXISTING_OPTIONS, dropOptions: DROP },
        ],
      })

      const response = await postAction(reset(helmetId))

      expect(response.status, JSON.stringify(response.body)).toBe(200)
      const row = await itemRow(helmetId)
      expect(row.options).toEqual([])
      expect(row.dropOptions).toEqual(DROP)
      const entry = (await ledgerOf()).find((candidate) => candidate.reason === "reset_options")
      expect(entry?.details).toEqual({ removed: EXISTING_OPTIONS })
    })

    it("records both groups in the dismantled ledger entry", async () => {
      const [helmetId] = await grant({
        items: [
          { baseId: "plate_helm", rarity: "common", options: EXISTING_OPTIONS, dropOptions: DROP },
        ],
      })

      const response = await postAction({ type: "dismantleItem", itemId: toItemId(helmetId) })

      expect(response.status, JSON.stringify(response.body)).toBe(200)
      const entry = (await ledgerOf()).find((candidate) => candidate.reason === "dismantle")
      expect(entry?.details).toMatchObject({ options: EXISTING_OPTIONS, dropOptions: DROP })
    })
  })

  describe("resetItemOptions", () => {
    const OPTIONS: ItemOption[] = [
      { kind: "atkPct", value: 7 },
      { kind: "lifesteal", value: 1 },
    ]

    it("removes all options for one Purity Stone and writes one ledger entry", async () => {
      const [bootsId] = await grant({
        materials: { purity_stone: 2 },
        items: [{ baseId: "leather_boots", rarity: "common", options: OPTIONS }],
      })

      const response = await postAction(reset(bootsId))

      expect(response.status, JSON.stringify(response.body)).toBe(200)
      const body = response.body as ActionBody
      expect(body.result).toEqual({ kind: "resetOptions" })
      expect(body.state.materials.purity_stone).toBe(1)
      // The item DTO leaves empty options out.
      expect(body.state.inventory.find((item) => item.id === bootsId)?.options ?? []).toEqual([])
      expect((await itemRow(bootsId)).options).toEqual([])
      const entries = (await ledgerOf()).filter((entry) => entry.reason === "reset_options")
      expect(entries).toHaveLength(1)
      expect(entries[0]).toMatchObject({
        materialDeltas: { purity_stone: -1 },
        goldDelta: 0,
        itemId: bootsId,
        itemChange: "options_reset",
        details: { removed: OPTIONS },
      })
    })

    it("lets enhanceItem work on the item again", async () => {
      const [bootsId] = await grant({
        materials: { purity_stone: 1, enhancement_stone: 1 },
        items: [{ baseId: "leather_boots", rarity: "common", options: OPTIONS }],
      })
      expect((await postAction(reset(bootsId))).status).toBe(200)
      scriptedRolls = [0.1, 0, 0.5]

      const response = await postAction(enhance(bootsId))

      expect(response.status, JSON.stringify(response.body)).toBe(200)
      expect((response.body as ActionBody).result).toEqual({
        kind: "enhance",
        options: [{ kind: "atkPct", value: 7 }],
      })
    })

    it("keeps a reset equipped item equipped", async () => {
      const [bootsId] = await grant({
        materials: { purity_stone: 1 },
        // Plate boots: the Warrior wears Plate gear (feature 031).
        items: [{ baseId: "plate_greaves", rarity: "common", options: OPTIONS }],
      })
      const equipped = await postAction({
        type: "equip",
        itemId: toItemId(bootsId),
        heroId: "warrior",
      })
      expect(equipped.status, JSON.stringify(equipped.body)).toBe(200)

      const response = await postAction(reset(bootsId))

      expect(response.status, JSON.stringify(response.body)).toBe(200)
      expect((await itemRow(bootsId)).equippedHeroId).toBe("warrior")
    })

    describe("refusals write nothing, in contract order", () => {
      it("refuses an unknown item with ITEM_NOT_FOUND", async () => {
        await grant({ materials: { purity_stone: 1 } })

        await expectRefusedWithoutTrace(reset(randomUUID()), "ITEM_NOT_FOUND")
      })

      it("refuses an amulet and a ring with ITEM_NOT_ENHANCEABLE", async () => {
        const [amuletId, ringId] = await grant({
          materials: { purity_stone: 1 },
          items: [
            { baseId: "dex_amulet", rarity: "common", options: EXISTING_OPTIONS },
            { baseId: "dex_ring", rarity: "common", options: EXISTING_OPTIONS },
          ],
        })

        await expectRefusedWithoutTrace(reset(amuletId), "ITEM_NOT_ENHANCEABLE")
        await expectRefusedWithoutTrace(reset(ringId), "ITEM_NOT_ENHANCEABLE")
      })

      it("refuses an item without options with ITEM_NOT_ENHANCED", async () => {
        const [bootsId] = await grant({
          materials: { purity_stone: 1 },
          items: [{ baseId: "leather_boots", rarity: "common" }],
        })

        await expectRefusedWithoutTrace(reset(bootsId), "ITEM_NOT_ENHANCED")
      })

      it("refuses with NOT_ENOUGH_PURITY_STONES when there is no Purity Stone", async () => {
        const [bootsId] = await grant({
          materials: { enhancement_stone: 1 },
          items: [{ baseId: "leather_boots", rarity: "common", options: OPTIONS }],
        })

        await expectRefusedWithoutTrace(reset(bootsId), "NOT_ENOUGH_PURITY_STONES")
        expect((await itemRow(bootsId)).options).toEqual(OPTIONS)
      })

      it("checks enhanceability before the options: a ring without options", async () => {
        const [ringId] = await grant({
          materials: { purity_stone: 1 },
          items: [{ baseId: "dex_ring", rarity: "common" }],
        })

        await expectRefusedWithoutTrace(reset(ringId), "ITEM_NOT_ENHANCEABLE")
      })

      it("checks the options before the Purity Stone count: no options and 0 stones", async () => {
        const [bootsId] = await grant({ items: [{ baseId: "leather_boots", rarity: "common" }] })

        await expectRefusedWithoutTrace(reset(bootsId), "ITEM_NOT_ENHANCED")
      })

      it("checks the run lock before enhanceability: a locked amulet", async () => {
        const [amuletId] = await grant({
          materials: { purity_stone: 1 },
          items: [{ baseId: "dex_amulet", rarity: "common", options: EXISTING_OPTIONS }],
        })
        await lockByActiveRun(amuletId)

        const response = await postAction(reset(amuletId), { deviceKey: DEVICE_KEY })

        expect(response.status, JSON.stringify(response.body)).toBe(409)
        expect(response.body).toMatchObject({ code: "ITEM_IN_RUN" })
        expect(await materialCount("purity_stone")).toBe(1)
        expect((await itemRow(amuletId)).options).toEqual(EXISTING_OPTIONS)
      })

      it("refuses an item locked by the active run with ITEM_IN_RUN", async () => {
        const [bootsId] = await grant({
          materials: { purity_stone: 1 },
          items: [{ baseId: "leather_boots", rarity: "common", options: OPTIONS }],
        })
        await lockByActiveRun(bootsId)

        const response = await postAction(reset(bootsId), { deviceKey: DEVICE_KEY })

        expect(response.status, JSON.stringify(response.body)).toBe(409)
        expect(response.body).toMatchObject({ code: "ITEM_IN_RUN" })
        expect((await itemRow(bootsId)).options).toEqual(OPTIONS)
      })

      it("refuses from another device while a run is active with RUN_ACTIVE", async () => {
        const [bootsId] = await grant({
          materials: { purity_stone: 1 },
          items: [{ baseId: "leather_boots", rarity: "common", options: OPTIONS }],
        })
        await lockByActiveRun(randomUUID())

        const response = await postAction(reset(bootsId), { deviceKey: OTHER_DEVICE_KEY })

        expect(response.status, JSON.stringify(response.body)).toBe(409)
        expect(response.body).toMatchObject({ code: "RUN_ACTIVE" })
        expect(await materialCount("purity_stone")).toBe(1)
      })
    })

    it("spends one Purity Stone for a repeated requestId and returns the stored result", async () => {
      const [bootsId] = await grant({
        materials: { purity_stone: 2 },
        items: [{ baseId: "leather_boots", rarity: "common", options: OPTIONS }],
      })
      const requestId = randomUUID()

      const first = await postAction(reset(bootsId), { requestId })
      const repeat = await postAction(reset(bootsId), { requestId })

      expect(first.status).toBe(200)
      expect(repeat.status, JSON.stringify(repeat.body)).toBe(200)
      expect((repeat.body as ActionBody).result).toEqual({ kind: "resetOptions" })
      expect((repeat.body as ActionBody).state.materials.purity_stone).toBe(1)
      expect(await materialCount("purity_stone")).toBe(1)
      expect((await ledgerOf()).filter((entry) => entry.reason === "reset_options")).toHaveLength(1)
    })

    it("rejects a malformed item id with a validation error", async () => {
      const response = await postAction({ type: "resetItemOptions", itemId: "not-a-uuid" })

      expect(response.status).toBe(400)
    })
  })

  it("rejects a malformed item id with a validation error", async () => {
    const response = await postAction({ type: "enhanceItem", itemId: "not-a-uuid" })

    expect(response.status).toBe(400)
  })
})
