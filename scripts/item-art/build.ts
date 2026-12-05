// Item art build (feature 025, contracts/build-script.md; research R2-R4, R6, R13). Run by hand,
// never in CI:
//   HERO_PACKS_DIR=~/Downloads npm run item-art:build
//   HERO_PACKS_DIR=~/Downloads npm run item-art:build -- --preview   (also writes a contact sheet)
// The only code that reads the jewelry, gems and scroll packs or writes src/assets/items/icons/
// and src/assets/items/loot-atlas.*.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { gzipSync } from "node:zlib"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"
import type { HeroId, HeroRigFile, PartsFile } from "../../src/types/heroArt.ts"
import { packAtlas, toPhaserJsonHash } from "../hero-art/atlas.ts"
import type { AtlasEntry } from "../hero-art/atlas.ts"
import { ATLAS_MAX_SIZE, WEBP_OPTIONS, imagePath } from "../hero-art/config.ts"
import { alphaBox, readRaw } from "../hero-art/raw.ts"
import type { RawImage } from "../hero-art/raw.ts"
import { budgetReport, formatBudgetLine } from "./budget.ts"
import {
  ARMOR_ICONS,
  CURRENCY_SOURCES,
  GEM_SOURCES,
  HEAL_SOURCES,
  ICONS_DIR,
  ICON_PADDING,
  ITEMS_DIR,
  ITEM_ART_BUILD_KEYS,
  JEWELRY_SOURCES,
  LOBBY_BUDGET_BYTES,
  LOBBY_ICON_PX,
  LOOT_ATLAS_NAME,
  LOOT_TEXTURE_PX,
  MIRRORED_FACE_LOOK,
  RUN_BUDGET_BYTES,
  RUN_ICON_PADDING,
  SCROLL_MATERIALS,
  SCROLL_RANK_TINT,
  SCROLL_SOURCE,
  WEAPON_ICONS,
  checkItemPackInputs,
} from "./config.ts"
import type { ArmorIcon } from "./config.ts"
import { fitBox } from "./fit.ts"
import { iconLayout, partWorldBox } from "./layout.ts"
import type { CanvasBox, IconPart } from "./layout.ts"

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const HEROES: readonly HeroId[] = ["warrior", "archer", "mage"]
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 }

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

// ---------------------------------------------------------------- pictures

// Crops a raw image to its opaque box.
function trimRaw(image: RawImage, where: string): RawImage {
  const box = alphaBox(image)
  if (!box) throw new Error(`${where} is fully transparent`)
  const data = Buffer.alloc(box.w * box.h * 4)
  for (let row = 0; row < box.h; row++) {
    const from = ((box.y + row) * image.width + box.x) * 4
    image.data.copy(data, row * box.w * 4, from, from + box.w * 4)
  }
  return { width: box.w, height: box.h, data }
}

const rawInput = (image: RawImage) => ({
  raw: { width: image.width, height: image.height, channels: 4 as const },
})

// One part drawn with its full transform (scale, rotation, mirror) on its own canvas. The canvas is
// the bounding box of the transformed image; `left` and `top` are where it sits in rig units.
async function rasterisePart(
  part: IconPart,
  image: RawImage
): Promise<{ data: Buffer; width: number; height: number; left: number; top: number }> {
  // part.transform.alpha is not applied: every slot is fully opaque at Idle frame 0
  const { angle, scaleX, scaleY } = part.transform
  const cosine = Math.cos(angle)
  const sine = Math.sin(angle)
  const { data, info } = await sharp(image.data, rawInput(image))
    .affine(
      [
        [cosine * scaleX, -sine * scaleY],
        [sine * scaleX, cosine * scaleY],
      ],
      { background: TRANSPARENT }
    )
    .raw()
    .toBuffer({ resolveWithObject: true })
  const box = partWorldBox({
    ...part,
    placement: { ...part.placement, w: image.width, h: image.height },
  })
  return { data, width: info.width, height: info.height, left: box.minX, top: box.minY }
}

interface PartImage {
  image: RawImage
  box: CanvasBox | null
}

