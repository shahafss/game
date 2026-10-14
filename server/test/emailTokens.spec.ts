import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { EmailTokensService } from "../src/auth/email-tokens.service"
import { hashToken } from "../src/auth/tokens"
import { emailTokens } from "../src/db/schema"
import { createMovableClock, insertAccount } from "./helpers/fixtures"
import { createTestDb } from "./helpers/testDb"
import type { TestDb } from "./helpers/testDb"

const START = new Date("2026-03-01T10:00:00.000Z")
const HOUR_MS = 3_600_000

describe("EmailTokensService", () => {
  let testDb: TestDb
  let time: ReturnType<typeof createMovableClock>
  let service: EmailTokensService
  let accountId: string

  beforeEach(async () => {
    testDb = await createTestDb()
    time = createMovableClock(START)
    service = new EmailTokensService(testDb.db, time.clock)
    accountId = await insertAccount(testDb.db, "email", START)
  })

  afterEach(async () => {
    await testDb.close()
  })

  it("issues a raw token, stores only its hash and sets the expiry per purpose", async () => {
    const verifyToken = await service.issue(accountId, "verify_email")
    const resetToken = await service.issue(accountId, "reset_password")

    const rows = await testDb.db.select().from(emailTokens)
    const verifyRow = rows.find((row) => row.purpose === "verify_email")
    const resetRow = rows.find((row) => row.purpose === "reset_password")
    expect(verifyRow?.tokenHash).toBe(hashToken(verifyToken))
    expect(resetRow?.tokenHash).toBe(hashToken(resetToken))
    expect(JSON.stringify(rows)).not.toContain(verifyToken)
    expect(verifyRow?.expiresAt.getTime()).toBe(START.getTime() + 24 * HOUR_MS)
    expect(resetRow?.expiresAt.getTime()).toBe(START.getTime() + HOUR_MS)
    expect(verifyRow?.createdAt.getTime()).toBe(START.getTime())
  })

  it("deletes earlier unused tokens of the same account and purpose", async () => {
    const first = await service.issue(accountId, "verify_email")
    const other = await service.issue(accountId, "reset_password")
    const second = await service.issue(accountId, "verify_email")

    const rows = await testDb.db.select().from(emailTokens)
    expect(rows).toHaveLength(2)
    expect(await service.peek(first, "verify_email")).toBeNull()
    expect(await service.peek(second, "verify_email")).toBe(accountId)
    expect(await service.peek(other, "reset_password")).toBe(accountId)
  })

  it("keeps used tokens when a new one is issued", async () => {
    const first = await service.issue(accountId, "verify_email")
    await service.consume(first, "verify_email")
    await service.issue(accountId, "verify_email")

    const used = await testDb.db
      .select()
      .from(emailTokens)
      .where(eq(emailTokens.tokenHash, hashToken(first)))
    expect(used).toHaveLength(1)
    expect(used[0].usedAt?.getTime()).toBe(START.getTime())
  })

  it("consume returns the account id once, then null", async () => {
    const token = await service.issue(accountId, "verify_email")
    expect(await service.consume(token, "verify_email")).toBe(accountId)
    expect(await service.consume(token, "verify_email")).toBeNull()
  })

  it("returns null for an expired token", async () => {
    const token = await service.issue(accountId, "reset_password")
    time.advanceMs(HOUR_MS + 1000)
    expect(await service.peek(token, "reset_password")).toBeNull()
    expect(await service.consume(token, "reset_password")).toBeNull()
  })

  it("returns null for the wrong purpose and for an unknown token", async () => {
    const token = await service.issue(accountId, "verify_email")
    expect(await service.consume(token, "reset_password")).toBeNull()
    expect(await service.peek(token, "reset_password")).toBeNull()
    expect(await service.consume("unknown-token", "verify_email")).toBeNull()
    // The wrong-purpose attempt did not use the token up.
    expect(await service.consume(token, "verify_email")).toBe(accountId)
  })

  it("peek returns the account id without consuming", async () => {
    const token = await service.issue(accountId, "reset_password")
    expect(await service.peek(token, "reset_password")).toBe(accountId)
    expect(await service.peek(token, "reset_password")).toBe(accountId)
    expect(await service.consume(token, "reset_password")).toBe(accountId)
    expect(await service.peek(token, "reset_password")).toBeNull()
  })
})
