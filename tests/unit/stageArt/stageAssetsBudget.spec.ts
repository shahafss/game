import { describe, it, expect } from "vitest"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"
import sharp from "sharp"
import { STAGE_LOOK_BUILDS } from "../../../scripts/stage-art/config.ts"
import {
  LOOKS,
  OBSTACLE_MAX_HEIGHT_PX,
  PROP_FIELD_MARGIN_PX,
  PROP_MAX_HEIGHT_PX,
} from "@/data/stageLooks.config"

// Feature 020 (T006, spec FR-016, FR-017, FR-007, FR-014): the shipped meadow assets stay under
// 512 KB (WebP bytes plus the gzipped size of the JSON file, as the hero budget counts them) and
// every prop frame is small enough. The default test environment is used (not "node"):
// tests/setup.ts needs a window.

const BUDGET_BYTES = 524_288
const PAGE_LIMIT_PX = 2048
const ASSET_DIR = join(import.meta.dirname, "../../../src/assets/stages/sunlitMeadow")
const EXPECTED_FILES = ["ground.webp", "edge.webp", "props-atlas.webp", "props-atlas.json"]

interface AtlasJson {
  frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }>
  meta: { image: string; size: { w: number; h: number } }
}

function transferBytes(fileName: string): number {
  const path = join(ASSET_DIR, fileName)
  return fileName.endsWith(".json") ? gzipSync(readFileSync(path)).length : statSync(path).size
}

function readAtlas(): AtlasJson {
  return JSON.parse(readFileSync(join(ASSET_DIR, "props-atlas.json"), "utf8")) as AtlasJson
}

describe("sunlitMeadow assets budget", () => {
  it("ships the 4 expected files", () => {
    for (const fileName of EXPECTED_FILES) {
      expect(existsSync(join(ASSET_DIR, fileName)), fileName).toBe(true)
    }
  })

  it("has no WebP or JSON file besides the expected ones", () => {
    const shipped = readdirSync(ASSET_DIR).filter((file) => /\.(webp|json)$/.test(file))
    expect(shipped.sort()).toEqual([...EXPECTED_FILES].sort())
  })

  it("stays at or under 512 KB (WebP bytes + gzipped JSON)", () => {
    const total = EXPECTED_FILES.reduce((sum, fileName) => sum + transferBytes(fileName), 0)
    expect(total).toBeLessThanOrEqual(BUDGET_BYTES)
  })

  it("keeps the atlas page within 2048 px and points at the WebP", () => {
    const atlas = readAtlas()
    expect(atlas.meta.size.w).toBeLessThanOrEqual(PAGE_LIMIT_PX)
    expect(atlas.meta.size.h).toBeLessThanOrEqual(PAGE_LIMIT_PX)
    expect(atlas.meta.image).toBe("props-atlas.webp")
  })

  // feature 021: stones and stumps become obstacles (FR-010); the atlas holds props and obstacles
  it("names the frames after the build config keys and includes every piece the look draws", () => {
    const atlas = readAtlas()
    const names = Object.keys(atlas.frames).sort()
    const build = STAGE_LOOK_BUILDS.find((entry) => entry.lookId === "sunlitMeadow")
    expect(build).toBeDefined()
    const buildKeys = [...(build?.props ?? []), ...(build?.obstacles ?? [])].map(
      (piece) => piece.key
    )
    expect(names).toEqual(buildKeys.sort())
    expect(names).toHaveLength(23)
    const art = LOOKS.sunlitMeadow.art
    expect(art).not.toBeNull()
    for (const piece of art?.props ?? []) expect(names, piece.frame).toContain(piece.frame)
    for (const piece of art?.obstacles ?? []) expect(names, piece.frame).toContain(piece.frame)
  })

  it("keeps every prop frame under the height cap and inside the field margin", () => {
    const atlas = readAtlas()
    const art = LOOKS.sunlitMeadow.art
    for (const piece of art?.props ?? []) {
      const entry = atlas.frames[piece.frame]
      expect(entry.frame.h, `${piece.frame} height`).toBeLessThanOrEqual(PROP_MAX_HEIGHT_PX)
      expect(entry.frame.w, `${piece.frame} width`).toBeLessThanOrEqual(2 * PROP_FIELD_MARGIN_PX)
    }
  })

  it("keeps every obstacle frame under the obstacle height cap and inside the field margin", () => {
    const atlas = readAtlas()
    const art = LOOKS.sunlitMeadow.art
    for (const piece of art?.obstacles ?? []) {
      const entry = atlas.frames[piece.frame]
      expect(entry.frame.h, `${piece.frame} height`).toBeLessThanOrEqual(OBSTACLE_MAX_HEIGHT_PX)
      expect(entry.frame.w, `${piece.frame} width`).toBeLessThanOrEqual(2 * PROP_FIELD_MARGIN_PX)
    }
  })

  it("keeps every obstacle shape inside its frame (FR-003)", () => {
    const atlas = readAtlas()
    const art = LOOKS.sunlitMeadow.art
    for (const piece of art?.obstacles ?? []) {
      const { frame } = atlas.frames[piece.frame]
      const { offsetX, offsetY, halfWidth, halfHeight } = piece.shape
      expect(Math.abs(offsetX) + halfWidth, `${piece.frame} width`).toBeLessThanOrEqual(frame.w / 2)
      expect(Math.abs(offsetY) + halfHeight, `${piece.frame} height`).toBeLessThanOrEqual(
        frame.h / 2
      )
    }
  })

  it("keeps the ground and the edge within 2048 px, the edge fully opaque", async () => {
    for (const fileName of ["ground.webp", "edge.webp"]) {
      const metadata = await sharp(join(ASSET_DIR, fileName)).metadata()
      expect(metadata.width ?? 0, `${fileName} width`).toBeLessThanOrEqual(PAGE_LIMIT_PX)
      expect(metadata.height ?? 0, `${fileName} height`).toBeLessThanOrEqual(PAGE_LIMIT_PX)
    }
    const edge = sharp(join(ASSET_DIR, "edge.webp"))
    const metadata = await edge.metadata()
    if (metadata.hasAlpha) {
      const stats = await edge.stats()
      const alpha = stats.channels[3]
      expect(alpha.min).toBe(255)
    }
  })
})
