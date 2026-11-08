import { describe, it, expect } from "vitest"
import type { RawImage } from "../../../scripts/hero-art/raw.ts"
import {
  cutoutCheckerboard,
  outerGlow,
  prepareSourceFrame,
  radialMask,
  rotateHue,
} from "../../../scripts/effect-art/cutout.ts"

// Feature 028 revision 1 (T031): the pure pixel helpers of the skills atlas build. Synthetic
// images only; no file is read. The default test environment is used (tests/setup.ts needs a window).

type Rgb = [number, number, number]

const CHECK_LIGHT: Rgb = [250, 250, 250]
const CHECK_GREY: Rgb = [200, 200, 200]
const OUTLINE: Rgb = [40, 40, 40]
const BODY: Rgb = [120, 120, 130]
const HIGHLIGHT: Rgb = [245, 245, 245]
const SQUARE_PX = 4

function makeImage(width: number, height: number, colourAt: (x: number, y: number) => Rgb) {
  const data = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [red, green, blue] = colourAt(x, y)
      const offset = (y * width + x) * 4
      data[offset] = red
      data[offset + 1] = green
      data[offset + 2] = blue
      data[offset + 3] = 255
    }
  }
  return { width, height, data } satisfies RawImage
}

function checker(x: number, y: number): Rgb {
  return (Math.floor(x / SQUARE_PX) + Math.floor(y / SQUARE_PX)) % 2 === 0
    ? CHECK_LIGHT
    : CHECK_GREY
}

const alphaAt = (image: RawImage, x: number, y: number): number =>
  image.data[(y * image.width + x) * 4 + 3]

// 48 x 48 checkerboard. A shape from 12 to 35 with a 2 px dark outline (12-13 and 34-35), a body,
// a light highlight at 18-21 (enclosed by the outline) and an enclosed round-hole stand-in at
// 26-29 that shows the checkerboard again.
const SHAPE_FROM = 12
const SHAPE_TO = 35
const HIGHLIGHT_FROM = 18
const HIGHLIGHT_TO = 21
const HOLE_FROM = 26
const HOLE_TO = 29

function shapeColour(x: number, y: number): Rgb {
  const inShape = x >= SHAPE_FROM && x <= SHAPE_TO && y >= SHAPE_FROM && y <= SHAPE_TO
  if (!inShape) return checker(x, y)
  const onOutline = x < SHAPE_FROM + 2 || x > SHAPE_TO - 2 || y < SHAPE_FROM + 2 || y > SHAPE_TO - 2
  if (onOutline) return OUTLINE
  if (x >= HIGHLIGHT_FROM && x <= HIGHLIGHT_TO && y >= HIGHLIGHT_FROM && y <= HIGHLIGHT_TO) {
    return HIGHLIGHT
  }
  if (x >= HOLE_FROM && x <= HOLE_TO && y >= HOLE_FROM && y <= HOLE_TO) return checker(x, y)
  return BODY
}

