// Effects art build (feature 018, contracts/effects-build.md). Run by hand, never in CI:
//   EFFECT_PACKS_DIR=~/Downloads npm run effect-art:build
// The only file that reads the CraftPix packs of the effects or writes src/assets/effects/.

import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { gzipSync } from "node:zlib"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"
import { packAtlas, toPhaserJsonHash } from "../hero-art/atlas.ts"
import type { AtlasEntry } from "../hero-art/atlas.ts"
import { ATLAS_MAX_SIZE, WEBP_OPTIONS } from "../hero-art/config.ts"
import { alphaBox, readRaw } from "../hero-art/raw.ts"
import type { RawImage } from "../hero-art/raw.ts"
import {
  EFFECTS,
  EFFECTS_BUDGET_BYTES,
  EFFECTS_OUTPUT_DIR,
  SKILL_EFFECTS,
  SKILLS_BUDGET_BYTES,
  SKILLS_OUTPUT_DIR,
  checkEffectInputs,
  effectFrameName,
} from "./config.ts"
import type { EffectDefinition } from "./config.ts"
import { prepareSourceFrame } from "./cutout.ts"

// Feature 028: `--atlas effects` (default) builds today's atlas, `--atlas skills` the skills atlas.
// `--dry-run` does everything but writing the two files (a size check for new scales).
interface AtlasTarget {
  atlasName: string
  effects: EffectDefinition[]
  outputDir: string
  budgetBytes: number
}

const TARGETS: Record<string, AtlasTarget> = {
  effects: {
    atlasName: "effects-atlas",
    effects: EFFECTS,
    outputDir: EFFECTS_OUTPUT_DIR,
    budgetBytes: EFFECTS_BUDGET_BYTES,
  },
  skills: {
    atlasName: "skills-atlas",
    effects: SKILL_EFFECTS,
    outputDir: SKILLS_OUTPUT_DIR,
    budgetBytes: SKILLS_BUDGET_BYTES,
  },
}

function fail(message: string, code = 1): never {
  console.error(message)
  process.exit(code)
}

// Reads `--atlas <name>` (or `--atlas=<name>`); no flag means "effects".
function atlasNameFromArgs(args: string[]): string {
  const index = args.findIndex((arg) => arg === "--atlas" || arg.startsWith("--atlas="))
  if (index === -1) return "effects"
  const arg = args[index]
  return arg.startsWith("--atlas=") ? arg.slice("--atlas=".length) : (args[index + 1] ?? "")
}

// Reads a source frame, then applies the effect's source options at full size (cutout, hue
// rotation, round mask, outer glow, in that order; see prepareSourceFrame).
async function loadSourceFrame(path: string, effect: EffectDefinition): Promise<RawImage> {
  return prepareSourceFrame(await readRaw(path), effect)
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run")
  const atlasArg = atlasNameFromArgs(process.argv.slice(2))
  const target = Object.hasOwn(TARGETS, atlasArg) ? TARGETS[atlasArg] : undefined
  if (!target) {
    fail(`Unknown --atlas value "${atlasArg}". Use one of: effects, skills.`)
  }
  const { atlasName, effects, outputDir: outputRelative, budgetBytes } = target
  const check = checkEffectInputs(process.env, existsSync, effects)
  if (!check.ok) fail(check.error)
  const outputDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..", outputRelative)

  // 1. Resize every frame by its own effect's scale, then trim it to its opaque box
  const entries: AtlasEntry[] = []
  const pixels = new Map<string, RawImage>()
  for (const effect of effects) {
    const paths = check.framePaths[effect.key]
    for (let index = 0; index < paths.length; index++) {
      const name = effectFrameName(effect.key, index)
      const source = await loadSourceFrame(paths[index], effect)
      const width = Math.max(1, Math.round(source.width * effect.scale))
      const height = Math.max(1, Math.round(source.height * effect.scale))
      const { data, info } = await sharp(source.data, {
        raw: { width: source.width, height: source.height, channels: 4 },
      })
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
  const page = packAtlas(entries, ATLAS_MAX_SIZE, atlasName)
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
  // The meta scale is informational: Phaser's JSON-hash parser ignores it, and the frames carry
  // their own per-effect build scales (the game sizes every effect from its tuning values).
  const json = JSON.stringify(toPhaserJsonHash(`${atlasName}.webp`, page, entries, 1))

  // 3. Report, then the budget check
  const jsonGzipped = gzipSync(Buffer.from(json)).length
  const total = imageBytes.length + jsonGzipped
  console.log(
    `${atlasName}: page ${page.width}x${page.height}, ${entries.length} frames, ${imageBytes.length} bytes (webp)`
  )
  console.log(`${atlasName}.json: ${Buffer.byteLength(json)} bytes, ${jsonGzipped} gzipped`)
  console.log(
    `total: ${total} bytes (webp + gzipped json) of ${budgetBytes} (${((total / budgetBytes) * 100).toFixed(1)}%)`
  )
  if (total > budgetBytes) {
    fail(
      `OVER BUDGET: ${total} bytes of ${atlasName} assets, the budget is ${budgetBytes}. Nothing was written.`,
      2
    )
  }

  // 4. Write
  if (dryRun) {
    console.log("dry run: nothing was written")
    return
  }
  mkdirSync(outputDir, { recursive: true })
  writeFileSync(`${outputDir}/${atlasName}.webp`, imageBytes)
  writeFileSync(`${outputDir}/${atlasName}.json`, json)
  console.log(`wrote 2 files to ${outputRelative}`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
