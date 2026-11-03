import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { randomUUID } from "node:crypto"
import { eq } from "drizzle-orm"
import { accounts } from "../src/db/schema"
import { TEST_CONFIG, createTestApp } from "./helpers/testApp"
import type { TestApp } from "./helpers/testApp"

// Feature 024 T003: the helpers let an admin spec pick the id of a session's account.
describe("test helpers for admin specs", () => {
  let testApp: TestApp

  beforeEach(async () => {
    testApp = await createTestApp()
  })

  afterEach(async () => {
    await testApp.close()
  })

  it("has no admins in the shared test config", () => {
    expect(TEST_CONFIG.adminAccountIds).toEqual([])
  })

  it("createSession(kind, { id }) creates the account with that id", async () => {
    const id = randomUUID()
    const session = await testApp.createSession("email", { id })
    expect(session.accountId).toBe(id)
    const rows = await testApp.db.select().from(accounts).where(eq(accounts.id, id))
    expect(rows).toHaveLength(1)
    const response = await testApp.http
      .get("/player/state")
      .set("Authorization", `Bearer ${session.accessToken}`)
    expect(response.status).toBe(200)
  })

  it("createSession without an id still picks a random one", async () => {
    const first = await testApp.createSession("guest")
    const second = await testApp.createSession("guest")
    expect(first.accountId).not.toBe(second.accountId)
  })
})
