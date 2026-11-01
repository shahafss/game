// Atlas packing maths (feature 017, research R9): a shelf packer and the Phaser JSON-hash
// writer. No image IO here; build.ts trims and composites with sharp.

import type { AtlasFile, AtlasFrame, CharacterId } from "../../src/types/heroArt.ts"

export const ATLAS_PADDING = 2
const MIN_PAGE_SIZE = 16

// One frame to pack: its trimmed size and where the trimmed area sits in the source image.
export interface AtlasEntry {
  name: string
  w: number
  h: number
  offsetX: number
  offsetY: number
  sourceW: number
  sourceH: number
}

export interface Placement {
  name: string
  x: number
  y: number
  w: number
  h: number
}

export interface PackedPage {
  width: number
  height: number
  placements: Placement[]
}

// Frame names follow `${CharacterId}/${image}` (feature 017: art source change, R19).
export function atlasFrameName(character: CharacterId, image: string): string {
  return `${character}/${image}`
}

function powersOfTwoUpTo(maxSize: number): number[] {
  const sizes: number[] = []
  for (let size = MIN_PAGE_SIZE; size <= maxSize; size *= 2) sizes.push(size)
  return sizes
}

// Shelf packing: rows from the tallest frame down; left to right inside a row. Returns null when
// the frames do not fit the page.
function packOnPage(
  sorted: AtlasEntry[],
  pageWidth: number,
  pageHeight: number
): Placement[] | null {
  const placements: Placement[] = []
  let cursorX = 0
  let rowTop = 0
  let rowHeight = 0
  for (const entry of sorted) {
    if (entry.w > pageWidth || entry.h > pageHeight) return null
    if (cursorX + entry.w > pageWidth) {
      rowTop += rowHeight + ATLAS_PADDING
      cursorX = 0
      rowHeight = 0
    }
    if (rowTop + entry.h > pageHeight) return null
    placements.push({ name: entry.name, x: cursorX, y: rowTop, w: entry.w, h: entry.h })
    cursorX += entry.w + ATLAS_PADDING
    rowHeight = Math.max(rowHeight, entry.h)
  }
  return placements
}

export function packAtlas(entries: AtlasEntry[], maxSize: number, atlasName = "atlas"): PackedPage {
  for (const entry of entries) {
    if (entry.w <= 0 || entry.h <= 0) {
      throw new Error(
        `Atlas "${atlasName}": frame "${entry.name}" is empty (${entry.w}x${entry.h})`
      )
    }
  }
  const sorted = [...entries].sort(
    (left, right) =>
      right.h - left.h ||
      right.w - left.w ||
      (left.name < right.name ? -1 : left.name > right.name ? 1 : 0)
  )
  const sizes = powersOfTwoUpTo(maxSize)
  const candidates: Array<{ width: number; height: number }> = []
  for (const width of sizes) {
    for (const height of sizes) candidates.push({ width, height })
  }
  // Smallest area first; among equals the squarer page, then the wider one
  candidates.sort(
    (left, right) =>
      left.width * left.height - right.width * right.height ||
      Math.abs(Math.log2(left.width / left.height)) -
        Math.abs(Math.log2(right.width / right.height)) ||
      right.width - left.width
  )
  for (const candidate of candidates) {
    const placements = packOnPage(sorted, candidate.width, candidate.height)
    if (placements) {
      placements.sort((left, right) =>
        left.name < right.name ? -1 : left.name > right.name ? 1 : 0
      )
      return { width: candidate.width, height: candidate.height, placements }
    }
  }
  throw new Error(`Atlas "${atlasName}" does not fit one ${maxSize} page`)
}

export function toPhaserJsonHash(
  imageFileName: string,
  page: PackedPage,
  entries: AtlasEntry[],
  scale: number
): AtlasFile {
  const placementByName = new Map(page.placements.map((placement) => [placement.name, placement]))
  const frames: Record<string, AtlasFrame> = {}
  for (const entry of [...entries].sort((left, right) => (left.name < right.name ? -1 : 1))) {
    const placement = placementByName.get(entry.name)
    if (!placement) throw new Error(`Frame "${entry.name}" has no placement in the page`)
    frames[entry.name] = {
      frame: { x: placement.x, y: placement.y, w: entry.w, h: entry.h },
      rotated: false,
      trimmed:
        entry.offsetX !== 0 ||
        entry.offsetY !== 0 ||
        entry.w !== entry.sourceW ||
        entry.h !== entry.sourceH,
      spriteSourceSize: { x: entry.offsetX, y: entry.offsetY, w: entry.w, h: entry.h },
      sourceSize: { w: entry.sourceW, h: entry.sourceH },
    }
  }
  return { frames, meta: { image: imageFileName, size: { w: page.width, h: page.height }, scale } }
}
