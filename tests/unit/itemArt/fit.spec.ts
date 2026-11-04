import { describe, it, expect } from "vitest"
import { fitBox } from "../../../scripts/item-art/fit.ts"

// Feature 025 (T006): the scaled size and offset of a picture in its square cell.

describe("fitBox", () => {
  it("keeps the aspect, leaves the padding on the longer side and centres (lobby, 6 %)", () => {
    const fit = fitBox(200, 100, 128, 0.06)
    // 128 * (1 - 2 * 0.06) = 112.64 px for the longer side
    expect(fit.width).toBe(113)
    expect(fit.height).toBe(56)
    expect(fit.left).toBe(Math.floor((128 - fit.width) / 2))
    expect(fit.top).toBe(Math.floor((128 - fit.height) / 2))
    expect(fit.width / fit.height).toBeCloseTo(2, 1)
  })

  it("fills the longest side of the cell with no padding (run, 56 px)", () => {
    const wide = fitBox(300, 150, 56, 0)
    expect(wide).toEqual({ width: 56, height: 28, left: 0, top: 14 })
    const tall = fitBox(150, 300, 56, 0)
    expect(tall).toEqual({ width: 28, height: 56, left: 14, top: 0 })
    const square = fitBox(512, 512, 56, 0)
    expect(square).toEqual({ width: 56, height: 56, left: 0, top: 0 })
  })

  it("never goes past the cell and keeps at least one pixel", () => {
    for (const [w, h] of [
      [1, 1],
      [1, 500],
      [500, 1],
      [7, 3],
      [4000, 3999],
    ]) {
      for (const padding of [0, 0.06]) {
        const fit = fitBox(w, h, 56, padding)
        expect(fit.width).toBeGreaterThanOrEqual(1)
        expect(fit.height).toBeGreaterThanOrEqual(1)
        expect(fit.left).toBeGreaterThanOrEqual(0)
        expect(fit.top).toBeGreaterThanOrEqual(0)
        expect(fit.left + fit.width).toBeLessThanOrEqual(56)
        expect(fit.top + fit.height).toBeLessThanOrEqual(56)
      }
    }
  })

  it("rejects an empty picture", () => {
    expect(() => fitBox(0, 10, 56, 0)).toThrow()
    expect(() => fitBox(10, 0, 56, 0)).toThrow()
  })
})
