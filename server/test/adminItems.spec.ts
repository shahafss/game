import { randomUUID } from "node:crypto"
import { and, eq } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { Test } from "supertest"
import { items, ledgerEntries, runs } from "../src/db/schema"
import { createMovableClock } from "./helpers/fixtures"
import { assertLedgerBalanced, grantForTest } from "./helpers/ledger"
import { claimRun, DEFAULT_DEVICE_KEY, endRun, equipItem, startRun } from "./helpers/runs"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import { ADMIN_MAX_COPIES, ADMIN_MAX_GRANT_LINES, ADMIN_MAX_REMOVALS } from "@/data/admin.config"
import { createItem } from "@/data/itemFactory"
import { DEFAULT_HERO_ID } from "@/data/heroes.config"
import { maxKillGold } from "@/data/runLimits"
import { toItemId, toStageId } from "@/types/ids"
import type {
  AdminChangeRequest,
  AdminItemDto,
  AdminItemGrant,
  AdminPlayerView,
} from "@/types/admin"
import type { ApiErrorBody, PlayerActionResponse, PlayerStateDto } from "@/types/api"

// Feature 024 T012 (research R5 steps 6-7, R6, R11, R15; contracts/admin-api.md). A new account
// may already own items (starter weapons), so every test compares before and after and acts on
// the items it created itself.

const SWORD = "dex_sword"
const VEST = "dex_vest"

