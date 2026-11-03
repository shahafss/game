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
import type { LookArt, LookId } from "@/types/stageLooks"

// Feature 020 (T006, spec FR-016, FR-017, FR-007, FR-014): the shipped stage assets stay under
// 512 KB (WebP bytes plus the gzipped size of the JSON file, as the hero budget counts them) and
// every prop frame is small enough. Feature 022 T007 (reason "feature 022: every look has art"):
// the same checks run for every look of STAGE_LOOK_BUILDS, plus the crypt's torch frames, the
// untrimmed frames and the ground luminance band. The default test environment is used (not
// "node"): tests/setup.ts needs a window.

const BUDGET_BYTES = 524_288
const PAGE_LIMIT_PX = 2048
const EXPECTED_FILES = ["ground.webp", "edge.webp", "props-atlas.webp", "props-atlas.json"]
const STAGES_DIR = join(import.meta.dirname, "../../../src/assets/stages")

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

interface AtlasJson {
  frames: Record<
    string,
    {
      frame: Rect
      spriteSourceSize: Rect
      sourceSize: { w: number; h: number }
    }
  >
  meta: { image: string; size: { w: number; h: number } }
}

const assetDirOf = (lookId: string): string => join(STAGES_DIR, lookId)

function transferBytes(lookId: string, fileName: string): number {
  const path = join(assetDirOf(lookId), fileName)
  return fileName.endsWith(".json") ? gzipSync(readFileSync(path)).length : statSync(path).size
}

function readAtlas(lookId: string): AtlasJson {
  return JSON.parse(readFileSync(join(assetDirOf(lookId), "props-atlas.json"), "utf8")) as AtlasJson
}

const artOf = (lookId: LookId): LookArt => {
  const art = LOOKS[lookId].art
  if (art === null) throw new Error(`The look ${lookId} has art`)
  return art
}

// The frames a look's atlas must hold: props, obstacles and (crypt) the torch handle and fire frames
const frameNamesOf = (art: LookArt): string[] => [
  ...art.props.map((piece) => piece.frame),
  ...art.obstacles.map((piece) => piece.frame),
  ...(art.edgeTorches ? [art.edgeTorches.handleFrame, ...art.edgeTorches.fireFrames] : []),
]

const isFireFrame = (name: string): boolean => /^fire_\d+$/.test(name)