describe("cutoutCheckerboard", () => {
  const source = makeImage(48, 48, shapeColour)

  it("makes the border checkerboard fully transparent", () => {
    const out = cutoutCheckerboard(source, { growPx: 0, featherPx: 0 })
    expect(alphaAt(out, 0, 0)).toBe(0)
    expect(alphaAt(out, 47, 47)).toBe(0)
    expect(alphaAt(out, 24, 3)).toBe(0)
    expect(alphaAt(out, 5, 30)).toBe(0)
  })

  it("keeps the outline, the body and the light highlight inside it opaque", () => {
    const out = cutoutCheckerboard(source, { growPx: 0, featherPx: 0 })
    expect(alphaAt(out, SHAPE_FROM, 20)).toBe(255)
    expect(alphaAt(out, 16, 16)).toBe(255)
    // The highlight is as light as the checkerboard but the outline shuts it in
    expect(alphaAt(out, 19, 19)).toBe(255)
    expect(alphaAt(out, HIGHLIGHT_TO, HIGHLIGHT_TO)).toBe(255)
  })

  it("leaves an enclosed hole opaque without a seed and clears it with one", () => {
    const withoutSeed = cutoutCheckerboard(source, { growPx: 0, featherPx: 0 })
    expect(alphaAt(withoutSeed, 27, 27)).toBe(255)
    const withSeed = cutoutCheckerboard(source, {
      seeds: [{ x: 27, y: 27 }],
      growPx: 0,
      featherPx: 0,
    })
    expect(alphaAt(withSeed, 27, 27)).toBe(0)
    expect(alphaAt(withSeed, HOLE_FROM, HOLE_TO)).toBe(0)
    // The seed fills the hole only, not the body around it
    expect(alphaAt(withSeed, 24, 24)).toBe(255)
    expect(alphaAt(withSeed, 19, 19)).toBe(255)
  })

  it("ignores a seed that is not on a checkerboard pixel", () => {
    const out = cutoutCheckerboard(source, {
      seeds: [
        { x: 15, y: 15 },
        { x: -3, y: 9 },
        { x: 99, y: 9 },
      ],
      growPx: 0,
      featherPx: 0,
    })
    expect(alphaAt(out, 15, 15)).toBe(255)
    expect(alphaAt(out, 16, 16)).toBe(255)
  })

  it("does not fill saturated light pixels on the border", () => {
    const tinted = makeImage(8, 8, () => [255, 200, 200])
    const out = cutoutCheckerboard(tinted, { growPx: 0, featherPx: 0 })
    expect(alphaAt(out, 0, 0)).toBe(255)
  })

  it("does not fill dark pixels on the border", () => {
    const dark = makeImage(8, 8, () => OUTLINE)
    const out = cutoutCheckerboard(dark)
    expect(alphaAt(out, 0, 0)).toBe(255)
  })

  it("cannot leak through a diagonal gap of the outline", () => {
    // A dark diagonal line (4-connected fill must not cross it) with light pixels behind it
    const image = makeImage(12, 12, (x, y) => (x === y ? OUTLINE : checker(x, y)))
    const out = cutoutCheckerboard(image, { growPx: 0, featherPx: 0 })
    // The border touches both triangles, so both are filled; the line itself stays
    expect(alphaAt(out, 5, 5)).toBe(255)
    // Close the upper triangle's border: make its pixels dark and check the lower one stays clear
    const closed = makeImage(12, 12, (x, y) => (x <= y ? OUTLINE : checker(x, y)))
    const closedOut = cutoutCheckerboard(closed, { growPx: 0, featherPx: 0 })
    expect(alphaAt(closedOut, 8, 2)).toBe(0)
    expect(alphaAt(closedOut, 2, 8)).toBe(255)
  })

  it("adds a soft alpha edge that rises from transparent to opaque", () => {
    const out = cutoutCheckerboard(source, { growPx: 1, featherPx: 2 })
    // Background at x = 11 touches the outline at x = 12 (ring 1, grown away), then the ramp
    expect(alphaAt(out, 11, 20)).toBe(0)
    expect(alphaAt(out, SHAPE_FROM, 20)).toBe(0)
    const first = alphaAt(out, SHAPE_FROM + 1, 20)
    const second = alphaAt(out, SHAPE_FROM + 2, 20)
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThan(second)
    expect(second).toBeLessThan(255)
    expect(alphaAt(out, SHAPE_FROM + 4, 20)).toBe(255)
  })

  it("keeps the size and the colours and does not change its input", () => {
    const before = Buffer.from(source.data)
    const out = cutoutCheckerboard(source)
    expect(out.width).toBe(source.width)
    expect(out.height).toBe(source.height)
    expect(out.data).toHaveLength(source.data.length)
    expect(out.data).not.toBe(source.data)
    expect(source.data.equals(before)).toBe(true)
    const offset = (20 * out.width + 16) * 4
    expect([out.data[offset], out.data[offset + 1], out.data[offset + 2]]).toEqual(BODY)
  })

  it("never makes a transparent pixel opaque", () => {
    const image = makeImage(6, 6, () => OUTLINE)
    image.data[3] = 0
    const out = cutoutCheckerboard(image)
    expect(alphaAt(out, 0, 0)).toBe(0)
  })
})

function hueDegrees([red, green, blue]: Rgb): number {
  const high = Math.max(red, green, blue)
  const low = Math.min(red, green, blue)
  const span = high - low
  if (span === 0) return 0
  let sector: number
  if (high === red) sector = ((green - blue) / span + 6) % 6
  else if (high === green) sector = (blue - red) / span + 2
  else sector = (red - green) / span + 4
  return sector * 60
}

function lightnessOf([red, green, blue]: Rgb): number {
  return (Math.max(red, green, blue) + Math.min(red, green, blue)) / 2 / 255
}

function pixelOf(image: RawImage, index: number): Rgb {
  return [image.data[index * 4], image.data[index * 4 + 1], image.data[index * 4 + 2]]
}

