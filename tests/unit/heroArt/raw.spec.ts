import { describe, it, expect } from "vitest"
import { alphaBox } from "../../../scripts/hero-art/raw.ts"
import type { RawImage } from "../../../scripts/hero-art/raw.ts"

// Feature 018 (T002): the trimming helper shared by the hero and effects builds. Pure, no files.

function imageOf(width: number, height: number, opaque: Array<[number, number]>): RawImage {
  const data = Buffer.alloc(width * height * 4)
  for (const [x, y] of opaque) data[(y * width + x) * 4 + 3] = 255
  return { width, height, data }
}

describe("alphaBox", () => {
  it("returns null for a fully transparent image", () => {
    expect(alphaBox(imageOf(4, 3, []))).toBeNull()
  })

  it("returns a 1x1 box at the position of a single opaque pixel", () => {
    expect(alphaBox(imageOf(5, 4, [[3, 2]]))).toEqual({ x: 3, y: 2, w: 1, h: 1 })
  })

  it("returns the bounding box of an L shape", () => {
    const lShape: Array<[number, number]> = [
      [1, 1],
      [1, 2],
      [1, 3],
      [2, 3],
      [3, 3],
    ]
    expect(alphaBox(imageOf(6, 6, lShape))).toEqual({ x: 1, y: 1, w: 3, h: 3 })
  })

  it("counts any alpha above zero as opaque", () => {
    const image = imageOf(3, 3, [])
    image.data[(1 * 3 + 1) * 4 + 3] = 1
    expect(alphaBox(image)).toEqual({ x: 1, y: 1, w: 1, h: 1 })
  })
})
