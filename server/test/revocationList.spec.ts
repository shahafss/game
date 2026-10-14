import { describe, expect, it } from "vitest"
import { RevocationList } from "../src/auth/revocation-list"
import { createMovableClock } from "./helpers/fixtures"

const MINUTE_MS = 60_000

describe("RevocationList", () => {
  it("revokes the given session ids and no others", () => {
    const list = new RevocationList(createMovableClock(new Date()).clock)
    list.revokeSessions(["sid-1", "sid-2"])
    expect(list.isRevoked("sid-1")).toBe(true)
    expect(list.isRevoked("sid-2")).toBe(true)
    expect(list.isRevoked("sid-3")).toBe(false)
  })

  it("prunes entries 11 minutes after insertion", () => {
    const time = createMovableClock(new Date("2026-03-01T10:00:00.000Z"))
    const list = new RevocationList(time.clock)
    list.revokeSessions(["sid-1"])

    time.advanceMs(10 * MINUTE_MS)
    expect(list.isRevoked("sid-1")).toBe(true)
    expect(list.size).toBe(1)

    time.advanceMs(MINUTE_MS + 1000)
    expect(list.isRevoked("sid-1")).toBe(false)
    expect(list.size).toBe(0)
  })

  it("prunes old entries when a new one is written", () => {
    const time = createMovableClock(new Date("2026-03-01T10:00:00.000Z"))
    const list = new RevocationList(time.clock)
    list.revokeSessions(["old"])
    time.advanceMs(12 * MINUTE_MS)
    list.revokeSessions(["new"])
    expect(list.size).toBe(1)
    expect(list.isRevoked("new")).toBe(true)
  })

  it("records bootTimeSeconds from the clock at construction, floored", () => {
    const time = createMovableClock(new Date("2026-03-01T10:00:00.999Z"))
    const list = new RevocationList(time.clock)
    time.advanceMs(5000)
    expect(list.bootTimeSeconds).toBe(
      Math.floor(new Date("2026-03-01T10:00:00.000Z").getTime() / 1000)
    )
  })
})
