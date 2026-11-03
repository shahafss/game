import { randomUUID } from "node:crypto"
import { and, eq } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Test } from "supertest"
import { accounts, ledgerEntries, playerStates } from "../src/db/schema"
import { createMovableClock } from "./helpers/fixtures"
import { assertLedgerBalanced, grantForTest } from "./helpers/ledger"
import { claimRun, endRun, startRun } from "./helpers/runs"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import { ADMIN_MAX_AMOUNT, MAX_STORED_BALANCE } from "@/data/admin.config"
import type { AdminChangeRequest, AdminCurrency, AdminPlayerView } from "@/types/admin"
import type { ApiErrorBody, PlayerStateDto } from "@/types/api"

// Feature 024 T009 (research R5, R6, R9; contracts/admin-api.md "POST /admin/players/:accountId/changes").

const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"

describe("POST /admin/players/:accountId/changes (currencies)", () => {
  const ADMIN_ID = randomUUID()
  let testApp: TestApp
  let admin: TestSession
  let player: TestSession
  const usedAccounts: string[] = []

  beforeEach(async () => {
    testApp = await createTestApp({ config: { adminAccountIds: [ADMIN_ID] } })
    admin = await testApp.createSession("email", { id: ADMIN_ID })
    player = await testApp.createSession("email")
    usedAccounts.length = 0
    usedAccounts.push(admin.accountId, player.accountId)
  })

  afterEach(async () => {
    for (const accountId of usedAccounts) await assertLedgerBalanced(testApp.db, accountId)
    await testApp.close()
  })

  const send = (body: unknown, target: string = player.accountId, who: TestSession = admin): Test =>
    testApp.http
      .post(`/admin/players/${target}/changes`)
      .set("Authorization", `Bearer ${who.accessToken}`)
      .send(body as object)

  const request = (overrides: Partial<AdminChangeRequest> = {}): AdminChangeRequest => ({
    requestId: randomUUID(),
    note: "Test change",
    currencies: [{ currency: "gold", direction: "grant", amount: 10 }],
    ...overrides,
  })

  const applied = async (body: AdminChangeRequest, target = player.accountId) => {
    const response = await send(body, target)
    expect(response.status, JSON.stringify(response.body)).toBe(200)
    return response.body as AdminPlayerView
  }

  const stateOf = async (who: TestSession = player): Promise<PlayerStateDto> => {
    const response = await testApp.http
      .get("/player/state")
      .set("Authorization", `Bearer ${who.accessToken}`)
      .set("X-Device-Key", DEVICE_KEY)
    expect(response.status).toBe(200)
    return response.body as PlayerStateDto
  }

  const adminRows = (accountId: string = player.accountId) =>
    testApp.db
      .select()
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.accountId, accountId), eq(ledgerEntries.reason, "admin")))

  const errorOf = (response: { body: unknown }): ApiErrorBody => response.body as ApiErrorBody

  describe("what a change does", () => {
    it("grants 500 gold to a player with 1,000 (US2-1)", async () => {
      await grantForTest(testApp.db, player.accountId, { gold: 1_000 })
      const view = await applied(
        request({ currencies: [{ currency: "gold", direction: "grant", amount: 500 }] })
      )
      expect(view.gold).toBe(1_500)
      expect(view.account.id).toBe(player.accountId)
    })

    it("removes 200 gold from a player with 1,500 (US2-2)", async () => {
      await grantForTest(testApp.db, player.accountId, { gold: 1_500 })
      const view = await applied(
        request({ currencies: [{ currency: "gold", direction: "remove", amount: 200 }] })
      )
      expect(view.gold).toBe(1_300)
    })

    it("applies a grant of gold and diamonds and a removal of two materials in one change (US2-3)", async () => {
      await grantForTest(testApp.db, player.accountId, {
        gold: 100,
        materials: { purity_stone: 4, enhancement_stone: 3 },
      })
      const view = await applied(
        request({
          currencies: [
            { currency: "gold", direction: "grant", amount: 500 },
            { currency: "diamonds", direction: "grant", amount: 20 },
            { currency: "purity_stone", direction: "remove", amount: 2 },
            { currency: "enhancement_stone", direction: "remove", amount: 3 },
          ],
        })
      )
      expect(view.gold).toBe(600)
      expect(view.diamonds).toBe(20)
      expect(view.materials.purity_stone).toBe(2)
      expect(view.materials.enhancement_stone).toBe(0)
      const state = await stateOf()
      expect(state.gold).toBe(600)
      expect(state.diamonds).toBe(20)
    })

    it("grants a material the player never had", async () => {
      const view = await applied(
        request({ currencies: [{ currency: "scroll_low", direction: "grant", amount: 7 }] })
      )
      expect(view.materials.scroll_low).toBe(7)
    })

    it("works the same on the admin's own account", async () => {
      const view = await applied(request(), admin.accountId)
      expect(view.account.id).toBe(admin.accountId)
      expect(view.gold).toBe(10)
      expect(await adminRows(admin.accountId)).toHaveLength(1)
    })

    it("accepts each currency's maximum amount", async () => {
      const view = await applied(
        request({
          currencies: [
            { currency: "gold", direction: "grant", amount: ADMIN_MAX_AMOUNT.gold },
            { currency: "diamonds", direction: "grant", amount: ADMIN_MAX_AMOUNT.diamonds },
            {
              currency: "scroll_low",
              direction: "grant",
              amount: ADMIN_MAX_AMOUNT.scroll_low,
            },
          ],
        })
      )
      expect(view.gold).toBe(ADMIN_MAX_AMOUNT.gold)
      expect(view.diamonds).toBe(ADMIN_MAX_AMOUNT.diamonds)
      expect(view.materials.scroll_low).toBe(ADMIN_MAX_AMOUNT.scroll_low)
    })

    it("accepts a 500-character note and stores it trimmed", async () => {
      const note = "n".repeat(500)
      await applied(request({ note: `  ${note}  ` }))
      const [row] = await adminRows()
      expect(row.details).toEqual({ note })
    })
  })

  describe("refusals that change nothing", () => {
    it("refuses removing 5 purity stones from a player with 2 and does not apply the gold grant (US2-4)", async () => {
      await grantForTest(testApp.db, player.accountId, { materials: { purity_stone: 2 } })
      const before = await stateOf()
      const response = await send(
        request({
          currencies: [
            { currency: "gold", direction: "grant", amount: 500 },
            { currency: "purity_stone", direction: "remove", amount: 5 },
          ],
        })
      )
      expect(response.status).toBe(409)
      expect(errorOf(response)).toMatchObject({
        code: "BALANCE_TOO_LOW",
        details: { currency: "purity_stone", owned: 2, requested: 5 },
      })
      const after = await stateOf()
      expect(after.gold).toBe(before.gold)
      expect(after.version).toBe(before.version)
      expect(await adminRows()).toHaveLength(0)
    })

    it("says owned 0 for a material the player never had", async () => {
      const response = await send(
        request({ currencies: [{ currency: "scroll_high", direction: "remove", amount: 1 }] })
      )
      expect(response.status).toBe(409)
      expect(errorOf(response).details).toEqual({
        currency: "scroll_high",
        owned: 0,
        requested: 1,
      })
    })

    it("refuses removing more gold than the player has, with the owned amount", async () => {
      await grantForTest(testApp.db, player.accountId, { gold: 50 })
      const response = await send(
        request({ currencies: [{ currency: "gold", direction: "remove", amount: 51 }] })
      )
      expect(response.status).toBe(409)
      expect(errorOf(response)).toMatchObject({
        code: "BALANCE_TOO_LOW",
        details: { currency: "gold", owned: 50, requested: 51 },
      })
    })

    it("refuses a grant that would take gold above 2,147,483,647 (BALANCE_TOO_HIGH)", async () => {
      const owned = MAX_STORED_BALANCE - 5
      await grantForTest(testApp.db, player.accountId, { gold: owned })
      const before = await stateOf()
      const response = await send(
        request({ currencies: [{ currency: "gold", direction: "grant", amount: 6 }] })
      )
      expect(response.status).toBe(409)
      expect(errorOf(response)).toMatchObject({
        code: "BALANCE_TOO_HIGH",
        details: { currency: "gold", owned, max: MAX_STORED_BALANCE },
      })
      const after = await stateOf()
      expect(after.gold).toBe(owned)
      expect(after.version).toBe(before.version)
      // A grant that exactly reaches the limit is fine.
      const view = await applied(
        request({ currencies: [{ currency: "gold", direction: "grant", amount: 5 }] })
      )
      expect(view.gold).toBe(MAX_STORED_BALANCE)
    })

    it("lets a refused request be sent again with the same id after the balance allows it", async () => {
      const body = request({
        currencies: [{ currency: "gold", direction: "remove", amount: 100 }],
      })
      const refused = await send(body)
      expect(refused.status).toBe(409)
      await grantForTest(testApp.db, player.accountId, { gold: 100 })
      const view = await applied(body)
      expect(view.gold).toBe(0)
    })
  })

  describe("400 VALIDATION_FAILED", () => {
    const tooBig = (currency: AdminCurrency) => ADMIN_MAX_AMOUNT[currency] + 1
    const cases: [string, Partial<AdminChangeRequest> | Record<string, unknown>, string][] = [
      ["no note", { note: undefined }, "note"],
      ["a note of only spaces", { note: "    " }, "note"],
      ["a note of 501 characters", { note: "n".repeat(501) }, "note"],
      ["a note that is not a string", { note: 5 }, "note"],
      ["amount 0", { currencies: [{ currency: "gold", direction: "grant", amount: 0 }] }, "currencies"],
      ["amount -1", { currencies: [{ currency: "gold", direction: "grant", amount: -1 }] }, "currencies"],
      ["amount 1.5", { currencies: [{ currency: "gold", direction: "grant", amount: 1.5 }] }, "currencies"],
      ["amount \"5\"", { currencies: [{ currency: "gold", direction: "grant", amount: "5" }] }, "currencies"],
      [
        "gold above its maximum",
        { currencies: [{ currency: "gold", direction: "grant", amount: tooBig("gold") }] },
        "currencies",
      ],
      [
        "diamonds above their maximum",
        { currencies: [{ currency: "diamonds", direction: "remove", amount: tooBig("diamonds") }] },
        "currencies",
      ],
      [
        "a material above its maximum",
        {
          currencies: [
            { currency: "purity_stone", direction: "grant", amount: tooBig("purity_stone") },
          ],
        },
        "currencies",
      ],
      [
        "an unknown currency",
        { currencies: [{ currency: "rubies", direction: "grant", amount: 1 }] },
        "currencies",
      ],
      [
        "an unknown direction",
        { currencies: [{ currency: "gold", direction: "steal", amount: 1 }] },
        "currencies",
      ],
      [
        "the same currency twice",
        {
          currencies: [
            { currency: "gold", direction: "grant", amount: 1 },
            { currency: "gold", direction: "remove", amount: 1 },
          ],
        },
        "currencies",
      ],
      ["an empty currency list", { currencies: [] }, "currencies"],
      ["no currency, grant or removal at all", { currencies: undefined }, "currencies"],
      ["a requestId that is not a UUID", { requestId: "not-a-uuid" }, "requestId"],
      ["no requestId", { requestId: undefined }, "requestId"],
    ]

    it.each(cases)("refuses %s and changes nothing", async (_name, override, field) => {
      const before = await stateOf()
      const response = await send(request(override as Partial<AdminChangeRequest>))
      expect(response.status, JSON.stringify(response.body)).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
      expect(Object.keys(errorOf(response).fields ?? {})).toContain(field)
      const after = await stateOf()
      expect(after.version).toBe(before.version)
      expect(after.gold).toBe(before.gold)
      expect(await adminRows()).toHaveLength(0)
    })

    it("refuses an :accountId that is not a UUID with fields.accountId", async () => {
      const response = await send(request(), "not-a-uuid")
      expect(response.status).toBe(400)
      expect(errorOf(response)).toMatchObject({
        code: "VALIDATION_FAILED",
        fields: { accountId: "must be a UUID" },
      })
    })

    it("refuses fields the route does not know", async () => {
      const response = await send({ ...request(), surprise: true })
      expect(response.status).toBe(400)
    })
  })

  describe("the target", () => {
    it("answers 404 PLAYER_NOT_FOUND for an unknown account and keeps the admin signed in", async () => {
      const response = await send(request(), randomUUID())
      expect(response.status).toBe(404)
      expect(errorOf(response)).toMatchObject({ code: "PLAYER_NOT_FOUND" })
      // The admin's own session still works.
      const again = await send(request())
      expect(again.status).toBe(200)
    })

    it("answers 404 for an account deleted just before the change", async () => {
      const deleted = await testApp.createSession("email")
      // The player state goes with the account (cascade).
      await testApp.db.delete(accounts).where(eq(accounts.id, deleted.accountId))
      const response = await send(request(), deleted.accountId)
      expect(response.status).toBe(404)
      expect(errorOf(response).code).toBe("PLAYER_NOT_FOUND")
    })
  })

  describe("idempotency", () => {
    it("answers a repeated requestId like the first time and changes balances once (US2-6)", async () => {
      const body = request({
        currencies: [
          { currency: "gold", direction: "grant", amount: 300 },
          { currency: "purity_stone", direction: "grant", amount: 2 },
        ],
      })
      const first = await send(body)
      const second = await send(body)
      expect(first.status).toBe(200)
      expect(second.status).toBe(200)
      expect(second.body).toEqual(first.body)
      const state = await stateOf()
      expect(state.gold).toBe(300)
      expect(state.materials.purity_stone).toBe(2)
      expect(await adminRows()).toHaveLength(1)
      expect(state.version).toBe((first.body as AdminPlayerView).version)
    })

    it("refuses a requestId that was used for another kind of request on that account", async () => {
      const requestId = randomUUID()
      const action = await testApp.http
        .post("/player/actions")
        .set("Authorization", `Bearer ${player.accessToken}`)
        .set("X-Device-Key", DEVICE_KEY)
        .send({ requestId, action: { type: "selectHero", heroId: "mage" } })
      expect(action.status).toBe(200)
      const response = await send(request({ requestId }))
      expect(response.status).toBe(400)
      expect(errorOf(response).code).toBe("VALIDATION_FAILED")
    })
  })

  describe("the ledger and the version", () => {
    it("writes one admin row with the signed deltas, the admin, the request and the note", async () => {
      await grantForTest(testApp.db, player.accountId, { gold: 1_000, materials: { purity_stone: 5 } })
      const body = request({
        note: "  Refund for bug  ",
        currencies: [
          { currency: "gold", direction: "remove", amount: 200 },
          { currency: "diamonds", direction: "grant", amount: 7 },
          { currency: "purity_stone", direction: "remove", amount: 2 },
        ],
      })
      await applied(body)
      const rows = await adminRows()
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        reason: "admin",
        goldDelta: -200,
        diamondsDelta: 7,
        materialDeltas: { purity_stone: -2 },
        adminAccountId: ADMIN_ID,
        requestId: body.requestId,
        itemId: null,
        itemChange: null,
      })
      expect(rows[0].details).toEqual({ note: "Refund for bug" })
    })

    it("raises the target's version by exactly 1 and shows the new balance in GET /player/state", async () => {
      const before = await stateOf()
      const view = await applied(request())
      expect(view.version).toBe(before.version + 1)
      const after = await stateOf()
      expect(after.version).toBe(before.version + 1)
      expect(after.gold).toBe(10)
    })

    it("keeps the ledger balanced after a mix of admin changes and a player action", async () => {
      await grantForTest(testApp.db, player.accountId, { gold: 100 })
      await applied(request({ currencies: [{ currency: "gold", direction: "grant", amount: 40 }] }))
      await testApp.http
        .post("/player/actions")
        .set("Authorization", `Bearer ${player.accessToken}`)
        .set("X-Device-Key", DEVICE_KEY)
        .send({ requestId: randomUUID(), action: { type: "selectHero", heroId: "archer" } })
      await applied(
        request({ currencies: [{ currency: "diamonds", direction: "grant", amount: 9 }] })
      )
      await applied(request({ currencies: [{ currency: "gold", direction: "remove", amount: 15 }] }))
      const [row] = await testApp.db
        .select({ gold: playerStates.gold })
        .from(playerStates)
        .where(eq(playerStates.accountId, player.accountId))
      expect(row.gold).toBe(125)
      // assertLedgerBalanced runs in afterEach for both accounts.
    })
  })

  describe("rate limit", () => {
    it("answers 429 on the 31st change in a minute", async () => {
      for (let call = 1; call <= 30; call++) {
        const response = await send(request())
        if (response.status !== 200) expect.fail(`call ${call} got ${response.status}`)
      }
      const response = await send(request())
      expect(response.status).toBe(429)
      expect(errorOf(response).code).toBe("RATE_LIMITED")
    })
  })

  describe("logging", () => {
    it("never logs the note", async () => {
      // Nest's logger writes to the process streams; console covers anything else.
      const spies = [
        ...(["log", "error", "warn", "debug"] as const).map((level) =>
          vi.spyOn(console, level).mockImplementation(() => undefined)
        ),
        vi.spyOn(process.stdout, "write").mockImplementation(() => true),
        vi.spyOn(process.stderr, "write").mockImplementation(() => true),
      ]
      try {
        await applied(request({ note: "a-very-private-reason" }))
        for (const spy of spies) {
          expect(JSON.stringify(spy.mock.calls)).not.toContain("a-very-private-reason")
        }
      } finally {
        for (const spy of spies) spy.mockRestore()
      }
    })
  })
})

