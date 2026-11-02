// Stage art build (feature 020, contracts/stage-art-build.md). Run by hand, never in CI:
//   STAGE_PACKS_DIR=~/Downloads npm run stage-art:build
// The only file that reads the CraftPix packs for stage art or writes src/assets/stages/<lookId>/.

import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { gzipSync } from "node:zlib"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"
import { packAtlas, toPhaserJsonHash } from "../hero-art/atlas.ts"
import type { AtlasEntry } from "../hero-art/atlas.ts"
import { ATLAS_MAX_SIZE, WEBP_OPTIONS } from "../hero-art/config.ts"
import { alphaBox } from "../hero-art/raw.ts"
import type { RawImage } from "../hero-art/raw.ts"
import {
  STAGES_OUTPUT_DIR,
  STAGE_LOOK_BUDGET_BYTES,
  STAGE_LOOK_BUILDS,
  checkStageInputs,
} from "./config.ts"
import type { StageLookBuild, StageLookPaths } from "./config.ts"

const ATLAS_NAME = "props-atlas"

function fail(message: string, code = 1): never {
  console.error(message)
  process.exit(code)
}

interface BuiltLook {
  lookId: string
  files: Array<{ name: string; bytes: Buffer }>
  // WebP bytes + gzipped JSON bytes
  total: number
}

async function buildGround(build: StageLookBuild, paths: StageLookPaths): Promise<Buffer> {
  const original = await sharp(paths.ground).metadata()
  const width = Math.max(1, Math.round((original.width ?? 0) * build.groundScale))
  const height = Math.max(1, Math.round((original.height ?? 0) * build.groundScale))
  return sharp(paths.ground)
    .removeAlpha()
    .resize(width, height, { kernel: "lanczos3", fit: "fill" })
    .webp(WEBP_OPTIONS)
    .toBuffer()
}

// The lip rows (the grass-and-dirt edge, the image's top) above the fill's fully opaque rows, so
// the band has no transparent row and the camera background never shows through the strip.
async function buildEdge(build: StageLookBuild, paths: StageLookPaths): Promise<Buffer> {
  const { edge } = build
  const lip = await sharp(paths.edgeLip).metadata()
  const fill = await sharp(paths.edgeFill).metadata()
  if (!lip.width || !lip.height || !fill.width || !fill.height) {
    throw new Error(`Edge sources of ${build.lookId} have no size.`)
  }
  if (lip.width !== fill.width) {
    throw new Error(
      `Edge sources of ${build.lookId} differ in width (${lip.width}, ${fill.width}).`
    )
  }
  if (edge.lipRows > lip.height || edge.fillRows > fill.height) {
    throw new Error(`Edge crop of ${build.lookId} is taller than its source tile.`)
  }
  const lipBand = await sharp(paths.edgeLip)
    .removeAlpha()
    .extract({ left: 0, top: lip.height - edge.lipRows, width: lip.width, height: edge.lipRows })
    .png()
    .toBuffer()
  const fillBand = await sharp(paths.edgeFill)
    .removeAlpha()
    .extract({ left: 0, top: 0, width: fill.width, height: edge.fillRows })
    .png()
    .toBuffer()
  const composedHeight = edge.lipRows + edge.fillRows
  // sharp resizes before it composites, so the band is composed first and resized in a second pass
  const composed = await sharp({
    create: { width: lip.width, height: composedHeight, channels: 3, background: "#000000" },
  })
    .composite([
      { input: lipBand, left: 0, top: 0 },
      { input: fillBand, left: 0, top: edge.lipRows },
    ])
    .png()
    .toBuffer()
  return sharp(composed)
    .resize(
      Math.max(1, Math.round(lip.width * edge.scale)),
      Math.max(1, Math.round(composedHeight * edge.scale)),
      { kernel: "lanczos3", fit: "fill" }
    )
    .removeAlpha()
    .webp(WEBP_OPTIONS)
    .toBuffer()
}