async function composeArmorIcon(
  icon: ArmorIcon,
  packsDir: string,
  rigs: Record<HeroId, HeroRigFile>,
  parts: PartsFile,
  cache: Map<string, PartImage>
): Promise<RawImage> {
  const rig = rigs[icon.hero]
  const faceLook = MIRRORED_FACE_LOOK[icon.hero]
  const load = async (character: IconPart["character"], name: string): Promise<PartImage> => {
    const path = imagePath(packsDir, character, name)
    const cached = cache.get(path)
    if (cached) return cached
    const image = await readRaw(path)
    const box = alphaBox(image)
    const loaded: PartImage = { image, box }
    cache.set(path, loaded)
    return loaded
  }
  // The gloves overlap is measured on the visible hands, so load the images first
  const draft = iconLayout(rig, parts, icon.look, icon.slot, faceLook)
  for (const part of draft) await load(part.character, part.image)
  const layout = iconLayout(rig, parts, icon.look, icon.slot, faceLook, (character, name) => {
    return cache.get(imagePath(packsDir, character, name))?.box ?? null
  })
  const rasters = []
  for (const part of layout) {
    const { image } = await load(part.character, part.image)
    rasters.push(await rasterisePart(part, image))
  }
  const minX = Math.min(...rasters.map((raster) => raster.left))
  const minY = Math.min(...rasters.map((raster) => raster.top))
  const maxX = Math.max(...rasters.map((raster) => raster.left + raster.width))
  const maxY = Math.max(...rasters.map((raster) => raster.top + raster.height))
  const width = Math.ceil(maxX - minX) + 2
  const height = Math.ceil(maxY - minY) + 2
  const { data, info } = await sharp({
    create: { width, height, channels: 4, background: TRANSPARENT },
  })
    .composite(
      rasters.map((raster) => ({
        input: raster.data,
        raw: { width: raster.width, height: raster.height, channels: 4 as const },
        left: Math.round(raster.left - minX),
        top: Math.round(raster.top - minY),
      }))
    )
    .raw()
    .toBuffer({ resolveWithObject: true })
  return trimRaw({ width: info.width, height: info.height, data }, icon.key)
}

async function readPicture(path: string): Promise<RawImage> {
  return trimRaw(await readRaw(path), path)
}

// The scroll picture tinted with a rank colour (Low: as drawn).
async function tintedScroll(source: RawImage, tint: string | null): Promise<RawImage> {
  if (!tint) return source
  const { data, info } = await sharp(source.data, rawInput(source))
    .tint(tint)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data }
}

// A neutral grey cloth pouch drawn from an inline SVG (research R13).
async function fallbackPicture(): Promise<RawImage> {
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">',
    '<path d="M96 40 L160 40 L148 84 L108 84 Z" fill="#8b8f96" stroke="#4a4d52" stroke-width="6" stroke-linejoin="round"/>',
    '<path d="M108 84 C40 112 28 196 64 224 C100 246 156 246 192 224 C228 196 216 112 148 84 Z" fill="#a4a8af" stroke="#4a4d52" stroke-width="8" stroke-linejoin="round"/>',
    '<path d="M104 92 L152 92" stroke="#4a4d52" stroke-width="8" stroke-linecap="round"/>',
    '<ellipse cx="104" cy="168" rx="22" ry="34" fill="#c3c6cc" opacity="0.55"/>',
    "</svg>",
  ].join("")
  const { data, info } = await sharp(Buffer.from(svg))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return trimRaw({ width: info.width, height: info.height, data }, "fallback")
}

// A roast drumstick drawn from an inline SVG (feature 043, research R10): warm brown meat with a
// lighter highlight and a darker rim, a pale bone end with two knobs, transparent background.
async function meatPicture(): Promise<RawImage> {
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">',
    // the bone, running to the lower left, with two knobs at its end
    '<path d="M150 150 L66 214" stroke="#5a4a38" stroke-width="40" stroke-linecap="round"/>',
    '<path d="M150 150 L66 214" stroke="#efe4cc" stroke-width="26" stroke-linecap="round"/>',
    '<circle cx="48" cy="204" r="22" fill="#efe4cc" stroke="#5a4a38" stroke-width="8"/>',
    '<circle cx="74" cy="232" r="22" fill="#efe4cc" stroke="#5a4a38" stroke-width="8"/>',
    '<path d="M66 214 L48 204" stroke="#efe4cc" stroke-width="14"/>',
    // the meat
    '<path d="M104 80 C112 28 190 20 224 60 C252 94 236 156 192 182 C158 202 112 190 96 156 C86 134 96 108 104 80 Z" fill="#a8582a" stroke="#4a2410" stroke-width="10" stroke-linejoin="round"/>',
    '<path d="M126 70 C150 46 196 48 214 76 C226 96 220 116 214 126 C196 92 160 80 126 70 Z" fill="#d98a4e" opacity="0.8"/>',
    '<path d="M122 166 C150 180 188 170 208 140" fill="none" stroke="#7a3a18" stroke-width="10" stroke-linecap="round" opacity="0.7"/>',
    "</svg>",
  ].join("")
  const { data, info } = await sharp(Buffer.from(svg))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return trimRaw({ width: info.width, height: info.height, data }, "meat")
}

