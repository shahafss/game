import { describe, it, expect, afterAll } from "vitest"
import { mkdirSync, readdirSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import sharp from "sharp"
import type {
  CharacterId,
  GearCharacterId,
  HeroClip,
  HeroId,
  HeroRigFile,
  PackId,
  PartPlacement,
  PartsFile,
  PartTransform,
  RigSlot,
} from "../../../src/types/heroArt.ts"
import { composePart } from "../../../src/heroArt/compose.ts"
import {
  BASE_LOOK_OF_HERO,
  CLIP_ANIMATIONS,
  HERO_IDS,
  PART_TIMELINES,
  clipsOf,
  imagePath,
  packOfCharacter,
  scmlPath,
  sequenceDir,
} from "../../../scripts/hero-art/config.ts"
import { parseScml } from "../../../scripts/hero-art/scml.ts"
import type { ScmlEntity } from "../../../scripts/hero-art/scml.ts"
import { sampleAnimation } from "../../../scripts/hero-art/spriter.ts"

// Feature 017 (T047; art source change, research R19.8, FR-036, SC-006): a local comparison with
// the packs' own rendered frames. Runs only when HERO_PACKS_DIR is set (CI skips it):
//   HERO_PACKS_DIR=~/Downloads npx vitest run tests/unit/heroArt/packComparison.spec.ts
//
// 1. Shipped tables: each hero's base character, drawn from the committed <hero>.rig.json,
//    parts.json and the raw part images, against that character's `PNG Sequences/<Animation>/`
//    for the five clips.
// 2. Swapped parts: the same table drawn with another character of the same pack (its own images
//    and placements), against that character's own renders. This proves the placement (a 600 px
//    head on a 480 px-head rig). Templar Knight and White Armored Knight are skipped: their
//    animations differ from the Medieval Knight's (R19.1), and one animation per hero is kept
//    (user decision 2026-10-31); the motion is judged by eye at T052. Cross-pack swaps have no
//    reference render and are judged by eye too.
//
// Died is the one clip that does not compare baked frames: its 9 baked frames lie every 62.5 ms
// and the pack's every 33.3 ms, so they only line up at 0 and 500 ms. For Died the hero's own
// Spriter rig is sampled at the pack frame's own time (user decision 2026-10-31, R19.8). The
// stepping of the baked Died table is covered by the bake unit tests.
//
// The pack frames are 900 px. Where the rig origin sits in them was measured against the packs
// (best alignment of the shipped table with Idle frame 0, IoU 0.998 or better): (475, 731) in the
// Knight pack, which is what every animation's l/t box says, but (450, 750) in the Archer and
// Shaman packs, whose renders are placed differently from their own l/t box (also -475, -731).

const PACKS_DIR = process.env.HERO_PACKS_DIR ?? ""
const FRAME_SIZE = 900
const ORIGIN_OF_PACK: Record<PackId, { x: number; y: number }> = {
  knight: { x: 475, y: 731 },
  archer: { x: 450, y: 750 },
  shaman: { x: 450, y: 750 },
}
const COMPARE_SIZE = 256
const MIN_IOU = 0.95
const MAX_COLOUR_DIFFERENCE = 12
const SAMPLE_FRACTIONS = [0, 1 / 3, 2 / 3, 0.9]
const PACK_FRAME_MS = 1000 / 30
const CLIPS: readonly HeroClip[] = ["Idle", "IdleBlinking", "Walk", "Run", "Died"]
const ASSET_DIR = join(import.meta.dirname, "../../../src/assets/heroes")

// The characters swapped onto each hero's table: the same pack's other characters that share
// the rig. None for the Knight pack: the Templar Knight has no Face timeline and no Idle
// Blinking, and the White Armored Knight's animations differ from the Medieval Knight's.
const SWAPS: Record<HeroId, readonly GearCharacterId[]> = {
  warrior: [],
  archer: ["archer2", "archer3"],
  mage: ["shaman2", "shaman3"],
}

interface Raw {
  width: number
  height: number
  // Straight RGBA
  data: Uint8Array
}

interface Placed {
  image: Raw
  x: number
  y: number
  angle: number
  scaleX: number
  scaleY: number
  alpha: number
  // Pivot in pixels of the image, top-left origin
  pivotX: number
  pivotY: number
}

const rawCache = new Map<string, Raw>()

async function loadRaw(path: string): Promise<Raw> {
  const cached = rawCache.get(path)
  if (cached) return cached
  const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const raw = { width: info.width, height: info.height, data: new Uint8Array(data) }
  rawCache.set(path, raw)
  return raw
}

// Draws the placed images back to front onto a FRAME_SIZE canvas (bilinear, premultiplied
// alpha-over), at an integer offset of the rig origin.
function render(placed: Placed[], offsetX: number, offsetY: number): Raw {
  const size = FRAME_SIZE
  const canvas = new Float32Array(size * size * 4)
  for (const item of placed) {
    if (item.scaleX === 0 || item.scaleY === 0 || item.alpha <= 0) continue
    const { image } = item
    const cosine = Math.cos(item.angle)
    const sine = Math.sin(item.angle)
    const centreX = item.x + offsetX
    const centreY = item.y + offsetY
    // Bounding box of the transformed image
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const [cornerX, cornerY] of [
      [0, 0],
      [image.width, 0],
      [0, image.height],
      [image.width, image.height],
    ]) {
      const localX = (cornerX - item.pivotX) * item.scaleX
      const localY = (cornerY - item.pivotY) * item.scaleY
      const worldX = centreX + localX * cosine - localY * sine
      const worldY = centreY + localX * sine + localY * cosine
      minX = Math.min(minX, worldX)
      minY = Math.min(minY, worldY)
      maxX = Math.max(maxX, worldX)
      maxY = Math.max(maxY, worldY)
    }
    const fromX = Math.max(0, Math.floor(minX) - 1)
    const toX = Math.min(size - 1, Math.ceil(maxX) + 1)
    const fromY = Math.max(0, Math.floor(minY) - 1)
    const toY = Math.min(size - 1, Math.ceil(maxY) + 1)
    for (let destY = fromY; destY <= toY; destY++) {
      for (let destX = fromX; destX <= toX; destX++) {
        const deltaX = destX + 0.5 - centreX
        const deltaY = destY + 0.5 - centreY
        // Inverse of the clockwise rotation, then of the scale
        const sourceX = (deltaX * cosine + deltaY * sine) / item.scaleX + item.pivotX - 0.5
        const sourceY = (-deltaX * sine + deltaY * cosine) / item.scaleY + item.pivotY - 0.5
        const column = Math.floor(sourceX)
        const row = Math.floor(sourceY)
        const fractionX = sourceX - column
        const fractionY = sourceY - row
        let red = 0
        let green = 0
        let blue = 0
        let alpha = 0
        for (let corner = 0; corner < 4; corner++) {
          const pixelX = column + (corner & 1)
          const pixelY = row + (corner >> 1)
          if (pixelX < 0 || pixelY < 0 || pixelX >= image.width || pixelY >= image.height) continue
          const weight =
            ((corner & 1) === 0 ? 1 - fractionX : fractionX) *
            (corner >> 1 === 0 ? 1 - fractionY : fractionY)
          const index = (pixelY * image.width + pixelX) * 4
          const pixelAlpha = (image.data[index + 3] / 255) * weight
          red += (image.data[index] / 255) * pixelAlpha
          green += (image.data[index + 1] / 255) * pixelAlpha
          blue += (image.data[index + 2] / 255) * pixelAlpha
          alpha += pixelAlpha
        }
        alpha *= item.alpha
        red *= item.alpha
        green *= item.alpha
        blue *= item.alpha
        if (alpha <= 0) continue
        const target = (destY * size + destX) * 4
        const keep = 1 - alpha
        canvas[target] = red + canvas[target] * keep
        canvas[target + 1] = green + canvas[target + 1] * keep
        canvas[target + 2] = blue + canvas[target + 2] * keep
        canvas[target + 3] = alpha + canvas[target + 3] * keep
      }
    }
  }
  const data = new Uint8Array(size * size * 4)
  for (let index = 0; index < size * size; index++) {
    const alpha = canvas[index * 4 + 3]
    if (alpha <= 0) continue
    for (let channel = 0; channel < 3; channel++) {
      data[index * 4 + channel] = Math.min(
        255,
        Math.round((canvas[index * 4 + channel] / alpha) * 255)
      )
    }
    data[index * 4 + 3] = Math.min(255, Math.round(alpha * 255))
  }
  return { width: size, height: size, data }
}

