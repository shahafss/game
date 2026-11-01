// Effects art build (feature 018, contracts/effects-build.md). Run by hand, never in CI:
//   EFFECT_PACKS_DIR=~/Downloads npm run effect-art:build
// The only file that reads the CraftPix explosion pack or writes src/assets/effects/.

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
  EFFECTS,
  EFFECTS_BUDGET_BYTES,
  EFFECTS_OUTPUT_DIR,
  checkEffectInputs,
  effectFrameName,
} from "./config.ts"

const ATLAS_NAME = "effects-atlas"

function fail(message: string, code = 1): never {
  console.error(message)
  process.exit(code)
}

// The effect's frame scale goes into the atlas JSON as informational meta (the game sizes beams
// from BEAM_WIDTH_PX and the distance). One atlas holds every effect, so all effects must share it.
function sharedScale(): number {
  const scales = new Set(EFFECTS.map((effect) => effect.scale))
  if (scales.size !== 1) fail("All effects must share one build scale to share one atlas meta.")
  return EFFECTS[0].scale
}

async function main(): Promise<void> {
  const check = checkEffectInputs(process.env, existsSync)
  if (!check.ok) fail(check.error)
  const outputDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..", EFFECTS_OUTPUT_DIR)
  const scale = sharedScale()

  // 1. Resize every frame uniformly, then trim it to its opaque box
  const entries: AtlasEntry[] = []
  const pixels = new Map<string, RawImage>()
  for (const effect of EFFECTS) {
    const paths = check.framePaths[effect.key]
    for (let index = 0; index < paths.length; index++) {
      const name = effectFrameName(effect.key, index)
      const original = await sharp(paths[index]).metadata()
      const width = Math.max(1, Math.round((original.width ?? 0) * effect.scale))
      const height = Math.max(1, Math.round((original.height ?? 0) * effect.scale))
      const { data, info } = await sharp(paths[index])
        .ensureAlpha()
        .resize(width, height, { kernel: "lanczos3", fit: "fill" })
        .raw()
        .toBuffer({ resolveWithObject: true })
      const resized: RawImage = { width: info.width, height: info.height, data }
      const box = alphaBox(resized)
      if (!box) fail(`Frame ${name} (${paths[index]}) is fully transparent.`)
      const trimmed = Buffer.alloc(box.w * box.h * 4)
      for (let row = 0; row < box.h; row++) {
        const from = ((box.y + row) * resized.width + box.x) * 4
        resized.data.copy(trimmed, row * box.w * 4, from, from + box.w * 4)
      }
      pixels.set(name, { width: box.w, height: box.h, data: trimmed })
      entries.push({
        name,
        w: box.w,
        h: box.h,
        offsetX: box.x,
        offsetY: box.y,
        sourceW: resized.width,
        sourceH: resized.height,
      })
    }
  }

  // 2. Pack and composite the single page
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
  const imageBytes = await sharp({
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
  const json = JSON.stringify(toPhaserJsonHash(`${ATLAS_NAME}.webp`, page, entries, scale))

  // 3. Report, then the budget check
  const jsonGzipped = gzipSync(Buffer.from(json)).length
  const total = imageBytes.length + jsonGzipped
  console.log(
    `${ATLAS_NAME}: page ${page.width}x${page.height}, ${entries.length} frames, ${imageBytes.length} bytes (webp)`
  )
  console.log(`${ATLAS_NAME}.json: ${Buffer.byteLength(json)} bytes, ${jsonGzipped} gzipped`)
  console.log(
    `total: ${total} bytes (webp + gzipped json) of ${EFFECTS_BUDGET_BYTES} (${((total / EFFECTS_BUDGET_BYTES) * 100).toFixed(1)}%)`
  )
  if (total > EFFECTS_BUDGET_BYTES) {
    fail(
      `OVER BUDGET: ${total} bytes of effects assets, the budget is ${EFFECTS_BUDGET_BYTES}. Nothing was written.`,
      2
    )
  }

  // 4. Write
  mkdirSync(outputDir, { recursive: true })
  writeFileSync(`${outputDir}/${ATLAS_NAME}.webp`, imageBytes)
  writeFileSync(`${outputDir}/${ATLAS_NAME}.json`, json)
  console.log(`wrote 2 files to ${EFFECTS_OUTPUT_DIR}`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
