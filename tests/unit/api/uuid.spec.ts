import { describe, it, expect, vi, afterEach } from "vitest"
import { isUuid, randomUuid } from "@/api/uuid"

// Feature 007 T018: a UUID v4 helper built on crypto.getRandomValues, because
// crypto.randomUUID needs a secure context and a phone testing over the LAN has none.

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe("randomUuid", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("returns a version 4 UUID in canonical lowercase form", () => {
    for (let attempt = 0; attempt < 200; attempt++) {
      expect(randomUuid()).toMatch(UUID_V4)
    }
  })

  it("returns different values", () => {
    const values = new Set(Array.from({ length: 200 }, () => randomUuid()))
    expect(values.size).toBe(200)
  })

  it("works without crypto.randomUUID (an insecure context)", () => {
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) })
    expect(globalThis.crypto.randomUUID).toBeUndefined()
    expect(randomUuid()).toMatch(UUID_V4)
  })

  it("builds the value from crypto.getRandomValues only", () => {
    const getRandomValues = vi.fn(<T extends ArrayBufferView | null>(array: T): T => {
      const bytes = new Uint8Array((array as Uint8Array).buffer)
      bytes.fill(0xff)
      return array
    })
    vi.stubGlobal("crypto", { getRandomValues })

    expect(randomUuid()).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff")
    expect(getRandomValues).toHaveBeenCalled()
  })
})

describe("isUuid", () => {
  it.each([
    "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c",
    "00000000-0000-4000-8000-000000000000",
    "2B0F3C2E-8F4A-4B6E-9D1A-5C7E2F3A4B5C",
  ])("accepts %s", (value) => {
    expect(isUuid(value)).toBe(true)
  })

  it.each([
    "",
    "not-a-uuid",
    "2b0f3c2e8f4a4b6e9d1a5c7e2f3a4b5c",
    "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5",
    "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5cc",
    "zb0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c",
  ])("rejects %j", (value) => {
    expect(isUuid(value)).toBe(false)
  })

  it("rejects values that are not strings", () => {
    expect(isUuid(undefined)).toBe(false)
    expect(isUuid(null)).toBe(false)
    expect(isUuid(5)).toBe(false)
  })
})
