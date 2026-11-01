// Hero art build (feature 017, contracts/build-script.md; art source change, research R19; the
// bare body of R19.10 and the bare heads and faces of R19.13 add three bare characters). Run
// by hand, never in CI:
//   HERO_PACKS_DIR=~/Downloads npm run hero-art:build
// The only file that reads the CraftPix packs or writes src/assets/heroes/.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { gzipSync } from "node:zlib"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"
import type { CharacterId, HeroId, RigSlot } from "../../src/types/heroArt.ts"
import { atlasFrameName, packAtlas, toPhaserJsonHash } from "./atlas.ts"
import type { AtlasEntry } from "./atlas.ts"
import { bakeHeroes, bakeParts } from "./bake.ts"
import type { HeroBakeInput, PackImages, PartsInput, TrimBox } from "./bake.ts"
import {
  ATLAS_MAX_SIZE,
  BAKED_CHARACTER_IDS,
  BASE_LOOK_OF_HERO,
  FACE_IMAGES,
  HERO_IDS,
  HERO_PACK,
  HERO_SCREEN_HEIGHT_PX,
  LOBBY_HERO_HEIGHT_CSS_PX,
  OUTPUT_DIR,
  SLOTS,
  WEBP_OPTIONS,
  checkPackInputs,
  imagePath,
  imagesOf,
} from "./config.ts"
import { parseScml } from "./scml.ts"
import type { ScmlEntity } from "./scml.ts"

const BUDGET_BYTES = 1_048_576

// ---------------------------------------------------------------- raw images

interface RawImage {
  width: number
  height: number
  // RGBA, row-major
  data: Buffer
}

// Opaque extents (alpha > 0), or null for a fully transparent image.
function alphaBox(image: RawImage): TrimBox | null {
  let minX = image.width
  let minY = image.height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.data[(y * image.width + x) * 4 + 3] === 0) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < 0) return null
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
}

async function readRaw(path: string): Promise<RawImage> {
  const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data }
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

// ---------------------------------------------------------------- source images

// One image that goes into an atlas.
interface SourceImage {
  frameName: string
  character: CharacterId
  image: string
  path: string
  trim: TrimBox
}

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

