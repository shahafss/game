import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql"
import { eq } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { EmailTokensService } from "../src/auth/email-tokens.service"
import { PasswordResetService } from "../src/auth/password-reset.service"
import type { PasswordHasher } from "../src/auth/password"
import { SessionsService } from "../src/auth/sessions.service"
import { hashToken } from "../src/auth/tokens"
import { accounts, sessions } from "../src/db/schema"
import { fakeHasher } from "../test/helpers/fakeHasher"
import { createPgApp, startPostgres } from "./helpers/pgApp"
import type { PgApp } from "./helpers/pgApp"

const HOLD_MS = 200
const OLD_PASSWORD = "password1"
const NEW_PASSWORD = "password1234"

describe("row locks on a real Postgres", () => {
  let container: StartedPostgreSqlContainer
  let pgApp: PgApp
  let sessionsService: SessionsService
  // Sign-in pauses after a successful verify of OLD_PASSWORD while `pauseSignIn` is set.
  let pauseSignIn = false
  let signInReachedVerify: () => void = () => {}
  let releaseSignIn: () => void = () => {}
  let emailCounter = 0

  const pausingHasher: PasswordHasher = {
    hash: fakeHasher.hash,
    verify: async (plain, stored) => {
      const matches = await fakeHasher.verify(plain, stored)
      if (pauseSignIn && matches && plain === OLD_PASSWORD) {
        pauseSignIn = false
        const gate = new Promise<void>((resolve) => {
          releaseSignIn = resolve
        })
        signInReachedVerify()
        await gate
      }
      return matches
    },
  }

  beforeAll(async () => {
    container = await startPostgres()
    pgApp = await createPgApp(container, { hasher: pausingHasher })
    sessionsService = pgApp.app.get(SessionsService)
  })

  afterAll(async () => {
    await pgApp?.close()
    await container?.stop()
  })

  const insertEmailAccount = async (email: string, password: string): Promise<string> => {
    const [row] = await pgApp.db
      .insert(accounts)
      .values({
        kind: "email",
        email,
        passwordHash: await fakeHasher.hash(password),
        createdAt: new Date(),
      })
      .returning({ id: accounts.id })
    return row.id
  }

  const newEmailSession = async () => {
    emailCounter += 1
    const accountId = await insertEmailAccount(`rotation${emailCounter}@mail.com`, OLD_PASSWORD)
    const created = await sessionsService.create(accountId, "email")
    return { accountId, ...created }
  }

  // Holds the row lock of a session like a concurrent rotation that has not committed yet.
  const holdSessionLock = async (
    sessionId: string,
    change?: { current: string; previous: string }
  ) => {
    const holder = await pgApp.pool.connect()
    await holder.query("BEGIN")
    await holder.query("SELECT id FROM sessions WHERE id = $1 FOR UPDATE", [sessionId])
    if (change) {
      await holder.query(
        "UPDATE sessions SET refresh_token_hash = $2, previous_refresh_token_hash = $3 WHERE id = $1",
        [sessionId, change.current, change.previous]
      )
    }
    return holder
  }

  const wait = (milliseconds: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, milliseconds))

  // (lock) rotate must read the row under its own FOR UPDATE: without it, rotate would decide on
  // the stale row and overwrite the holder's change.
  it("makes a rotation wait for a held session row and decide on the fresh row", async () => {
    const { sessionId, refreshToken } = await newEmailSession()
    const concurrentToken = "token-of-the-concurrent-rotation"
    const holder = await holdSessionLock(sessionId, {
      current: hashToken(concurrentToken),
      previous: hashToken(refreshToken),
    })
    let rotationSettled = false
    try {
      const rotation = sessionsService.rotate(refreshToken).finally(() => {
        rotationSettled = true
      })
      await wait(HOLD_MS)
      expect(rotationSettled).toBe(false)

      await holder.query("COMMIT")
      const rotated = await rotation
      expect(rotated.sessionId).toBe(sessionId)

      const [row] = await pgApp.db.select().from(sessions).where(eq(sessions.id, sessionId))
      expect(row.refreshTokenHash).toBe(hashToken(rotated.refreshToken))
      expect(row.retiredRefreshTokens.map((entry) => entry.hash)).toContain(
        hashToken(concurrentToken)
      )
      expect(row.previousRefreshTokenHash).toBe(hashToken(refreshToken))
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined)
      holder.release()
    }
  })

  // (lock) Both refreshes start while the row is locked, so they truly overlap.
  it("serializes parallel rotations of one token: current path and previous path", async () => {
    const { sessionId, refreshToken } = await newEmailSession()
    const holder = await holdSessionLock(sessionId)
    try {
      const bothRotations = Promise.all([
        sessionsService.rotate(refreshToken),
        sessionsService.rotate(refreshToken),
      ])
      await wait(HOLD_MS)
      await holder.query("COMMIT")
      const [first, second] = await bothRotations

      expect(first.sessionId).toBe(sessionId)
      expect(second.sessionId).toBe(sessionId)
      expect(first.refreshToken).not.toBe(second.refreshToken)

      const rows = await pgApp.db.select().from(sessions).where(eq(sessions.id, sessionId))
      expect(rows).toHaveLength(1)
      const [row] = rows
      const hashes = [hashToken(first.refreshToken), hashToken(second.refreshToken)]
      // Exactly one new token is current; the loser's token was retired by the forgiven
      // rotation, and the original token is still the previous one.
      expect(hashes.filter((hash) => hash === row.refreshTokenHash)).toHaveLength(1)
      const loser = hashes.find((hash) => hash !== row.refreshTokenHash)
      expect(row.retiredRefreshTokens.map((entry) => entry.hash)).toContain(loser)
      expect(row.previousRefreshTokenHash).toBe(hashToken(refreshToken))
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined)
      holder.release()
    }
  })

  // Starts a sign-in that stops after its password check passed, until `release` is called.
  const startPausedSignIn = async (email: string) => {
    const reachedVerify = new Promise<void>((resolve) => {
      signInReachedVerify = resolve
    })
    pauseSignIn = true
    const response = pgApp.http
      .post("/auth/login")
      .set("X-Forwarded-For", "10.8.8.8")
      .send({ email, password: OLD_PASSWORD })
      .then((result) => result)
    await reachedVerify
    return { response, release: () => releaseSignIn() }
  }

  // (recheck) The password was reset before sign-in took the row lock, so the recheck fails it.
  it("rejects a sign-in whose password was reset while it was verifying (recheck)", async () => {
    const accountId = await insertEmailAccount("recheck@mail.com", OLD_PASSWORD)
    const tokens = pgApp.app.get(EmailTokensService)
    const passwordReset = pgApp.app.get(PasswordResetService)
    const signIn = await startPausedSignIn("recheck@mail.com")
    try {
      const resetToken = await tokens.issue(accountId, "reset_password")
      await expect(passwordReset.resetPassword(resetToken, NEW_PASSWORD)).resolves.toBe("changed")
    } finally {
      signIn.release()
    }
    const response = await signIn.response

    expect(response.status).toBe(401)
    expect(response.body).toMatchObject({ code: "INVALID_CREDENTIALS" })
    const remaining = await pgApp.db
      .select()
      .from(sessions)
      .where(eq(sessions.accountId, accountId))
    expect(remaining).toHaveLength(0)
  })

  // (lock) Sign-in locks the account row: an open transaction that changed the password hash
  // keeps it waiting. Without FOR UPDATE it would read the old hash and answer 200 at once.
  it("makes a sign-in wait for an open password change on the account (lock)", async () => {
    const accountId = await insertEmailAccount("lock@mail.com", OLD_PASSWORD)
    const signIn = await startPausedSignIn("lock@mail.com")
    const changer = await pgApp.pool.connect()
    let signInSettled = false
    try {
      await changer.query("BEGIN")
      await changer.query("UPDATE accounts SET password_hash = $2 WHERE id = $1", [
        accountId,
        await fakeHasher.hash(NEW_PASSWORD),
      ])
      signIn.release()
      const settled = signIn.response.finally(() => {
        signInSettled = true
      })
      await wait(HOLD_MS)
      expect(signInSettled).toBe(false)

      await changer.query("COMMIT")
      const response = await settled
      expect(response.status).toBe(401)
      expect(response.body).toMatchObject({ code: "INVALID_CREDENTIALS" })
    } finally {
      signIn.release()
      await changer.query("ROLLBACK").catch(() => undefined)
      changer.release()
    }
    const remaining = await pgApp.db
      .select()
      .from(sessions)
      .where(eq(sessions.accountId, accountId))
    expect(remaining).toHaveLength(0)
  })
})