async function downscale(image: Raw): Promise<Raw> {
  const { data, info } = await sharp(Buffer.from(image.data), {
    raw: { width: image.width, height: image.height, channels: 4 },
  })
    .resize(COMPARE_SIZE, COMPARE_SIZE, { kernel: "lanczos3" })
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data: new Uint8Array(data) }
}

interface Score {
  iou: number
  colourDifference: number
}

function score(ours: Raw, theirs: Raw): Score {
  let both = 0
  let either = 0
  let colourSum = 0
  for (let index = 0; index < ours.width * ours.height; index++) {
    const inOurs = ours.data[index * 4 + 3] >= 128
    const inTheirs = theirs.data[index * 4 + 3] >= 128
    if (inOurs || inTheirs) either++
    if (inOurs && inTheirs) {
      both++
      for (let channel = 0; channel < 3; channel++) {
        colourSum += Math.abs(ours.data[index * 4 + channel] - theirs.data[index * 4 + channel])
      }
    }
  }
  return {
    iou: either === 0 ? 1 : both / either,
    colourDifference: both === 0 ? 0 : colourSum / (both * 3),
  }
}

const failureFolder = join(tmpdir(), `hero-art-comparison-${process.pid}`)
let failureCount = 0

async function saveSideBySide(name: string, ours: Raw, theirs: Raw): Promise<void> {
  mkdirSync(failureFolder, { recursive: true })
  const width = ours.width
  const height = ours.height
  await sharp({
    create: {
      width: width * 2,
      height,
      channels: 4,
      background: { r: 255, g: 0, b: 255, alpha: 1 },
    },
  })
    .composite([
      { input: Buffer.from(ours.data), raw: { width, height, channels: 4 }, left: 0, top: 0 },
      { input: Buffer.from(theirs.data), raw: { width, height, channels: 4 }, left: width, top: 0 },
    ])
    .png()
    .toFile(join(failureFolder, `${name}.png`))
  failureCount++
}

