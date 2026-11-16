import { describe, expect, it } from "vitest"
import { formatPercent, formatSignedPercent } from "@/data/statFormat"

describe("formatPercent", () => {
  it("rounds a ratio to a whole percent", () => {
    expect(formatPercent(1.25)).toBe("125%")
    expect(formatPercent(0.12)).toBe("12%")
    expect(formatPercent(0)).toBe("0%")
  })
})

describe("formatSignedPercent", () => {
  it("adds a plus sign for zero and positive results", () => {
    expect(formatSignedPercent(0.25)).toBe("+25%")
    expect(formatSignedPercent(0)).toBe("+0%")
  })

  it("keeps the minus sign of a negative result", () => {
    expect(formatSignedPercent(-0.05)).toBe("-5%")
  })

  it("uses the same rounding as formatPercent", () => {
    expect(formatSignedPercent(0.126)).toBe("+13%")
    expect(formatSignedPercent(0.004)).toBe("+0%")
  })
})
