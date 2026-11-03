// Stage art build (feature 020, contracts/stage-art-build.md). Run by hand, never in CI:
//   STAGE_PACKS_DIR=~/Downloads npm run stage-art:build
//   STAGE_PACKS_DIR=~/Downloads npm run stage-art:build -- autumnForest darkCrypt
// Look ids after "--" build only those looks (feature 022, research R9); none builds every look.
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
  alignFireFrames,
  checkEdgeBand,
  checkEdgeCrop,
  checkStageInputs,
  selectLookBuilds,
} from "./config.ts"
import type { StageLookBuild, StageLookPaths, StagePieceSource } from "./config.ts"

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
  const resized = sharp(paths.ground)
    .removeAlpha()
    .resize(width, height, { kernel: "lanczos3", fit: "fill" })
  return (build.groundModulate ? resized.modulate(build.groundModulate) : resized)
    .webp(WEBP_OPTIONS)
    .toBuffer()
}

// The lip rows (the grass-and-dirt edge, the image's top) above the fill's fully opaque rows, so
// the band has no transparent row and the camera background never shows through the strip. An edge
// without a lip (the crypt's wall, feature 022) is the fill rows alone, starting at `fillTop`.
async function buildEdge(build: StageLookBuild, paths: StageLookPaths): Promise<Buffer> {
  const { edge } = build
  const band = checkEdgeBand(edge)
  if (!band.ok) throw new Error(`${build.lookId}: ${band.error}`)
  const fill = await sharp(paths.edgeFill).metadata()
  const lip = paths.edgeLip ? await sharp(paths.edgeLip).metadata() : null
  if (!fill.width || !fill.height || (lip && (!lip.width || !lip.height))) {
    throw new Error(`Edge sources of ${build.lookId} have no size.`)
  }
  const crop = checkEdgeCrop(edge, lip ? { w: lip.width ?? 0, h: lip.height ?? 0 } : null, {
    w: fill.width,
    h: fill.height,
  })
  if (!crop.ok) throw new Error(`${build.lookId}: ${crop.error}`)
  const lipRows = lip ? (edge.lipRows ?? 0) : 0
  const fillBand = await sharp(paths.edgeFill)
    .removeAlpha()
    .extract({ left: 0, top: edge.fillTop ?? 0, width: fill.width, height: edge.fillRows })
    .png()
    .toBuffer()
  const layers = [{ input: fillBand, left: 0, top: lipRows }]
  if (paths.edgeLip && lip?.height) {
    const lipBand = await sharp(paths.edgeLip)
      .removeAlpha()
      .extract({ left: 0, top: lip.height - lipRows, width: fill.width, height: lipRows })
      .png()
      .toBuffer()
    layers.unshift({ input: lipBand, left: 0, top: 0 })
  }
  const composedHeight = lipRows + edge.fillRows
  // sharp resizes before it composites, so the band is composed first and resized in a second pass
  const composed = await sharp({
    create: { width: fill.width, height: composedHeight, channels: 3, background: "#000000" },
  })
    .composite(layers)
    .png()
    .toBuffer()
  const resized = sharp(composed)
    .resize(
      Math.max(1, Math.round(fill.width * edge.scale)),
      Math.max(1, Math.round(composedHeight * edge.scale)),
      { kernel: "lanczos3", fit: "fill" }
    )
    .removeAlpha()
  // The lip shows the ground, so the band gets the ground's modulate
  return (build.groundModulate ? resized.modulate(build.groundModulate) : resized)
    .webp(WEBP_OPTIONS)
    .toBuffer()
}