describe("rotateHue (gold recolour)", () => {
  const CYAN: Rgb = [20, 200, 220]
  const source = makeImage(3, 1, (x) =>
    x === 0 ? CYAN : x === 1 ? [255, 255, 255] : [128, 128, 128]
  )

  it("turns cyan to gold with a +215 degree rotation", () => {
    const out = rotateHue(source, 215)
    const gold = pixelOf(out, 0)
    expect(hueDegrees(CYAN)).toBeGreaterThan(180)
    expect(hueDegrees(CYAN)).toBeLessThan(195)
    expect(hueDegrees(gold)).toBeGreaterThan(35)
    expect(hueDegrees(gold)).toBeLessThan(55)
    expect(gold[0]).toBeGreaterThan(gold[1])
    expect(gold[1]).toBeGreaterThan(gold[2])
    // It was not green: red leads
    expect(gold[0]).toBeGreaterThan(gold[1] + 20)
  })

  it("keeps white and grey pixels (no hue) and the alpha channel", () => {
    source.data[3] = 77
    const out = rotateHue(source, 215)
    expect(pixelOf(out, 1)).toEqual([255, 255, 255])
    expect(pixelOf(out, 2)).toEqual([128, 128, 128])
    expect(out.data[3]).toBe(77)
    expect(out.data[7]).toBe(255)
    source.data[3] = 255
  })

  it("lifts the lightness of coloured pixels when asked", () => {
    const plain = pixelOf(rotateHue(source, 215), 0)
    const lifted = pixelOf(rotateHue(source, 215, { lightnessLift: 0.25 }), 0)
    expect(lightnessOf(lifted)).toBeGreaterThan(lightnessOf(plain))
    expect(hueDegrees(lifted)).toBeGreaterThan(35)
    expect(hueDegrees(lifted)).toBeLessThan(55)
  })

  it("scales the saturation, capped at full", () => {
    const plain = pixelOf(rotateHue(source, 215), 0)
    const stronger = pixelOf(rotateHue(source, 215, { saturationScale: 1.2 }), 0)
    const spread = (colour: Rgb) => Math.max(...colour) - Math.min(...colour)
    expect(spread(stronger)).toBeGreaterThanOrEqual(spread(plain))
    const full = pixelOf(rotateHue(source, 215, { saturationScale: 50 }), 0)
    expect(full.every((channel) => channel >= 0 && channel <= 255)).toBe(true)
  })

  it("is the identity at 0 degrees and a full turn, and does not change its input", () => {
    const before = Buffer.from(source.data)
    expect(pixelOf(rotateHue(source, 0), 0)).toEqual(CYAN)
    expect(pixelOf(rotateHue(source, 360), 0)).toEqual(CYAN)
    expect(source.data.equals(before)).toBe(true)
  })
})

describe("rotateHue lightnessScale (revision 2)", () => {
  const GREY_PURPLE: Rgb = [140, 110, 160]
  const source = makeImage(2, 1, (x) => (x === 0 ? GREY_PURPLE : [128, 128, 128]))

  it("darkens a mid-grey-purple pixel and keeps its hue", () => {
    const out = pixelOf(rotateHue(source, 0, { lightnessScale: 0.5 }), 0)
    expect(lightnessOf(out)).toBeLessThan(lightnessOf(GREY_PURPLE))
    expect(lightnessOf(out)).toBeCloseTo(lightnessOf(GREY_PURPLE) * 0.5, 1)
    expect(hueDegrees(out)).toBeCloseTo(hueDegrees(GREY_PURPLE), -1)
  })

  it("darkens a pure grey pixel too (the hue turn skips greys, the scale must not)", () => {
    const out = pixelOf(rotateHue(source, 215, { lightnessScale: 0.5 }), 1)
    expect(out).toEqual([64, 64, 64])
  })

  it("is applied after the lift and changes nothing at 1", () => {
    const lifted = pixelOf(rotateHue(source, 0, { lightnessLift: 0.5 }), 0)
    const liftedThenDarkened = pixelOf(
      rotateHue(source, 0, { lightnessLift: 0.5, lightnessScale: 0.5 }),
      0
    )
    expect(lightnessOf(liftedThenDarkened)).toBeCloseTo(lightnessOf(lifted) * 0.5, 1)
    expect(rotateHue(source, 0, { lightnessScale: 1 }).data.equals(source.data)).toBe(true)
  })

  it("keeps the alpha channel", () => {
    const copy = makeImage(1, 1, () => GREY_PURPLE)
    copy.data[3] = 90
    expect(rotateHue(copy, 0, { lightnessScale: 0.5 }).data[3]).toBe(90)
  })
})

