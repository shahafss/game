import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host"
import { JwtService } from "@nestjs/jwt"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { AccessTokenGuard } from "../src/auth/access-token.guard"
import { AccessTokensService } from "../src/auth/access-tokens.service"
import type { CurrentSessionInfo } from "../src/auth/current-session.decorator"
import { RevocationList } from "../src/auth/revocation-list"
import { SessionsService } from "../src/auth/sessions.service"
import { hashToken } from "../src/auth/tokens"
import { sessions } from "../src/db/schema"
import { expectApiError } from "./helpers/apiErrors"
import { createMovableClock, insertAccount } from "./helpers/fixtures"
import { TEST_CONFIG } from "./helpers/testApp"
import { createTestDb } from "./helpers/testDb"
import type { TestDb } from "./helpers/testDb"

const START = new Date("2026-03-01T10:00:00.000Z")
const SECOND_MS = 1000
const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

describe("SessionsService", () => {
  let testDb: TestDb
  let time: ReturnType<typeof createMovableClock>
  let revocations: RevocationList
  let service: SessionsService
  let guestId: string
  let emailId: string

  beforeEach(async () => {
    testDb = await createTestDb()
    time = createMovableClock(START)
    revocations = new RevocationList(time.clock)
    service = new SessionsService(testDb.db, time.clock, revocations)
    guestId = await insertAccount(testDb.db, "guest", START)
    emailId = await insertAccount(testDb.db, "email", START)
  })

  afterEach(async () => {
    await testDb.close()
  })

  async function rowOf(sessionId: string) {
    const [row] = await testDb.db.select().from(sessions).where(eq(sessions.id, sessionId))
    return row
  }

  describe("create", () => {
    it("stores only the token hash, an empty retired list and no limit for a guest", async () => {
      const { sessionId, refreshToken } = await service.create(guestId, "guest")
      const row = await rowOf(sessionId)
      expect(row.refreshTokenHash).toBe(hashToken(refreshToken))
      expect(JSON.stringify(row)).not.toContain(refreshToken)
      expect(row.retiredRefreshTokens).toEqual([])
      expect(row.previousRefreshTokenHash).toBeNull()
      expect(row.absoluteExpiresAt).toBeNull()
      expect(row.createdAt.getTime()).toBe(START.getTime())
      expect(row.lastUsedAt.getTime()).toBe(START.getTime())
    })

    it("sets an absolute limit of now + 90 days for an email session", async () => {
      const { sessionId } = await service.create(emailId, "email")
      const row = await rowOf(sessionId)
      expect(row.absoluteExpiresAt?.getTime()).toBe(START.getTime() + 90 * DAY_MS)
    })
  })

  describe("rotate", () => {
    it("current token: returns a new token, sets previous and keeps the old previous retired", async () => {
      const { sessionId, refreshToken: first } = await service.create(guestId, "guest")
      const second = (await service.rotate(first)).refreshToken
      let row = await rowOf(sessionId)
      expect(row.refreshTokenHash).toBe(hashToken(second))
      expect(row.previousRefreshTokenHash).toBe(hashToken(first))
      expect(row.retiredRefreshTokens).toEqual([])

      time.advanceMs(SECOND_MS)
      const third = (await service.rotate(second)).refreshToken
      row = await rowOf(sessionId)
      expect(row.refreshTokenHash).toBe(hashToken(third))
      expect(row.previousRefreshTokenHash).toBe(hashToken(second))
      expect(row.retiredRefreshTokens).toEqual([
        { hash: hashToken(first), retiredAt: new Date(START.getTime() + SECOND_MS).toISOString() },
      ])
      expect(row.rotatedAt?.getTime()).toBe(START.getTime() + SECOND_MS)
      expect((await service.rotate(third)).sessionId).toBe(sessionId)
    })

    it("returns the session and account ids", async () => {
      const { sessionId, refreshToken } = await service.create(guestId, "guest")
      const rotated = await service.rotate(refreshToken)
      expect(rotated.sessionId).toBe(sessionId)
      expect(rotated.accountId).toBe(guestId)
    })

    it("keeps at most 5 retired hashes, dropping the oldest", async () => {
      const { sessionId, refreshToken } = await service.create(guestId, "guest")
      const issued = [refreshToken]
      for (let rotation = 0; rotation < 7; rotation++) {
        issued.push((await service.rotate(issued[rotation])).refreshToken)
      }
      const row = await rowOf(sessionId)
      // issued[0..7]; current = 7, previous = 6, retired = the newest five before that, oldest first.
      expect(row.retiredRefreshTokens.map((entry) => entry.hash)).toEqual(
        issued.slice(1, 6).map(hashToken)
      )
      const allKnown = row.retiredRefreshTokens.map((entry) => entry.hash)
      expect(allKnown).not.toContain(hashToken(issued[0]))
    })

    it("previous token (lost response): valid, the undelivered token is retired, previous unchanged", async () => {
      const { sessionId, refreshToken: first } = await service.create(guestId, "guest")
      const lost = (await service.rotate(first)).refreshToken

      const recovered = await service.rotate(first)
      const row = await rowOf(sessionId)
      expect(row.refreshTokenHash).toBe(hashToken(recovered.refreshToken))
      expect(row.previousRefreshTokenHash).toBe(hashToken(first))
      expect(row.retiredRefreshTokens.map((entry) => entry.hash)).toEqual([hashToken(lost)])
      expect(revocations.isRevoked(sessionId)).toBe(false)
    })

    it("retired token at most 30 s ago is forgiven", async () => {
      const { sessionId, refreshToken: first } = await service.create(guestId, "guest")
      const second = (await service.rotate(first)).refreshToken
      // `first` moves from previous to retired on this second rotation.
      const third = (await service.rotate(second)).refreshToken

      time.advanceMs(10 * SECOND_MS)
      const forgiven = await service.rotate(first)
      const row = await rowOf(sessionId)
      expect(row.refreshTokenHash).toBe(hashToken(forgiven.refreshToken))
      expect(row.previousRefreshTokenHash).toBe(hashToken(second))
      expect(row.retiredRefreshTokens.map((entry) => entry.hash)).toEqual([
        hashToken(first),
        hashToken(third),
      ])
      expect(revocations.isRevoked(sessionId)).toBe(false)
    })

    it("retired token more than 30 s ago is theft: session deleted and sid revoked", async () => {
      const { sessionId, refreshToken: first } = await service.create(guestId, "guest")
      let token = first
      for (let rotation = 0; rotation < 3; rotation++) {
        token = (await service.rotate(token)).refreshToken
      }
      time.advanceMs(31 * SECOND_MS)

      await expectApiError(service.rotate(first), "SESSION_INVALID")
      expect(await rowOf(sessionId)).toBeUndefined()
      expect(revocations.isRevoked(sessionId)).toBe(true)
    })

    it("unknown token is refused", async () => {
      await expectApiError(service.rotate("x".repeat(43)), "SESSION_INVALID")
    })

    it("theft scenario: the shared token's second holder is forgiven, then both end", async () => {
      const { sessionId, refreshToken: shared } = await service.create(guestId, "guest")
      const holderA = (await service.rotate(shared)).refreshToken
      const holderB = (await service.rotate(shared)).refreshToken
      expect(holderB).not.toBe(holderA)

      time.advanceMs(31 * SECOND_MS)
      await expectApiError(service.rotate(holderA), "SESSION_INVALID")
      expect(revocations.isRevoked(sessionId)).toBe(true)
      await expectApiError(service.rotate(holderB), "SESSION_INVALID")
    })

    it("lost response: the old token still works 10 minutes later, and the new one keeps working", async () => {
      const { refreshToken: first } = await service.create(guestId, "guest")
      await service.rotate(first)

      time.advanceMs(10 * 60 * SECOND_MS)
      const recovered = await service.rotate(first)
      const next = await service.rotate(recovered.refreshToken)
      expect(next.refreshToken).toBeTruthy()
    })

    it("two parallel rotations of the same token both succeed and the session survives", async () => {
      // PGlite serializes transactions on one connection, so this cannot prove the row lock
      // (research R16 "Testing limit"). It checks the previous/retired forgiveness under overlap.
      const { sessionId, refreshToken } = await service.create(guestId, "guest")
      const [one, two] = await Promise.all([
        service.rotate(refreshToken),
        service.rotate(refreshToken),
      ])
      expect(one.refreshToken).not.toBe(two.refreshToken)
      expect(await rowOf(sessionId)).toBeDefined()
      expect(revocations.isRevoked(sessionId)).toBe(false)
    })
  })

  describe("expiry", () => {
    it("email session idle for 14 days + 1 s: SESSION_EXPIRED and the row is deleted", async () => {
      const { sessionId, refreshToken } = await service.create(emailId, "email")
      time.advanceMs(14 * DAY_MS + SECOND_MS)
      await expectApiError(service.rotate(refreshToken), "SESSION_EXPIRED")
      expect(await rowOf(sessionId)).toBeUndefined()
    })

    it("email session idle for 13 days is fine", async () => {
      const { refreshToken } = await service.create(emailId, "email")
      time.advanceMs(13 * DAY_MS)
      expect((await service.rotate(refreshToken)).refreshToken).toBeTruthy()
    })

    it("email session refreshed daily still ends 90 days after creation", async () => {
      const { sessionId, refreshToken } = await service.create(emailId, "email")
      let token = refreshToken
      for (let day = 1; day <= 89; day++) {
        time.advanceMs(DAY_MS)
        token = (await service.rotate(token)).refreshToken
      }
      time.set(new Date(START.getTime() + 90 * DAY_MS + SECOND_MS))
      await expectApiError(service.rotate(token), "SESSION_EXPIRED")
      expect(await rowOf(sessionId)).toBeUndefined()
    })

    it("guest session unused for 400 days is fine", async () => {
      const { refreshToken } = await service.create(guestId, "guest")
      time.advanceMs(400 * DAY_MS)
      expect((await service.rotate(refreshToken)).refreshToken).toBeTruthy()
    })
  })

  it("setEmailLimits sets the absolute limit to now + 90 days", async () => {
    const { sessionId } = await service.create(guestId, "guest")
    time.advanceMs(5 * DAY_MS)
    await service.setEmailLimits(sessionId)
    const row = await rowOf(sessionId)
    expect(row.absoluteExpiresAt?.getTime()).toBe(START.getTime() + 95 * DAY_MS)
  })

  describe("revoke", () => {
    it("deletes only that session (current token) and revokes its sid", async () => {
      const first = await service.create(guestId, "guest")
      const other = await service.create(emailId, "email")
      await service.revoke(first.refreshToken)
      expect(await rowOf(first.sessionId)).toBeUndefined()
      expect(revocations.isRevoked(first.sessionId)).toBe(true)
      expect(await rowOf(other.sessionId)).toBeDefined()
      expect(revocations.isRevoked(other.sessionId)).toBe(false)
    })

    it("also accepts the previous token", async () => {
      const { sessionId, refreshToken: first } = await service.create(guestId, "guest")
      await service.rotate(first)
      await service.revoke(first)
      expect(await rowOf(sessionId)).toBeUndefined()
      expect(revocations.isRevoked(sessionId)).toBe(true)
    })

    it("refuses an unknown token", async () => {
      await expectApiError(service.revoke("x".repeat(43)), "SESSION_INVALID")
    })
  })

  describe("revokeAllForAccount", () => {
    it("revokes every sid after deleting the rows and still accepts a new session", async () => {
      const one = await service.create(emailId, "email")
      const two = await service.create(emailId, "email")
      const guest = await service.create(guestId, "guest")

      await service.revokeAllForAccount(emailId)
      expect(revocations.isRevoked(one.sessionId)).toBe(true)
      expect(revocations.isRevoked(two.sessionId)).toBe(true)
      expect(await rowOf(one.sessionId)).toBeUndefined()
      expect(await rowOf(two.sessionId)).toBeUndefined()
      expect(await rowOf(guest.sessionId)).toBeDefined()

      // A session created in the same second afterwards is accepted by the guard.
      const fresh = await service.create(emailId, "email")
      expect(revocations.isRevoked(fresh.sessionId)).toBe(false)
      const tokens = new AccessTokensService(
        new JwtService({ secret: TEST_CONFIG.jwtAccessSecret }),
        time.clock
      )
      const guard = new AccessTokenGuard(tokens, revocations)
      const request: { headers: Record<string, string>; currentSession?: CurrentSessionInfo } = {
        headers: {
          authorization: `Bearer ${tokens.issue({ accountId: emailId, sessionId: fresh.sessionId, kind: "email" }).token}`,
        },
      }
      expect(guard.canActivate(new ExecutionContextHost([request]))).toBe(true)
      expect(request.currentSession?.sessionId).toBe(fresh.sessionId)
    })

    it("deleteAllForAccount inside a transaction returns the sids and revokes nothing", async () => {
      const one = await service.create(emailId, "email")
      const two = await service.create(emailId, "email")

      const sessionIds = await testDb.db.transaction((tx) =>
        service.deleteAllForAccount(emailId, tx)
      )
      expect(sessionIds.sort()).toEqual([one.sessionId, two.sessionId].sort())
      expect(await rowOf(one.sessionId)).toBeUndefined()
      expect(revocations.isRevoked(one.sessionId)).toBe(false)

      service.revokeSessionIds(sessionIds)
      expect(revocations.isRevoked(one.sessionId)).toBe(true)
      expect(revocations.isRevoked(two.sessionId)).toBe(true)
    })

    it("a rolled-back transaction keeps the rows and revokes nothing", async () => {
      const one = await service.create(emailId, "email")
      await expect(
        testDb.db.transaction(async (tx) => {
          await service.deleteAllForAccount(emailId, tx)
          throw new Error("rollback")
        })
      ).rejects.toThrow("rollback")
      expect(await rowOf(one.sessionId)).toBeDefined()
      expect(revocations.isRevoked(one.sessionId)).toBe(false)
    })
  })

  describe("touch", () => {
    it("updates last_used_at only when it is older than 1 hour", async () => {
      const { sessionId } = await service.create(guestId, "guest")

      time.advanceMs(HOUR_MS - SECOND_MS)
      await service.touch(sessionId)
      expect((await rowOf(sessionId)).lastUsedAt.getTime()).toBe(START.getTime())

      time.advanceMs(2 * SECOND_MS)
      await service.touch(sessionId)
      expect((await rowOf(sessionId)).lastUsedAt.getTime()).toBe(time.clock().getTime())
    })
  })
})