function sortedFiles(folder: string): string[] {
  return readdirSync(folder)
    .filter((file) => file.endsWith(".png"))
    .sort()
}

// The pack frames of an animation, sorted (the file names differ per pack).
function packFiles(character: CharacterId, animation: string): string[] {
  const folder = sequenceDir(PACKS_DIR, character, animation)
  return sortedFiles(folder).map((file) => join(folder, file))
}

// The baked frame for a sample time and the pack frame to compare it with. The baked tables sit
// on a 15 fps grid and the pack's frames on a 30 fps grid, so for each sample time this takes the
// baked frame (just before or just after it) whose time is closest to a pack frame, so the two
// frames compared are as near in time as possible. Returns the pack frame index too.
function pickFrames(
  clip: HeroRigFile["clips"][HeroClip],
  fraction: number,
  packCount: number
): { frame: number; packIndex: number } {
  const timeOfFrame = (frame: number): number =>
    clip.loop
      ? (frame * clip.durationMs) / clip.frames
      : (frame * clip.durationMs) / (clip.frames - 1)
  const sampleMs = fraction * clip.durationMs
  const step = clip.loop ? clip.durationMs / clip.frames : clip.durationMs / (clip.frames - 1)
  const lower = Math.min(clip.frames - 1, Math.max(0, Math.floor(sampleMs / step + 1e-6)))
  const candidates = [lower, Math.min(clip.frames - 1, lower + 1)]
  let best = { frame: candidates[0], packIndex: 0, gap: Infinity }
  for (const frame of candidates) {
    const time = timeOfFrame(frame)
    const packIndex = Math.min(packCount - 1, Math.round(time / PACK_FRAME_MS))
    const gap = Math.abs(time - packIndex * PACK_FRAME_MS)
    if (gap < best.gap - 1e-6) best = { frame, packIndex, gap }
  }
  return { frame: best.frame, packIndex: best.packIndex }
}

