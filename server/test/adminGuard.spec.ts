import { HttpException } from "@nestjs/common"
import type { ExecutionContext } from "@nestjs/common"
import { describe, expect, it } from "vitest"
import { AdminGuard } from "../src/admin/admin.guard"
import type { CurrentSessionInfo } from "../src/auth/current-session.decorator"
import { TEST_CONFIG } from "./helpers/testApp"

// Feature 024 T005 (research R2): the guard compares the caller's account id with the configured
// list. A fake ExecutionContext is enough; no app is needed.

const ADMIN_ID = "a1b2c3d4-0000-4000-8000-0000000000aa"

const contextFor = (session: CurrentSessionInfo | undefined): ExecutionContext => {
  const request = { currentSession: session }
  const context = { switchToHttp: () => ({ getRequest: () => request }) }
  // Only switchToHttp().getRequest() is used by the guard.
  return context as unknown as ExecutionContext
}

const sessionOf = (accountId: string): CurrentSessionInfo => ({
  accountId,
  sessionId: "session-1",
  kind: "email",
})

const guardFor = (adminAccountIds: readonly string[]): AdminGuard =>
  new AdminGuard({ ...TEST_CONFIG, adminAccountIds })

const refusalOf = (call: () => unknown): HttpException => {
  try {
    call()
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException)
    return error as HttpException
  }
  return expect.fail("expected the guard to refuse")
}

describe("AdminGuard", () => {
  it("lets an admin id pass", () => {
    expect(guardFor([ADMIN_ID]).canActivate(contextFor(sessionOf(ADMIN_ID)))).toBe(true)
  })

  it("refuses a non-admin id with 403 ADMIN_ONLY", () => {
    const error = refusalOf(() => guardFor([ADMIN_ID]).canActivate(contextFor(sessionOf("other"))))
    expect(error.getStatus()).toBe(403)
    expect(error.getResponse()).toEqual({ code: "ADMIN_ONLY", message: "Admins only." })
  })

  it("refuses a missing session with 403 ADMIN_ONLY", () => {
    const error = refusalOf(() => guardFor([ADMIN_ID]).canActivate(contextFor(undefined)))
    expect(error.getStatus()).toBe(403)
    expect(error.getResponse()).toEqual({ code: "ADMIN_ONLY", message: "Admins only." })
  })

  it("refuses everyone when the list is empty", () => {
    const error = refusalOf(() => guardFor([]).canActivate(contextFor(sessionOf(ADMIN_ID))))
    expect(error.getResponse()).toMatchObject({ code: "ADMIN_ONLY" })
  })

  it("compares ids lowercased", () => {
    const guard = guardFor([ADMIN_ID])
    expect(guard.canActivate(contextFor(sessionOf(ADMIN_ID.toUpperCase())))).toBe(true)
  })
})