// Research R7 / contracts/stage-art-build.md "Checks": the mean sRGB colour of the ground (0..255
// per channel), multiplied per channel by the look's ground tint and a tier tint, linearised with
// the WCAG transfer, then the relative luminance.
const channelOf = (color: number, shift: number): number => (color >> shift) & 0xff
const linearise = (value: number): number => {
  const channel = value / 255
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}
async function groundLuminance(lookId: LookId, tierTint: number): Promise<number> {
  const stats = await sharp(join(assetDirOf(lookId), "ground.webp"))
    .removeAlpha()
    .stats()
  const groundTint = artOf(lookId).groundTint
  const [red, green, blue] = [16, 8, 0].map((shift, index) => {
    const tinted = (stats.channels[index].mean * channelOf(groundTint, shift)) / 255
    return linearise((tinted * channelOf(tierTint, shift)) / 255)
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

describe.each(STAGE_LOOK_BUILDS.map((build) => build.lookId as LookId))(
  "%s assets budget",
  (lookId) => {
    const art = artOf(lookId)

    it("ships the 4 expected files", () => {
      for (const fileName of EXPECTED_FILES) {
        expect(existsSync(join(assetDirOf(lookId), fileName)), fileName).toBe(true)
      }
    })

    it("has no WebP or JSON file besides the expected ones", () => {
      const shipped = readdirSync(assetDirOf(lookId)).filter((file) => /\.(webp|json)$/.test(file))
      expect(shipped.sort()).toEqual([...EXPECTED_FILES].sort())
    })

    it("stays at or under 512 KB (WebP bytes + gzipped JSON)", () => {
      const total = EXPECTED_FILES.reduce(
        (sum, fileName) => sum + transferBytes(lookId, fileName),
        0
      )
      expect(total).toBeLessThanOrEqual(BUDGET_BYTES)
    })

    it("keeps the atlas page within 2048 px and points at the WebP", () => {
      const atlas = readAtlas(lookId)
      expect(atlas.meta.size.w).toBeLessThanOrEqual(PAGE_LIMIT_PX)
      expect(atlas.meta.size.h).toBeLessThanOrEqual(PAGE_LIMIT_PX)
      expect(atlas.meta.image).toBe("props-atlas.webp")
    })

    // feature 021: the atlas holds props and obstacles; feature 022: and the crypt's torch frames
    it("names the frames after the build config keys and includes every piece the look draws", () => {
      const names = Object.keys(readAtlas(lookId).frames).sort()
      const build = STAGE_LOOK_BUILDS.find((entry) => entry.lookId === lookId)
      expect(build).toBeDefined()
      const buildKeys = [
        ...(build?.props ?? []),
        ...(build?.obstacles ?? []),
        ...(build?.torch ? [build.torch.handle, ...build.torch.fireFrames] : []),
      ].map((piece) => piece.key)
      expect(names).toEqual([...buildKeys].sort())
      expect(names).toEqual([...frameNamesOf(art)].sort())
    })

    it("keeps every prop frame under the height cap and inside the field margin", () => {
      const atlas = readAtlas(lookId)
      for (const piece of art.props) {
        const entry = atlas.frames[piece.frame]
        expect(entry.frame.h, `${piece.frame} height`).toBeLessThanOrEqual(PROP_MAX_HEIGHT_PX)
        expect(entry.frame.w, `${piece.frame} width`).toBeLessThanOrEqual(2 * PROP_FIELD_MARGIN_PX)
      }
    })

    it("keeps every obstacle frame under the obstacle height cap and inside the field margin", () => {
      const atlas = readAtlas(lookId)
      for (const piece of art.obstacles) {
        const entry = atlas.frames[piece.frame]
        expect(entry.frame.h, `${piece.frame} height`).toBeLessThanOrEqual(OBSTACLE_MAX_HEIGHT_PX)
        expect(entry.frame.w, `${piece.frame} width`).toBeLessThanOrEqual(2 * PROP_FIELD_MARGIN_PX)
      }
    })

    // Feature 022 T007: the width cap holds for every atlas frame, the torch handle and fire frames
    // included (they are neither props nor obstacles).
    it("keeps every atlas frame inside the field margin in width", () => {
      const atlas = readAtlas(lookId)
      for (const [name, entry] of Object.entries(atlas.frames)) {
        expect(entry.frame.w, `${name} width`).toBeLessThanOrEqual(2 * PROP_FIELD_MARGIN_PX)
      }
    })

    it("keeps every obstacle shape inside its frame (FR-003)", () => {
      const atlas = readAtlas(lookId)
      for (const piece of art.obstacles) {
        const { frame } = atlas.frames[piece.frame]
        const { offsetX, offsetY, halfWidth, halfHeight } = piece.shape
        expect(Math.abs(offsetX) + halfWidth, `${piece.frame} width`).toBeLessThanOrEqual(
          frame.w / 2
        )
        expect(Math.abs(offsetY) + halfHeight, `${piece.frame} height`).toBeLessThanOrEqual(
          frame.h / 2
        )
      }
    })

    // Feature 022 T004 review: the layout uses a frame's source size as its drawn box, so a trimmed
    // frame (source size larger than the frame) would take a larger box than it shows, and the GPU
    // layer has not drawn trimmed frames. Every prop and obstacle frame is untrimmed; only the fire
    // frames keep their shared canvas as source size.
    it("ships every prop and obstacle frame untrimmed", () => {
      const atlas = readAtlas(lookId)
      for (const name of Object.keys(atlas.frames).filter((frame) => !isFireFrame(frame))) {
        const entry = atlas.frames[name]
        expect(entry.sourceSize, `${name} source size`).toEqual({
          w: entry.frame.w,
          h: entry.frame.h,
        })
        expect(entry.spriteSourceSize, `${name} offset`).toEqual({
          x: 0,
          y: 0,
          w: entry.frame.w,
          h: entry.frame.h,
        })
      }
    })

    it("keeps the ground and the edge within 2048 px, the edge fully opaque", async () => {
      for (const fileName of ["ground.webp", "edge.webp"]) {
        const metadata = await sharp(join(assetDirOf(lookId), fileName)).metadata()
        expect(metadata.width ?? 0, `${fileName} width`).toBeLessThanOrEqual(PAGE_LIMIT_PX)
        expect(metadata.height ?? 0, `${fileName} height`).toBeLessThanOrEqual(PAGE_LIMIT_PX)
      }
      const edge = sharp(join(assetDirOf(lookId), "edge.webp"))
      const metadata = await edge.metadata()
      if (metadata.hasAlpha) {
        const stats = await edge.stats()
        const alpha = stats.channels[3]
        expect(alpha.min).toBe(255)
      }
    })

    // Research R7: a ground that is near white or near black is caught here; the real readability
    // check is the user's by-eye phone test (SC-006).
    it("keeps the ground luminance in the readable band at tier I and tier X (FR-017)", async () => {
      const tierI = await groundLuminance(lookId, LOOKS[lookId].tierEnds.first.tint)
      const tierX = await groundLuminance(lookId, LOOKS[lookId].tierEnds.last.tint)
      expect(tierI, `${lookId} tier I luminance`).toBeGreaterThanOrEqual(0.08)
      expect(tierI, `${lookId} tier I luminance`).toBeLessThanOrEqual(0.45)
      expect(tierX, `${lookId} tier X luminance`).toBeGreaterThanOrEqual(0.05)
    })
  }
)

describe("ground luminance formula", () => {
  it("gives the meadow about 0.25 at tier I (the formula is the intended one)", async () => {
    const tierI = await groundLuminance("sunlitMeadow", LOOKS.sunlitMeadow.tierEnds.first.tint)
    expect(tierI).toBeGreaterThanOrEqual(0.23)
    expect(tierI).toBeLessThanOrEqual(0.27)
  })
})

// Feature 022 T007 (FR-006, SC-008; research R5): the crypt's torch frames.
describe("darkCrypt torch frames", () => {
  const art = artOf("darkCrypt")
  const atlas = readAtlas("darkCrypt")
  const torches = art.edgeTorches

  it("shares one source size across the fire frames, bottom-aligned and centred", () => {
    expect(torches).not.toBeNull()
    if (torches === null) return
    const first = atlas.frames[torches.fireFrames[0]].sourceSize
    for (const name of torches.fireFrames) {
      const entry = atlas.frames[name]
      expect(entry.sourceSize, name).toEqual(first)
      expect(entry.spriteSourceSize.y + entry.frame.h, `${name} bottom`).toBe(entry.sourceSize.h)
      expect(
        Math.abs(entry.spriteSourceSize.x + entry.frame.w / 2 - entry.sourceSize.w / 2),
        `${name} centre`
      ).toBeLessThanOrEqual(1)
    }
  })

  it("fits the handle and the flame inside the edge strip", () => {
    if (torches === null) throw new Error("The crypt has torches")
    const handleHeight = atlas.frames[torches.handleFrame].sourceSize.h
    const fireHeight = atlas.frames[torches.fireFrames[0]].sourceSize.h
    expect(handleHeight + fireHeight).toBeLessThanOrEqual(art.edgeWidthPx)
  })
})
