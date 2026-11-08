// Pure pixel helpers of the skills atlas build (feature 028 revision 1, contracts/skills-atlas.md):
// the checkerboard cut-out for the two Gemini images and the hue rotation for the gold orb. Raw
// RGBA buffers in, new RGBA buffers out; no files, no sharp, so both are unit-tested directly.

import { alphaBox } from "../hero-art/raw.ts"
import type { RawImage } from "../hero-art/raw.ts"

export interface CutoutSeed {
  // Pixel coordinates inside the image
  x: number
  y: number
}

export interface CutoutOptions {
  // Extra flood-fill starts besides the image border, e.g. an enclosed hole
  seeds?: CutoutSeed[]
  // A pixel is checkerboard-like when its darkest channel is at least this (0-255)
  lightMin?: number
  // ... and its channels differ by at most this (low saturation)
  chromaMax?: number
  // Pixels of the shape next to the background that are removed too (the light fringe)
  growPx?: number
  // Width of the soft alpha edge that follows, in pixels
  featherPx?: number
}

// A checker pixel is light (darkest channel >= 150) and nearly grey (channels differ by <= 24):
// the painted squares are near-white (about 235) and mid-light grey (about 160, tuned on the two Gemini images); the dark outline and the coloured body are not.
const DEFAULT_LIGHT_MIN = 150
const DEFAULT_CHROMA_MAX = 24
const DEFAULT_GROW_PX = 1
const DEFAULT_FEATHER_PX = 2
const OPAQUE = 255
const NOT_REACHED = 255

function isCheckerLike(
  data: Uint8Array,
  pixelIndex: number,
  lightMin: number,
  chromaMax: number
): boolean {
  const offset = pixelIndex * 4
  const red = data[offset]
  const green = data[offset + 1]
  const blue = data[offset + 2]
  const darkest = Math.min(red, green, blue)
  const brightest = Math.max(red, green, blue)
  return darkest >= lightMin && brightest - darkest <= chromaMax
}

// Flood fills the painted light checkerboard from the image border (and the seeds) over light,
// low-saturation pixels, 4-connected so the fill cannot slip through a diagonal gap. The fill stops
// at the dark outline. The filled pixels become transparent, `growPx` more pixels around them too,
// then `featherPx` pixels fade in linearly. Light pixels the fill cannot reach (the highlights
// inside the outline) stay opaque.
export function cutoutCheckerboard(image: RawImage, options: CutoutOptions = {}): RawImage {
  const { width, height, data } = image
  const lightMin = options.lightMin ?? DEFAULT_LIGHT_MIN
  const chromaMax = options.chromaMax ?? DEFAULT_CHROMA_MAX
  const growPx = options.growPx ?? DEFAULT_GROW_PX
  const featherPx = options.featherPx ?? DEFAULT_FEATHER_PX
  const pixelCount = width * height

  // 1. Flood fill: distance 0 marks background, NOT_REACHED the shape
  const distance = new Uint8Array(pixelCount).fill(NOT_REACHED)
  const stack = new Int32Array(pixelCount)
  let stackSize = 0
  const startFill = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    const pixelIndex = y * width + x
    if (distance[pixelIndex] === 0) return
    if (!isCheckerLike(data, pixelIndex, lightMin, chromaMax)) return
    distance[pixelIndex] = 0
    stack[stackSize++] = pixelIndex
  }
  for (let x = 0; x < width; x++) {
    startFill(x, 0)
    startFill(x, height - 1)
  }
  for (let y = 0; y < height; y++) {
    startFill(0, y)
    startFill(width - 1, y)
  }
  for (const seed of options.seeds ?? []) startFill(seed.x, seed.y)
  while (stackSize > 0) {
    const pixelIndex = stack[--stackSize]
    const x = pixelIndex % width
    const y = (pixelIndex - x) / width
    startFill(x - 1, y)
    startFill(x + 1, y)
    startFill(x, y - 1)
    startFill(x, y + 1)
  }

  // 2. Distance from the background, up to growPx + featherPx rings (breadth first, 8 neighbours)
  const maxRing = growPx + featherPx
  let frontier: number[] = []
  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex++) {
    if (distance[pixelIndex] === 0) frontier.push(pixelIndex)
  }
  for (let ring = 1; ring <= maxRing && frontier.length > 0; ring++) {
    const next: number[] = []
    for (const pixelIndex of frontier) {
      const x = pixelIndex % width
      const y = (pixelIndex - x) / width
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const neighbour = ny * width + nx
          if (distance[neighbour] !== NOT_REACHED) continue
          distance[neighbour] = ring
          next.push(neighbour)
        }
      }
    }
    frontier = next
  }

  // 3. Alpha: transparent up to growPx, a linear ramp over featherPx, opaque beyond
  const out = Buffer.from(data)
  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex++) {
    const ring = distance[pixelIndex]
    let alpha = OPAQUE
    if (ring <= growPx) alpha = 0
    else if (ring <= maxRing) alpha = Math.round((OPAQUE * (ring - growPx)) / (featherPx + 1))
    out[pixelIndex * 4 + 3] = Math.min(alpha, data[pixelIndex * 4 + 3])
  }
  return { width, height, data: out }
}