describe("POST /admin/players/:accountId/changes (items)", () => {
  const ADMIN_ID = randomUUID()
  let testApp: TestApp
  let admin: TestSession
  let player: TestSession
  let other: TestSession
  const usedAccounts: string[] = []

  beforeEach(async () => {
    testApp = await createTestApp({ config: { adminAccountIds: [ADMIN_ID] } })
    admin = await testApp.createSession("email", { id: ADMIN_ID })
    player = await testApp.createSession("email")
    other = await testApp.createSession("email")
    usedAccounts.length = 0
    usedAccounts.push(admin.accountId, player.accountId, other.accountId)
  })

  afterEach(async () => {
    for (const accountId of usedAccounts) await assertLedgerBalanced(testApp.db, accountId)
    await testApp.close()
  })

  const send = (body: unknown, target: string = player.accountId): Test =>
    testApp.http
      .post(`/admin/players/${target}/changes`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send(body as object)

  const request = (overrides: Partial<AdminChangeRequest> = {}): AdminChangeRequest => ({
    requestId: randomUUID(),
    note: "Item change",
    ...overrides,
  })

  const applied = async (body: AdminChangeRequest, target = player.accountId) => {
    const response = await send(body, target)
    expect(response.status, JSON.stringify(response.body)).toBe(200)
    return response.body as AdminPlayerView
  }

  const errorOf = (response: { body: unknown }): ApiErrorBody => response.body as ApiErrorBody

  const stateOf = async (who: TestSession = player): Promise<PlayerStateDto> => {
    const response = await testApp.http
      .get("/player/state")
      .set("Authorization", `Bearer ${who.accessToken}`)
      .set("X-Device-Key", DEFAULT_DEVICE_KEY)
    expect(response.status).toBe(200)
    return response.body as PlayerStateDto
  }

  const itemRows = (accountId: string = player.accountId) =>
    testApp.db.select().from(items).where(eq(items.accountId, accountId))

  const adminRows = (accountId: string = player.accountId) =>
    testApp.db
      .select()
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.accountId, accountId), eq(ledgerEntries.reason, "admin")))

  const grant = (overrides: Partial<AdminItemGrant> = {}): AdminItemGrant => ({
    baseId: SWORD,
    rarity: "rare",
    level: 7,
    copies: 1,
    ...overrides,
  })

  /** The ids the view lists that the earlier ids did not. */
  const newIds = (view: AdminPlayerView, before: readonly string[]): string[] =>
    view.items.map((item) => item.id).filter((id) => !before.includes(id))

  const idsOf = async (accountId: string = player.accountId): Promise<string[]> =>
    (await itemRows(accountId)).map((row) => row.id)

  describe("grants", () => {
    it("creates one item with the base, rarity and level, source admin and no options (US3-1)", async () => {
      const before = await idsOf()
      const view = await applied(request({ grantItems: [grant()] }))
      const [id] = newIds(view, before)
      expect(newIds(view, before)).toHaveLength(1)

      const [row] = await testApp.db.select().from(items).where(eq(items.id, id))
      const expected = createItem({
        id: toItemId(id),
        baseId: SWORD,
        rarity: "rare",
        level: 7,
      })
      expect(row).toMatchObject({
        accountId: player.accountId,
        baseId: SWORD,
        slot: expected.slot,
        rarity: "rare",
        level: 7,
        source: "admin",
        options: [],
        dropOptions: [],
        investedDiamonds: 0,
        equippedHeroId: null,
        baseStats: expected.baseStats,
        weaponType: expected.weaponType,
      })
      const viewItem = view.items.find((item) => item.id === id) as AdminItemDto
      expect(viewItem).toMatchObject({ rarity: "rare", level: 7, source: "admin" })
    })

    it("creates three items for copies 3 (US3-2)", async () => {
      const before = await idsOf()
      const view = await applied(request({ grantItems: [grant({ copies: 3, level: 2 })] }))
      const created = newIds(view, before)
      expect(created).toHaveLength(3)
      expect(new Set(created).size).toBe(3)
      const rows = await itemRows()
      for (const id of created) {
        expect(rows.find((row) => row.id === id)).toMatchObject({ level: 2, source: "admin" })
      }
    })

    it("accepts level 0 and level 15", async () => {
      const before = await idsOf()
      const view = await applied(
        request({ grantItems: [grant({ level: 0 }), grant({ baseId: VEST, level: 15 })] })
      )
      const levels = view.items
        .filter((item) => !before.includes(item.id))
        .map((item) => item.level)
        .sort((a, b) => a - b)
      expect(levels).toEqual([0, 15])
    })

    it("lets a change hold only item parts (no currencies)", async () => {
      const before = await stateOf()
      const view = await applied(request({ grantItems: [grant()] }))
      expect(view.gold).toBe(before.gold)
      expect(view.version).toBe(before.version + 1)
    })
  })

  describe("400 VALIDATION_FAILED", () => {
    const line = (overrides: Record<string, unknown>) => ({ ...grant(), ...overrides })
    const cases: [string, Record<string, unknown>, string][] = [
      ["an unknown baseId", { grantItems: [line({ baseId: "no_such_item" })] }, "grantItems"],
      ["an unknown rarity", { grantItems: [line({ rarity: "mythic" })] }, "grantItems"],
      ["level -1", { grantItems: [line({ level: -1 })] }, "grantItems"],
      ["level 16", { grantItems: [line({ level: 16 })] }, "grantItems"],
      ["level 1.5", { grantItems: [line({ level: 1.5 })] }, "grantItems"],
      ["copies 0", { grantItems: [line({ copies: 0 })] }, "grantItems"],
      ["copies above the maximum", { grantItems: [line({ copies: ADMIN_MAX_COPIES + 1 })] }, "grantItems"],
      [
        "more grant lines than the maximum",
        { grantItems: Array.from({ length: ADMIN_MAX_GRANT_LINES + 1 }, () => line({})) },
        "grantItems",
      ],
      [
        "more removal ids than the maximum",
        { removeItemIds: Array.from({ length: ADMIN_MAX_REMOVALS + 1 }, () => randomUUID()) },
        "removeItemIds",
      ],
      ["a removal id that is not a UUID", { removeItemIds: ["not-a-uuid"] }, "removeItemIds"],
      ["an empty grant list and nothing else", { grantItems: [] }, "currencies"],
      ["an empty removal list and nothing else", { removeItemIds: [] }, "currencies"],
    ]

    it.each(cases)("refuses %s and changes nothing", async (_name, override, field) => {
      const beforeIds = await idsOf()
      const before = await stateOf()
      const response = await send(request(override as Partial<AdminChangeRequest>))
      expect(response.status, JSON.stringify(response.body)).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
      expect(Object.keys(errorOf(response).fields ?? {})).toContain(field)
      expect(await idsOf()).toEqual(beforeIds)
      expect((await stateOf()).version).toBe(before.version)
      expect(await adminRows()).toHaveLength(0)
    })

    it("refuses the same removal id twice, even for an item the player owns", async () => {
      const [itemId] = await grantForTest(testApp.db, player.accountId, {
        items: [{ baseId: SWORD, rarity: "common" }],
      })
      const beforeIds = await idsOf()
      const response = await send(request({ removeItemIds: [itemId, itemId] }))
      expect(response.status).toBe(400)
      expect(Object.keys(errorOf(response).fields ?? {})).toContain("removeItemIds")
      expect(await idsOf()).toEqual(beforeIds)
    })
  })

  describe("removals", () => {
    it("deletes an unworn item (US3-3)", async () => {
      const [itemId] = await grantForTest(testApp.db, player.accountId, {
        items: [{ baseId: SWORD, rarity: "epic", level: 3 }],
      })
      const others = (await idsOf()).filter((id) => id !== itemId)
      const view = await applied(request({ removeItemIds: [itemId] }))
      expect(view.items.map((item) => item.id)).not.toContain(itemId)
      expect(await idsOf()).toEqual(expect.arrayContaining(others))
      expect(await idsOf()).not.toContain(itemId)
    })

    it("deletes a worn item and the player's state shows it gone from heroEquipment (US3-4)", async () => {
      const [itemId] = await grantForTest(testApp.db, player.accountId, {
        items: [{ baseId: SWORD, rarity: "epic", level: 3 }],
      })
      await equipItem(testApp, player, itemId, DEFAULT_HERO_ID)
      const wornBefore = await stateOf()
      expect(Object.values(wornBefore.heroEquipment[DEFAULT_HERO_ID] ?? {})).toContain(itemId)

      await applied(request({ removeItemIds: [itemId] }))
      const after = await stateOf()
      expect(after.inventory.map((item) => item.id)).not.toContain(itemId)
      for (const slots of Object.values(after.heroEquipment)) {
        expect(Object.values(slots)).not.toContain(itemId)
      }
    })

    it("refuses an item of another player with 409 ITEM_NOT_FOUND and changes nothing", async () => {
      const [foreign] = await grantForTest(testApp.db, other.accountId, {
        items: [{ baseId: SWORD, rarity: "rare" }],
      })
      const before = await stateOf()
      const response = await send(request({ removeItemIds: [foreign] }))
      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("ITEM_NOT_FOUND")
      expect(await idsOf(other.accountId)).toContain(foreign)
      expect((await stateOf()).version).toBe(before.version)
      expect(await adminRows()).toHaveLength(0)
    })

    it("refuses an unknown item id with 409 ITEM_NOT_FOUND", async () => {
      const response = await send(request({ removeItemIds: [randomUUID()] }))
      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("ITEM_NOT_FOUND")
    })
  })

  describe("a change with several parts", () => {
    it("is refused as a whole when one removal id is unknown (no gold, no new item)", async () => {
      const beforeIds = await idsOf()
      const before = await stateOf()
      const response = await send(
        request({
          currencies: [{ currency: "gold", direction: "grant", amount: 500 }],
          grantItems: [grant()],
          removeItemIds: [randomUUID()],
        })
      )
      expect(response.status).toBe(409)
      expect(errorOf(response).code).toBe("ITEM_NOT_FOUND")
      const after = await stateOf()
      expect(after.gold).toBe(before.gold)
      expect(after.version).toBe(before.version)
      expect(await idsOf()).toEqual(beforeIds)
      expect(await adminRows()).toHaveLength(0)
    })

    it("applies currencies, two grants and a removal with one version bump (US3-2)", async () => {
      const [removed] = await grantForTest(testApp.db, player.accountId, {
        gold: 100,
        items: [{ baseId: VEST, rarity: "uncommon", level: 4 }],
      })
      const before = await stateOf()
      const beforeIds = await idsOf()
      const view = await applied(
        request({
          currencies: [{ currency: "gold", direction: "grant", amount: 400 }],
          grantItems: [grant(), grant({ baseId: VEST, rarity: "epic", level: 1, copies: 2 })],
          removeItemIds: [removed],
        })
      )
      expect(view.gold).toBe(before.gold + 400)
      expect(view.version).toBe(before.version + 1)
      expect(newIds(view, beforeIds)).toHaveLength(3)
      expect(view.items.map((item) => item.id)).not.toContain(removed)
    })
  })

  describe("the ledger", () => {
    it("writes one created row per copy and one removed row per item, all with the change's ids (FR-014)", async () => {
      const [removed] = await grantForTest(testApp.db, player.accountId, {
        items: [{ baseId: VEST, rarity: "epic", level: 3 }],
      })
      // The vest is Leather gear, so it is worn by the Archer (feature 031).
      await equipItem(testApp, player, removed, "archer")
      const body = request({
        note: "Swap items",
        grantItems: [grant({ copies: 2, level: 5 })],
        removeItemIds: [removed],
      })
      const view = await applied(body)
      const rows = await adminRows()

      expect(rows.every((row) => row.requestId === body.requestId)).toBe(true)
      expect(rows.every((row) => row.adminAccountId === admin.accountId)).toBe(true)

      const created = rows.filter((row) => row.itemChange === "created")
      expect(created).toHaveLength(2)
      for (const row of created) {
        expect(row.details).toEqual({ note: "Swap items", baseId: SWORD, rarity: "rare", level: 5 })
        expect(view.items.map((item) => item.id)).toContain(row.itemId)
      }
      const removedRows = rows.filter((row) => row.itemChange === "removed")
      expect(removedRows).toHaveLength(1)
      // Research R5 step 7: removals are written before grants.
      const lastRemovedId = Math.max(...removedRows.map((row) => row.id))
      const firstCreatedId = Math.min(...created.map((row) => row.id))
      expect(lastRemovedId).toBeLessThan(firstCreatedId)
      expect(removedRows[0].itemId).toBe(removed)
      expect(removedRows[0].details).toEqual({
        note: "Swap items",
        baseId: VEST,
        rarity: "epic",
        level: 3,
        equippedHeroId: "archer",
      })
      // An item-only change adds no currency row.
      expect(rows.filter((row) => row.itemChange === null)).toHaveLength(0)
    })
  })

  describe("a granted admin item", () => {
    it("can be upgraded and dismantled by the player like any item", async () => {
      await grantForTest(testApp.db, player.accountId, {
        gold: 1_000,
        materials: { scroll_low: 5 },
      })
      const before = await idsOf()
      const view = await applied(
        request({ grantItems: [grant({ rarity: "common", level: 0 })] })
      )
      const [itemId] = newIds(view, before)

      const act = async (action: object): Promise<PlayerActionResponse> => {
        const response = await testApp.http
          .post("/player/actions")
          .set("Authorization", `Bearer ${player.accessToken}`)
          .set("X-Device-Key", DEFAULT_DEVICE_KEY)
          .send({ requestId: randomUUID(), action })
        expect(response.status, JSON.stringify(response.body)).toBe(200)
        return response.body as PlayerActionResponse
      }
      const upgraded = await act({ type: "upgradeItem", itemId })
      expect(upgraded.result).toMatchObject({ kind: "upgrade", success: true, newLevel: 1 })
      const dismantled = await act({ type: "dismantleItem", itemId })
      expect(dismantled.result.kind).toBe("dismantle")
      expect(await idsOf()).not.toContain(itemId)
    })
  })
})

