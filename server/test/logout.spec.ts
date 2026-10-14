import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createMovableClock } from "./helpers/fixtures"
import { createTestApp } from "./helpers/testApp"
import type { TestApp } from "./helpers/testApp"

const START = new Date("2026-03-01T10:00:00.000Z")
const PAST_ACCESS_TOKEN_EXPIRY_MS = 11 * 60_000

describe("POST /auth/logout", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>

  beforeEach(async () => {
    time = createMovableClock(START)
    testApp = await createTestApp({ clock: time.clock })
  })

  afterEach(async () => {
    await testApp.close()
  })

  it("answers 204 and ends the session at once for both of its tokens (SC-011)", async () => {
    const session = await testApp.createSession("email")
    await testApp.http
      .get("/auth/me")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(200)

    await testApp.http.post("/auth/logout").send({ refreshToken: session.refreshToken }).expect(204)

    const me = await testApp.http
      .get("/auth/me")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(401)
    expect(me.body).toMatchObject({ code: "SESSION_INVALID" })
    const refresh = await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: session.refreshToken })
      .expect(401)
    expect(refresh.body).toMatchObject({ code: "SESSION_INVALID" })
  })

  it("leaves a second session of the same account working", async () => {
    const first = await testApp.createSession("email")
    const second = await testApp.createSession("email")

    await testApp.http.post("/auth/logout").send({ refreshToken: first.refreshToken }).expect(204)

    await testApp.http
      .get("/auth/me")
      .set("Authorization", `Bearer ${second.accessToken}`)
      .expect(200)
    await testApp.http.post("/auth/refresh").send({ refreshToken: second.refreshToken }).expect(200)
  })

  it("needs only the refresh token, so an expired access token does not matter", async () => {
    const session = await testApp.createSession("email")
    time.advanceMs(PAST_ACCESS_TOKEN_EXPIRY_MS)
    const expired = await testApp.http
      .get("/auth/me")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(401)
    expect(expired.body).toMatchObject({ code: "TOKEN_EXPIRED" })

    await testApp.http.post("/auth/logout").send({ refreshToken: session.refreshToken }).expect(204)

    await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: session.refreshToken })
      .expect(401)
  })

  it("accepts the previous refresh token after a rotation and ends the session", async () => {
    const session = await testApp.createSession("email")
    const rotated = await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: session.refreshToken })
      .expect(200)
    const newAccessToken = (rotated.body as { accessToken: string }).accessToken

    await testApp.http.post("/auth/logout").send({ refreshToken: session.refreshToken }).expect(204)

    const me = await testApp.http
      .get("/auth/me")
      .set("Authorization", `Bearer ${newAccessToken}`)
      .expect(401)
    expect(me.body).toMatchObject({ code: "SESSION_INVALID" })
  })

  it("accepts a guest session (used when a guest switches accounts)", async () => {
    const session = await testApp.createSession("guest")

    await testApp.http.post("/auth/logout").send({ refreshToken: session.refreshToken }).expect(204)

    await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: session.refreshToken })
      .expect(401)
  })

  it("answers 401 SESSION_INVALID for an unknown refresh token", async () => {
    const response = await testApp.http
      .post("/auth/logout")
      .send({ refreshToken: "a".repeat(43) })
      .expect(401)
    expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
  })

  it("answers 401 SESSION_INVALID when the same token is used twice", async () => {
    const session = await testApp.createSession("email")
    await testApp.http.post("/auth/logout").send({ refreshToken: session.refreshToken }).expect(204)

    const response = await testApp.http
      .post("/auth/logout")
      .send({ refreshToken: session.refreshToken })
      .expect(401)
    expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
  })

  it("answers 400 for a missing body or a malformed token", async () => {
    await testApp.http.post("/auth/logout").send({}).expect(400)
    await testApp.http.post("/auth/logout").send({ refreshToken: "short" }).expect(400)
  })
})
