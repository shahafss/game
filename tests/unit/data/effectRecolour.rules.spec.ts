import { describe, expect, it } from "vitest"
import { infernoRampColor, mixColor, voidRampColor } from "@/data/effectRecolour.rules"
import {
  HALO_TINT,
  INFERNO_RAMP_DARK,
  INFERNO_RAMP_LUMINANCE_HIGH,
  INFERNO_RAMP_LUMINANCE_LOW,
  INFERNO_RAMP_PALE,
  INFERNO_RAMP_RED,
  INFERNO_RAMP_RED_AT,
  VOID_RAMP_DARK,
  VOID_RAMP_LUMINANCE_HIGH,
  VOID_RAMP_LUMINANCE_LOW,
  VOID_RAMP_PALE,
  VOID_RAMP_VIOLET,
  VOID_RAMP_VIOLET_AT,
} from "@/data/effectArt.config"

// Feature 040 Revision 1 T019 (spec FR-012a, research R16 and "Revision 1, plan-review round 2"):
// the Void Storm "Dark void" gradient map. Each lightning pixel's luminance picks a colour on a
// dark → violet → pale ramp, so the art keeps its shading and bright core. The caller keeps the
// pixel's alpha: the function takes only r, g, b and returns a packed 0xRRGGBB.

const redOf = (packed: number): number => (packed >> 16) & 0xff
const greenOf = (packed: number): number => (packed >> 8) & 0xff
const blueOf = (packed: number): number => packed & 0xff

// Rec. 601 luminance, 0-255, as the ramp measures it
const luminanceOf = (packed: number): number =>
  0.299 * redOf(packed) + 0.587 * greenOf(packed) + 0.114 * blueOf(packed)

// The HSV hue in degrees (0-360)
const hueOf = (packed: number): number => {
  const red = redOf(packed) / 255
  const green = greenOf(packed) / 255
  const blue = blueOf(packed) / 255
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const range = max - min
  if (range === 0) return 0
  let hue: number
  if (max === red) hue = ((green - blue) / range) % 6
  else if (max === green) hue = (blue - red) / range + 2
  else hue = (red - green) / range + 4
  return (hue * 60 + 360) % 360
}

describe("void ramp values (preview B)", () => {
  it("has the plan-review stops and luminance window", () => {
    expect(VOID_RAMP_DARK).toBe(0x1a0030)
    expect(VOID_RAMP_VIOLET).toBe(0x9b3dff)
    expect(VOID_RAMP_PALE).toBe(0xf3e0ff)
    expect(VOID_RAMP_VIOLET_AT).toBe(0.55)
    expect(VOID_RAMP_LUMINANCE_LOW).toBe(0.3)
    expect(VOID_RAMP_LUMINANCE_HIGH).toBe(0.95)
  })
})