// ---------------------------------------------------------------- outputs

interface Fitted {
  key: string
  // The picture resized into its place in the cell
  image: RawImage
  left: number
  top: number
}

async function fitPicture(
  key: string,
  picture: RawImage,
  cell: number,
  padding: number
): Promise<Fitted> {
  const fit = fitBox(picture.width, picture.height, cell, padding)
  const { data, info } = await sharp(picture.data, rawInput(picture))
    .resize(fit.width, fit.height, { kernel: "lanczos3", fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true })
  return {
    key,
    image: { width: info.width, height: info.height, data },
    left: fit.left,
    top: fit.top,
  }
}

async function lobbyIcon(fitted: Fitted): Promise<Buffer> {
  return sharp({
    create: { width: LOBBY_ICON_PX, height: LOBBY_ICON_PX, channels: 4, background: TRANSPARENT },
  })
    .composite([
      { input: fitted.image.data, ...rawInput(fitted.image), left: fitted.left, top: fitted.top },
    ])
    .webp(WEBP_OPTIONS)
    .toBuffer()
}

async function runAtlas(fittedPictures: Fitted[]): Promise<{ webp: Buffer; json: string }> {
  const entries: AtlasEntry[] = fittedPictures.map((fitted) => ({
    name: fitted.key,
    w: fitted.image.width,
    h: fitted.image.height,
    offsetX: fitted.left,
    offsetY: fitted.top,
    sourceW: LOOT_TEXTURE_PX,
    sourceH: LOOT_TEXTURE_PX,
  }))
  const page = packAtlas(entries, ATLAS_MAX_SIZE, LOOT_ATLAS_NAME)
  const byKey = new Map(fittedPictures.map((fitted) => [fitted.key, fitted]))
  const webp = await sharp({
    create: { width: page.width, height: page.height, channels: 4, background: TRANSPARENT },
  })
    .composite(
      page.placements.map((placement) => {
        const fitted = byKey.get(placement.name)
        if (!fitted) throw new Error(`No pixels for ${placement.name}`)
        return {
          input: fitted.image.data,
          ...rawInput(fitted.image),
          left: placement.x,
          top: placement.y,
        }
      })
    )
    .webp(WEBP_OPTIONS)
    .toBuffer()
  const json = JSON.stringify(toPhaserJsonHash(`${LOOT_ATLAS_NAME}.webp`, page, entries, 1))
  return { webp, json }
}

