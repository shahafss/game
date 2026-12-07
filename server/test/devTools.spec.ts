import { randomUUID } from "node:crypto"
import { asc, eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"
import type { Test } from "supertest"
import { AccessTokensService } from "../src/auth/access-tokens.service"
import { items, ledgerEntries, playerStates, runClaims, runs } from "../src/db/schema"
import { DEV_MAX_AMOUNT } from "../src/dev/dev.dto"
import { assertLedgerBalanced } from "./helpers/ledger"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import { heroLevelFromXp } from "@/data/heroes.config"
import { ITEM_CATALOG } from "@/data/items.catalog"
import type {
  ApiErrorBody,
  PlayerActionResponse,
  PlayerStateDto,
  RunClaimResponse,
  StartRunResponse,
} from "@/types/api"
import { toStageId } from "@/types/ids"

// Feature 007 T051 (contracts/player-api.md "Development only", research R13): the /dev/* routes
// exist only when the app is built with dev tools on, and they keep the ledger append-only.

const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"
const STAGE_1 = toStageId("stage_1")
const STAGE_2 = toStageId("stage_2")
const STAGE_3 = toStageId("stage_3")
const weaponBaseId = Object.keys(ITEM_CATALOG).find((key) => ITEM_CATALOG[key].slot === "weapon")!
const armorBaseId = Object.keys(ITEM_CATALOG).find((key) => ITEM_CATALOG[key].slot === "armor")!
const ringBaseId = Object.keys(ITEM_CATALOG).find((key) => ITEM_CATALOG[key].slot === "ring")!

describe("dev tools", () => {
  let testApp: TestApp
  let session: TestSession

  const open = async (config: Parameters<typeof createTestApp>[0] = {}): Promise<void> => {
    testApp = await createTestApp(config)
    session = await testApp.createSession("guest")
  }

  afterEach(async () => {
    await assertLedgerBalanced(testApp.db, session.accountId)
    await testApp.close()
  })

  const authorized = (request: Test): Test => {
    const { token } = testApp.app.get(AccessTokensService).issue({
      accountId: session.accountId,
      sessionId: session.sessionId,
      kind: "guest",
    })
    return request.set("Authorization", `Bearer ${token}`).set("X-Device-Key", DEVICE_KEY)
  }

  const post = (path: string, body: Record<string, unknown> = {}): Test =>
    authorized(testApp.http.post(path).send(body))

  const getState = async (): Promise<PlayerStateDto> => {
    const response = await authorized(testApp.http.get("/player/state"))
    expect(response.status).toBe(200)
    return response.body as PlayerStateDto
  }

  const startRun = async (dev: boolean): Promise<StartRunResponse> => {
    const response = await post("/runs", {
      requestId: randomUUID(),
      stageId: STAGE_1,
      difficulty: "normal",
      dev,
    })
    expect(response.status, JSON.stringify(response.body)).toBe(201)
    return response.body as StartRunResponse
  }

  const ledgerRows = () =>
    testApp.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.accountId, session.accountId))
      .orderBy(asc(ledgerEntries.id))

  describe("with DEV_TOOLS=1 and NODE_ENV=test", () => {
    const withDevTools = { config: { devTools: true, nodeEnv: "test" } }

    describe("POST /dev/player/grant", () => {
      it("grants currencies, hero XP, items and stage unlocks with ledger rows of reason dev", async () => {
        await open(withDevTools)
        const before = await getState()

        const response = await post("/dev/player/grant", {
          gold: 500,
          diamonds: 40,
          heroXp: { warrior: 2500 },
          items: [
            { baseId: weaponBaseId, rarity: "rare", level: 2 },
            { baseId: armorBaseId, rarity: "epic" },
          ],
          unlockStages: [STAGE_2],
        })

        expect(response.status, JSON.stringify(response.body)).toBe(200)
        const state = response.body as PlayerStateDto
        expect(state.gold).toBe(500)
        expect(state.diamonds).toBe(40)
        expect(state.heroProgression.warrior).toEqual({
          xp: 2500,
          level: heroLevelFromXp(2500),
          passivePoints: heroLevelFromXp(2500) - 1,
          highestClearedStage: 0,
        })
        expect(state.unlockedStages).toContain(STAGE_2)
        expect(state.inventory.map((item) => [item.baseId, item.rarity, item.level])).toEqual([
          [weaponBaseId, "rare", 2],
          [armorBaseId, "epic", 0],
        ])
        expect(state.hasProgress).toBe(true)
        expect(state.version).toBe(before.version + 1)
        expect(await getState()).toEqual(state)

        const devRows = (await ledgerRows()).filter((row) => row.reason === "dev")
        expect(devRows.length).toBeGreaterThan(0)
        expect(devRows.reduce((total, row) => total + row.goldDelta, 0)).toBe(500)
        expect(devRows.reduce((total, row) => total + row.diamondsDelta, 0)).toBe(40)
        expect(devRows.reduce((total, row) => total + row.passivePointsDelta, 0)).toBe(0)
        expect(devRows.filter((row) => row.itemChange === "created")).toHaveLength(2)
      }, 60_000)

      // feature 014: points are derived from hero levels, so the grant has no passivePoints field.
      it("refuses a passivePoints field with 400", async () => {
        await open(withDevTools)

        const response = await post("/dev/player/grant", { passivePoints: 3 })

        expect(response.status).toBe(400)
        expect(((await getState()) as PlayerStateDto).heroProgression).toEqual({})
      })

      // feature 013 (FR-001): unlockStages takes up to 50 ids (was 20)
      it("accepts all 50 stage ids in unlockStages and refuses 51 entries", async () => {
        await open(withDevTools)
        const allStages = Array.from({ length: 50 }, (_, index) => `stage_${index + 1}`)

        const response = await post("/dev/player/grant", { unlockStages: allStages })

        expect(response.status, JSON.stringify(response.body)).toBe(200)
        expect((response.body as PlayerStateDto).unlockedStages).toEqual(allStages)

        const tooMany = await post("/dev/player/grant", { unlockStages: [...allStages, "stage_1"] })
        expect(tooMany.status).toBe(400)
        expect((tooMany.body as ApiErrorBody).code).toBe("VALIDATION_FAILED")
      }, 60_000)

      // Feature 042 (contract C6, research R10): the grant can record Normal wins, which open Hard
      // on those stages, and unlocks them too.
      it("records winStagesOnNormal as Normal wins and unlocks those stages, without duplicates", async () => {
        await open(withDevTools)
        const before = await getState()

        const response = await post("/dev/player/grant", { winStagesOnNormal: [STAGE_1, STAGE_3] })

        expect(response.status, JSON.stringify(response.body)).toBe(200)
        const state = response.body as PlayerStateDto
        expect(state.normalWonStages).toEqual([STAGE_1, STAGE_3])
        // Stage 1 was already unlocked: it is not added twice.
        expect(state.unlockedStages).toEqual([STAGE_1, STAGE_3])
        expect(state.version).toBe(before.version + 1)
        const [row] = await testApp.db
          .select()
          .from(playerStates)
          .where(eq(playerStates.accountId, session.accountId))
        expect(row.normalWonStages).toEqual([STAGE_1, STAGE_3])

        const again = await post("/dev/player/grant", {
          winStagesOnNormal: [STAGE_3, STAGE_2],
          unlockStages: [STAGE_2],
        })

        expect(again.status, JSON.stringify(again.body)).toBe(200)
        const second = again.body as PlayerStateDto
        expect(second.normalWonStages).toEqual([STAGE_1, STAGE_3, STAGE_2])
        expect(second.unlockedStages).toEqual([STAGE_1, STAGE_3, STAGE_2])
      }, 60_000)

      it("opens Hard on a stage won through the grant", async () => {
        await open(withDevTools)
        await post("/dev/player/grant", { winStagesOnNormal: [STAGE_1] })

        const selected = await post("/player/actions", {
          requestId: randomUUID(),
          action: { type: "selectDifficulty", difficulty: "hard" },
        })
        const started = await post("/runs", {
          requestId: randomUUID(),
          stageId: STAGE_1,
          difficulty: "hard",
          dev: true,
        })

        expect(selected.status, JSON.stringify(selected.body)).toBe(200)
        expect(started.status, JSON.stringify(started.body)).toBe(201)
      }, 60_000)

      it("accepts all 50 stage ids in winStagesOnNormal and refuses 51 entries", async () => {
        await open(withDevTools)
        const allStages = Array.from({ length: 50 }, (_, index) => `stage_${index + 1}`)

        const response = await post("/dev/player/grant", { winStagesOnNormal: allStages })

        expect(response.status, JSON.stringify(response.body)).toBe(200)
        expect((response.body as PlayerStateDto).normalWonStages).toEqual(allStages)

        const tooMany = await post("/dev/player/grant", {
          winStagesOnNormal: [...allStages, "stage_1"],
        })
        expect(tooMany.status).toBe(400)
        expect((tooMany.body as ApiErrorBody).code).toBe("VALIDATION_FAILED")
      }, 60_000)

      it("grants materials with one dev ledger entry and accepts item level 15", async () => {
        await open(withDevTools)

        const response = await post("/dev/player/grant", {
          materials: { scroll_high: 5, purity_stone: 2 },
          items: [{ baseId: weaponBaseId, rarity: "rare", level: 15 }],
        })

        expect(response.status, JSON.stringify(response.body)).toBe(200)
        const state = response.body as PlayerStateDto
        expect(state.materials).toEqual({ scroll_high: 5, purity_stone: 2 })
        expect(state.inventory.map((item) => item.level)).toEqual([15])
        const materialRows = (await ledgerRows()).filter(
          (row) => row.reason === "dev" && Object.keys(row.materialDeltas).length > 0
        )
        expect(materialRows).toHaveLength(1)
        expect(materialRows[0].materialDeltas).toEqual({ scroll_high: 5, purity_stone: 2 })
      }, 60_000)

      it("adds a second grant to the first", async () => {
        await open(withDevTools)

        await post("/dev/player/grant", { materials: { scroll_low: 3 } })
        const response = await post("/dev/player/grant", {
          materials: { scroll_low: 2, enhancement_stone: 1 },
        })

        expect((response.body as PlayerStateDto).materials).toEqual({
          scroll_low: 5,
          enhancement_stone: 1,
        })
      }, 60_000)

      it("stores the options of a granted item and carries them in the state", async () => {
        await open(withDevTools)

        const response = await post("/dev/player/grant", {
          items: [
            {
              baseId: weaponBaseId,
              rarity: "rare",
              options: [
                { kind: "lifesteal", value: 5 },
                { kind: "atkPct", value: 30 },
              ],
            },
            { baseId: armorBaseId, rarity: "common" },
          ],
        })

        expect(response.status, JSON.stringify(response.body)).toBe(200)
        const state = response.body as PlayerStateDto
        expect(state.inventory[0].options).toEqual([
          { kind: "lifesteal", value: 5 },
          { kind: "atkPct", value: 30 },
        ])
        expect("options" in state.inventory[1]).toBe(false)
        const [stored] = await testApp.db
          .select()
          .from(items)
          .where(eq(items.id, state.inventory[0].id))
        expect(stored.options).toEqual(state.inventory[0].options)
      }, 60_000)

      // Feature 014 T003: the dev grant can create an item with drop options.
      it("stores the drop options of a granted item and carries them in the state", async () => {
        await open(withDevTools)

        const response = await post("/dev/player/grant", {
          items: [
            {
              baseId: weaponBaseId,
              rarity: "rare",
              dropOptions: [
                { kind: "lifesteal", value: 1 },
                { kind: "atkPct", value: 7 },
              ],
              options: [{ kind: "hpPct", value: 5 }],
            },
            { baseId: armorBaseId, rarity: "common" },
          ],
        })

        expect(response.status, JSON.stringify(response.body)).toBe(200)
        const state = response.body as PlayerStateDto
        expect(state.inventory[0].dropOptions).toEqual([
          { kind: "lifesteal", value: 1 },
          { kind: "atkPct", value: 7 },
        ])
        expect("dropOptions" in state.inventory[1]).toBe(false)
        const [stored] = await testApp.db
          .select()
          .from(items)
          .where(eq(items.id, state.inventory[0].id))
        expect(stored.dropOptions).toEqual(state.inventory[0].dropOptions)
      }, 60_000)

      it("adds to hero XP already there and an empty body still increases the version once", async () => {
        await open(withDevTools)
        await post("/dev/player/grant", { heroXp: { warrior: 1000 } })
        const middle = await getState()

        const response = await post("/dev/player/grant", { heroXp: { warrior: 1000 } })

        const state = response.body as PlayerStateDto
        expect(state.heroProgression.warrior.xp).toBe(2000)
        expect(state.version).toBe(middle.version + 1)
        const empty = await post("/dev/player/grant", {})
        expect(empty.status).toBe(200)
        expect((empty.body as PlayerStateDto).version).toBe(state.version + 1)
      })

      // feature 014 T013: a hero row keeps its other fields when XP is granted
      it("keeps the hero's highest cleared stage when XP is granted", async () => {
        await open(withDevTools)
        await testApp.db
          .update(playerStates)
          .set({ heroProgression: { warrior: { xp: 10, highestClearedStage: 7 } } })
          .where(eq(playerStates.accountId, session.accountId))

        const response = await post("/dev/player/grant", { heroXp: { warrior: 500 } })

        const state = response.body as PlayerStateDto
        expect(state.heroProgression.warrior.xp).toBe(510)
        expect(state.heroProgression.warrior.highestClearedStage).toBe(7)
      })

      it.each([
        ["an unknown item base", { items: [{ baseId: "no_such_item", rarity: "rare" }] }],
        ["an unknown rarity", { items: [{ baseId: weaponBaseId, rarity: "mythic" }] }],
        [
          "an item level above the maximum",
          { items: [{ baseId: weaponBaseId, rarity: "rare", level: 16 }] },
        ],
        ["a negative amount", { gold: -5 }],
        ["a negative material amount", { materials: { scroll_low: -1 } }],
        [
          "a material amount above the maximum",
          { materials: { enhancement_stone: DEV_MAX_AMOUNT + 1 } },
        ],
        ["a non-integer material amount", { materials: { purity_stone: 1.5 } }],
        ["an unknown material", { materials: { scroll_mythic: 1 } }],
        ["materials that are not an object", { materials: 5 }],
        [
          "an option of an unknown kind",
          {
            items: [
              { baseId: weaponBaseId, rarity: "rare", options: [{ kind: "luck", value: 1 }] },
            ],
          },
        ],
        [
          "two options of the same kind",
          {
            items: [
              {
                baseId: weaponBaseId,
                rarity: "rare",
                options: [
                  { kind: "atkPct", value: 5 },
                  { kind: "atkPct", value: 6 },
                ],
              },
            ],
          },
        ],
        [
          "an option value of 0",
          {
            items: [
              { baseId: weaponBaseId, rarity: "rare", options: [{ kind: "atkPct", value: 0 }] },
            ],
          },
        ],
        [
          "an option value above its cap",
          {
            items: [
              { baseId: weaponBaseId, rarity: "rare", options: [{ kind: "atkPct", value: 31 }] },
            ],
          },
        ],
        [
          "options on a ring",
          {
            items: [
              { baseId: ringBaseId, rarity: "rare", options: [{ kind: "atkPct", value: 5 }] },
            ],
          },
        ],
        [
          "more than 3 drop options",
          {
            items: [
              {
                baseId: weaponBaseId,
                rarity: "rare",
                dropOptions: [
                  { kind: "atkPct", value: 5 },
                  { kind: "hpPct", value: 5 },
                  { kind: "defPct", value: 5 },
                  { kind: "critDmg", value: 5 },
                ],
              },
            ],
          },
        ],
        [
          "two drop options of the same kind",
          {
            items: [
              {
                baseId: weaponBaseId,
                rarity: "rare",
                dropOptions: [
                  { kind: "atkPct", value: 5 },
                  { kind: "atkPct", value: 6 },
                ],
              },
            ],
          },
        ],
        [
          "a drop option value above its cap",
          {
            items: [
              {
                baseId: weaponBaseId,
                rarity: "rare",
                dropOptions: [{ kind: "atkPct", value: 31 }],
              },
            ],
          },
        ],
        [
          "drop options on a ring",
          {
            items: [
              { baseId: ringBaseId, rarity: "rare", dropOptions: [{ kind: "atkPct", value: 5 }] },
            ],
          },
        ],
        [
          "a drop option kind the item's stone options have",
          {
            items: [
              {
                baseId: weaponBaseId,
                rarity: "rare",
                options: [{ kind: "atkPct", value: 5 }],
                dropOptions: [{ kind: "atkPct", value: 6 }],
              },
            ],
          },
        ],
        ["an unknown hero", { heroXp: { nobody: 100 } }],
        ["an unknown stage", { unlockStages: ["stage_99"] }],
        // Feature 042 (contract C6): unknown ids are refused like unlockStages.
        ["an unknown stage in winStagesOnNormal", { winStagesOnNormal: ["stage_99"] }],
        [
          "an unknown stage next to a known one in winStagesOnNormal",
          { winStagesOnNormal: ["stage_1", "stage_51"] },
        ],
        ["a winStagesOnNormal entry that is not a string", { winStagesOnNormal: [7] }],
        ["a winStagesOnNormal that is not a list", { winStagesOnNormal: "stage_1" }],
      ])(
        "refuses %s with VALIDATION_FAILED and changes nothing",
        async (_name, body) => {
          await open(withDevTools)
          const before = await getState()

          const response = await post("/dev/player/grant", body)

          expect(response.status).toBe(400)
          expect((response.body as ApiErrorBody).code).toBe("VALIDATION_FAILED")
          expect(await getState()).toEqual(before)
        },
        60_000
      )

      it("needs a signed-in caller", async () => {
        await open(withDevTools)
        const response = await testApp.http.post("/dev/player/grant").send({ gold: 1 })
        expect(response.status).toBe(401)
      })
    })

    describe("POST /dev/player/reset", () => {
      it("returns the starting state with reversing dev entries and without touching the ledger", async () => {
        await open(withDevTools)
        const starting = await getState()
        await post("/dev/player/grant", {
          gold: 900,
          diamonds: 25,
          materials: { scroll_medium: 6, enhancement_stone: 7, purity_stone: 3 },
          heroXp: { warrior: 3000 },
          items: [
            { baseId: weaponBaseId, rarity: "rare" },
            { baseId: armorBaseId, rarity: "common" },
          ],
          unlockStages: [STAGE_2],
          // Feature 042: the reset also empties the Normal-wins list. `state` toEqual `starting`
          // below proves the list is [] again.
          winStagesOnNormal: [STAGE_1],
        })
        // feature 014: the reset also clears hero progression and skill trees.
        await testApp.db
          .update(playerStates)
          .set({ skillTree: { warrior: { vitality: 2 } } })
          .where(eq(playerStates.accountId, session.accountId))
        const granted = await getState()
        expect(granted.normalWonStages).toEqual([STAGE_1])
        // By baseId, not by position (the grant shares one createdAt, so the order is random): the
        // weapon base is the sword, which the Warrior may wear (feature 031).
        const weaponItem = granted.inventory.find((item) => item.baseId === weaponBaseId)!
        const equip = await authorized(
          testApp.http.post("/player/actions").send({
            requestId: randomUUID(),
            action: { type: "equip", itemId: weaponItem.id, heroId: "warrior" },
          })
        )
        expect(equip.status, JSON.stringify(equip.body)).toBe(200)
        const afterEquip = (equip.body as PlayerActionResponse).state
        const dev = await startRun(true)
        const claim = await post(`/runs/${dev.runId}/claims`, { kind: "gear", index: 0, stageTimeMs: 0 })
        expect(claim.status, JSON.stringify(claim.body)).toBe(200)
        const ledgerBefore = await ledgerRows()
        const itemIds = (await testApp.db.select().from(items)).map((row) => row.id)
        expect(itemIds.length).toBeGreaterThanOrEqual(3)
        const versionBefore = (await getState()).version
        expect(versionBefore).toBeGreaterThan(afterEquip.version)

        const response = await post("/dev/player/reset")

        expect(response.status, JSON.stringify(response.body)).toBe(200)
        const state = response.body as PlayerStateDto
        expect(state).toEqual({ ...starting, version: versionBefore + 1 })
        expect(state.normalWonStages).toEqual([])
        expect(state.inventory).toEqual([])
        expect(state.activeRunRef).toBeNull()
        expect(state.materials).toEqual({})
        expect(await getState()).toEqual(state)

        expect(await testApp.db.select().from(items)).toEqual([])
        expect(
          await testApp.db.select().from(runs).where(eq(runs.accountId, session.accountId))
        ).toEqual([])
        expect(await testApp.db.select().from(runClaims)).toEqual([])

        // Append-only: every earlier row is still there, unchanged, and only dev rows were added.
        const ledgerAfter = await ledgerRows()
        expect(ledgerAfter.slice(0, ledgerBefore.length)).toEqual(ledgerBefore)
        const added = ledgerAfter.slice(ledgerBefore.length)
        expect(added.length).toBeGreaterThan(0)
        expect(added.every((row) => row.reason === "dev")).toBe(true)
        const removed = added.filter((row) => row.itemChange === "removed")
        expect(removed.map((row) => row.itemId).sort()).toEqual([...itemIds].sort())
        // Feature 012: every material is zeroed by one dev entry that reverses the counts.
        const materialReversals = added.filter((row) => Object.keys(row.materialDeltas).length > 0)
        expect(materialReversals).toHaveLength(1)
        expect(materialReversals[0].materialDeltas).toEqual({
          scroll_medium: -6,
          enhancement_stone: -7,
          purity_stone: -3,
        })
      }, 60_000)

      it("works on a fresh account and a second reset changes only the version", async () => {
        await open(withDevTools)
        const starting = await getState()

        const first = await post("/dev/player/reset")
        const second = await post("/dev/player/reset")

        expect(first.status).toBe(200)
        expect(second.status).toBe(200)
        const firstState = first.body as PlayerStateDto
        const secondState = second.body as PlayerStateDto
        expect(firstState.version).toBe(starting.version + 1)
        expect(secondState).toEqual({ ...firstState, version: firstState.version + 1 })
      }, 60_000)

      it("can start a new run afterwards", async () => {
        await open(withDevTools)
        await startRun(true)
        await post("/dev/player/reset")
        const second = await startRun(false)
        expect(second.runId).toBeDefined()
      }, 60_000)
    })

    describe("POST /dev/runs/:runId/claim-debug-item", () => {
      it("grants exactly the given item on a dev run, as a dev ledger entry", async () => {
        await open(withDevTools)
        const run = await startRun(true)
        const before = await getState()

        const response = await post(`/dev/runs/${run.runId}/claim-debug-item`, {
          baseId: weaponBaseId,
          rarity: "legendary",
        })

        expect(response.status, JSON.stringify(response.body)).toBe(200)
        const body = response.body as RunClaimResponse
        expect(body.repeat).toBe(false)
        expect(body.items).toHaveLength(1)
        expect(body.items[0]).toMatchObject({ baseId: weaponBaseId, rarity: "legendary", level: 0 })
        const state = await getState()
        expect(state.inventory.map((item) => item.id)).toEqual([body.items[0].id])
        expect(state.version).toBe(before.version + 1)
        const created = (await ledgerRows()).filter(
          (row) => row.itemId === body.items[0].id && row.itemChange === "created"
        )
        expect(created).toHaveLength(1)
        expect(created[0].reason).toBe("dev")
        expect(created[0].runId).toBe(run.runId)
      }, 60_000)

      it("refuses a run that is not a dev run", async () => {
        await open(withDevTools)
        const run = await startRun(false)
        const before = await getState()

        const response = await post(`/dev/runs/${run.runId}/claim-debug-item`, {
          baseId: weaponBaseId,
          rarity: "rare",
        })

        expect(response.status).toBe(409)
        expect((response.body as ApiErrorBody).code).toBe("RUN_NOT_ACTIVE")
        expect(await getState()).toEqual(before)
      })

      it("refuses another account's run and an unknown run", async () => {
        await open(withDevTools)
        const other = await testApp.createSession("guest")
        const { token } = testApp.app.get(AccessTokensService).issue({
          accountId: other.accountId,
          sessionId: other.sessionId,
          kind: "guest",
        })
        const otherRun = await testApp.http
          .post("/runs")
          .set("Authorization", `Bearer ${token}`)
          .set("X-Device-Key", DEVICE_KEY)
          .send({ requestId: randomUUID(), stageId: STAGE_1, difficulty: "normal", dev: true })
        expect(otherRun.status).toBe(201)
        const otherRunId = (otherRun.body as StartRunResponse).runId

        const foreign = await post(`/dev/runs/${otherRunId}/claim-debug-item`, {
          baseId: weaponBaseId,
          rarity: "rare",
        })
        const unknown = await post(`/dev/runs/${randomUUID()}/claim-debug-item`, {
          baseId: weaponBaseId,
          rarity: "rare",
        })

        expect(foreign.status).toBe(409)
        expect(unknown.status).toBe(409)
        await assertLedgerBalanced(testApp.db, other.accountId)
      })

      it("refuses an unknown item with VALIDATION_FAILED", async () => {
        await open(withDevTools)
        const run = await startRun(true)
        const response = await post(`/dev/runs/${run.runId}/claim-debug-item`, {
          baseId: "no_such_item",
          rarity: "rare",
        })
        expect(response.status).toBe(400)
        expect((response.body as ApiErrorBody).code).toBe("VALIDATION_FAILED")
      })
    })
  })

  describe.each([
    ["DEV_TOOLS is off", { devTools: false, nodeEnv: "test" }],
    ["NODE_ENV is production", { devTools: true, nodeEnv: "production" }],
    ["NODE_ENV is unset", { devTools: true, nodeEnv: undefined }],
  ])("when %s", (_name, config) => {
    it("answers 404 on every /dev route", async () => {
      await open({ config })
      const runId = randomUUID()

      const responses = await Promise.all([
        post("/dev/player/grant", { gold: 1 }),
        post("/dev/player/reset"),
        post(`/dev/runs/${runId}/claim-debug-item`, { baseId: weaponBaseId, rarity: "rare" }),
        // Feature 042 (contract C6): the Normal-wins grant is dev-only too.
        post("/dev/player/grant", { winStagesOnNormal: [STAGE_1] }),
      ])

      expect(responses.map((response) => response.status)).toEqual([404, 404, 404, 404])
      const state = await getState()
      expect(state.gold).toBe(0)
      expect(state.normalWonStages).toEqual([])
    })

    it("refuses dev: true on a run start with 400", async () => {
      await open({ config })
      const response = await post("/runs", {
        requestId: randomUUID(),
        stageId: STAGE_1,
        difficulty: "normal",
        dev: true,
      })
      expect(response.status).toBe(400)
      expect((response.body as ApiErrorBody).code).toBe("VALIDATION_FAILED")
    })
  })
})