function transparentImage(width: number, height: number): RawImage {
  return { width, height, data: Buffer.alloc(width * height * 4) }
}

function paint(image: RawImage, x: number, y: number, colour: Rgb, alpha = 255): void {
  const offset = (y * image.width + x) * 4
  image.data[offset] = colour[0]
  image.data[offset + 1] = colour[1]
  image.data[offset + 2] = colour[2]
  image.data[offset + 3] = alpha
}

function discImage(size: number, radius: number): RawImage {
  const image = transparentImage(size, size)
  const centre = (size - 1) / 2
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (Math.hypot(x - centre, y - centre) <= radius) paint(image, x, y, [255, 200, 0])
    }
  }
  return image
}

describe("outerGlow (revision 2)", () => {
  const SIZE = 40
  const RED: Rgb = [200, 30, 30]
  const square = transparentImage(SIZE, SIZE)
  for (let y = 15; y < 25; y++) for (let x = 15; x < 25; x++) paint(square, x, y, RED)

  it("adds a coloured, partly transparent ring outside the square", () => {
    const out = outerGlow(square, { color: "#5cff5c", radiusPx: 6, alpha: 0.85 })
    const ringAlpha = alphaAt(out, 13, 20)
    expect(ringAlpha).toBeGreaterThan(0)
    expect(ringAlpha).toBeLessThan(255)
    const [red, green, blue] = pixelOf(out, 20 * SIZE + 13)
    expect([red, green, blue]).toEqual([0x5c, 0xff, 0x5c])
    // Fades with the distance and stops at the radius
    expect(alphaAt(out, 10, 20)).toBeLessThan(ringAlpha)
    expect(alphaAt(out, 0, 0)).toBe(0)
  })

  it("has no glow past the radius from the square", () => {
    const out = outerGlow(square, { color: "#5cff5c", radiusPx: 6, alpha: 0.85 })
    // The square spans x 15..24, so x = 24 + 6 + 1 = 31 is just past the radius
    expect(alphaAt(out, 31, 20)).toBe(0)
    expect(alphaAt(out, 8, 20)).toBe(0)
  })

  it("leaves the square's own pixels unchanged", () => {
    const out = outerGlow(square, { color: "#5cff5c", radiusPx: 6, alpha: 0.85 })
    for (let y = 15; y < 25; y++) {
      for (let x = 15; x < 25; x++) {
        expect(pixelOf(out, y * SIZE + x), `${x},${y}`).toEqual(RED)
        expect(alphaAt(out, x, y)).toBe(255)
      }
    }
  })

  it("scales the glow with alpha, and does not change its input", () => {
    const before = Buffer.from(square.data)
    const strong = alphaAt(outerGlow(square, { color: "#5cff5c", radiusPx: 6, alpha: 1 }), 13, 20)
    const weak = alphaAt(outerGlow(square, { color: "#5cff5c", radiusPx: 6, alpha: 0.3 }), 13, 20)
    expect(weak).toBeLessThan(strong)
    expect(square.data.equals(before)).toBe(true)
  })

  it("rejects a colour that is not #rrggbb", () => {
    expect(() => outerGlow(square, { color: "green", radiusPx: 6, alpha: 1 })).toThrow()
  })
})