describe("voidRampColor", () => {
  it("returns a packed 0xRRGGBB integer, never an alpha byte or an object", () => {
    for (const [red, green, blue] of [
      [0, 0, 0],
      [111, 214, 255],
      [255, 255, 255],
      [12, 200, 40],
    ]) {
      const packed = voidRampColor(red, green, blue)
      expect(typeof packed).toBe("number")
      expect(Number.isInteger(packed)).toBe(true)
      expect(packed).toBeGreaterThanOrEqual(0)
      expect(packed).toBeLessThanOrEqual(0xffffff)
    }
  })

  it("maps the three stops exactly", () => {
    // Black: luminance 0, under the window, t = 0
    expect(voidRampColor(0, 0, 0)).toBe(VOID_RAMP_DARK)
    // Luminance 167.701 / 255 = 0.65765: t = 0.5502, on the violet stop (0.55) after rounding
    expect(voidRampColor(167, 168, 168)).toBe(VOID_RAMP_VIOLET)
    // White: luminance 1, over the window, t = 1
    expect(voidRampColor(255, 255, 255)).toBe(VOID_RAMP_PALE)
  })

  it("keeps the ends flat outside the luminance window", () => {
    // Luminance 0.29: still t = 0
    const justUnder = Math.floor(0.29 * 255)
    expect(voidRampColor(justUnder, justUnder, justUnder)).toBe(VOID_RAMP_DARK)
    // Luminance 0.96: already t = 1
    const justOver = Math.ceil(0.96 * 255)
    expect(voidRampColor(justOver, justOver, justOver)).toBe(VOID_RAMP_PALE)
  })

  it("turns a dark outline into the dark violet end", () => {
    // A dark navy outline pixel of the cyan lightning
    expect(voidRampColor(0x10, 0x30, 0x60)).toBe(VOID_RAMP_DARK)
  })

  it("turns the cyan body into violet", () => {
    for (const cyan of [0x30a0e0, 0x48b8f0, HALO_TINT]) {
      const violet = voidRampColor(redOf(cyan), greenOf(cyan), blueOf(cyan))
      const hue = hueOf(violet)
      expect(hue, cyan.toString(16)).toBeGreaterThanOrEqual(255)
      expect(hue, cyan.toString(16)).toBeLessThanOrEqual(290)
      // Blue leads, then red, then green: violet, not the input's cyan
      expect(blueOf(violet)).toBeGreaterThan(redOf(violet))
      expect(redOf(violet)).toBeGreaterThan(greenOf(violet))
    }
  })

  it("turns white into the pale lilac end", () => {
    const pale = voidRampColor(255, 255, 255)
    expect(pale).toBe(VOID_RAMP_PALE)
    expect(luminanceOf(pale)).toBeGreaterThan(220)
    expect(blueOf(pale)).toBeGreaterThanOrEqual(redOf(pale))
  })

  it("keeps the shading: the output luminance never falls as the input gets brighter", () => {
    let previous = -1
    for (let grey = 0; grey <= 255; grey++) {
      const luminance = luminanceOf(voidRampColor(grey, grey, grey))
      expect(luminance, `grey ${grey}`).toBeGreaterThanOrEqual(previous)
      previous = luminance
    }
    // And it really spans the ramp: dark at the bottom, pale at the top
    expect(luminanceOf(voidRampColor(0, 0, 0))).toBeLessThan(20)
    expect(previous).toBeGreaterThan(220)
  })

  it("reads only luminance: the input's hue does not show through", () => {
    // A red-heavy and a green-heavy pixel of nearly equal luminance land on nearly the same colour
    const reddish = voidRampColor(255, 100, 100) // 0.299 × 255 + 0.587 × 100 + 0.114 × 100 = 146.3
    const greenish = voidRampColor(100, 180, 103) // 29.9 + 105.66 + 11.74 = 147.3
    expect(Math.abs(redOf(reddish) - redOf(greenish))).toBeLessThanOrEqual(3)
    expect(Math.abs(greenOf(reddish) - greenOf(greenish))).toBeLessThanOrEqual(3)
    expect(Math.abs(blueOf(reddish) - blueOf(greenish))).toBeLessThanOrEqual(3)
  })
})

// Feature 040 Revision 2 T025 (research R20): the void ramp now shares one private ramp function
// with the inferno ramp. Its colours must not move: these are the outputs of the Revision 1 code,
// recorded before the change.
describe("voidRampColor is unchanged by the shared ramp (Revision 2)", () => {
  it.each([
    [0, 0, 0, 0x1a0030],
    [40, 40, 40, 0x1a0030],
    [90, 90, 90, 0x2d094f],
    [120, 120, 120, 0x581d93],
    [150, 150, 150, 0x8231d7],
    [167, 168, 168, 0x9b3dff],
    [200, 200, 200, 0xc184ff],
    [230, 230, 230, 0xe5c5ff],
    [255, 255, 255, 0xf3e0ff],
    [0x30, 0xa0, 0xe0, 0x6b26b2],
    [0x6f, 0xd6, 0xff, 0xb369ff],
    [255, 100, 100, 0x7d2fcf],
    [12, 200, 40, 0x5f219f],
    [255, 128, 0, 0x8432da],
  ])("(%i, %i, %i) still maps to %i", (red, green, blue, expected) => {
    expect(voidRampColor(red, green, blue)).toBe(expected)
  })
})

// Feature 040 Revision 2 T025 (spec FR-019a, research R20): the Trinity Slash "Inferno" gradient
// map (preview L). Same formula as the void ramp with its own stops: dark red-black (t = 0), fiery
// red (t = 0.55), pale white-yellow (t = 1), luminance window 0.25-0.95. Today's orange fire slash
// keeps its shading: dark edges go red-black, the orange body fiery red and the bright core pale.
describe("inferno ramp values (preview L)", () => {
  it("has the research R20 stops and luminance window", () => {
    expect(INFERNO_RAMP_DARK).toBe(0x120000)
    expect(INFERNO_RAMP_RED).toBe(0xff3a0a)
    expect(INFERNO_RAMP_PALE).toBe(0xfff2c0)
    expect(INFERNO_RAMP_RED_AT).toBe(0.55)
    expect(INFERNO_RAMP_LUMINANCE_LOW).toBe(0.25)
    expect(INFERNO_RAMP_LUMINANCE_HIGH).toBe(0.95)
  })
})

