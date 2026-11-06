import { randomUUID } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { Test } from "supertest"
import { createMovableClock } from "./helpers/fixtures"
import { assertLedgerBalanced, grantForTest } from "./helpers/ledger"
import { DEFAULT_DEVICE_KEY } from "./helpers/runs"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import type {
  AdminChangeDto,
  AdminChangeRequest,
  AdminHistoryResponse,
  AdminPlayerView,
} from "@/types/admin"
import type { ApiErrorBody } from "@/types/api"

// Feature 024 T014 (research R8; contracts/admin-api.md "GET /admin/players/:accountId/history").

const SWORD = "dex_sword"
const VEST = "dex_vest"
const START = new Date("2026-11-02T10:00:00.000Z")

describe("GET /admin/players/:accountId/history", () => {
  const ADMIN_ID = randomUUID()
  let time: ReturnType<typeof createMovableClock>
  let testApp: TestApp
  let admin: TestSession
  let player: TestSession
  let other: TestSession

  beforeEach(async () => {
    time = createMovableClock(START)
    testApp = await createTestApp({ clock: time.clock, config: { adminAccountIds: [ADMIN_ID] } })
    admin = await testApp.createSession("email", { id: ADMIN_ID })
    player = await testApp.createSession("email")
    other = await testApp.createSession("email")
  })

  afterEach(async () => {
    for (const session of [admin, player, other]) {
      await assertLedgerBalanced(testApp.db, session.accountId)
    }
    await testApp.close()
  })

  const get = (target: string, query = "", who: TestSession = admin): Test =>
    testApp.http
      .get(`/admin/players/${target}/history${query}`)
      .set("Authorization", `Bearer ${who.accessToken}`)

  const history = async (
    target: string = player.accountId,
    query = ""
  ): Promise<AdminHistoryResponse> => {
    const response = await get(target, query)
    expect(response.status, JSON.stringify(response.body)).toBe(200)
    return response.body as AdminHistoryResponse
  }

  /** One admin change through the real route; the clock moves a second afterwards. */
  const change = async (
    overrides: Partial<AdminChangeRequest> = {},
    target: string = player.accountId
  ): Promise<{ body: AdminChangeRequest; view: AdminPlayerView }> => {
    const body: AdminChangeRequest = { requestId: randomUUID(), note: "A change", ...overrides }
    const response = await testApp.http
      .post(`/admin/players/${target}/changes`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send(body)
    expect(response.status, JSON.stringify(response.body)).toBe(200)
    time.advanceMs(1_000)
    return { body, view: response.body as AdminPlayerView }
  }

  it("lists two changes newest first with every detail (US4-1)", async () => {
    const [removedId] = await grantForTest(testApp.db, player.accountId, {
      gold: 50,
      items: [{ baseId: VEST, rarity: "epic", level: 3 }],
    })
    const first = await change({
      note: "First reason",
      currencies: [
        { currency: "gold", direction: "grant", amount: 500 },
        { currency: "purity_stone", direction: "grant", amount: 3 },
      ],
      grantItems: [{ baseId: SWORD, rarity: "rare", level: 7, copies: 2 }],
    })
    const second = await change({
      note: "Second reason",
      currencies: [{ currency: "gold", direction: "remove", amount: 200 }],
      removeItemIds: [removedId],
    })

    const { changes, nextBefore } = await history()
    expect(nextBefore).toBeNull()
    expect(changes.map((entry) => entry.requestId)).toEqual([
      second.body.requestId,
      first.body.requestId,
    ])

    const [newer, older] = changes
    expect(newer).toEqual({
      requestId: second.body.requestId,
      at: new Date(START.getTime() + 1_000).toISOString(),
      adminAccountId: admin.accountId,
      note: "Second reason",
      currencies: { gold: -200 },
      itemsGranted: [],
      itemsRemoved: [{ itemId: removedId, baseId: VEST, rarity: "epic", level: 3 }],
    })

    expect(older).toMatchObject({
      requestId: first.body.requestId,
      at: START.toISOString(),
      adminAccountId: admin.accountId,
      note: "First reason",
      currencies: { gold: 500, purity_stone: 3 },
      itemsRemoved: [],
    })
    expect(older.itemsGranted).toHaveLength(2)
    const grantedIds = first.view.items
      .filter((item) => item.source === "admin")
      .map((item) => item.id)
      .sort()
    expect(older.itemsGranted.map((ref) => ref.itemId).sort()).toEqual(grantedIds)
    for (const ref of older.itemsGranted) {
      expect(ref).toMatchObject({ baseId: SWORD, rarity: "rare", level: 7 })
    }
  })

  it("still describes a removed item after its row is gone", async () => {
    const [itemId] = await grantForTest(testApp.db, player.accountId, {
      items: [{ baseId: SWORD, rarity: "legendary", level: 9 }],
    })
    const { view } = await change({ removeItemIds: [itemId] })
    expect(view.items.map((item) => item.id)).not.toContain(itemId)

    const { changes } = await history()
    expect(changes).toHaveLength(1)
    expect(changes[0].itemsRemoved).toEqual([
      { itemId, baseId: SWORD, rarity: "legendary", level: 9 },
    ])
    expect(changes[0].currencies).toEqual({})
  })

  it("never lists dev rows or the player's own ledger rows", async () => {
    await grantForTest(testApp.db, player.accountId, {
      gold: 1_000,
      materials: { scroll_low: 2 },
      items: [{ baseId: SWORD, rarity: "common", level: 0 }],
    })
    const [itemId] = await grantForTest(testApp.db, player.accountId, {
      items: [{ baseId: VEST, rarity: "common", level: 0 }],
    })
    const upgraded = await testApp.http
      .post("/player/actions")
      .set("Authorization", `Bearer ${player.accessToken}`)
      .set("X-Device-Key", DEFAULT_DEVICE_KEY)
      .send({ requestId: randomUUID(), action: { type: "upgradeItem", itemId } })
    expect(upgraded.status, JSON.stringify(upgraded.body)).toBe(200)

    expect(await history()).toEqual({ changes: [], nextBefore: null })

    // One admin change next to them is the only entry.
    const { body } = await change({ currencies: [{ currency: "gold", direction: "grant", amount: 5 }] })
    const { changes } = await history()
    expect(changes.map((entry) => entry.requestId)).toEqual([body.requestId])
  })

  it("answers an account with no admin changes with an empty page", async () => {
    expect(await history()).toEqual({ changes: [], nextBefore: null })
  })

  it("lists only the changes of the account asked about", async () => {
    const mine = await change({ currencies: [{ currency: "gold", direction: "grant", amount: 1 }] })
    await change({ currencies: [{ currency: "gold", direction: "grant", amount: 2 }] }, other.accountId)

    expect((await history()).changes.map((entry) => entry.requestId)).toEqual([
      mine.body.requestId,
    ])
    expect((await history(other.accountId)).changes).toHaveLength(1)
  })

  it("pages 25 multi-row changes as 20 then 5, none split, missing or repeated (R8)", async () => {
    const requestIds: string[] = []
    for (let index = 0; index < 25; index++) {
      // Each change has a currency row and an item row, so a row filter would split it.
      const { body } = await change({
        note: `Change ${index}`,
        currencies: [{ currency: "gold", direction: "grant", amount: index + 1 }],
        grantItems: [{ baseId: SWORD, rarity: "common", level: 0, copies: 1 }],
      })
      requestIds.push(body.requestId)
    }
    const newestFirst = [...requestIds].reverse()

    const firstPage = await history()
    expect(firstPage.changes).toHaveLength(20)
    expect(firstPage.nextBefore).not.toBeNull()
    const secondPage = await history(player.accountId, `?before=${firstPage.nextBefore}`)
    expect(secondPage.changes).toHaveLength(5)
    expect(secondPage.nextBefore).toBeNull()

    expect([...firstPage.changes, ...secondPage.changes].map((entry) => entry.requestId)).toEqual(
      newestFirst
    )
    const complete = (entry: AdminChangeDto): boolean =>
      Object.keys(entry.currencies).length === 1 &&
      entry.itemsGranted.length === 1 &&
      entry.itemsRemoved.length === 0
    expect([...firstPage.changes, ...secondPage.changes].every(complete)).toBe(true)
  })

  it("answers a last page of exactly 20 changes with no nextBefore", async () => {
    for (let index = 0; index < 20; index++) {
      await change({ currencies: [{ currency: "gold", direction: "grant", amount: 1 }] })
    }
    const page = await history()
    expect(page.changes).toHaveLength(20)
    expect(page.nextBefore).toBeNull()
  })

  it.each(["0", "-1", "abc", "1.5", ""])("refuses before=%j with 400 VALIDATION_FAILED", async (value) => {
    const response = await get(player.accountId, `?before=${value}`)
    expect(response.status).toBe(400)
    const body = response.body as ApiErrorBody
    expect(body.code).toBe("VALIDATION_FAILED")
    expect(body.fields).toHaveProperty("before")
  })

  it("refuses an account id that is not a UUID with 400 and fields.accountId", async () => {
    const response = await get("not-a-uuid")
    expect(response.status).toBe(400)
    expect((response.body as ApiErrorBody).fields).toHaveProperty("accountId")
  })

  it("answers an unknown account with 404 PLAYER_NOT_FOUND", async () => {
    const response = await get(randomUUID())
    expect(response.status).toBe(404)
    expect(response.body).toMatchObject({ code: "PLAYER_NOT_FOUND" })
  })
})

// US4-2: the ledger is append-only; the admin code never edits or removes a row of it.
describe("admin code and the ledger", () => {
  it("has no update or delete on ledgerEntries under server/src/admin", () => {
    const dir = join(process.cwd(), "src", "admin")
    const files = readdirSync(dir).filter((name) => name.endsWith(".ts"))
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      const source = readFileSync(join(dir, file), "utf8")
      expect(source, file).not.toContain(".update(ledgerEntries")
      expect(source, file).not.toContain(".delete(ledgerEntries")
    }
  })
})