// Each prop and obstacle (feature 021) is resized by its own scale, trimmed to its opaque box and
// packed into one page.
async function buildProps(
  build: StageLookBuild,
  paths: StageLookPaths
): Promise<{ image: Buffer; json: string; width: number; height: number; frames: number }> {
  const entries: AtlasEntry[] = []
  const pixels = new Map<string, RawImage>()
  const sources = [
    ...build.props.map((prop) => ({ prop, source: paths.props[prop.key] })),
    ...build.obstacles.map((prop) => ({ prop, source: paths.obstacles[prop.key] })),
  ]
  for (const { prop, source } of sources) {
    const original = await sharp(source).metadata()
    const width = Math.max(1, Math.round((original.width ?? 0) * prop.scale))
    const height = Math.max(1, Math.round((original.height ?? 0) * prop.scale))
    const { data, info } = await sharp(source)
      .ensureAlpha()
      .resize(width, height, { kernel: "lanczos3", fit: "fill" })
      .raw()
      .toBuffer({ resolveWithObject: true })
    const resized: RawImage = { width: info.width, height: info.height, data }
    const box = alphaBox(resized)
    if (!box) fail(`Piece ${prop.key} (${source}) is fully transparent.`)
    const trimmed = Buffer.alloc(box.w * box.h * 4)
    for (let row = 0; row < box.h; row++) {
      const from = ((box.y + row) * resized.width + box.x) * 4
      resized.data.copy(trimmed, row * box.w * 4, from, from + box.w * 4)
    }
    pixels.set(prop.key, { width: box.w, height: box.h, data: trimmed })
    entries.push({
      name: prop.key,
      w: box.w,
      h: box.h,
      offsetX: box.x,
      offsetY: box.y,
      sourceW: resized.width,
      sourceH: resized.height,
    })
  }
  const page = packAtlas(entries, ATLAS_MAX_SIZE, ATLAS_NAME)
  const composites = page.placements.map((placement) => {
    const image = pixels.get(placement.name)
    if (!image) throw new Error(`No pixels for ${placement.name}`)
    return {
      input: image.data,
      raw: { width: image.width, height: image.height, channels: 4 as const },
      left: placement.x,
      top: placement.y,
    }
  })
  const image = await sharp({
    create: {
      width: page.width,
      height: page.height,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(composites)
    .webp(WEBP_OPTIONS)
    .toBuffer()
  // The meta scale is informational: Phaser's JSON-hash parser ignores it, and the frames carry
  // their own per-piece build scales (the game draws every prop at scale 1).
  const json = JSON.stringify(toPhaserJsonHash(`${ATLAS_NAME}.webp`, page, entries, 1))
  return { image, json, width: page.width, height: page.height, frames: entries.length }
}

async function buildLook(build: StageLookBuild, paths: StageLookPaths): Promise<BuiltLook> {
  const ground = await buildGround(build, paths)
  const edge = await buildEdge(build, paths)
  const props = await buildProps(build, paths)
  const jsonBytes = Buffer.from(props.json)
  const jsonGzipped = gzipSync(jsonBytes).length
  const total = ground.length + edge.length + props.image.length + jsonGzipped
  console.log(`${build.lookId}/ground.webp: ${ground.length} bytes`)
  console.log(`${build.lookId}/edge.webp: ${edge.length} bytes`)
  console.log(
    `${build.lookId}/${ATLAS_NAME}.webp: page ${props.width}x${props.height}, ${props.frames} frames, ${props.image.length} bytes`
  )
  console.log(
    `${build.lookId}/${ATLAS_NAME}.json: ${jsonBytes.length} bytes, ${jsonGzipped} gzipped`
  )
  console.log(
    `${build.lookId} total: ${total} bytes (webp + gzipped json) of ${STAGE_LOOK_BUDGET_BYTES} (${((total / STAGE_LOOK_BUDGET_BYTES) * 100).toFixed(1)}%)`
  )
  return {
    lookId: build.lookId,
    total,
    files: [
      { name: "ground.webp", bytes: ground },
      { name: "edge.webp", bytes: edge },
      { name: `${ATLAS_NAME}.webp`, bytes: props.image },
      { name: `${ATLAS_NAME}.json`, bytes: jsonBytes },
    ],
  }
}

async function main(): Promise<void> {
  const check = checkStageInputs(process.env, existsSync)
  if (!check.ok) fail(check.error)
  const outputRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..", STAGES_OUTPUT_DIR)

  // Build every look in memory first, so an over-budget look writes nothing for any look
  const built: BuiltLook[] = []
  for (const build of STAGE_LOOK_BUILDS) {
    built.push(await buildLook(build, check.paths[build.lookId]))
  }
  for (const look of built) {
    if (look.total > STAGE_LOOK_BUDGET_BYTES) {
      fail(
        `OVER BUDGET: ${look.total} bytes of ${look.lookId} stage assets, the budget is ${STAGE_LOOK_BUDGET_BYTES}. Nothing was written.`,
        2
      )
    }
  }

  for (const look of built) {
    const lookDir = `${outputRoot}/${look.lookId}`
    mkdirSync(lookDir, { recursive: true })
    for (const file of look.files) writeFileSync(`${lookDir}/${file.name}`, file.bytes)
    console.log(`wrote ${look.files.length} files to ${STAGES_OUTPUT_DIR}/${look.lookId}`)
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