export interface HueRotateOptions {
  // Multiplies the saturation of coloured pixels (result capped at 1)
  saturationScale?: number
  // Moves the lightness of coloured pixels this share of the way to white (0-1)
  lightnessLift?: number
  // Revision 2: multiplies the lightness of EVERY pixel after the lift, greys and whites included
  // (the hue turn skips greys, this does not), for a darker copy
  lightnessScale?: number
}

// Rotates the hue of every pixel (HSL) by `degrees`; alpha is kept. Grey and white pixels have no
// hue, so a highlight stays white. Used to turn the dark cyan Water Ball into a bright gold one.
export function rotateHue(
  image: RawImage,
  degrees: number,
  options: HueRotateOptions = {}
): RawImage {
  const saturationScale = options.saturationScale ?? 1
  const lightnessLift = options.lightnessLift ?? 0
  const lightnessScale = options.lightnessScale ?? 1
  const { width, height, data } = image
  const out = Buffer.from(data)
  for (let offset = 0; offset < data.length; offset += 4) {
    const red = data[offset] / OPAQUE
    const green = data[offset + 1] / OPAQUE
    const blue = data[offset + 2] / OPAQUE
    const high = Math.max(red, green, blue)
    const low = Math.min(red, green, blue)
    const sourceLightness = (high + low) / 2
    const span = high - low
    if (span === 0) {
      // No hue to turn: only the darkening applies
      const grey = Math.round(Math.min(1, sourceLightness * lightnessScale) * OPAQUE)
      out[offset] = grey
      out[offset + 1] = grey
      out[offset + 2] = grey
      continue
    }
    const saturation = span / (1 - Math.abs(2 * sourceLightness - 1))
    const lifted = sourceLightness + (1 - sourceLightness) * lightnessLift
    const lightness = Math.min(1, lifted * lightnessScale)
    let hue: number
    if (high === red) hue = ((green - blue) / span + 6) % 6
    else if (high === green) hue = (blue - red) / span + 2
    else hue = (red - green) / span + 4
    const newHue = (((hue * 60 + degrees) % 360) + 360) % 360
    const newSaturation = Math.min(1, saturation * saturationScale)
    const chroma = (1 - Math.abs(2 * lightness - 1)) * newSaturation
    const secondary = chroma * (1 - Math.abs(((newHue / 60) % 2) - 1))
    const base = lightness - chroma / 2
    const sector = Math.floor(newHue / 60)
    const [r, g, b] = [
      [chroma, secondary, 0],
      [secondary, chroma, 0],
      [0, chroma, secondary],
      [0, secondary, chroma],
      [secondary, 0, chroma],
      [chroma, 0, secondary],
    ][sector % 6]
    out[offset] = Math.round((r + base) * OPAQUE)
    out[offset + 1] = Math.round((g + base) * OPAQUE)
    out[offset + 2] = Math.round((b + base) * OPAQUE)
  }
  return { width, height, data: out }
}