// US3-6: items of a player with an active run.
describe("an item removal while the player has an active run (US3-6)", () => {
  const ADMIN_ID = randomUUID()
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>
  let admin: TestSession
  let player: TestSession

  beforeEach(async () => {
    time = createMovableClock(new Date("2026-10-15T10:00:00.000Z"))
    testApp = await createTestApp({ clock: time.clock, config: { adminAccountIds: [ADMIN_ID] } })
    admin = await testApp.createSession("email", { id: ADMIN_ID })
    player = await testApp.createSession("guest")
  })

  afterEach(async () => {
    await assertLedgerBalanced(testApp.db, player.accountId)
    await assertLedgerBalanced(testApp.db, admin.accountId)
    await testApp.close()
  })

  const remove = async (itemId: string) => {
    const response = await testApp.http
      .post(`/admin/players/${player.accountId}/changes`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ requestId: randomUUID(), note: "Remove mid-run", removeItemIds: [itemId] })
    expect(response.status, JSON.stringify(response.body)).toBe(200)
  }

  const stateOf = async (): Promise<PlayerStateDto> => {
    const response = await testApp.http
      .get("/player/state")
      .set("Authorization", `Bearer ${player.accessToken}`)
      .set("X-Device-Key", DEFAULT_DEVICE_KEY)
    expect(response.status).toBe(200)
    return response.body as PlayerStateDto
  }

  it("lets the run end after its worn item is removed, with rewards from the stored loadout", async () => {
    // The worn item carries +10% gold, so the run's kill-gold limit is 10% higher than the
    // default. Reading the live items after the removal would give a limit of 0% and cap the report.
    const [itemId] = await grantForTest(testApp.db, player.accountId, {
      items: [
        {
          baseId: SWORD,
          rarity: "epic",
          level: 6,
          options: [{ kind: "goldBonus", value: 10 }],
        },
      ],
    })
    await equipItem(testApp, player, itemId, DEFAULT_HERO_ID)
    const { runId, deviceKey } = await startRun(testApp, player)

    await remove(itemId)

    time.advanceMs(300_000)
    const limitWithBonus = Math.floor(maxKillGold(toStageId("stage_1"), "normal", 300_000) * 1.1)
    const withoutBonus = Math.floor(maxKillGold(toStageId("stage_1"), "normal", 300_000))
    expect(limitWithBonus).toBeGreaterThan(withoutBonus)
    const { result, state } = await endRun(testApp, player, runId, deviceKey, {
      outcome: "death",
      stageTimeMs: 300_000,
      bossesKilled: 0,
      killGold: limitWithBonus,
    })
    expect(result).toMatchObject({ killGold: limitWithBonus, capped: false })
    expect(state.gold).toBe(limitWithBonus)
    expect(state.inventory.map((item) => item.id)).not.toContain(itemId)

    // The run keeps the snapshot it took at the start.
    const [run] = await testApp.db.select().from(runs).where(eq(runs.id, runId))
    expect(run.loadout.inventory.map((item) => item.id)).toContain(itemId)
    expect(run.loadout.effects?.goldBonus).toBeCloseTo(0.1)
    expect(await testApp.db.select().from(items).where(eq(items.id, itemId))).toHaveLength(0)
  })

  it("removes an item the active run granted, and lockedItemIds no longer lists it", async () => {
    const { runId, deviceKey } = await startRun(testApp, player)
    time.advanceMs(300_000)
    const claim = await claimRun(testApp, player, runId, deviceKey, [
      { kind: "gear", index: 0, stageTimeMs: 0 },
    ])
    const granted = claim.items[0]
    expect(granted).toBeDefined()
    expect((await stateOf()).activeRunRef?.lockedItemIds).toContain(granted.id)

    await remove(granted.id)

    const after = await stateOf()
    expect(after.activeRunRef?.lockedItemIds ?? []).not.toContain(granted.id)
    expect(after.inventory.map((item) => item.id)).not.toContain(granted.id)
  })
})