// Resizes one piece by its scale to raw RGBA. A piece with `cropToAlpha` is cropped to its opaque
// box first (feature 022), so the resize adds no halo outside the picture and the frame comes out
// untrimmed.
async function resizePiece(source: string, piece: StagePieceSource): Promise<RawImage> {
  const original = await sharp(source).metadata()
  let sourceWidth = original.width ?? 0
  let sourceHeight = original.height ?? 0
  let pipeline = sharp(source).ensureAlpha()
  if (piece.cropToAlpha) {
    const { data, info } = await sharp(source)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const box = alphaBox({ width: info.width, height: info.height, data })
    if (!box) fail(`Piece ${piece.key} (${source}) is fully transparent.`)
    sourceWidth = box.w
    sourceHeight = box.h
    pipeline = pipeline.extract({ left: box.x, top: box.y, width: box.w, height: box.h })
  }
  const width = Math.max(1, Math.round(sourceWidth * piece.scale))
  const height = Math.max(1, Math.round(sourceHeight * piece.scale))
  const { data, info } = await pipeline
    .resize(width, height, { kernel: "lanczos3", fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data }
}

// Feature 022 (research R5): the torch's fire frames are resized by their own scales, each placed
// bottom-centred on one shared transparent canvas (alignFireFrames), so every frame has the same
// size and the same pivot once the atlas trims it against that canvas.
async function alignFireImages(
  frames: Array<{ piece: StagePieceSource; source: string }>
): Promise<Map<string, RawImage>> {
  const resized: RawImage[] = []
  for (const { piece, source } of frames) resized.push(await resizePiece(source, piece))
  const { canvas, offsets } = alignFireFrames(
    resized.map((image) => ({ w: image.width, h: image.height }))
  )
  const aligned = new Map<string, RawImage>()
  for (let index = 0; index < frames.length; index++) {
    const frame = resized[index]
    const { data } = await sharp({
      create: {
        width: canvas.w,
        height: canvas.h,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([
        {
          input: frame.data,
          raw: { width: frame.width, height: frame.height, channels: 4 },
          left: offsets[index].x,
          top: offsets[index].y,
        },
      ])
      .raw()
      .toBuffer({ resolveWithObject: true })
    aligned.set(frames[index].piece.key, { width: canvas.w, height: canvas.h, data })
  }
  return aligned
}

// Each prop and obstacle (feature 021) and the crypt's torch handle (feature 022) is resized by its
// own scale, trimmed to its opaque box and packed into one page. The fire frames (feature 022) go
// through the same trim, from their shared canvas, so their source size is the canvas.
async function buildProps(
  build: StageLookBuild,
  paths: StageLookPaths
): Promise<{ image: Buffer; json: string; width: number; height: number; frames: number }> {
  const entries: AtlasEntry[] = []
  const pixels = new Map<string, RawImage>()
  const images: Array<{ piece: StagePieceSource; source: string; resized: RawImage }> = []
  const plain = [
    ...build.props.map((piece) => ({ piece, source: paths.props[piece.key] })),
    ...build.obstacles.map((piece) => ({ piece, source: paths.obstacles[piece.key] })),
  ]
  const { torch } = build
  const torchPaths = paths.torch
  if (torch && torchPaths) plain.push({ piece: torch.handle, source: torchPaths.handle })
  for (const { piece, source } of plain) {
    images.push({ piece, source, resized: await resizePiece(source, piece) })
  }
  if (torch && torchPaths) {
    const fireSources = torch.fireFrames.map((piece) => ({
      piece,
      source: torchPaths.fireFrames[piece.key],
    }))
    const aligned = await alignFireImages(fireSources)
    for (const { piece, source } of fireSources) {
      const resized = aligned.get(piece.key)
      if (!resized) throw new Error(`No aligned pixels for ${piece.key}`)
      images.push({ piece, source, resized })
    }
  }
  for (const { piece, source, resized } of images) {
    const box = alphaBox(resized)
    if (!box) fail(`Piece ${piece.key} (${source}) is fully transparent.`)
    const trimmed = Buffer.alloc(box.w * box.h * 4)
    for (let row = 0; row < box.h; row++) {
      const from = ((box.y + row) * resized.width + box.x) * 4
      resized.data.copy(trimmed, row * box.w * 4, from, from + box.w * 4)
    }
    pixels.set(piece.key, { width: box.w, height: box.h, data: trimmed })
    entries.push({
      name: piece.key,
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
  const selection = selectLookBuilds(process.argv.slice(2))
  if (!selection.ok) fail(selection.error)
  const check = checkStageInputs(process.env, existsSync, selection.builds)
  if (!check.ok) fail(check.error)
  const outputRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..", STAGES_OUTPUT_DIR)

  // Build every selected look in memory first, so an over-budget look writes nothing for any look
  const built: BuiltLook[] = []
  for (const build of selection.builds) {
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
