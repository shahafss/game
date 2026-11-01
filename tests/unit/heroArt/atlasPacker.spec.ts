import { describe, it, expect } from "vitest"
import { atlasFrameName, packAtlas, toPhaserJsonHash } from "../../../scripts/hero-art/atlas.ts"
import type { AtlasEntry, Placement } from "../../../scripts/hero-art/atlas.ts"

// Feature 017 (T007): the packing maths only, no images.

const PADDING = 2

function entry(name: string, w: number, h: number): AtlasEntry {
  return { name, w, h, offsetX: 0, offsetY: 0, sourceW: w, sourceH: h }
}

function overlaps(a: Placement, b: Placement): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

describe("packAtlas", () => {
  it("picks the smallest power-of-two page that holds the frames", () => {
    const entries = [entry("a", 30, 30), entry("b", 30, 30)]
    const page = packAtlas(entries, 2048)
    // 30 + 2 px padding + 30 = 62 wide, 30 high: 64x32 is the smallest page (the wider of the
    // two 2048 px^2 pages)
    expect({ width: page.width, height: page.height }).toEqual({ width: 64, height: 32 })
    expect(page.placements).toHaveLength(2)
  })

  it("never overlaps frames, keeps 2 px of padding and stays inside the page", () => {
    const entries = Array.from({ length: 40 }, (_, index) =>
      entry(`f${index}`, 20 + ((index * 7) % 50), 15 + ((index * 11) % 60))
    )
    const page = packAtlas(entries, 2048)
    for (const placement of page.placements) {
      expect(placement.x).toBeGreaterThanOrEqual(0)
      expect(placement.y).toBeGreaterThanOrEqual(0)
      expect(placement.x + placement.w).toBeLessThanOrEqual(page.width)
      expect(placement.y + placement.h).toBeLessThanOrEqual(page.height)
    }
    for (let i = 0; i < page.placements.length; i++) {
      for (let j = i + 1; j < page.placements.length; j++) {
        const a = page.placements[i]
        const grown = {
          ...a,
          x: a.x - PADDING,
          y: a.y - PADDING,
          w: a.w + 2 * PADDING,
          h: a.h + 2 * PADDING,
        }
        expect(overlaps(grown, page.placements[j])).toBe(false)
      }
    }
  })

  it("places every entry once with its trimmed size", () => {
    const entries = [entry("tall", 10, 90), entry("wide", 80, 10), entry("small", 5, 5)]
    const page = packAtlas(entries, 2048)
    const byName = new Map(page.placements.map((placement) => [placement.name, placement]))
    expect([...byName.keys()].sort()).toEqual(["small", "tall", "wide"])
    expect(byName.get("tall")).toMatchObject({ w: 10, h: 90 })
    expect(byName.get("wide")).toMatchObject({ w: 80, h: 10 })
  })

  it("is deterministic", () => {
    const entries = Array.from({ length: 12 }, (_, index) => entry(`f${index}`, 30 + index, 25))
    expect(packAtlas(entries, 2048)).toEqual(packAtlas([...entries].reverse(), 2048))
  })

  it("packs a frame as wide as the page without padding at the page edge", () => {
    const page = packAtlas([entry("full", 256, 256)], 256)
    expect(page).toMatchObject({ width: 256, height: 256 })
  })

  it("throws, naming the atlas, when the set does not fit one page", () => {
    const entries = Array.from({ length: 5 }, (_, index) => entry(`f${index}`, 300, 300))
    expect(() => packAtlas(entries, 512, "run")).toThrow(/run.*does not fit one 512 page/)
    expect(() => packAtlas([entry("huge", 600, 10)], 512, "lobby")).toThrow(
      /lobby.*does not fit one 512 page/
    )
  })

  it("throws for an empty frame", () => {
    expect(() => packAtlas([entry("empty", 0, 10)], 2048)).toThrow(/empty/)
  })
})

describe("toPhaserJsonHash", () => {
  it("writes frame, rotated, trimmed, spriteSourceSize and sourceSize per frame", () => {
    const entries: AtlasEntry[] = [
      {
        name: "knight1/Body",
        w: 100,
        h: 80,
        offsetX: 10,
        offsetY: 20,
        sourceW: 120,
        sourceH: 110,
      },
      entry("knight1/Head", 50, 50),
    ]
    const page = packAtlas(entries, 2048)
    const file = toPhaserJsonHash("run-atlas.webp", page, entries, 0.18)
    const body = file.frames["knight1/Body"]
    const placement = page.placements.find((candidate) => candidate.name === "knight1/Body")
    if (!placement) throw new Error("Body was not placed")
    expect(body).toEqual({
      frame: { x: placement.x, y: placement.y, w: 100, h: 80 },
      rotated: false,
      trimmed: true,
      spriteSourceSize: { x: 10, y: 20, w: 100, h: 80 },
      sourceSize: { w: 120, h: 110 },
    })
    expect(file.frames["knight1/Head"]).toMatchObject({
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: 50, h: 50 },
      sourceSize: { w: 50, h: 50 },
    })
    expect(file.meta).toEqual({
      image: "run-atlas.webp",
      size: { w: page.width, h: page.height },
      scale: 0.18,
    })
  })

  it("lists the frames in a stable (sorted) key order", () => {
    const entries = [entry("b", 10, 10), entry("a", 10, 10), entry("c", 10, 10)]
    const page = packAtlas(entries, 2048)
    const file = toPhaserJsonHash("x.webp", page, entries, 1)
    expect(Object.keys(file.frames)).toEqual(["a", "b", "c"])
  })

  it("throws when an entry has no placement", () => {
    const entries = [entry("a", 10, 10)]
    const page = packAtlas(entries, 2048)
    expect(() => toPhaserJsonHash("x.webp", page, [...entries, entry("b", 5, 5)], 1)).toThrow(/b/)
  })
})

// Feature 017: art source change (R19). The frame name is the character and the image.
describe("atlasFrameName", () => {
  it("joins the character id and the image", () => {
    expect(atlasFrameName("knight2", "Head")).toBe("knight2/Head")
    expect(atlasFrameName("shaman1", "Face_01")).toBe("shaman1/Face_01")
  })
})