describe("infernoRampColor", () => {
  it("returns a packed 0xRRGGBB integer, never an alpha byte or an object", () => {
    for (const [red, green, blue] of [
      [0, 0, 0],
      [255, 140, 0],
      [255, 255, 255],
      [12, 200, 40],
    ]) {
      const packed = infernoRampColor(red, green, blue)
      expect(typeof packed).toBe("number")
      expect(Number.isInteger(packed)).toBe(true)
      expect(packed).toBeGreaterThanOrEqual(0)
      expect(packed).toBeLessThanOrEqual(0xffffff)
    }
  })

  it("maps the three stops exactly", () => {
    // Black: luminance 0, under the window, t = 0
    expect(infernoRampColor(0, 0, 0)).toBe(INFERNO_RAMP_DARK)
    // Grey 162: luminance 0.63529, t = 0.55042, on the red stop (0.55) after rounding
    expect(infernoRampColor(162, 162, 162)).toBe(INFERNO_RAMP_RED)
    // White: luminance 1, over the window, t = 1
    expect(infernoRampColor(255, 255, 255)).toBe(INFERNO_RAMP_PALE)
  })

  it("keeps the ends flat outside the luminance window", () => {
    // Luminance 0.24: still t = 0
    const justUnder = Math.floor(0.24 * 255)
    expect(infernoRampColor(justUnder, justUnder, justUnder)).toBe(INFERNO_RAMP_DARK)
    // Luminance 0.96: already t = 1
    const justOver = Math.ceil(0.96 * 255)
    expect(infernoRampColor(justOver, justOver, justOver)).toBe(INFERNO_RAMP_PALE)
  })

  it("turns the fire slash's dark edge red-black and its orange body fiery red", () => {
    // A dark brown edge pixel of today's fire slash
    expect(infernoRampColor(60, 20, 0)).toBe(INFERNO_RAMP_DARK)
    for (const orange of [0xff8c00, 0xf07010, 0xff9a1a]) {
      const red = infernoRampColor(redOf(orange), greenOf(orange), blueOf(orange))
      const hue = hueOf(red)
      expect(redOf(red), orange.toString(16)).toBeGreaterThanOrEqual(180)
      // Red leads by far: a red with a touch of orange, not the input's orange
      expect(hue, orange.toString(16)).toBeLessThanOrEqual(20)
      expect(redOf(red)).toBeGreaterThan(greenOf(red))
      expect(greenOf(red)).toBeGreaterThanOrEqual(blueOf(red))
    }
  })

  it("turns white into the pale white-yellow core", () => {
    const pale = infernoRampColor(255, 255, 255)
    expect(luminanceOf(pale)).toBeGreaterThan(220)
    expect(redOf(pale)).toBeGreaterThanOrEqual(greenOf(pale))
    expect(greenOf(pale)).toBeGreaterThan(blueOf(pale))
  })

  it("keeps the shading: the output luminance never falls as the input gets brighter", () => {
    let previous = -1
    for (let grey = 0; grey <= 255; grey++) {
      const luminance = luminanceOf(infernoRampColor(grey, grey, grey))
      expect(luminance, `grey ${grey}`).toBeGreaterThanOrEqual(previous)
      previous = luminance
    }
    // And it really spans the ramp: dark at the bottom, pale at the top
    expect(luminanceOf(infernoRampColor(0, 0, 0))).toBeLessThan(20)
    expect(previous).toBeGreaterThan(220)
  })

  it("reads only luminance: the input's hue does not show through", () => {
    const reddish = infernoRampColor(255, 100, 100) // luminance 146.3
    const greenish = infernoRampColor(100, 180, 103) // luminance 147.3
    expect(Math.abs(redOf(reddish) - redOf(greenish))).toBeLessThanOrEqual(3)
    expect(Math.abs(greenOf(reddish) - greenOf(greenish))).toBeLessThanOrEqual(3)
    expect(Math.abs(blueOf(reddish) - blueOf(greenish))).toBeLessThanOrEqual(3)
  })
})

// Feature 040 Revision 1 T020 (research R17): the Hunter's Volley trail runs from orange at the tail
// to gold at the head; the channel mix the void ramp uses is shared for it.
describe("mixColor", () => {
  it("returns the start colour at 0 and the end colour at 1", () => {
    expect(mixColor(0xff9a1a, 0xffd24a, 0)).toBe(0xff9a1a)
    expect(mixColor(0xff9a1a, 0xffd24a, 1)).toBe(0xffd24a)
  })

  it("mixes every channel linearly and rounds it", () => {
    const mixed = mixColor(0x000000, 0x0a14ff, 0.5)

    expect(redOf(mixed)).toBe(5)
    expect(greenOf(mixed)).toBe(10)
    expect(blueOf(mixed)).toBe(128)
  })

  it("moves each channel either way", () => {
    expect(mixColor(0xff0080, 0x00ff80, 0.25)).toBe(0xbf4080)
  })
})