export interface RadialMaskOptions {
  // Share (0-1) of the trimmed image's half-size (the smaller of its width and height) around its
  // centre inside which the alpha is kept
  keepFraction: number
  // Width, in pixels, of the soft edge inside that radius (0 = a hard cut)
  featherPx?: number
}

// Keeps the alpha inside a disc around the centre of the opaque box and removes the rest, with a
// linear soft edge over the last `featherPx` pixels of the disc. Used to cut the bright outer rim
// off a round orb. A fully transparent image comes back unchanged.
export function radialMask(image: RawImage, options: RadialMaskOptions): RawImage {
  const { width, height, data } = image
  const out = Buffer.from(data)
  const box = alphaBox(image)
  if (!box) return { width, height, data: out }
  const featherPx = options.featherPx ?? 0
  const radius = (options.keepFraction * Math.min(box.w, box.h)) / 2
  const centreX = box.x + (box.w - 1) / 2
  const centreY = box.y + (box.h - 1) / 2
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distance = Math.hypot(x - centreX, y - centreY)
      let keep = 1
      if (distance >= radius) keep = 0
      else if (featherPx > 0 && distance > radius - featherPx)
        keep = (radius - distance) / featherPx
      if (keep === 1) continue
      const alphaOffset = (y * width + x) * 4 + 3
      out[alphaOffset] = Math.round(data[alphaOffset] * keep)
    }
  }
  return { width, height, data: out }
}

export interface OuterGlowOptions {
  // "#rrggbb"
  color: string
  // How far the glow reaches beyond the shape, in pixels
  radiusPx: number
  // Peak opacity (0-1) of the glow next to the shape
  alpha: number
}

// Max filter along one axis with a sliding window of +-radius (monotonic deque, linear time).
function slideMax(
  values: Float32Array,
  width: number,
  height: number,
  radius: number,
  horizontal: boolean
): Float32Array {
  const out = new Float32Array(values.length)
  const lineCount = horizontal ? height : width
  const lineLength = horizontal ? width : height
  const at = (line: number, position: number): number =>
    horizontal ? line * width + position : position * width + line
  const queue = new Int32Array(lineLength)
  for (let line = 0; line < lineCount; line++) {
    let head = 0
    let tail = 0
    let next = 0
    for (let position = 0; position < lineLength; position++) {
      const last = Math.min(lineLength - 1, position + radius)
      while (next <= last) {
        const incoming = values[at(line, next)]
        while (tail > head && values[at(line, queue[tail - 1])] <= incoming) tail--
        queue[tail++] = next
        next++
      }
      while (queue[head] < position - radius) head++
      out[at(line, position)] = values[at(line, queue[head])]
    }
  }
  return out
}

// Box blur along one axis (prefix sums, linear time); edges count as empty.
function boxBlur(
  values: Float32Array,
  width: number,
  height: number,
  radius: number,
  horizontal: boolean
): Float32Array {
  const out = new Float32Array(values.length)
  const lineCount = horizontal ? height : width
  const lineLength = horizontal ? width : height
  const at = (line: number, position: number): number =>
    horizontal ? line * width + position : position * width + line
  const window = radius * 2 + 1
  const prefix = new Float64Array(lineLength + 1)
  for (let line = 0; line < lineCount; line++) {
    for (let position = 0; position < lineLength; position++) {
      prefix[position + 1] = prefix[position] + values[at(line, position)]
    }
    for (let position = 0; position < lineLength; position++) {
      const from = Math.max(0, position - radius)
      const to = Math.min(lineLength, position + radius + 1)
      out[at(line, position)] = (prefix[to] - prefix[from]) / window
    }
  }
  return out
}

function padImage(image: RawImage, pad: number): RawImage {
  const width = image.width + pad * 2
  const height = image.height + pad * 2
  const data = Buffer.alloc(width * height * 4)
  for (let y = 0; y < image.height; y++) {
    const from = y * image.width * 4
    image.data.copy(data, ((y + pad) * width + pad) * 4, from, from + image.width * 4)
  }
  return { width, height, data }
}