// US2-7: an admin grant lands between a run's start and its end; the run's own grants add to it.
describe("an admin grant while the player has an active run (US2-7)", () => {
  const ADMIN_ID = randomUUID()
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>

  beforeEach(async () => {
    time = createMovableClock(new Date("2026-10-15T10:00:00.000Z"))
    testApp = await createTestApp({ clock: time.clock, config: { adminAccountIds: [ADMIN_ID] } })
  })

  afterEach(async () => {
    await testApp.close()
  })

  it("ends with the start balance plus the grant plus the run's gold, and the ledger balances", async () => {
    const admin = await testApp.createSession("email", { id: ADMIN_ID })
    const player = await testApp.createSession("guest")
    const { runId, deviceKey } = await startRun(testApp, player)

    const grant = await testApp.http
      .post(`/admin/players/${player.accountId}/changes`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        requestId: randomUUID(),
        note: "Mid-run grant",
        currencies: [{ currency: "gold", direction: "grant", amount: 100 }],
      })
    expect(grant.status, JSON.stringify(grant.body)).toBe(200)

    time.advanceMs(300_000)
    await claimRun(testApp, player, runId, deviceKey, [{ kind: "gear", index: 0, stageTimeMs: 0 }])
    const { state } = await endRun(testApp, player, runId, deviceKey, {
      outcome: "death",
      stageTimeMs: 300_000,
      bossesKilled: 0,
      killGold: 100,
    })

    expect(state.gold).toBe(200)
    await assertLedgerBalanced(testApp.db, player.accountId)
    await assertLedgerBalanced(testApp.db, admin.accountId)
  })
})