describe("radialMask (revision 2)", () => {
  const SIZE = 41
  const disc = discImage(SIZE, 20)
  const centre = (SIZE - 1) / 2

  it("keeps the centre opaque and loses the outer ring", () => {
    const out = radialMask(disc, { keepFraction: 0.8 })
    expect(alphaAt(out, centre, centre)).toBe(255)
    expect(alphaAt(out, centre + 15, centre)).toBe(255)
    // The disc is 41 wide, so the kept radius is 0.8 x 20.5 = 16.4
    expect(alphaAt(out, centre + 18, centre)).toBe(0)
    expect(alphaAt(out, centre + 20, centre)).toBe(0)
    expect(alphaAt(disc, centre + 18, centre)).toBe(255)
  })

  it("gives intermediate alpha over the feather and nothing outside the radius", () => {
    const out = radialMask(disc, { keepFraction: 0.8, featherPx: 6 })
    expect(alphaAt(out, centre, centre)).toBe(255)
    const edge = alphaAt(out, centre + 14, centre)
    expect(edge).toBeGreaterThan(0)
    expect(edge).toBeLessThan(255)
    expect(alphaAt(out, centre + 12, centre)).toBeGreaterThan(edge)
    expect(alphaAt(out, centre + 17, centre)).toBe(0)
  })

  it("keeps the colours and does not change its input or a transparent image", () => {
    const before = Buffer.from(disc.data)
    const out = radialMask(disc, { keepFraction: 0.8 })
    expect(pixelOf(out, centre * SIZE + centre)).toEqual([255, 200, 0])
    expect(disc.data.equals(before)).toBe(true)
    const empty = transparentImage(4, 4)
    expect(radialMask(empty, { keepFraction: 0.5 }).data.equals(empty.data)).toBe(true)
  })

  it("centres on the opaque box, not on the image", () => {
    const image = transparentImage(60, 60)
    const cx = 40
    const cy = 20
    for (let y = 0; y < 60; y++) {
      for (let x = 0; x < 60; x++) {
        if (Math.hypot(x - cx, y - cy) <= 10) paint(image, x, y, [255, 200, 0])
      }
    }
    const out = radialMask(image, { keepFraction: 0.5 })
    expect(alphaAt(out, cx, cy)).toBe(255)
    expect(alphaAt(out, cx + 9, cy)).toBe(0)
  })
})

describe("prepareSourceFrame glow padding (revision 2)", () => {
  it("does not clip the glow of a shape touching the image edge", () => {
    const edge = transparentImage(20, 20)
    for (let y = 5; y < 15; y++) for (let x = 10; x < 20; x++) paint(edge, x, y, [200, 30, 30])
    const out = prepareSourceFrame(edge, {
      outerGlow: { color: "#5cff5c", radiusPx: 6, alpha: 0.85 },
    })
    // Padded by the radius on every side
    expect(out.width).toBe(32)
    expect(out.height).toBe(32)
    // Glow right of the old edge (old x = 20 is new x = 26), and nothing in the outermost column
    expect(alphaAt(out, 26, 16)).toBeGreaterThan(0)
    for (let y = 0; y < out.height; y++) expect(alphaAt(out, out.width - 1, y)).toBe(0)
  })
})

describe("prepareSourceFrame order (revision 2, plan review W4)", () => {
  const SIZE = 60
  // Checkerboard border around a gold disc (radius 14)
  const source = makeImage(SIZE, SIZE, (x, y) => {
    const inDisc = Math.hypot(x - 29.5, y - 29.5) <= 14
    if (!inDisc) return checker(x, y)
    return Math.hypot(x - 29.5, y - 29.5) > 12 ? OUTLINE : [220, 160, 20]
  })
  const options = {
    cutoutCheckerboard: {},
    hueRotate: { degrees: 120 },
    radialMask: { keepFraction: 0.5 },
    outerGlow: { color: "#5cff5c", radiusPx: 8, alpha: 1 },
  }
  // The glow step pads the image by its radius on every side
  const PAD = 8
  const paddedWidth = SIZE + PAD * 2
  const centreX = 30 + PAD
  const centreY = 30 + PAD

  it("cuts out first, so the glow hugs the shape and not the checkerboard", () => {
    const out = prepareSourceFrame(source, options)
    expect(alphaAt(out, 0, 0)).toBe(0)
  })

  it("rotates the hue before the glow is added (the glow colour is not rotated)", () => {
    const out = prepareSourceFrame(source, options)
    // The kept centre was gold (hue about 40) and is turned by 120 degrees to green-ish
    const centre = pixelOf(out, centreY * paddedWidth + centreX)
    expect(hueDegrees(centre)).toBeGreaterThan(140)
    expect(hueDegrees(centre)).toBeLessThan(180)
    // Right outside the mask radius (0.5 x 14.5 = 7.25) the glow shows exactly as configured
    const glowPixel = pixelOf(out, centreY * paddedWidth + centreX + 9)
    expect(glowPixel).toEqual([0x5c, 0xff, 0x5c])
  })

  it("masks before the glow, so the glow surrounds the masked disc and is not clipped by it", () => {
    const out = prepareSourceFrame(source, options)
    expect(alphaAt(out, centreX + 9, centreY)).toBeGreaterThan(0)
    expect(alphaAt(out, centreX + 9, centreY)).toBeLessThan(255)
    expect(alphaAt(out, centreX + 3, centreY)).toBe(255)
  })

  it("applies only the options that are given", () => {
    const out = prepareSourceFrame(source, {})
    expect(out.data.equals(source.data)).toBe(true)
  })
})
