import {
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

// Feature 040 Revision 1 (spec FR-012a, research R16 and "plan-review round 2"): the Void Storm
// "Dark void" gradient map. Revision 2 (spec FR-019a, research R20): the Trinity Slash "Inferno"
// gradient map, the same ramp with its own stops. Pure, so the recolour is tested without Phaser
// (Principle IX).

// Rec. 601 luma weights, applied to 0-255 channels and divided by 255 below.
const LUMA_RED = 0.299
const LUMA_GREEN = 0.587
const LUMA_BLUE = 0.114
const CHANNEL_MAX = 255

const VOID_LUMINANCE_SPAN = VOID_RAMP_LUMINANCE_HIGH - VOID_RAMP_LUMINANCE_LOW
const INFERNO_LUMINANCE_SPAN = INFERNO_RAMP_LUMINANCE_HIGH - INFERNO_RAMP_LUMINANCE_LOW

// One channel of a packed 0xRRGGBB colour (shift 16 = red, 8 = green, 0 = blue).
const channelOf = (color: number, shift: number): number => (color >> shift) & 0xff

// One channel interpolated between two packed colours, rounded to an integer.
const mixChannel = (from: number, to: number, shift: number, share: number): number => {
  const start = channelOf(from, shift)
  return Math.round(start + (channelOf(to, shift) - start) * share)
}

/**
 * The packed 0xRRGGBB colour `share` (0-1) of the way from `from` to `to`, each channel linear and
 * rounded. Allocates nothing. Feature 040 Revision 1: shared by the void ramp and the Hunter's
 * Volley trail (orange tail to gold head).
 */
export const mixColor = (from: number, to: number, share: number): number =>
  (mixChannel(from, to, 16, share) << 16) |
  (mixChannel(from, to, 8, share) << 8) |
  mixChannel(from, to, 0, share)

/**
 * The ramp colour of one pixel: its luminance (0-1) is mapped through the window starting at
 * `luminanceLow` and `luminanceSpan` wide to t = 0..1 (clamped), and t picks a colour on the ramp
 * `dark` (t = 0) -> `middle` (t = `middleAt`) -> `pale` (t = 1), linear between the stops. Numbers
 * only (no stops object per call), so it allocates nothing. Shared by the void and inferno ramps.
 */
const rampColor = (
  red: number,
  green: number,
  blue: number,
  luminanceLow: number,
  luminanceSpan: number,
  dark: number,
  middle: number,
  middleAt: number,
  pale: number
): number => {
  const luminance = (LUMA_RED * red + LUMA_GREEN * green + LUMA_BLUE * blue) / CHANNEL_MAX
  const position = Math.min(1, Math.max(0, (luminance - luminanceLow) / luminanceSpan))
  if (position > middleAt) return mixColor(middle, pale, (position - middleAt) / (1 - middleAt))
  return mixColor(dark, middle, position / middleAt)
}

/**
 * The void colour of one pixel: its luminance (0-1) is mapped through the window
 * `VOID_RAMP_LUMINANCE_LOW`..`HIGH` to t = 0..1 (clamped), and t picks a colour on the ramp
 * dark (t = 0) -> violet (t = `VOID_RAMP_VIOLET_AT`) -> pale (t = 1), linear between the stops.
 * Takes 0-255 channels and returns a packed 0xRRGGBB number; the caller keeps the pixel's alpha.
 * Allocates nothing, so it can run over every pixel of a texture.
 */
export const voidRampColor = (red: number, green: number, blue: number): number =>
  rampColor(
    red,
    green,
    blue,
    VOID_RAMP_LUMINANCE_LOW,
    VOID_LUMINANCE_SPAN,
    VOID_RAMP_DARK,
    VOID_RAMP_VIOLET,
    VOID_RAMP_VIOLET_AT,
    VOID_RAMP_PALE
  )

/**
 * The inferno colour of one pixel (feature 040 Revision 2, research R20): as `voidRampColor`, with
 * the window `INFERNO_RAMP_LUMINANCE_LOW`..`HIGH` and the ramp dark red-black (t = 0) -> fiery red
 * (t = `INFERNO_RAMP_RED_AT`) -> pale white-yellow (t = 1). Takes 0-255 channels and returns a
 * packed 0xRRGGBB number; the caller keeps the pixel's alpha. Allocates nothing.
 */
export const infernoRampColor = (red: number, green: number, blue: number): number =>
  rampColor(
    red,
    green,
    blue,
    INFERNO_RAMP_LUMINANCE_LOW,
    INFERNO_LUMINANCE_SPAN,
    INFERNO_RAMP_DARK,
    INFERNO_RAMP_RED,
    INFERNO_RAMP_RED_AT,
    INFERNO_RAMP_PALE
  )
