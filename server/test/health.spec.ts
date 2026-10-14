import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createTestApp, type TestApp } from "./helpers/testApp"

describe("GET /health", () => {
  let testApp: TestApp

  beforeAll(async () => {
    testApp = await createTestApp()
  })

  afterAll(async () => {
    await testApp.close()
  })

  it("returns 200 with status ok", async () => {
    const response = await testApp.http.get("/health")
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: "ok" })
  })
})