// A labelled contact sheet of the lobby icons, in the OS temp folder (never committed).
async function writeContactSheet(
  keys: readonly string[],
  icons: Map<string, Buffer>
): Promise<string> {
  const columns = 13
  const labelHeight = 18
  const cellHeight = LOBBY_ICON_PX + labelHeight
  const rows = Math.ceil(keys.length / columns)
  const width = columns * LOBBY_ICON_PX
  const height = rows * cellHeight
  const labels = keys
    .map((key, index) => {
      const x = (index % columns) * LOBBY_ICON_PX + 4
      const y = Math.floor(index / columns) * cellHeight + LOBBY_ICON_PX + 13
      return `<text x="${x}" y="${y}" font-family="monospace" font-size="10" fill="#e8e0d0">${key}</text>`
    })
    .join("")
  const labelLayer = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${labels}</svg>`
  )
  const composites = [
    ...keys.map((key, index) => ({
      input: icons.get(key) as Buffer,
      left: (index % columns) * LOBBY_ICON_PX,
      top: Math.floor(index / columns) * cellHeight,
    })),
    { input: labelLayer, left: 0, top: 0 },
  ]
  const path = join(tmpdir(), "item-art-preview.png")
  await sharp({
    create: { width, height, channels: 4, background: { r: 44, g: 40, b: 36, alpha: 1 } },
  })
    .composite(composites)
    .png()
    .toFile(path)
  return path
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  const wantsPreview = process.argv.includes("--preview")
  const check = checkItemPackInputs(process.env, existsSync)
  if (!check.ok) fail(check.error)
  const { packsDir } = check

  const readJson = <T>(fileName: string): T =>
    JSON.parse(readFileSync(join(PROJECT_ROOT, "src/assets/heroes", fileName), "utf8")) as T
  const parts = readJson<PartsFile>("parts.json")
  const rigs = {} as Record<HeroId, HeroRigFile>
  for (const hero of HEROES) rigs[hero] = readJson<HeroRigFile>(`${hero}.rig.json`)

  // 1. Every picture at full resolution, trimmed
  const pictures = new Map<string, RawImage>()
  const cache = new Map<string, PartImage>()
  for (const icon of ARMOR_ICONS) {
    pictures.set(icon.key, await composeArmorIcon(icon, packsDir, rigs, parts, cache))
  }
  for (const weapon of WEAPON_ICONS) {
    pictures.set(weapon.key, await readPicture(join(PROJECT_ROOT, weapon.file)))
  }
  for (const source of [
    ...JEWELRY_SOURCES,
    ...GEM_SOURCES,
    ...CURRENCY_SOURCES,
    ...HEAL_SOURCES,
  ]) {
    pictures.set(source.key, await readPicture(`${packsDir}/${source.packFolder}/${source.file}`))
  }
  const scroll = await readPicture(`${packsDir}/${SCROLL_SOURCE.packFolder}/${SCROLL_SOURCE.file}`)
  for (const rank of SCROLL_MATERIALS) {
    pictures.set(rank, await tintedScroll(scroll, SCROLL_RANK_TINT[rank]))
  }
  pictures.set("meat", await meatPicture())
  pictures.set("fallback", await fallbackPicture())
  const missing = ITEM_ART_BUILD_KEYS.filter((key) => !pictures.has(key))
  if (missing.length > 0 || pictures.size !== ITEM_ART_BUILD_KEYS.length) {
    fail(`The pictures do not match the key list. Missing: ${missing.join(", ") || "none"}`)
  }

  // 2. Lobby (128 px, 6 % padding) and run (56 px, no padding)
  const icons = new Map<string, Buffer>()
  const runPictures: Fitted[] = []
  for (const key of ITEM_ART_BUILD_KEYS) {
    const picture = pictures.get(key) as RawImage
    icons.set(key, await lobbyIcon(await fitPicture(key, picture, LOBBY_ICON_PX, ICON_PADDING)))
    runPictures.push(await fitPicture(key, picture, LOOT_TEXTURE_PX, RUN_ICON_PADDING))
  }
  const atlas = await runAtlas(runPictures)

  // 3. Budgets: report every size; over either one writes nothing
  for (const [key, bytes] of icons) console.log(`${key}.webp: ${bytes.length} bytes`)
  const atlasJsonGzip = gzipSync(Buffer.from(atlas.json)).length
  console.log(`${LOOT_ATLAS_NAME}.webp: ${atlas.webp.length} bytes`)
  console.log(
    `${LOOT_ATLAS_NAME}.json: ${Buffer.byteLength(atlas.json)} bytes, ${atlasJsonGzip} gzipped`
  )
  const report = budgetReport([
    {
      name: "lobby",
      webpBytes: [...icons.values()].map((bytes) => bytes.length),
      jsonGzipBytes: [],
      budgetBytes: LOBBY_BUDGET_BYTES,
    },
    {
      name: "run",
      webpBytes: [atlas.webp.length],
      jsonGzipBytes: [atlasJsonGzip],
      budgetBytes: RUN_BUDGET_BYTES,
    },
  ])
  for (const line of report.lines) console.log(formatBudgetLine(line))
  if (wantsPreview)
    console.log(`contact sheet: ${await writeContactSheet(ITEM_ART_BUILD_KEYS, icons)}`)
  if (report.over) {
    console.error("OVER BUDGET: nothing was written.")
    process.exit(2)
  }

  // 4. Write: stale icons out, the 52 icons and the atlas pair in
  const iconsDir = join(PROJECT_ROOT, ICONS_DIR)
  mkdirSync(iconsDir, { recursive: true })
  for (const fileName of readdirSync(iconsDir)) {
    if (!fileName.endsWith(".webp")) continue
    if (!icons.has(fileName.slice(0, -".webp".length))) rmSync(join(iconsDir, fileName))
  }
  for (const [key, bytes] of icons) writeFileSync(join(iconsDir, `${key}.webp`), bytes)
  writeFileSync(join(PROJECT_ROOT, ITEMS_DIR, `${LOOT_ATLAS_NAME}.webp`), atlas.webp)
  writeFileSync(join(PROJECT_ROOT, ITEMS_DIR, `${LOOT_ATLAS_NAME}.json`), atlas.json)
  console.log(`wrote ${icons.size} icons and the loot atlas`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