function unionBox(boxes: TrimBox[]): TrimBox | null {
  if (boxes.length === 0) return null
  const minX = Math.min(...boxes.map((box) => box.x))
  const minY = Math.min(...boxes.map((box) => box.y))
  const maxX = Math.max(...boxes.map((box) => box.x + box.w))
  const maxY = Math.max(...boxes.map((box) => box.y + box.h))
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

// Full-size trims of every image of every character (bounds are measured on the pack's own
// pixels). Every image must exist and have the canvas size the rig declares.
async function listSources(packsDir: string): Promise<SourceImage[]> {
  const sources: SourceImage[] = []
  for (const character of BAKED_CHARACTER_IDS) {
    for (const image of imagesOf(character)) {
      const path = imagePath(packsDir, character, image)
      if (!existsSync(path)) fail(`Missing pack image: ${path}`)
      const raw = await readRaw(path)
      const trim = alphaBox(raw)
      if (!trim) {
        console.log(`skipped (fully transparent): ${character}/${image}`)
        continue
      }
      sources.push({
        frameName: atlasFrameName(character, image),
        character,
        image,
        path,
        trim,
      })
    }
  }
  return sources
}

function packImagesOf(sources: SourceImage[]): PackImages {
  const trimOf = new Map(sources.map((source) => [source.frameName, source.trim]))
  return {
    slotTrim(character, slot) {
      if (slot === "Face") {
        const faces = FACE_IMAGES.map((image) => trimOf.get(atlasFrameName(character, image)))
        return unionBox(faces.filter((box): box is TrimBox => box !== undefined))
      }
      return trimOf.get(atlasFrameName(character, slot)) ?? null
    },
  }
}

// The size of every image file should be the canvas size its rig declares, or the pivot maths of
// the run and the lobby would be wrong. A difference of 1 px is only reported: the Archer's
// "Left Hand.png" is declared 129 px wide but is 128 px, and with a top-left pivot (0, 0) the
// width does not enter any position (R19.1; the placement keeps the declared size).
async function checkCanvasSizes(parts: PartsInput, sources: SourceImage[]): Promise<void> {
  for (const source of sources) {
    const slot: RigSlot = source.image.startsWith("Face_") ? "Face" : (source.image as RigSlot)
    const placement = parts[source.character]?.[slot]
    if (!placement) fail(`${source.frameName}: the rig has no placement for ${slot}`)
    const metadata = await sharp(source.path).metadata()
    const widthGap = Math.abs((metadata.width ?? 0) - placement.w)
    const heightGap = Math.abs((metadata.height ?? 0) - placement.h)
    if (widthGap === 0 && heightGap === 0) continue
    const message = `${source.frameName}: the file is ${metadata.width}x${metadata.height}, the rig declares ${placement.w}x${placement.h}`
    if (widthGap > 1 || heightGap > 1 || placement.pivotX !== 0 || placement.pivotY !== 0) {
      fail(message)
    }
    console.log(`note (1 px, top-left pivot, no effect): ${message}`)
  }
}

// ---------------------------------------------------------------- atlas

interface AtlasResult {
  name: string
  imageBytes: Buffer
  json: string
  width: number
  height: number
  frames: number
  scale: number
}

async function buildAtlas(
  name: "run" | "lobby",
  sources: SourceImage[],
  scale: number
): Promise<AtlasResult> {
  const entries: AtlasEntry[] = []
  const pixels = new Map<string, RawImage>()
  for (const source of sources) {
    const original = await sharp(source.path).metadata()
    const width = Math.max(1, Math.round((original.width ?? 0) * scale))
    const height = Math.max(1, Math.round((original.height ?? 0) * scale))
    const { data, info } = await sharp(source.path)
      .ensureAlpha()
      .resize(width, height, { kernel: "lanczos3", fit: "fill" })
      .raw()
      .toBuffer({ resolveWithObject: true })
    const resized: RawImage = { width: info.width, height: info.height, data }
    const box = alphaBox(resized)
    if (!box) continue
    const trimmed = Buffer.alloc(box.w * box.h * 4)
    for (let row = 0; row < box.h; row++) {
      const from = ((box.y + row) * resized.width + box.x) * 4
      resized.data.copy(trimmed, row * box.w * 4, from, from + box.w * 4)
    }
    pixels.set(source.frameName, { width: box.w, height: box.h, data: trimmed })
    entries.push({
      name: source.frameName,
      w: box.w,
      h: box.h,
      offsetX: box.x,
      offsetY: box.y,
      sourceW: resized.width,
      sourceH: resized.height,
    })
  }

  const page = packAtlas(entries, ATLAS_MAX_SIZE, `${name}-atlas`)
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
  const json = JSON.stringify(toPhaserJsonHash(`${name}-atlas.webp`, page, entries, scale))
  return {
    name,
    imageBytes,
    json,
    width: page.width,
    height: page.height,
    frames: entries.length,
    scale,
  }
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  const check = checkPackInputs(process.env, existsSync)
  if (!check.ok) fail(check.error)
  const outputDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..", OUTPUT_DIR)

  // 1. Parse the rigs of every character and measure every image
  const entities = {} as Record<CharacterId, ScmlEntity>
  for (const character of BAKED_CHARACTER_IDS) {
    const document = parseScml(readFileSync(check.characters[character].scml, "utf8"))
    entities[character] = document.entities[0]
  }
  const sources = await listSources(check.packsDir)
  const images = packImagesOf(sources)

  // 2. Placements of every character (checked constant), then the three hero tables
  const parts = bakeParts(entities)
  await checkCanvasSizes(parts, sources)
  const inputs: HeroBakeInput[] = HERO_IDS.map((heroId: HeroId) => ({
    heroId,
    pack: HERO_PACK[heroId],
    baseLook: BASE_LOOK_OF_HERO[heroId],
    entity: entities[BASE_LOOK_OF_HERO[heroId]],
  }))
  const rigs = bakeHeroes(inputs, parts, images)

  // 3. Scales: one per atlas, from the reference height (the largest hero height, no hero is
  // upscaled)
  const referenceHeight = Math.max(...HERO_IDS.map((hero) => rigs[hero].heroHeight))
  const runScale = round((2 * HERO_SCREEN_HEIGHT_PX) / referenceHeight, 4)
  const lobbyScale = round((2 * LOBBY_HERO_HEIGHT_CSS_PX) / referenceHeight, 4)

  // 4. Atlases: the same frames in both
  const runAtlas = await buildAtlas("run", sources, runScale)
  const lobbyAtlas = await buildAtlas("lobby", sources, lobbyScale)

  // 5. Outputs in memory, then the report. parts.json lists characters and slots in a fixed order
  const orderedParts: PartsInput = {}
  for (const character of BAKED_CHARACTER_IDS) {
    const placements = parts[character]
    if (!placements) fail(`No placements for ${character}`)
    orderedParts[character] = {}
    for (const slot of SLOTS) {
      const placement = placements[slot]
      if (placement) orderedParts[character][slot] = placement
    }
  }
  const files = new Map<string, string | Buffer>()
  for (const hero of HERO_IDS) files.set(`${hero}.rig.json`, JSON.stringify(rigs[hero]))
  files.set("parts.json", JSON.stringify(orderedParts))
  files.set("run-atlas.webp", runAtlas.imageBytes)
  files.set("run-atlas.json", runAtlas.json)
  files.set("lobby-atlas.webp", lobbyAtlas.imageBytes)
  files.set("lobby-atlas.json", lobbyAtlas.json)

  let total = 0
  console.log(
    `hero heights: ${HERO_IDS.map((hero) => `${hero} ${rigs[hero].heroHeight}`).join(", ")}; reference ${referenceHeight} units; runPxPerUnit ${rigs.warrior.runPxPerUnit}`
  )
  console.log(`run scale ${runScale}; lobby scale ${lobbyScale}`)
  for (const atlas of [runAtlas, lobbyAtlas]) {
    console.log(
      `${atlas.name}-atlas: page ${atlas.width}x${atlas.height}, ${atlas.frames} frames, ${atlas.imageBytes.length} bytes (webp)`
    )
    total += atlas.imageBytes.length
  }
  const jsonFiles = [
    ...HERO_IDS.map((hero) => `${hero}.rig.json`),
    "parts.json",
    "run-atlas.json",
    "lobby-atlas.json",
  ]
  for (const fileName of jsonFiles) {
    const json = Buffer.from(files.get(fileName) as string)
    const gzipped = gzipSync(json).length
    console.log(`${fileName}: ${json.length} bytes, ${gzipped} gzipped`)
    total += gzipped
  }
  console.log(
    `total: ${total} bytes (webp + gzipped json) of ${BUDGET_BYTES} (${((total / BUDGET_BYTES) * 100).toFixed(1)}%)`
  )
  if (total > BUDGET_BYTES) {
    console.error("OVER BUDGET: more than 1 MB of hero assets. Nothing was written.")
    process.exit(2)
  }

  mkdirSync(outputDir, { recursive: true })
  for (const [fileName, content] of files) writeFileSync(`${outputDir}/${fileName}`, content)
  console.log(`wrote ${files.size} files to ${OUTPUT_DIR}`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