function parseHexColor(color: string): [number, number, number] {
  const match = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(color)
  if (!match) throw new Error(`Glow colour must be "#rrggbb", got "${color}"`)
  return [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)]
}

// Draws a coloured glow under the image: the alpha is dilated by about half the radius and blurred
// by the rest (a soft halo reaching at most `radiusPx` out), tinted with the colour and scaled by
// `alpha`, then the image goes over it. Pixels that are fully opaque keep their colour exactly. The
// image keeps its size, so the glow is clipped at the image edge: prepareSourceFrame pads the image
// by ceil(radiusPx) first (the build trims the unused margin after the resize).
export function outerGlow(image: RawImage, options: OuterGlowOptions): RawImage {
  const { width, height, data } = image
  const [glowRed, glowGreen, glowBlue] = parseHexColor(options.color)
  const dilateRadius = Math.max(1, Math.ceil(options.radiusPx / 2))
  // Two box passes per axis spread the halo by 2 x blurRadius, so the total reach stays within the radius
  const blurRadius = Math.max(1, Math.floor((options.radiusPx - dilateRadius) / 2))
  let halo: Float32Array = new Float32Array(width * height)
  for (let pixelIndex = 0; pixelIndex < halo.length; pixelIndex++) {
    halo[pixelIndex] = data[pixelIndex * 4 + 3] / OPAQUE
  }
  halo = slideMax(halo, width, height, dilateRadius, true)
  halo = slideMax(halo, width, height, dilateRadius, false)
  // Two box passes per axis give a smooth, roughly Gaussian falloff
  for (let pass = 0; pass < 2; pass++) {
    halo = boxBlur(halo, width, height, blurRadius, true)
    halo = boxBlur(halo, width, height, blurRadius, false)
  }
  const out = Buffer.from(data)
  for (let pixelIndex = 0; pixelIndex < halo.length; pixelIndex++) {
    const offset = pixelIndex * 4
    const topAlpha = data[offset + 3] / OPAQUE
    const glowAlpha = Math.min(1, halo[pixelIndex] * options.alpha)
    const outAlpha = topAlpha + glowAlpha * (1 - topAlpha)
    if (outAlpha === 0) continue
    const glowShare = (glowAlpha * (1 - topAlpha)) / outAlpha
    const topShare = topAlpha / outAlpha
    out[offset] = Math.round(data[offset] * topShare + glowRed * glowShare)
    out[offset + 1] = Math.round(data[offset + 1] * topShare + glowGreen * glowShare)
    out[offset + 2] = Math.round(data[offset + 2] * topShare + glowBlue * glowShare)
    out[offset + 3] = Math.round(outAlpha * OPAQUE)
  }
  return { width, height, data: out }
}

// The per-entry source options, run in this fixed order at the source resolution (plan review W4):
// cutout, hue rotation (and darkening), round mask, outer glow. The glow comes last so the colour
// recolour does not tint it and the mask does not clip it.
export interface SourceFrameOptions {
  cutoutCheckerboard?: { seeds?: { x: number; y: number }[] }
  hueRotate?: HueRotateOptions & { degrees: number }
  radialMask?: RadialMaskOptions
  outerGlow?: OuterGlowOptions
}

export function prepareSourceFrame(image: RawImage, options: SourceFrameOptions): RawImage {
  let result = image
  const cutout = options.cutoutCheckerboard
  if (cutout) {
    // Seeds are shares (0-1) of the image size
    const seeds = (cutout.seeds ?? []).map((seed) => ({
      x: Math.round(seed.x * (result.width - 1)),
      y: Math.round(seed.y * (result.height - 1)),
    }))
    result = cutoutCheckerboard(result, { seeds })
  }
  if (options.hueRotate) result = rotateHue(result, options.hueRotate.degrees, options.hueRotate)
  if (options.radialMask) result = radialMask(result, options.radialMask)
  if (options.outerGlow) {
    result = outerGlow(padImage(result, Math.ceil(options.outerGlow.radiusPx)), options.outerGlow)
  }
  return result
}