// The parts of a hero's shipped table at baked frame `frame`, with the images and placements of
// `look`, back to front.
async function tablePlacements(
  rig: HeroRigFile,
  parts: PartsFile,
  look: CharacterId,
  clip: HeroClip,
  frame: number
): Promise<Placed[]> {
  const data = rig.clips[clip]
  const slotCount = rig.slots.length
  const visible: Array<{ slot: RigSlot; index: number; order: number }> = []
  rig.slots.forEach((slot, slotIndex) => {
    const index = frame * slotCount + slotIndex
    if (data.order[index] >= 0) visible.push({ slot, index, order: data.order[index] })
  })
  visible.sort((left, right) => left.order - right.order)
  const placed: Placed[] = []
  const world: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
  for (const { slot, index } of visible) {
    const placement: PartPlacement | undefined = parts[look][slot]
    // A look without faces (Templar Knight) draws no Face
    if (!placement) continue
    const image = slot === "Face" ? `Face_0${data.face[frame]}` : slot
    const raw = await loadRaw(imagePath(PACKS_DIR, look, image))
    composePart(
      {
        x: data.x[index],
        y: data.y[index],
        angle: data.angle[index],
        scaleX: data.scaleX[index],
        scaleY: data.scaleY[index],
      },
      placement,
      world
    )
    placed.push({
      image: raw,
      x: world.x,
      y: world.y,
      angle: world.angle,
      scaleX: world.scaleX,
      scaleY: world.scaleY,
      alpha: data.alpha[index],
      pivotX: placement.pivotX * raw.width,
      pivotY: placement.pivotY * raw.height,
    })
  }
  return placed
}

// The parts of the hero's own Spriter rig (`entity`) sampled at `timeMs`, with the images and
// placements of `look`, back to front. Used for Died, where the rig is sampled at the pack
// frame's own time instead of taking the nearest baked frame.
async function sampledPlacements(
  entity: ScmlEntity,
  parts: PartsFile,
  look: CharacterId,
  animation: string,
  timeMs: number,
  loop: boolean
): Promise<Placed[]> {
  const placed: Placed[] = []
  const world: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
  // sampleAnimation returns the objects back to front by z
  for (const object of sampleAnimation(entity, animation, timeMs, { loop })) {
    if (!Object.hasOwn(PART_TIMELINES, object.timeline)) continue
    const slot = PART_TIMELINES[object.timeline]
    const placement: PartPlacement | undefined = parts[look][slot]
    if (!placement) continue
    let image: string = slot
    if (slot === "Face") {
      const faceMatch = /^Face (\d+)\.png$/.exec(object.file.name)
      if (!faceMatch) throw new Error(`"${object.file.name}" is not a face`)
      image = `Face_0${Number(faceMatch[1])}`
    }
    const raw = await loadRaw(imagePath(PACKS_DIR, look, image))
    composePart(
      object.parent
        ? {
            x: object.parent.x,
            y: object.parent.y,
            angle: object.parent.angle,
            scaleX: object.parent.scaleX,
            scaleY: object.parent.scaleY,
          }
        : { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1 },
      placement,
      world
    )
    placed.push({
      image: raw,
      x: world.x,
      y: world.y,
      angle: world.angle,
      scaleX: world.scaleX,
      scaleY: world.scaleY,
      alpha: object.alpha,
      pivotX: placement.pivotX * raw.width,
      pivotY: placement.pivotY * raw.height,
    })
  }
  return placed
}

function readJson<T>(fileName: string): T {
  return JSON.parse(readFileSync(join(ASSET_DIR, fileName), "utf8")) as T
}

async function compare(
  name: string,
  ours: Raw,
  theirs: Raw
): Promise<{ iou: number; colourDifference: number }> {
  const smallOurs = await downscale(ours)
  const smallTheirs = await downscale(theirs)
  const result = score(smallOurs, smallTheirs)
  if (result.iou < MIN_IOU || result.colourDifference > MAX_COLOUR_DIFFERENCE) {
    await saveSideBySide(name, smallOurs, smallTheirs)
  }
  return result
}

