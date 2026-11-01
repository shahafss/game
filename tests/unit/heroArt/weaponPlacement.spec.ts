import { beforeAll, describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import sharp from "sharp"
import { composePart } from "@/heroArt/compose"
import { placeWeapon } from "@/heroArt/frames"
import { EMPTY_LOOKS, lookForSlot } from "@/heroArt/looks"
import { WEAPON_ART, WEAPON_HAND, WEAPON_IMAGE_PX } from "@/data/heroArt.config"
import type {
  AtlasFile,
  BoneFrame,
  HeroId,
  HeroRigFile,
  LookId,
  PartPlacement,
  PartsFile,
  PartTransform,
  RigSlot,
  SwingOffset,
  WeaponArtId,
} from "@/types/heroArt"

// Feature 017 T054 (research R19.10, spec Clarifications "Phase C, T052 check"): the weapon
// retune, checked from the placement maths on the shipped assets (shape and geometry, not exact
// values: the numbers themselves are judged by eye at T056).
// - the staff's bottom (and every weapon's) is not below the hero's feet at Idle frame 0;
// - the weapon covers the palm: the hand image's centre lies on an opaque pixel of the weapon;
// - the sword lies more horizontal than before (it was about 63 degrees from horizontal).

const ROOT = join(import.meta.dirname, "../../..")
const ASSET_DIR = join(ROOT, "src/assets/heroes")
const HEROES = ["warrior", "archer", "mage"] as const satisfies readonly HeroId[]
const WEAPONS = ["sword", "bow", "staff"] as const satisfies readonly WeaponArtId[]
const NO_SWING: SwingOffset = { x: 0, y: 0, rotation: 0, scaleMul: 1 }
const OPAQUE_ALPHA = 8
const SAMPLE_STRIDE = 3

const readJson = <T>(fileName: string): T =>
  JSON.parse(readFileSync(join(ASSET_DIR, fileName), "utf8")) as T

const rigs = {} as Record<HeroId, HeroRigFile>
for (const hero of HEROES) rigs[hero] = readJson<HeroRigFile>(`${hero}.rig.json`)
const parts = readJson<PartsFile>("parts.json")
const runAtlas = readJson<AtlasFile>("run-atlas.json")

interface WeaponPixels {
  // The opaque pixels, sampled, as [x, y] in the 256 x 256 PNG
  samples: [number, number][]
  alphaAt: (x: number, y: number) => number
}

const pixels = {} as Record<WeaponArtId, WeaponPixels>

// The run atlas image, to read the hand images' own alpha (T060)
let atlasPixels: { data: Buffer; width: number }

beforeAll(async () => {
  const atlasImage = await sharp(join(ASSET_DIR, runAtlas.meta.image))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  atlasPixels = { data: atlasImage.data, width: atlasImage.info.width }
  for (const weapon of WEAPONS) {
    const path = join(ROOT, `src/assets/items/dex_${weapon}.png`)
    const { data, info } = await sharp(path)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const alphaAt = (x: number, y: number): number => {
      const column = Math.round(x)
      const row = Math.round(y)
      if (column < 0 || row < 0 || column >= info.width || row >= info.height) return 0
      return data[(row * info.width + column) * 4 + 3]
    }
    const samples: [number, number][] = []
    for (let y = 0; y < info.height; y += SAMPLE_STRIDE) {
      for (let x = 0; x < info.width; x += SAMPLE_STRIDE) {
        if (alphaAt(x, y) > OPAQUE_ALPHA) samples.push([x, y])
      }
    }
    pixels[weapon] = { samples, alphaAt }
  }
})

// A slot image's trimmed box in the part's own pack px (rig units), from the run atlas frame.
function trimmedBox(frameName: string): { x0: number; y0: number; x1: number; y1: number } {
  const frame = runAtlas.frames[frameName]
  if (!frame) throw new Error(`No atlas frame ${frameName}`)
  const scale = runAtlas.meta.scale
  const trim = frame.spriteSourceSize
  return {
    x0: trim.x / scale,
    y0: trim.y / scale,
    x1: (trim.x + trim.w) / scale,
    y1: (trim.y + trim.h) / scale,
  }
}

interface WorldPoint {
  x: number
  y: number
}

// Rig-unit position (relative to the anchor) of the point (px, py) of a slot image in pack px,
// at Idle frame 0 of the hero's rig.
function slotPoint(
  hero: HeroId,
  slot: RigSlot,
  px: number,
  py: number,
  lookOverride?: LookId
): WorldPoint {
  const rig = rigs[hero]
  const clip = rig.clips.Idle
  const slotIndex = rig.slots.indexOf(slot)
  const index = slotIndex
  const bone: BoneFrame = {
    x: clip.x[index],
    y: clip.y[index],
    angle: clip.angle[index],
    scaleX: clip.scaleX[index],
    scaleY: clip.scaleY[index],
  }
  const look = lookOverride ?? lookForSlot(slot, hero, EMPTY_LOOKS)
  const placement = parts[look]?.[slot] as PartPlacement
  const out: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
  composePart(bone, placement, out)
  const localX = (px - placement.pivotX * placement.w) * out.scaleX
  const localY = (py - placement.pivotY * placement.h) * out.scaleY
  const cosine = Math.cos(out.angle)
  const sine = Math.sin(out.angle)
  return {
    x: out.x + localX * cosine - localY * sine - rig.anchor.x,
    y: out.y + localX * sine + localY * cosine - rig.anchor.y,
  }
}

// The lowest point of the hero's feet (the base look's legs) at Idle frame 0, in run px.
function feetBottomPx(hero: HeroId): number {
  let bottom = -Infinity
  for (const slot of ["Left_Leg", "Right_Leg"] as const) {
    const look = lookForSlot(slot, hero, EMPTY_LOOKS)
    const box = trimmedBox(`${look}/${slot}`)
    for (const [px, py] of [
      [box.x0, box.y0],
      [box.x1, box.y0],
      [box.x0, box.y1],
      [box.x1, box.y1],
    ]) {
      bottom = Math.max(bottom, slotPoint(hero, slot, px, py).y)
    }
  }
  return bottom * rigs[hero].runPxPerUnit
}

// A pixel (x, y) of the 256 px weapon PNG as a point in run px relative to the anchor.
function weaponPoint(hero: HeroId, weapon: WeaponArtId, x: number, y: number): WorldPoint {
  const rig = rigs[hero]
  const art = WEAPON_ART[weapon]
  const out: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
  placeWeapon(rig, rig.clips.Idle, 0, art, NO_SWING, rig.runPxPerUnit, out)
  const localX = (x - art.handleX * WEAPON_IMAGE_PX) * out.scaleX
  const localY = (y - art.handleY * WEAPON_IMAGE_PX) * out.scaleY
  const cosine = Math.cos(out.angle)
  const sine = Math.sin(out.angle)
  return {
    x: out.x + localX * cosine - localY * sine,
    y: out.y + localX * sine + localY * cosine,
  }
}

// The lowest point of a weapon's opaque pixels at Idle frame 0, in run px relative to the anchor.
function weaponBottomPx(hero: HeroId, weapon: WeaponArtId): number {
  let bottom = -Infinity
  for (const [x, y] of pixels[weapon].samples) {
    bottom = Math.max(bottom, weaponPoint(hero, weapon, x, y).y)
  }
  return bottom
}

describe("weapon bottoms against the hero's feet (T054 R19.10, T057 R19.11)", () => {
  // feature 017: T056 re-check, R19.11: the user wants the staff's bottom exactly level with the
  // hero's bottom (was: not below it) and the bow raised too, no lower than the feet.
  it.each(HEROES)(
    "the staff's bottom is level with the %s's feet at Idle frame 0 (within 1 px)",
    (hero) => {
      const feet = feetBottomPx(hero)
      const bottom = weaponBottomPx(hero, "staff")
      expect(
        Math.abs(bottom - feet),
        `${hero}: staff ${bottom.toFixed(2)} feet ${feet.toFixed(2)}`
      ).toBeLessThanOrEqual(1)
    }
  )

  it.each(HEROES)("the bow's bottom is not below the %s's feet at Idle frame 0", (hero) => {
    const feet = feetBottomPx(hero)
    const bottom = weaponBottomPx(hero, "bow")
    expect(bottom, `${hero}: bow ${bottom.toFixed(2)} feet ${feet.toFixed(2)}`).toBeLessThanOrEqual(
      feet
    )
  })

  it.each(HEROES)(
    "the sword does not dip more than 1 px below the %s's feet at Idle frame 0",
    (hero) => {
      const feet = feetBottomPx(hero)
      expect(weaponBottomPx(hero, "sword"), hero).toBeLessThanOrEqual(feet + 1)
    }
  )
})

describe("the weapon covers the palm (T054, R19.10)", () => {
  it.each(WEAPONS)("the %s's handle point is on an opaque pixel of its PNG", (weapon) => {
    const { handleX, handleY } = WEAPON_ART[weapon]
    expect(
      pixels[weapon].alphaAt(handleX * WEAPON_IMAGE_PX, handleY * WEAPON_IMAGE_PX)
    ).toBeGreaterThan(OPAQUE_ALPHA)
  })

  it.each(HEROES)("the %s's holding hand's centre lies under an opaque weapon pixel", (hero) => {
    const rig = rigs[hero]
    const look = lookForSlot(WEAPON_HAND, hero, EMPTY_LOOKS)
    const box = trimmedBox(`${look}/${WEAPON_HAND}`)
    const handCentre = slotPoint(hero, WEAPON_HAND, (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2)
    const handCentrePx = { x: handCentre.x * rig.runPxPerUnit, y: handCentre.y * rig.runPxPerUnit }
    for (const weapon of WEAPONS) {
      const art = WEAPON_ART[weapon]
      const out: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
      placeWeapon(rig, rig.clips.Idle, 0, art, NO_SWING, rig.runPxPerUnit, out)
      // The hand centre in the weapon image's own px: undo the translation, rotation and scale
      const deltaX = handCentrePx.x - out.x
      const deltaY = handCentrePx.y - out.y
      const cosine = Math.cos(-out.angle)
      const sine = Math.sin(-out.angle)
      const imageX = (deltaX * cosine - deltaY * sine) / out.scaleX + art.handleX * WEAPON_IMAGE_PX
      const imageY = (deltaX * sine + deltaY * cosine) / out.scaleY + art.handleY * WEAPON_IMAGE_PX
      expect(pixels[weapon].alphaAt(imageX, imageY), `${hero} ${weapon}`).toBeGreaterThan(
        OPAQUE_ALPHA
      )
    }
  })
})

// feature 017: T056 second re-check, R19.12 (T060, spec Clarifications "Phase C, T056 second
// re-check"): the bow stands upright like the staff and covers as much of the holding hand as it
// can at its size (42 px, kept by the user), so the hand barely shows and the grip can look to be
// anywhere on the bow. Measured from the images: every opaque pixel (alpha > 8) of the Archer
// looks' Right_Hand image in the run atlas is placed at Idle frame 0 and looked up in the bow
// PNG's alpha. Full cover needs about 74 px, which the user declined, so the floor is the best
// cover reachable at 42 px with the bow's bottom on the feet line (77.7% measured).
describe("the bow stands upright and covers the Archer's hand (T060, R19.12)", () => {
  const ARCHER_LOOKS = ["archer1", "archer2", "archer3"] as const satisfies readonly LookId[]
  const COVER_FLOOR_PERCENT = 77
  const ANGLE_TOLERANCE_RAD = 0.15

  // The share of the look's hand pixels that lie under an opaque bow pixel, in percent
  function handCoverPercent(look: LookId): number {
    const rig = rigs.archer
    const frame = runAtlas.frames[`${look}/${WEAPON_HAND}`]
    const scale = runAtlas.meta.scale
    const art = WEAPON_ART.bow
    const out: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
    placeWeapon(rig, rig.clips.Idle, 0, art, NO_SWING, rig.runPxPerUnit, out)
    const cosine = Math.cos(-out.angle)
    const sine = Math.sin(-out.angle)
    let handPixels = 0
    let covered = 0
    for (let row = 0; row < frame.frame.h; row++) {
      for (let column = 0; column < frame.frame.w; column++) {
        const index = ((frame.frame.y + row) * atlasPixels.width + frame.frame.x + column) * 4 + 3
        if (atlasPixels.data[index] <= OPAQUE_ALPHA) continue
        handPixels++
        // The pixel's centre in the part's source canvas px, then in run px from the anchor
        const point = slotPoint(
          "archer",
          WEAPON_HAND,
          (frame.spriteSourceSize.x + column + 0.5) / scale,
          (frame.spriteSourceSize.y + row + 0.5) / scale,
          look
        )
        const deltaX = point.x * rig.runPxPerUnit - out.x
        const deltaY = point.y * rig.runPxPerUnit - out.y
        const imageX =
          (deltaX * cosine - deltaY * sine) / out.scaleX + art.handleX * WEAPON_IMAGE_PX
        const imageY =
          (deltaX * sine + deltaY * cosine) / out.scaleY + art.handleY * WEAPON_IMAGE_PX
        if (pixels.bow.alphaAt(imageX, imageY) > OPAQUE_ALPHA) covered++
      }
    }
    expect(handPixels, `${look} has a hand image`).toBeGreaterThan(0)
    return (covered / handPixels) * 100
  }

  it.each(ARCHER_LOOKS)(
    "covers at least %s's hand to the measured floor at Idle frame 0",
    (look) => {
      expect(handCoverPercent(look)).toBeGreaterThanOrEqual(COVER_FLOOR_PERCENT)
    }
  )

  it("keeps the bow at its size of 42 px", () => {
    expect(WEAPON_ART.bow.heightPx).toBe(42)
  })

  it.each(HEROES)(
    "turns the bow to within 0.15 rad of the staff's angle on screen (%s)",
    (hero) => {
      const rig = rigs[hero]
      const bow: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
      const staff: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
      placeWeapon(rig, rig.clips.Idle, 0, WEAPON_ART.bow, NO_SWING, rig.runPxPerUnit, bow)
      placeWeapon(rig, rig.clips.Idle, 0, WEAPON_ART.staff, NO_SWING, rig.runPxPerUnit, staff)
      expect(Math.abs(bow.angle - staff.angle)).toBeLessThanOrEqual(ANGLE_TOLERANCE_RAD)
    }
  )
})

describe("the sword lies more horizontal (T054, R19.10)", () => {
  // The sword PNG's long axis from pommel to tip, measured on dex_sword.png: pommel about
  // (0.27, 0.94), tip about (0.72, 0.06) of the image (it leans about 27 degrees from vertical)
  const POMMEL = { x: 0.27, y: 0.94 }
  const TIP = { x: 0.72, y: 0.06 }
  // Before the retune it was about 63 degrees from horizontal at Idle
  const OLD_ANGLE_FROM_HORIZONTAL_DEG = 63

  it.each(HEROES)("the %s's sword axis is clearly flatter than before at Idle frame 0", (hero) => {
    const pommel = weaponPoint(
      hero,
      "sword",
      POMMEL.x * WEAPON_IMAGE_PX,
      POMMEL.y * WEAPON_IMAGE_PX
    )
    const tip = weaponPoint(hero, "sword", TIP.x * WEAPON_IMAGE_PX, TIP.y * WEAPON_IMAGE_PX)
    const fromHorizontalDeg =
      (Math.atan2(Math.abs(tip.y - pommel.y), Math.abs(tip.x - pommel.x)) * 180) / Math.PI
    expect(fromHorizontalDeg).toBeLessThanOrEqual(OLD_ANGLE_FROM_HORIZONTAL_DEG - 15)
    // and it still points forward (the art faces right), not backwards
    expect(tip.x).toBeGreaterThan(pommel.x)
  })
})

describe("the weapons are smaller (T054, R19.10)", () => {
  // Before: sword 50, bow 50, staff 75 game px (the hero is about 48 px tall)
  it.each([
    ["sword", 50],
    ["bow", 50],
    ["staff", 75],
  ] as const)("%s is smaller than %s px", (weapon, before) => {
    expect(WEAPON_ART[weapon].heightPx).toBeLessThan(before)
    expect(WEAPON_ART[weapon].heightPx).toBeGreaterThanOrEqual(20)
  })
})
