import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { sql } from "drizzle-orm"
import { createTestDb, type TestDb } from "./helpers/testDb"

const NOW = "2026-01-01T00:00:00Z"

function errorCode(error: unknown): string | undefined {
  const direct = (error as { code?: string } | null)?.code
  if (direct) return direct
  return (error as { cause?: { code?: string } } | null)?.cause?.code
}

async function expectViolation(statement: Promise<unknown>, code: string): Promise<void> {
  let caught: unknown
  try {
    await statement
  } catch (error) {
    caught = error
  }
  expect(caught, "expected the statement to fail").toBeDefined()
  expect(errorCode(caught)).toBe(code)
}

const CHECK_VIOLATION = "23514"
const UNIQUE_VIOLATION = "23505"
const NOT_NULL_VIOLATION = "23502"

describe("database schema invariants", () => {
  let testDb: TestDb

  beforeEach(async () => {
    testDb = await createTestDb()
  })

  afterEach(async () => {
    await testDb.close()
  })

  async function insertGuest(): Promise<string> {
    const result = await testDb.db.execute(
      sql`INSERT INTO accounts (kind, created_at) VALUES ('guest', ${NOW}) RETURNING id`
    )
    return (result.rows[0] as { id: string }).id
  }

  async function insertEmailAccount(email: string): Promise<string> {
    const result = await testDb.db.execute(
      sql`INSERT INTO accounts (kind, email, password_hash, created_at)
          VALUES ('email', ${email}, 'scrypt$x', ${NOW}) RETURNING id`
    )
    return (result.rows[0] as { id: string }).id
  }

  async function insertSession(accountId: string, refreshHash: string): Promise<void> {
    await testDb.db.execute(
      sql`INSERT INTO sessions (account_id, refresh_token_hash, created_at, last_used_at)
          VALUES (${accountId}, ${refreshHash}, ${NOW}, ${NOW})`
    )
  }

  async function count(table: string): Promise<number> {
    const result = await testDb.db.execute(sql.raw(`SELECT count(*)::int AS total FROM ${table}`))
    return (result.rows[0] as { total: number }).total
  }

  it("rejects a guest with an email", async () => {
    await expectViolation(
      testDb.db.execute(
        sql`INSERT INTO accounts (kind, email, created_at) VALUES ('guest', 'a@b.co', ${NOW})`
      ),
      CHECK_VIOLATION
    )
  })

  it("rejects an email account without a password hash", async () => {
    await expectViolation(
      testDb.db.execute(
        sql`INSERT INTO accounts (kind, email, created_at) VALUES ('email', 'a@b.co', ${NOW})`
      ),
      CHECK_VIOLATION
    )
  })

  it("rejects a guest with a password hash and an unknown kind", async () => {
    await expectViolation(
      testDb.db.execute(
        sql`INSERT INTO accounts (kind, password_hash, created_at) VALUES ('guest', 'h', ${NOW})`
      ),
      CHECK_VIOLATION
    )
    await expectViolation(
      testDb.db.execute(sql`INSERT INTO accounts (kind, created_at) VALUES ('admin', ${NOW})`),
      CHECK_VIOLATION
    )
  })

  it("rejects two accounts with the same email", async () => {
    await insertEmailAccount("a@b.co")
    await expectViolation(insertEmailAccount("a@b.co"), UNIQUE_VIOLATION)
  })

  it("rejects an account without created_at (no database default)", async () => {
    await expectViolation(
      testDb.db.execute(sql`INSERT INTO accounts (kind) VALUES ('guest')`),
      NOT_NULL_VIOLATION
    )
  })

  it("cascades account deletion to sessions and email tokens", async () => {
    const accountId = await insertEmailAccount("a@b.co")
    await insertSession(accountId, "hash-1")
    await testDb.db.execute(
      sql`INSERT INTO email_tokens (account_id, purpose, token_hash, expires_at, created_at)
          VALUES (${accountId}, 'verify_email', 'token-1', ${NOW}, ${NOW})`
    )
    expect(await count("sessions")).toBe(1)
    expect(await count("email_tokens")).toBe(1)

    await testDb.db.execute(sql`DELETE FROM accounts WHERE id = ${accountId}`)

    expect(await count("sessions")).toBe(0)
    expect(await count("email_tokens")).toBe(0)
  })

  it("rejects an email token purpose outside the allowed set", async () => {
    const accountId = await insertEmailAccount("a@b.co")
    await expectViolation(
      testDb.db.execute(
        sql`INSERT INTO email_tokens (account_id, purpose, token_hash, expires_at, created_at)
            VALUES (${accountId}, 'other', 'token-1', ${NOW}, ${NOW})`
      ),
      CHECK_VIOLATION
    )
  })

  it("keeps refresh_token_hash unique and accepts a NULL absolute_expires_at", async () => {
    const accountId = await insertGuest()
    await insertSession(accountId, "same-hash")
    await expectViolation(insertSession(accountId, "same-hash"), UNIQUE_VIOLATION)

    const result = await testDb.db.execute(
      sql`SELECT absolute_expires_at, retired_refresh_tokens FROM sessions`
    )
    const row = result.rows[0] as {
      absolute_expires_at: Date | null
      retired_refresh_tokens: unknown
    }
    expect(row.absolute_expires_at).toBeNull()
    expect(row.retired_refresh_tokens).toEqual([])
  })
})
