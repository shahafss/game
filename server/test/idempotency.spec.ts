import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { eq, sql } from "drizzle-orm"
import { apiError } from "../src/common/api-error"
import { actionRequests } from "../src/db/schema"
import { IdempotencyService } from "../src/player/idempotency.service"
import { LedgerService } from "../src/player-core/ledger.service"
import { randomUUID } from "node:crypto"
import { expectApiError } from "./helpers/apiErrors"
import { createMovableClock } from "./helpers/fixtures"
import { assertLedgerBalanced } from "./helpers/ledger"
import { createTestApp } from "./helpers/testApp"
import type { TestApp } from "./helpers/testApp"

// Feature 007 T014 (research R4, Constitution VII): a repeated request returns the stored result
// and never runs again; refusals are not stored; old rows are cleaned up.

const START = new Date("2026-10-15T10:00:00.000Z")
const DAY_MS = 24 * 3_600_000

describe("IdempotencyService", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>
  let idempotency: IdempotencyService
  const usedAccounts: string[] = []

  beforeEach(async () => {
    time = createMovableClock(START)
    testApp = await createTestApp({ clock: time.clock })
    idempotency = testApp.app.get(IdempotencyService)
    usedAccounts.length = 0
  })

  afterEach(async () => {
    vi.useRealTimers()
    for (const accountId of usedAccounts) await assertLedgerBalanced(testApp.db, accountId)
    await testApp.close()
  })

  const newAccount = async (): Promise<string> => {
    const { accountId } = await testApp.createSession("guest")
    usedAccounts.push(accountId)
    return accountId
  }

  const storedRows = (accountId: string) =>
    testApp.db.select().from(actionRequests).where(eq(actionRequests.accountId, accountId))

  describe("run", () => {
    it("runs the function once and stores its result", async () => {
      const accountId = await newAccount()
      const requestId = randomUUID()
      const work = vi.fn(async () => ({ kind: "ok" as const }))

      const result = await testApp.db.transaction((tx) =>
        idempotency.run(tx, accountId, requestId, "action", work)
      )

      expect(result).toEqual({ kind: "ok" })
      expect(work).toHaveBeenCalledTimes(1)
      const rows = await storedRows(accountId)
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ requestId, kind: "action", result: { kind: "ok" } })
      expect(rows[0].createdAt).toEqual(START)
    })

    it("returns the stored result on a repeat without running the function again", async () => {
      const accountId = await newAccount()
      const requestId = randomUUID()
      const first = vi.fn(async () => ({ newLevel: 4 }))
      const second = vi.fn(async () => ({ newLevel: 99 }))

      await testApp.db.transaction((tx) =>
        idempotency.run(tx, accountId, requestId, "action", first)
      )
      const repeated = await testApp.db.transaction((tx) =>
        idempotency.run(tx, accountId, requestId, "action", second)
      )

      expect(repeated).toEqual({ newLevel: 4 })
      expect(second).not.toHaveBeenCalled()
      expect(await storedRows(accountId)).toHaveLength(1)
    })

    it("does not repeat the ledger changes of a repeated request", async () => {
      const accountId = await newAccount()
      const ledger = testApp.app.get(LedgerService)
      const requestId = randomUUID()
      const grant = () =>
        testApp.db.transaction((tx) =>
          idempotency.run(tx, accountId, requestId, "action", async () => {
            await ledger.applyCurrency(tx, accountId, { gold: 10 }, "dev", { requestId })
            return { granted: 10 }
          })
        )

      await grant()
      await grant()

      const result = await testApp.db.execute(
        sql`SELECT gold FROM player_states WHERE account_id = ${accountId}`
      )
      const { gold } = result.rows[0] as { gold: number }
      expect(gold).toBe(10)
    })

    it("does not store a refusal, so the same request can run again", async () => {
      const accountId = await newAccount()
      const requestId = randomUUID()

      await expectApiError(
        testApp.db.transaction((tx) =>
          idempotency.run(tx, accountId, requestId, "action", async () =>
            apiError(409, "ITEM_NOT_FOUND", "No such item.")
          )
        ),
        "ITEM_NOT_FOUND"
      )
      expect(await storedRows(accountId)).toHaveLength(0)

      const work = vi.fn(async () => ({ kind: "ok" as const }))
      const result = await testApp.db.transaction((tx) =>
        idempotency.run(tx, accountId, requestId, "action", work)
      )
      expect(result).toEqual({ kind: "ok" })
      expect(work).toHaveBeenCalledTimes(1)
    })

    it("keeps request ids apart per account", async () => {
      const first = await newAccount()
      const second = await newAccount()
      const requestId = randomUUID()

      await testApp.db.transaction((tx) =>
        idempotency.run(tx, first, requestId, "action", async () => ({ owner: "first" }))
      )
      const result = await testApp.db.transaction((tx) =>
        idempotency.run(tx, second, requestId, "action", async () => ({ owner: "second" }))
      )

      expect(result).toEqual({ owner: "second" })
    })

    it("refuses a request id that was used for another kind of request", async () => {
      const accountId = await newAccount()
      const requestId = randomUUID()
      await testApp.db.transaction((tx) =>
        idempotency.run(tx, accountId, requestId, "action", async () => ({ kind: "ok" }))
      )
      const work = vi.fn(async () => ({ runId: "run-1" }))

      await expectApiError(
        testApp.db.transaction((tx) =>
          idempotency.run(tx, accountId, requestId, "run_start", work)
        ),
        "VALIDATION_FAILED"
      )
      expect(work).not.toHaveBeenCalled()
    })

    it("stores nothing when the caller's transaction rolls back", async () => {
      const accountId = await newAccount()
      const requestId = randomUUID()

      await expect(
        testApp.db.transaction(async (tx) => {
          await idempotency.run(tx, accountId, requestId, "action", async () => ({ kind: "ok" }))
          throw new Error("later step failed")
        })
      ).rejects.toThrow("later step failed")

      expect(await storedRows(accountId)).toHaveLength(0)
    })
  })

  describe("cleanup", () => {
    const insertRow = async (accountId: string, createdAt: Date): Promise<string> => {
      const requestId = randomUUID()
      await testApp.db.insert(actionRequests).values({
        accountId,
        requestId,
        kind: "action",
        result: { kind: "ok" },
        createdAt,
      })
      return requestId
    }

    it("deletes rows older than 7 days and keeps newer ones", async () => {
      const accountId = await newAccount()
      const old = await insertRow(accountId, new Date(START.getTime() - 7 * DAY_MS - 1_000))
      const fresh = await insertRow(accountId, new Date(START.getTime() - 7 * DAY_MS + 1_000))

      const removed = await idempotency.deleteExpired()

      expect(removed).toBe(1)
      const remaining = (await storedRows(accountId)).map((row) => row.requestId)
      expect(remaining).toEqual([fresh])
      expect(remaining).not.toContain(old)
    })

    it("cleans up at startup", async () => {
      const accountId = await newAccount()
      await insertRow(accountId, new Date(START.getTime() - 8 * DAY_MS))

      await idempotency.onApplicationBootstrap()

      expect(await storedRows(accountId)).toHaveLength(0)
    })

    it("cleans up again every 24 hours and stops the timer on shutdown", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
      const timedApp = await createTestApp({ clock: time.clock })
      try {
        const { accountId } = await timedApp.createSession("guest")
        const stale = randomUUID()
        await timedApp.db.insert(actionRequests).values({
          accountId,
          requestId: stale,
          kind: "action",
          result: {},
          createdAt: new Date(START.getTime() - 8 * DAY_MS),
        })
        expect(vi.getTimerCount()).toBeGreaterThanOrEqual(1)

        await vi.advanceTimersByTimeAsync(DAY_MS)

        await vi.waitFor(async () => {
          const rows = await timedApp.db
            .select()
            .from(actionRequests)
            .where(eq(actionRequests.accountId, accountId))
          expect(rows).toHaveLength(0)
        })
      } finally {
        await timedApp.close()
      }
      expect(vi.getTimerCount()).toBe(0)
    })
  })
})