describe.skipIf(!PACKS_DIR)("hero art vs the packs' own frames (local, HERO_PACKS_DIR)", () => {
  afterAll(() => {
    if (failureCount > 0) console.log(`side-by-side PNGs of failures: ${failureFolder}`)
  })

  const parts = (): PartsFile => readJson<PartsFile>("parts.json")

  for (const hero of HERO_IDS) {
    const looks: Array<{ look: GearCharacterId; kind: string }> = [
      { look: BASE_LOOK_OF_HERO[hero], kind: "shipped tables, base character" },
      ...SWAPS[hero].map((look) => ({ look, kind: "swapped parts (same pack)" })),
    ]
    for (const { look, kind } of looks) {
      it(`${hero} table with ${look}: ${kind} match the pack's renders`, async () => {
        const rig = readJson<HeroRigFile>(`${hero}.rig.json`)
        // The hero's own Spriter rig, for the Died samples
        const entity = parseScml(
          readFileSync(scmlPath(PACKS_DIR, BASE_LOOK_OF_HERO[hero]), "utf8")
        ).entities[0]
        expect(rig.baseLook).toBe(BASE_LOOK_OF_HERO[hero])
        expect(rig.pack).toBe(packOfCharacter(look))
        const worst = { iou: 1, colourDifference: 0 }
        const swatches: string[] = []
        // Collected, so one run lists every point below the thresholds, not only the first
        const failures: string[] = []
        for (const clip of CLIPS) {
          // Characters without a clip (Templar Knight has no Idle Blinking) are not compared on it
          if (!clipsOf(look).includes(clip)) continue
          const files = packFiles(look, CLIP_ANIMATIONS[clip].animation)
          expect(files.length, `${look} ${clip} pack frames`).toBeGreaterThan(0)
          for (const fraction of SAMPLE_FRACTIONS) {
            let frameLabel: string
            let packIndex: number
            let placed: Placed[]
            if (clip === "Died") {
              // The rig at the pack frame's own time (R19.8): the sample point is the same
              // fraction of the clip, the pack frame the nearest one, the rig time that frame's
              const durationMs = rig.clips.Died.durationMs
              packIndex = Math.min(
                files.length - 1,
                Math.max(0, Math.round((fraction * durationMs) / PACK_FRAME_MS))
              )
              const timeMs = packIndex * PACK_FRAME_MS
              placed = await sampledPlacements(
                entity,
                parts(),
                look,
                CLIP_ANIMATIONS.Died.animation,
                timeMs,
                CLIP_ANIMATIONS.Died.loop
              )
              frameLabel = `t${timeMs.toFixed(1)}ms`
            } else {
              const picked = pickFrames(rig.clips[clip], fraction, files.length)
              packIndex = picked.packIndex
              placed = await tablePlacements(rig, parts(), look, clip, picked.frame)
              frameLabel = `f${picked.frame}`
            }
            const ours = render(
              placed,
              ORIGIN_OF_PACK[packOfCharacter(look)].x,
              ORIGIN_OF_PACK[packOfCharacter(look)].y
            )
            const theirs = await loadRaw(files[packIndex])
            expect(theirs.width, `${look} ${clip} frame size`).toBe(FRAME_SIZE)
            const result = await compare(
              `${hero}-${look}-${clip}-${fraction.toFixed(2)}`,
              ours,
              theirs
            )
            worst.iou = Math.min(worst.iou, result.iou)
            worst.colourDifference = Math.max(worst.colourDifference, result.colourDifference)
            swatches.push(
              `${clip}@${fraction.toFixed(2)} ${frameLabel}/p${packIndex}: IoU ${result.iou.toFixed(4)} colour ${result.colourDifference.toFixed(2)}`
            )
            if (result.iou < MIN_IOU || result.colourDifference > MAX_COLOUR_DIFFERENCE) {
              failures.push(swatches[swatches.length - 1])
            }
          }
        }
        console.log(
          `${hero} with ${look}: worst IoU ${worst.iou.toFixed(4)}, worst colour difference ${worst.colourDifference.toFixed(2)}/255\n  ${swatches.join("\n  ")}`
        )
        expect(
          failures,
          `points below IoU ${MIN_IOU} or above colour ${MAX_COLOUR_DIFFERENCE}`
        ).toEqual([])
      }, 180_000)
    }
  }
})
