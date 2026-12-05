import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  bodyCentringShiftPx,
  drawGlowRing,
  drawHeroFrame,
  fitBounds,
  glowMarginPx,
  glowOpacity,
  heroFitBounds,
  layoutHeroFrame,
  opaqueColumnRange,
  weaponStillFor,
  type HeroDrawAtlas,
} from "@/components/meta/heroCanvasDraw"
import { WEAPON_ARM_POSE, WEAPON_ART } from "@/data/heroArt.config"
import { GLOW_STEPS, getGlowStep } from "@/styles/tokens"
import type { GlowStep } from "@/styles/tokens"
import { EMPTY_LOOKS } from "@/heroArt/looks"
import type {
  AtlasFrame,
  CharacterId,
  ClipData,
  HeroLooks,
  HeroRigFile,
  PartPlacement,
  PartsFile,
  RigSlot,
  WeaponArt,
} from "@/types/heroArt"

// Feature 017 T023 (research R12, FR-024, FR-025), rewritten at T050 (feature 017: art source
// change, R19): pure canvas drawing helpers over the chibi art (one 3/4 view facing right, parts
// placed by bone frame and per-look placement), tested with a recording CanvasRenderingContext2D.

interface Call {
  name: string
  args: unknown[]
  fillState?: { shadowColor: string; shadowBlur: number; op: string; alpha: number }
}

function recordingContext() {
  const calls: Call[] = []
  const state = {
    shadowColor: "rgba(0,0,0,0)",
    shadowBlur: 0,
    globalCompositeOperation: "source-over",
    globalAlpha: 1,
  }
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push({
        name,
        args,
        fillState: {
          shadowColor: state.shadowColor,
          shadowBlur: state.shadowBlur,
          op: state.globalCompositeOperation,
          alpha: state.globalAlpha,
        },
      })
    }
  const ctx = new Proxy({ canvas: { width: 200, height: 200 } } as Record<string, unknown>, {
    get(target, property: string) {
      if (property in state) return state[property as keyof typeof state]
      if (property in target) return target[property]
      return record(property)
    },
    set(_target, property: string, value) {
      ;(state as Record<string, unknown>)[property] = value
      return true
    },
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, state }
}

const frameOf = (x: number, trimX: number, trimY: number): AtlasFrame => ({
  frame: { x, y: 0, w: 10, h: 20 },
  rotated: false,
  trimmed: true,
  spriteSourceSize: { x: trimX, y: trimY, w: 10, h: 20 },
  sourceSize: { w: 40, h: 60 },
})

// Slots of the fixture rig and their draw order in frame 0: Left_Arm 0, Body 1, Head 2, Face 3,
// Right_Arm 4, Right_Hand 5. The Right_Hand bone sits at rig x 10 (it holds the weapon).
const SLOTS: RigSlot[] = ["Body", "Head", "Face", "Left_Arm", "Right_Arm", "Right_Hand"]

const clip = (overrides: Partial<ClipData> = {}): ClipData => ({
  frames: 1,
  durationMs: 1000,
  loop: true,
  x: [0, 0, 0, 0, 0, 10],
  y: [0, 0, 0, 0, 0, 0],
  angle: [0, 0, 0, 0, 0, 0],
  scaleX: [1, 1, 1, 1, 1, 1],
  scaleY: [1, 1, 1, 1, 1, 1],
  alpha: [1, 1, 1, 1, 1, 1],
  order: [1, 2, 3, 0, 4, 5],
  face: [1],
  ...overrides,
})

const rigFile = (): HeroRigFile => ({
  version: 3,
  heroId: "warrior",
  pack: "knight",
  baseLook: "knight1",
  fps: 15,
  anchor: { x: 0, y: 0 },
  bounds: { minX: -100, minY: -100, maxX: 100, maxY: 100 },
  armorBounds: { minX: -50, minY: -50, maxX: 50, maxY: 50 },
  idleBounds: { minX: -100, minY: -200, maxX: 100, maxY: 0 },
  heroHeight: 200,
  // The run draws the fixture hero at 0.5 game px per rig unit
  runPxPerUnit: 0.5,
  slots: [...SLOTS],
  clips: { Idle: clip(), IdleBlinking: clip(), Walk: clip(), Run: clip(), Died: clip() },
})

const rigs = { warrior: rigFile(), archer: rigFile(), mage: rigFile() }

// A (0, 0)-pivot placement like the real packs; knight2 has another pivot to prove the draw
// anchor comes from the placement and not from a constant.
const placement = (overrides: Partial<PartPlacement> = {}): PartPlacement => ({
  x: 0,
  y: 0,
  angle: 0,
  scaleX: 1,
  scaleY: 1,
  pivotX: 0,
  pivotY: 0,
  w: 40,
  h: 60,
  ...overrides,
})

const IMAGES_OF_SLOT: Record<RigSlot, string> = {
  Body: "Body",
  Head: "Head",
  Face: "Face_01",
  Left_Arm: "Left_Arm",
  Right_Arm: "Right_Arm",
  Left_Hand: "Left_Hand",
  Right_Hand: "Right_Hand",
  Left_Leg: "Left_Leg",
  Right_Leg: "Right_Leg",
}

// Feature 017 T053 (R19.10), T063 (R19.13): the barbarian is the Warrior's bare body, bare head and
// face (no hands or legs), and its placement has a pivot of its own to prove the bare parts use
// their own placements.
const BARBARIAN_SLOTS: readonly RigSlot[] = ["Body", "Head", "Face", "Left_Arm", "Right_Arm"]

const partsFile = (): PartsFile => {
  const file = {} as PartsFile
  const characters: CharacterId[] = ["knight1", "knight2", "knight3", "archer1", "barbarian"]
  for (const character of characters) {
    const placements: Partial<Record<RigSlot, PartPlacement>> = {}
    for (const slot of SLOTS) {
      if (character === "knight3" && slot === "Face") continue
      if (character === "barbarian" && !BARBARIAN_SLOTS.includes(slot)) continue
      placements[slot] =
        character === "knight2"
          ? placement({ pivotX: 0.25, pivotY: 0.5 })
          : character === "barbarian"
            ? placement({ pivotX: 0.5, pivotY: 0.25 })
            : placement()
    }
    file[character] = placements
  }
  return file
}

const image = { name: "atlas" } as unknown as CanvasImageSource
// The weapon PNGs are separate images (T038, research R17); their drawImage source is 256 x 256
const swordImage = { name: "sword" } as unknown as CanvasImageSource
const bowImage = { name: "bow" } as unknown as CanvasImageSource
const staffImage = { name: "staff" } as unknown as CanvasImageSource
const weaponImages = { sword: swordImage, bow: bowImage, staff: staffImage }

// One atlas frame per character image, with a unique source x (10 per frame) to tell them apart.
// Body has a trim offset of (5, 7); the others none.
const FRAME_NAMES: string[] = []
for (const character of ["knight1", "knight2", "knight3", "archer1", "barbarian"]) {
  for (const slot of SLOTS) {
    if (character === "knight3" && slot === "Face") continue
    if (character === "barbarian" && !BARBARIAN_SLOTS.includes(slot)) continue
    FRAME_NAMES.push(`${character}/${IMAGES_OF_SLOT[slot]}`)
  }
}

const sourceXOf = (name: string): number => FRAME_NAMES.indexOf(name) * 10

const atlas = (): HeroDrawAtlas => ({
  image,
  weaponImages,
  parts: partsFile(),
  frames: {
    frames: Object.fromEntries(
      FRAME_NAMES.map((name, index) => [
        name,
        name.endsWith("/Body") ? frameOf(index * 10, 5, 7) : frameOf(index * 10, 0, 0),
      ])
    ),
    meta: { image: "lobby-atlas.webp", size: { w: 1000, h: 1000 }, scale: 0.5 },
  },
})

const glowStepAt = (level: number): GlowStep => {
  const step = getGlowStep(level)
  if (!step) throw new Error(`No glow step at +${level}`)
  return step
}

const BOX = { width: 100, height: 100 }

// The weapon art of the tests: the sword's handle is at the bottom centre of the PNG, 100 run px
// tall, pointing straight up from the hand; the bow is 200 px tall, so it is a "long weapon".
const FULL_BOX = { x0: 0, y0: 0, x1: 1, y1: 1 }
const TEST_ART: Record<"sword" | "bow" | "staff", WeaponArt> = {
  sword: {
    handleX: 0.5,
    handleY: 1,
    angle: 0,
    heightPx: 100,
    dx: 0,
    dy: 0,
    flipX: false,
    opaque: FULL_BOX,
  },
  bow: {
    handleX: 0.5,
    handleY: 1,
    angle: 0,
    heightPx: 200,
    dx: 0,
    dy: 0,
    flipX: false,
    opaque: FULL_BOX,
  },
  staff: {
    handleX: 0,
    handleY: 0,
    angle: 0,
    heightPx: 50,
    dx: 0,
    dy: 0,
    flipX: false,
    opaque: FULL_BOX,
  },
}
const originalArt = { ...WEAPON_ART }
// The shipped arm poses are tuned by eye (R19.13): these tests start from the zero pose and set
// the pose they need themselves; the shipped values are restored after each test.
const shippedArmPose = {
  sword: { ...WEAPON_ARM_POSE.sword },
  bow: { ...WEAPON_ARM_POSE.bow },
  staff: { ...WEAPON_ARM_POSE.staff },
}
beforeEach(() => {
  Object.assign(WEAPON_ART, TEST_ART)
  for (const weapon of ["sword", "bow", "staff"] as const) {
    WEAPON_ARM_POSE[weapon] = { dx: 0, dy: 0, angle: 0 }
  }
})
afterEach(() => {
  Object.assign(WEAPON_ART, originalArt)
  for (const weapon of ["sword", "bow", "staff"] as const) {
    WEAPON_ARM_POSE[weapon] = { ...shippedArmPose[weapon] }
  }
})

const drawImageCalls = (calls: Call[]) => calls.filter((call) => call.name === "drawImage")
const imageOf = (call: Call): unknown => call.args[0]
const sourceX = (call: Call): number => call.args[1] as number

const looks = (patch: Partial<HeroLooks>): HeroLooks => ({ ...EMPTY_LOOKS, ...patch })

describe("layoutHeroFrame allocation (B7d review W2)", () => {
  const layout = (heroLooks: HeroLooks, clipData: ClipData, atlasData: HeroDrawAtlas) =>
    layoutHeroFrame(atlasData, rigs, "warrior", heroLooks, clipData, 0, BOX)

  it("reuses the returned array, the parts and their sub-objects across frames", () => {
    const atlasData = atlas()
    const fixedLooks = looks({ weapon: "sword", armor: "knight2" })
    const first = layout(fixedLooks, clip(), atlasData)
    const firstParts = [...first]
    const firstTransforms = first.map((part) => part.transform)
    const firstSources = first.map((part) => part.source)
    const firstDests = first.map((part) => part.dest)

    // A later frame with another draw order and other bone positions
    const second = layout(
      fixedLooks,
      clip({ x: [5, 5, 5, 5, 5, 15], order: [4, 3, 2, 1, 0, 5] }),
      atlasData
    )

    expect(second).toBe(first)
    expect(second.length).toBe(firstParts.length)
    expect(new Set(second)).toEqual(new Set(firstParts))
    expect(new Set(second.map((part) => part.transform))).toEqual(new Set(firstTransforms))
    expect(new Set(second.map((part) => part.source))).toEqual(new Set(firstSources))
    expect(new Set(second.map((part) => part.dest))).toEqual(new Set(firstDests))
  })

  it("still follows the new frame: draw order and positions are rewritten each call", () => {
    const atlasData = atlas()
    const fixedLooks = looks({ weapon: "sword" })
    const slotsOf = (parts: readonly { slot?: string }[]) => parts.map((part) => part.slot)
    const first = layout(fixedLooks, clip(), atlasData)
    expect(slotsOf(first)).toEqual([
      "Left_Arm",
      "Body",
      "Head",
      "Face",
      "Right_Arm",
      "Right_Hand",
      "Weapon",
    ])
    const firstBodyX = first.find((part) => part.slot === "Body")?.transform.x

    const second = layout(
      fixedLooks,
      clip({ x: [40, 0, 0, 0, 0, 10], order: [0, 5, 4, 3, 2, 1] }),
      atlasData
    )

    expect(slotsOf(second)).toEqual([
      "Body",
      "Right_Hand",
      "Right_Arm",
      "Left_Arm",
      "Face",
      "Head",
      "Weapon",
    ])
    expect(second.find((part) => part.slot === "Body")?.transform.x).not.toBe(firstBodyX)
  })

  it("drops a slot hidden in the new frame and brings it back later", () => {
    const atlasData = atlas()
    const fixedLooks = looks({})
    const visible = layout(fixedLooks, clip(), atlasData).length
    const hidden = layout(fixedLooks, clip({ order: [1, 2, 3, -1, 4, 5] }), atlasData).length
    expect(hidden).toBe(visible - 1)
    expect(layout(fixedLooks, clip(), atlasData).length).toBe(visible)
  })

  it("keeps separate scratch for different looks", () => {
    const atlasData = atlas()
    const withSword = layout(looks({ weapon: "sword" }), clip(), atlasData)
    const withoutWeapon = layout(looks({}), clip(), atlasData)
    expect(withoutWeapon).not.toBe(withSword)
    expect(withSword.some((part) => part.slot === "Weapon")).toBe(true)
    expect(withoutWeapon.some((part) => part.slot === "Weapon")).toBe(false)
  })
})

// feature 017: T056 re-check, R19.11 (T058): the Character screen draws in-between poses of the two
// baked frames around the clip time (positions, scales and alpha linearly, angles along the
// shortest arc), so the idle is smooth at any display rate.
describe("layoutHeroFrame between two baked frames (R19.11)", () => {
  // Two frames: the Body bone moves from x 0 to x 20 and turns from 350 to 10 degrees; Head moves
  // by 8; the hand (the weapon's) from x 10 to x 30. Frame 1 has another draw order and face.
  const TWO_FRAMES: Partial<ClipData> = {
    frames: 2,
    durationMs: 200,
    x: [0, 0, 0, 0, 0, 10, 20, 8, 0, 0, 0, 30],
    y: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    angle: [(350 * Math.PI) / 180, 0, 0, 0, 0, 0, (10 * Math.PI) / 180, 0, 0, 0, 0, 0],
    scaleX: [1, 1, 1, 1, 1, 1, 3, 1, 1, 1, 1, 1],
    scaleY: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    alpha: [1, 1, 1, 1, 1, 1, 0.5, 1, 1, 1, 1, 1],
    order: [1, 2, 3, 0, 4, 5, 5, 4, 3, 2, 1, 0],
    face: [1, 2],
  }
  const TWO = (): ClipData => clip(TWO_FRAMES)
  const layoutAt = (frame: number, heroLooks: HeroLooks = looks({ weapon: "sword" })) =>
    layoutHeroFrame(atlas(), rigs, "warrior", heroLooks, TWO(), frame, BOX)
  const bodyAt = (frame: number) => {
    const part = layoutAt(frame).find((candidate) => candidate.slot === "Body")
    if (!part) throw new Error("no Body part")
    return { ...part.transform }
  }

  it("equals the baked frame at a whole position", () => {
    const [x0, x1] = [bodyAt(0), bodyAt(1)]
    expect(x0.x).not.toBeCloseTo(x1.x, 3)
    expect(bodyAt(0)).toEqual(x0)
  })

  it("blends position, scale and alpha linearly halfway between two frames", () => {
    const [start, end, middle] = [bodyAt(0), bodyAt(1), bodyAt(0.5)]
    expect(middle.x).toBeCloseTo((start.x + end.x) / 2, 6)
    expect(middle.scaleX).toBeCloseTo((start.scaleX + end.scaleX) / 2, 6)
    expect(middle.alpha).toBeCloseTo(0.75, 6)
    // a quarter of the way
    expect(bodyAt(0.25).x).toBeCloseTo(start.x + (end.x - start.x) * 0.25, 6)
  })

  it("turns the angle along the shortest arc (350 to 10 degrees passes through 0)", () => {
    const middle = bodyAt(0.5)
    expect(Math.sin(middle.angle)).toBeCloseTo(0, 8)
    expect(Math.cos(middle.angle)).toBeCloseTo(1, 8)
  })

  it("takes the draw order and the face of the baked frame the position has passed", () => {
    expect(layoutAt(0.9).map((part) => part.slot)).toEqual(layoutAt(0).map((part) => part.slot))
    const slotsAt = (frame: number) => layoutAt(frame).map((part) => part.slot)
    expect(slotsAt(1)).not.toEqual(slotsAt(0))
    expect(slotsAt(1.5)).toEqual(slotsAt(1))
  })

  it("leads the last frame into the first without a seam", () => {
    // between frame 1 (x 20) and frame 0 (x 0): the middle is x 10 in rig units, in the fit's scale
    const [start, end, middle] = [bodyAt(1), bodyAt(0), bodyAt(1.5)]
    expect(middle.x).toBeCloseTo((start.x + end.x) / 2, 6)
  })

  it("holds the weapon from the blended hand: halfway between the two hand positions", () => {
    // The Body neither turns nor scales here, so the (still) hand moves in a straight line with it
    const straight = (): ClipData =>
      clip({
        ...TWO_FRAMES,
        angle: new Array<number>(12).fill(0),
        scaleX: new Array<number>(12).fill(1),
      })
    const weaponAt = (frame: number) => {
      const parts = layoutHeroFrame(
        atlas(),
        rigs,
        "warrior",
        looks({ weapon: "sword" }),
        straight(),
        frame,
        BOX
      )
      const part = parts.find((candidate) => candidate.slot === "Weapon")
      if (!part) throw new Error("no weapon")
      return part.transform.x
    }
    expect(weaponAt(0.5)).toBeCloseTo((weaponAt(0) + weaponAt(1)) / 2, 6)
    expect(weaponAt(1)).not.toBeCloseTo(weaponAt(0), 3)
  })

  it("reuses the same array, parts and transforms at every position (no allocation)", () => {
    const atlasData = atlas()
    const heroLooks = looks({ weapon: "sword", armor: "knight2" })
    const first = layoutHeroFrame(atlasData, rigs, "warrior", heroLooks, TWO(), 0.3, BOX)
    const transforms = first.map((part) => part.transform)
    const second = layoutHeroFrame(atlasData, rigs, "warrior", heroLooks, TWO(), 0.7, BOX)
    expect(second).toBe(first)
    expect(second.map((part) => part.transform)).toEqual(transforms)
    for (let index = 0; index < second.length; index++) {
      expect(second[index].transform).toBe(transforms[index])
    }
  })
})

describe("drawHeroFrame", () => {
  it("draws the visible slots in draw order, each from its slot's look", () => {
    const { ctx, calls } = recordingContext()
    // armor + helmet looks: Left_Arm(0), Body(1), Head(2), Face(3), Right_Arm(4) from knight2; the
    // empty gloves slot draws the hero's base look (knight1) Right_Hand(5)
    drawHeroFrame(
      ctx,
      atlas(),
      rigs,
      "warrior",
      looks({ armor: "knight2", helmet: "knight2" }),
      clip(),
      0,
      BOX
    )
    const drawn = drawImageCalls(calls).map(sourceX)
    expect(drawn).toEqual(
      [
        "knight2/Left_Arm",
        "knight2/Body",
        "knight2/Head",
        "barbarian/Face_01",
        "knight2/Right_Arm",
        "knight1/Right_Hand",
      ].map(sourceXOf)
    )
  })

  // feature 017: T052 check, R19.10: with no armor the Body and arms are the bare body's (they
  // were knight1's); every other empty slot still draws the hero's base look.
  it("draws the bare body for an empty armor slot and the base look for every other empty slot", () => {
    const { ctx, calls } = recordingContext()
    drawHeroFrame(ctx, atlas(), rigs, "warrior", EMPTY_LOOKS, clip(), 0, BOX)
    expect(drawImageCalls(calls).map(sourceX)).toEqual(
      [
        "barbarian/Left_Arm",
        "barbarian/Body",
        "barbarian/Head",
        "barbarian/Face_01",
        "barbarian/Right_Arm",
        "knight1/Right_Hand",
      ].map(sourceXOf)
    )
  })

  it("draws the bare body with the bare look's own placement (pivot), not the base look's", () => {
    const { ctx, calls } = recordingContext()
    drawHeroFrame(ctx, atlas(), rigs, "warrior", EMPTY_LOOKS, clip(), 0, BOX)
    const body = drawImageCalls(calls).find((call) => sourceX(call) === sourceXOf("barbarian/Body"))
    if (!body) throw new Error("no bare Body draw")
    // barbarian pivot (0.5, 0.25) of the 40 x 60 source, trim offset (5, 7)
    expect(body.args[5]).toBe(5 - 0.5 * 40)
    expect(body.args[6]).toBe(7 - 0.25 * 60)
  })

  it("draws the armor's look instead of the bare body once armor is equipped", () => {
    const { ctx, calls } = recordingContext()
    drawHeroFrame(ctx, atlas(), rigs, "warrior", looks({ armor: "knight1" }), clip(), 0, BOX)
    const names = drawImageCalls(calls).map(sourceX)
    expect(names).toContain(sourceXOf("knight1/Body"))
    expect(names).not.toContain(sourceXOf("barbarian/Body"))
    expect(names).not.toContain(sourceXOf("barbarian/Left_Arm"))
  })

  it("hides the Face of a helmet look without faces (knight3) and a hidden Face (face 0, order -1)", () => {
    const withoutFaces = recordingContext()
    drawHeroFrame(
      withoutFaces.ctx,
      atlas(),
      rigs,
      "warrior",
      looks({ helmet: "knight3" }),
      clip(),
      0,
      BOX
    )
    const names = drawImageCalls(withoutFaces.calls).map(sourceX)
    expect(names).toContain(sourceXOf("knight3/Head"))
    expect(names).toHaveLength(5)

    const faceZero = recordingContext()
    drawHeroFrame(faceZero.ctx, atlas(), rigs, "warrior", EMPTY_LOOKS, clip({ face: [0] }), 0, BOX)
    expect(drawImageCalls(faceZero.calls)).toHaveLength(5)

    const hidden = recordingContext()
    drawHeroFrame(
      hidden.ctx,
      atlas(),
      rigs,
      "warrior",
      EMPTY_LOOKS,
      clip({ order: [1, 2, -1, 0, 4, 5] }),
      0,
      BOX
    )
    expect(drawImageCalls(hidden.calls).map(sourceX)).not.toContain(sourceXOf("barbarian/Face_01"))
  })

  it("draws the Face of the hero's face look (not the helmet's), by the clip's face index", () => {
    const { ctx, calls } = recordingContext()
    const art = atlas()
    art.frames.frames["barbarian/Face_03"] = frameOf(999, 0, 0)
    drawHeroFrame(
      ctx,
      art,
      rigs,
      "warrior",
      looks({ helmet: "knight2" }),
      clip({ face: [3] }),
      0,
      BOX
    )
    expect(drawImageCalls(calls).map(sourceX)).toContain(999)
  })

  it("draws the weapon after every part, whatever the hand's draw order", () => {
    // The Right_Hand is the lowest in the order: the weapon is still on top, with no layer or
    // aboveHand handling (feature 017: art source change, R19)
    const { ctx, calls } = recordingContext()
    drawHeroFrame(
      ctx,
      atlas(),
      rigs,
      "warrior",
      looks({ weapon: "sword" }),
      clip({ order: [1, 2, 3, 4, 5, 0] }),
      0,
      BOX
    )
    const images = drawImageCalls(calls).map(imageOf)
    expect(images).toHaveLength(7)
    expect(images[images.length - 1]).toBe(swordImage)
    expect(images.indexOf(swordImage)).toBe(6)
  })

  it("draws the weapon from weaponImages[id] with its handle as the origin and placeWeapon's transform", () => {
    const { ctx, calls } = recordingContext()
    drawHeroFrame(ctx, atlas(), rigs, "warrior", looks({ weapon: "sword" }), clip(), 0, BOX)
    const index = calls.findIndex(
      (call) => call.name === "drawImage" && imageOf(call) === swordImage
    )
    const call = calls[index]
    // The whole 256 x 256 PNG, origin at the handle (0.5, 1)
    expect(call.args.slice(1, 5)).toEqual([0, 0, 256, 256])
    expect(call.args[5]).toBe(-128)
    expect(call.args[6]).toBe(-256)
    const matrix = calls[index - 1].args as number[]
    // The fit: bounds x -100..110, y -200..0 (the sword reaches x 110) into 100 x 100
    const fit = 100 / 210
    // heroScale = fit / runPxPerUnit 0.5, so the scale is 100 / 256 * heroScale
    expect(matrix[0]).toBeCloseTo((100 / 256) * (fit / 0.5), 6)
    expect(matrix[3]).toBeCloseTo((100 / 256) * (fit / 0.5), 6)
    // The hand bone is at rig (10, 0); the bounds centre is (5, -100)
    expect(matrix[4]).toBeCloseTo(50 + (10 - 5) * fit, 6)
    expect(matrix[5]).toBeCloseTo(50 + 100 * fit, 6)
  })

  it("anchors each image at its placement's pivot, trim offsets included (plan review C1)", () => {
    const { ctx, calls } = recordingContext()
    drawHeroFrame(ctx, atlas(), rigs, "warrior", looks({ armor: "knight1" }), clip(), 0, BOX)
    const body = drawImageCalls(calls).find((call) => sourceX(call) === sourceXOf("knight1/Body"))
    if (!body) throw new Error("no Body draw")
    // source rect, then destination = trim offset - pivot * sourceSize; knight1's pivot is (0, 0)
    expect(body.args.slice(0, 6)).toEqual([image, sourceXOf("knight1/Body"), 0, 10, 20, 5])
    expect(body.args[6]).toBe(7)
    expect(body.args[7]).toBe(10)
    expect(body.args[8]).toBe(20)
  })

  // Feature 017 T063 (R19.13): the helmet changes the head, never the face.
  it("keeps the same Face frame and placement whatever helmet is equipped, in the lobby too", () => {
    const art = atlas()
    art.frames.frames["barbarian/Face_02"] = frameOf(777, 3, 4)
    const faceDrawOf = (patch: Partial<HeroLooks>): unknown[] => {
      const { ctx, calls } = recordingContext()
      // face 2 is the blink's face index
      drawHeroFrame(ctx, art, rigs, "warrior", looks(patch), clip({ face: [2] }), 0, BOX)
      const index = calls.findIndex((call) => call.name === "drawImage" && sourceX(call) === 777)
      if (index < 0) throw new Error(`no Face draw for ${JSON.stringify(patch)}`)
      return [calls[index - 1].args, calls[index].args]
    }
    const bare = faceDrawOf({})
    for (const helmet of ["knight1", "knight2", "archer1"] as const) {
      expect(faceDrawOf({ helmet })).toEqual(bare)
    }
    // barbarian pivot (0.5, 0.25) of the 40 x 60 source, trim offset (3, 4)
    expect((bare[1] as number[])[5]).toBe(3 - 0.5 * 40)
    expect((bare[1] as number[])[6]).toBe(4 - 0.25 * 60)
  })

  it("changes the Head with the helmet and shows the bare head with none", () => {
    const headsOf = (patch: Partial<HeroLooks>): number[] => {
      const { ctx, calls } = recordingContext()
      drawHeroFrame(ctx, atlas(), rigs, "warrior", looks(patch), clip(), 0, BOX)
      return drawImageCalls(calls)
        .map(sourceX)
        .filter((x) =>
          ["barbarian/Head", "knight1/Head", "knight2/Head", "archer1/Head"]
            .map(sourceXOf)
            .includes(x)
        )
    }
    expect(headsOf({})).toEqual([sourceXOf("barbarian/Head")])
    expect(headsOf({ helmet: "knight2" })).toEqual([sourceXOf("knight2/Head")])
    expect(headsOf({ helmet: "archer1" })).toEqual([sourceXOf("archer1/Head")])
  })

  it("takes the pivot from the look's placement, not a constant", () => {
    const { ctx, calls } = recordingContext()
    drawHeroFrame(ctx, atlas(), rigs, "warrior", looks({ armor: "knight2" }), clip(), 0, BOX)
    const body = drawImageCalls(calls).find((call) => sourceX(call) === sourceXOf("knight2/Body"))
    if (!body) throw new Error("no Body draw")
    // knight2's pivot is (0.25, 0.5) of the 40 x 60 source size
    expect(body.args[5]).toBe(5 - 0.25 * 40)
    expect(body.args[6]).toBe(7 - 0.5 * 60)
  })

  it("composes the bone frame with the look's placement and the fit", () => {
    const art = atlas()
    const bareHead = art.parts.barbarian.Head
    if (!bareHead) throw new Error("no Head placement")
    Object.assign(bareHead, { x: 20, y: -10 })
    const { ctx, calls } = recordingContext()
    drawHeroFrame(ctx, art, rigs, "warrior", EMPTY_LOOKS, clip(), 0, BOX)
    const headIndex = calls.findIndex(
      (call) => call.name === "drawImage" && sourceX(call) === sourceXOf("barbarian/Head")
    )
    const matrix = calls[headIndex - 1].args as number[]
    // Fit of idleBounds (200 x 200) into 100 x 100: 0.5 px per rig unit; the anchor (0, 0) sits
    // at (50, 100); the Head is at local (20, -10) in a bone at the origin
    expect(matrix[4]).toBeCloseTo(50 + 20 * 0.5, 6)
    expect(matrix[5]).toBeCloseTo(100 - 10 * 0.5, 6)
  })

  it("fits idleBounds into the box using the atlas scale", () => {
    const { ctx, calls } = recordingContext()
    drawHeroFrame(ctx, atlas(), rigs, "warrior", EMPTY_LOOKS, clip(), 0, BOX)
    // bounds 200 wide x 200 high into 100 x 100: 0.5 screen px per rig unit; the atlas holds
    // 0.5 px per unit, so one atlas px is drawn at scale 1
    const transform = calls.find((call) => call.name === "setTransform")
    const matrix = (transform?.args.slice(0, 4) ?? []) as number[]
    matrix.forEach((value, index) => expect(value).toBeCloseTo([1, 0, 0, 1][index]))
    // A part at the anchor: x centred in the box (bounds centre x = 0), y: bounds centre y = -100
    expect(transform?.args[4]).toBeCloseTo(50)
    expect(transform?.args[5]).toBeCloseTo(100)
  })

  it("keeps a fixed margin around the fitted hero when the box has one", () => {
    const { ctx, calls } = recordingContext()
    drawHeroFrame(ctx, atlas(), rigs, "warrior", EMPTY_LOOKS, clip(), 0, { ...BOX, marginPx: 10 })
    // (100 - 2 * 10) / 200 = 0.4 px per rig unit -> atlas draw scale 0.8; anchor y: 50 + 100 * 0.4
    const transform = calls.find((call) => call.name === "setTransform")
    expect(transform?.args[0]).toBeCloseTo(0.8)
    expect(transform?.args[4]).toBeCloseTo(50)
    expect(transform?.args[5]).toBeCloseTo(90)
  })

  it("restores the context transform and alpha afterwards", () => {
    const { ctx, calls, state } = recordingContext()
    drawHeroFrame(ctx, atlas(), rigs, "warrior", EMPTY_LOOKS, clip(), 0, BOX)
    const last = calls[calls.length - 1]
    expect(last.name).toBe("setTransform")
    expect(last.args).toEqual([1, 0, 0, 1, 0, 0])
    expect(state.globalAlpha).toBe(1)
  })
})

describe("drawGlowRing", () => {
  const step = glowStepAt(9)
  const parts = [
    {
      image,
      source: { x: 1, y: 2, w: 3, h: 4 },
      dest: { x: -1, y: -2 },
      transform: { x: 10, y: 20, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 },
    },
  ]

  it("draws the parts with the step colour and blur, then erases them", () => {
    const main = recordingContext()
    const offscreen = recordingContext()
    drawGlowRing(main.ctx, offscreen.ctx, parts, step, 0, 16)

    const drawn = drawImageCalls(offscreen.calls)
    expect(drawn).toHaveLength(2)
    expect(drawn[0].fillState?.shadowColor).toBe(step.color)
    expect(drawn[0].fillState?.shadowBlur).toBeCloseTo(step.outlineRem * 16)
    expect(drawn[0].fillState?.op).toBe("source-over")
    expect(drawn[1].fillState?.op).toBe("destination-out")
    expect(drawn[1].fillState?.shadowBlur).toBe(0)
  })

  it("composites the ring onto the main context with the pulse opacity", () => {
    const main = recordingContext()
    const offscreen = recordingContext()
    drawGlowRing(main.ctx, offscreen.ctx, parts, step, 0, 16)
    const composite = drawImageCalls(main.calls)
    expect(composite).toHaveLength(1)
    expect(composite[0].fillState?.alpha).toBeCloseTo(glowOpacity(step, 0))
    expect(main.state.globalAlpha).toBe(1)
  })

  it("draws nothing for an empty part list", () => {
    const main = recordingContext()
    const offscreen = recordingContext()
    drawGlowRing(main.ctx, offscreen.ctx, [], step, 0, 16)
    expect(main.calls.filter((call) => call.name === "drawImage")).toHaveLength(0)
  })
})

describe("the whole-hero fit with the held weapon (T038, research R17, R19.7)", () => {
  it("is idleBounds without a weapon", () => {
    expect(heroFitBounds(rigs.warrior, null)).toEqual(rigs.warrior.idleBounds)
  })

  it("is the union of idleBounds and the weapon's extent over the Idle frames", () => {
    // The sword: 100 x 100 run px = 200 x 200 rig units, handle at the bottom centre of the PNG,
    // hand at rig (10, 0): x -90..110, y -200..0 -> inside idleBounds (-100..100, -200..0)
    // except for x: 110 > 100
    const fit = heroFitBounds(rigs.warrior, "sword")
    expect(fit.minX).toBeCloseTo(-100, 6)
    expect(fit.maxX).toBeCloseTo(110, 6)
    expect(fit.minY).toBeCloseTo(-200, 6)
    expect(fit.maxY).toBeCloseTo(0, 6)
  })

  // Feature 017 T040 (B7b review W1): the fit uses the PNG's non-transparent box, not the square
  it("uses the opaque box instead of the full square", () => {
    // Full square: the sword reaches x 110 (see above). Opaque x 0.25..0.75 of the PNG, y 0.5..1:
    // image x -64..64 px around the handle = -50..50 rig units, so x -40..60: inside the bounds.
    WEAPON_ART.sword = {
      ...TEST_ART.sword,
      opaque: { x0: 0.25, y0: 0.5, x1: 0.75, y1: 1 },
    }
    const fresh = { ...rigs, warrior: rigFile() }
    const fit = heroFitBounds(fresh.warrior, "sword")
    expect(fit.maxX).toBeCloseTo(100, 6)
    expect(fit.minY).toBeCloseTo(-200, 6)

    const full = { ...rigs, warrior: rigFile() }
    WEAPON_ART.sword = { ...TEST_ART.sword }
    const fullFit = heroFitBounds(full.warrior, "sword")
    expect(fullFit.maxX).toBeCloseTo(110, 6)

    const small = fitBounds(fit, BOX)
    const large = fitBounds(fullFit, BOX)
    expect(small.pxPerUnit).toBeGreaterThan(large.pxPerUnit)
  })

  it("holds the tip of a long weapon inside the box", () => {
    // The bow is 200 run px = 400 rig units tall, pointing up from the hand at (10, 0)
    const fit = heroFitBounds(rigs.warrior, "bow")
    expect(fit.minY).toBeCloseTo(-400, 6)

    const { ctx, calls } = recordingContext()
    drawHeroFrame(ctx, atlas(), rigs, "warrior", looks({ weapon: "bow" }), clip(), 0, BOX)
    const index = calls.findIndex((call) => call.name === "drawImage" && imageOf(call) === bowImage)
    const matrix = calls[index - 1].args as number[]
    const scaleY = matrix[3]
    // Handle (the origin) is at the bottom of the image; the tip is 256 image px above it
    const tipY = matrix[5] - 256 * scaleY
    expect(tipY).toBeGreaterThanOrEqual(-1e-9)
    expect(matrix[5]).toBeLessThanOrEqual(BOX.height + 1e-9)
  })

  it("is computed once per hero and weapon, not per draw", () => {
    expect(heroFitBounds(rigs.warrior, "sword")).toBe(heroFitBounds(rigs.warrior, "sword"))
    expect(heroFitBounds(rigs.warrior, "bow")).not.toBe(heroFitBounds(rigs.warrior, "sword"))
  })

  it("gives two different looks the same fit, so the framing does not jump", () => {
    const scaleOfBody = (patch: Partial<HeroLooks>): number[] => {
      const parts = layoutHeroFrame(
        atlas(),
        rigs,
        "warrior",
        looks({ weapon: "sword", ...patch }),
        clip(),
        0,
        BOX
      )
      const body = parts.find((part) => part.slot === "Body")
      if (!body) throw new Error("no Body part")
      return [body.transform.scaleX, body.transform.x, body.transform.y]
    }
    expect(scaleOfBody({ armor: "knight2" })).toEqual(scaleOfBody({ armor: "knight3" }))
    expect(scaleOfBody({})).toEqual(scaleOfBody({ armor: "archer1" }))
  })

  it("does not change with the glow step: the margin is one fixed size", () => {
    const largest = Math.max(...GLOW_STEPS.map((step) => step.outlineRem))
    expect(glowMarginPx(16)).toBeCloseTo(largest * 16, 6)

    const matrixAt = (level: number) => {
      const main = recordingContext()
      const offscreen = recordingContext()
      drawHeroFrame(
        main.ctx,
        atlas(),
        rigs,
        "warrior",
        looks({ weapon: "sword", armor: "knight2" }),
        clip(),
        0,
        { ...BOX, marginPx: glowMarginPx(16) },
        {
          armor: glowStepAt(level),
          weapon: glowStepAt(level),
          timeSeconds: 0,
          pxPerRem: 16,
          offscreen: offscreen.ctx,
        }
      )
      return main.calls.filter((call) => call.name === "setTransform").map((call) => call.args)
    }
    expect(matrixAt(6)).toEqual(matrixAt(15))
  })
})

describe("drawHeroFrame glow", () => {
  describe("with glow", () => {
    const armorStep = glowStepAt(12)
    const weaponStep = glowStepAt(8)
    const gearLooks = looks({ weapon: "sword", armor: "knight2", helmet: "knight2" })

    const drawGlowing = () => {
      const main = recordingContext()
      const offscreen = recordingContext()
      drawHeroFrame(main.ctx, atlas(), rigs, "warrior", gearLooks, clip(), 0, BOX, {
        armor: armorStep,
        weapon: weaponStep,
        timeSeconds: 0,
        pxPerRem: 16,
        offscreen: offscreen.ctx,
      })
      return { main, offscreen }
    }

    it("draws exactly Body, Left_Arm and Right_Arm of the armor look for the armor ring, and the weapon for the weapon ring (plan review W1)", () => {
      const { offscreen } = drawGlowing()
      const drawn = drawImageCalls(offscreen.calls)
      // armor ring: the three parts in draw order for the shadow pass, again for the erase pass;
      // then the weapon image twice
      expect(drawn.map(imageOf)).toEqual([
        image,
        image,
        image,
        image,
        image,
        image,
        swordImage,
        swordImage,
      ])
      const armorSources = [
        "knight2/Left_Arm",
        "knight2/Body",
        "knight2/Right_Arm",
        "knight2/Left_Arm",
        "knight2/Body",
        "knight2/Right_Arm",
      ].map(sourceXOf)
      expect(drawn.slice(0, 6).map(sourceX)).toEqual(armorSources)
      // never the head, the face or the hand
      for (const name of ["knight2/Head", "barbarian/Face_01", "knight1/Right_Hand"]) {
        expect(drawn.map(sourceX)).not.toContain(sourceXOf(name))
      }
    })

    // feature 017: T056 re-check, R19.11 (replaces the T052 rule "both rings after every part"): the
    // armor ring is composited directly below the Head and Face, so the head covers it; only the
    // weapon ring is on top of everything. Draw order in frame 0: Left_Arm, Body, Head, Face,
    // Right_Arm, Right_Hand, then the weapon.
    it("composites the armor ring right below Head and Face and the weapon ring last, above the weapon", () => {
      const { main } = drawGlowing()
      const draws = drawImageCalls(main.calls)
      // parts have 9 args (source and destination rectangles), a ring composite of the offscreen
      // canvas has 3
      expect(draws.map((call) => call.args.length)).toEqual([9, 9, 3, 9, 9, 9, 9, 9, 3])
      // the parts before the ring are Left_Arm and Body; Head follows the ring
      expect(draws.slice(0, 2).map(sourceX)).toEqual(
        ["knight2/Left_Arm", "knight2/Body"].map(sourceXOf)
      )
      expect(sourceX(draws[3])).toBe(sourceXOf("knight2/Head"))
      // the weapon part is drawn before the last ring
      expect(imageOf(draws[7])).toBe(swordImage)
    })

    it("puts the armor ring below the Head when the Face is the topmost part (archer order)", () => {
      const main = recordingContext()
      const offscreen = recordingContext()
      // Left_Arm 0, Body 1, Head 2, Right_Arm 3, Right_Hand 4, Face 5
      drawHeroFrame(
        main.ctx,
        atlas(),
        rigs,
        "warrior",
        gearLooks,
        clip({ order: [1, 2, 5, 0, 3, 4] }),
        0,
        BOX,
        { armor: armorStep, weapon: null, timeSeconds: 0, pxPerRem: 16, offscreen: offscreen.ctx }
      )
      const draws = drawImageCalls(main.calls)
      expect(draws.map((call) => call.args.length)).toEqual([9, 9, 3, 9, 9, 9, 9, 9])
      expect(sourceX(draws[3])).toBe(sourceXOf("knight2/Head"))
      // the Face is the last hero part, then the sword
      expect(sourceX(draws[6])).toBe(sourceXOf("barbarian/Face_01"))
      expect(imageOf(draws[7])).toBe(swordImage)
    })

    it("draws the armor ring below the Head even when the Face is hidden in the frame", () => {
      const main = recordingContext()
      const offscreen = recordingContext()
      // Face hidden (order -1); Left_Arm 0, Body 1, Head 2, Right_Arm 3, Right_Hand 4
      drawHeroFrame(
        main.ctx,
        atlas(),
        rigs,
        "warrior",
        gearLooks,
        clip({ order: [1, 2, -1, 0, 3, 4] }),
        0,
        BOX,
        { armor: armorStep, weapon: null, timeSeconds: 0, pxPerRem: 16, offscreen: offscreen.ctx }
      )
      const draws = drawImageCalls(main.calls)
      expect(draws.map((call) => call.args.length)).toEqual([9, 9, 3, 9, 9, 9, 9])
      expect(sourceX(draws[3])).toBe(sourceXOf("knight2/Head"))
    })

    it("draws the weapon ring last when there is no armor ring, and the armor ring below the Head when there is no weapon", () => {
      const lengthsOf = (armor: GlowStep | null, weapon: GlowStep | null) => {
        const main = recordingContext()
        const offscreen = recordingContext()
        drawHeroFrame(main.ctx, atlas(), rigs, "warrior", gearLooks, clip(), 0, BOX, {
          armor,
          weapon,
          timeSeconds: 0,
          pxPerRem: 16,
          offscreen: offscreen.ctx,
        })
        return drawImageCalls(main.calls).map((call) => call.args.length)
      }
      expect(lengthsOf(null, weaponStep)).toEqual([9, 9, 9, 9, 9, 9, 9, 3])
      expect(lengthsOf(armorStep, null)).toEqual([9, 9, 3, 9, 9, 9, 9, 9])
    })

    it("puts the armor ring after every part and before the weapon when there is no Head or Face to sit below", () => {
      const main = recordingContext()
      const offscreen = recordingContext()
      // Head and Face hidden
      drawHeroFrame(
        main.ctx,
        atlas(),
        rigs,
        "warrior",
        gearLooks,
        clip({ order: [1, -1, -1, 0, 3, 4] }),
        0,
        BOX,
        {
          armor: armorStep,
          weapon: weaponStep,
          timeSeconds: 0,
          pxPerRem: 16,
          offscreen: offscreen.ctx,
        }
      )
      expect(drawImageCalls(main.calls).map((call) => call.args.length)).toEqual([
        9, 9, 9, 9, 3, 9, 3,
      ])
    })

    it("with skipWeapon still draws the armor ring and no weapon ring", () => {
      const main = recordingContext()
      const offscreen = recordingContext()
      drawHeroFrame(
        main.ctx,
        atlas(),
        rigs,
        "warrior",
        gearLooks,
        clip(),
        0,
        BOX,
        {
          armor: armorStep,
          weapon: weaponStep,
          timeSeconds: 0,
          pxPerRem: 16,
          offscreen: offscreen.ctx,
        },
        { skipWeapon: true }
      )
      const ringImages = drawImageCalls(offscreen.calls).map(imageOf)
      expect(ringImages.length).toBeGreaterThan(0)
      expect(ringImages).not.toContain(swordImage)
      expect(drawImageCalls(main.calls).map(imageOf)).not.toContain(swordImage)
    })

    it("draws no ring when a step is null", () => {
      const main = recordingContext()
      const offscreen = recordingContext()
      drawHeroFrame(main.ctx, atlas(), rigs, "warrior", gearLooks, clip(), 0, BOX, {
        armor: null,
        weapon: weaponStep,
        timeSeconds: 0,
        pxPerRem: 16,
        offscreen: offscreen.ctx,
      })
      expect(drawImageCalls(offscreen.calls).map(imageOf)).toEqual([swordImage, swordImage])
    })
  })
})

describe("zero-size canvas", () => {
  it("drawGlowRing draws nothing when the offscreen canvas has no size", () => {
    const main = recordingContext()
    const offscreen = recordingContext()
    ;(offscreen.ctx.canvas as { width: number }).width = 0
    drawGlowRing(
      main.ctx,
      offscreen.ctx,
      [
        {
          image,
          source: { x: 0, y: 0, w: 1, h: 1 },
          dest: { x: 0, y: 0 },
          transform: { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 },
        },
      ],
      glowStepAt(8),
      0,
      16
    )
    expect(drawImageCalls(main.calls)).toHaveLength(0)
    expect(offscreen.calls).toHaveLength(0)
  })
})

describe("glowOpacity", () => {
  it("runs from alphaMin to 1 and back over cssPulseSeconds", () => {
    const pulsing = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
      .map((level) => glowStepAt(level))
      .find((candidate) => candidate.cssPulseSeconds !== null)
    if (!pulsing || pulsing.cssPulseSeconds === null) throw new Error("No pulsing step")
    const period = pulsing.cssPulseSeconds
    expect(glowOpacity(pulsing, 0)).toBeCloseTo(pulsing.alphaMin)
    expect(glowOpacity(pulsing, period / 2)).toBeCloseTo(1)
    expect(glowOpacity(pulsing, period)).toBeCloseTo(pulsing.alphaMin)
  })

  it("is a constant 1 when the step has no CSS pulse", () => {
    const base = glowStepAt(6)
    const still = { ...base, cssPulseSeconds: null }
    for (const seconds of [0, 0.4, 3]) expect(glowOpacity(still, seconds)).toBe(1)
  })
})

describe("setTransform use", () => {
  it("applies a part's rotation and scale through the matrix", () => {
    const main = recordingContext()
    const offscreen = recordingContext()
    const rotated = [
      {
        image,
        source: { x: 0, y: 0, w: 1, h: 1 },
        dest: { x: 0, y: 0 },
        transform: { x: 0, y: 0, angle: Math.PI / 2, scaleX: 2, scaleY: 3, alpha: 1 },
      },
    ]
    drawGlowRing(main.ctx, offscreen.ctx, rotated, glowStepAt(8), 0, 16)
    const matrix = offscreen.calls.filter((call) => call.name === "setTransform")[1]
    expect(matrix?.args[0]).toBeCloseTo(0)
    expect(matrix?.args[1]).toBeCloseTo(2)
    expect(matrix?.args[2]).toBeCloseTo(-3)
    expect(matrix?.args[3]).toBeCloseTo(0)
  })
})

// feature 017: T056 second re-check, R19.12 (T061, T062): the Character screen and the carousel
// hold the weapon hand and its arm still at Idle (and in the blink), like the run, with the weapon's
// arm pose on top; built once per rig and weapon.
describe("the weapon arm in the lobby (R19.12)", () => {
  // Two frames; the Body bone slides from x 0 to x 20 (angle 0, scale 1), the Right_Arm from x 0 to
  // 5 and the Right_Hand from x 10 to 50 on their own. Slot order: Body, Head, Face, Left_Arm,
  // Right_Arm, Right_Hand.
  const SWINGING: Partial<ClipData> = {
    frames: 2,
    durationMs: 200,
    x: [0, 0, 0, 0, 0, 10, 20, 0, 0, 0, 5, 50],
    y: new Array<number>(12).fill(0),
    angle: new Array<number>(12).fill(0),
    scaleX: new Array<number>(12).fill(1),
    scaleY: new Array<number>(12).fill(1),
    alpha: new Array<number>(12).fill(1),
    order: [1, 2, 3, 0, 4, 5, 1, 2, 3, 0, 4, 5],
    face: [1, 1],
  }
  const swinging = (): ClipData => clip(SWINGING)
  const freshRig = (): HeroRigFile => ({
    ...rigFile(),
    clips: {
      Idle: swinging(),
      IdleBlinking: swinging(),
      Walk: swinging(),
      Run: swinging(),
      Died: swinging(),
    },
  })
  const partX = (
    parts: readonly { slot?: string; transform: { x: number } }[],
    slot: string
  ): number => {
    const part = parts.find((candidate) => candidate.slot === slot)
    if (!part) throw new Error(`no ${slot} part`)
    return part.transform.x
  }
  const layoutOf = (
    rig: HeroRigFile,
    clipToDraw: ClipData,
    frame: number,
    weapon: "sword" | null = "sword"
  ) =>
    layoutHeroFrame(atlas(), { warrior: rig }, "warrior", looks({ weapon }), clipToDraw, frame, BOX)

  it.each([0, 0.5, 1])(
    "keeps the Right_Hand, the Right_Arm and the weapon at their Idle frame 0 distance from the Body at frame %s",
    (frame) => {
      const rig = freshRig()
      const first = layoutOf(rig, rig.clips.Idle, 0)
      const gaps = ["Right_Hand", "Right_Arm", "Weapon"].map(
        (slot) => partX(first, slot) - partX(first, "Body")
      )

      const parts = layoutOf(rig, rig.clips.Idle, frame)

      ;["Right_Hand", "Right_Arm", "Weapon"].forEach((slot, index) => {
        expect(partX(parts, slot) - partX(parts, "Body"), slot).toBeCloseTo(gaps[index], 6)
      })
      // and the Body itself moves, so the test is not vacuous
      expect(partX(layoutOf(rig, rig.clips.Idle, 1), "Body")).not.toBeCloseTo(
        partX(first, "Body"),
        3
      )
    }
  )

  it("does the same in the blink clip", () => {
    const rig = freshRig()
    const first = layoutOf(rig, rig.clips.IdleBlinking, 0)
    const last = layoutOf(rig, rig.clips.IdleBlinking, 1)

    expect(partX(last, "Right_Hand") - partX(last, "Body")).toBeCloseTo(
      partX(first, "Right_Hand") - partX(first, "Body"),
      6
    )
  })

  it("leaves every other slot on its own bone", () => {
    const rig = freshRig()
    const first = layoutOf(rig, rig.clips.Idle, 0)
    const last = layoutOf(rig, rig.clips.Idle, 1)

    // The Head sits on its own bone (x 0 in both frames), so it does not follow the Body's slide
    expect(partX(last, "Head")).toBeCloseTo(partX(first, "Head"), 6)
    expect(partX(last, "Body")).not.toBeCloseTo(partX(first, "Body"), 3)
  })

  it("keeps the clip's own motion in Died", () => {
    const rig = freshRig()
    const first = layoutOf(rig, rig.clips.Died, 0)
    const last = layoutOf(rig, rig.clips.Died, 1)

    expect(partX(last, "Right_Hand") - partX(last, "Body")).not.toBeCloseTo(
      partX(first, "Right_Hand") - partX(first, "Body"),
      3
    )
  })

  it("builds the still poses once per rig and weapon, and the fit follows them", () => {
    const rig = freshRig()

    expect(weaponStillFor(rig, "sword")).toBe(weaponStillFor(rig, "sword"))
    expect(weaponStillFor(rig, "bow")).not.toBe(weaponStillFor(rig, "sword"))
    expect(weaponStillFor(rig, null)).toBe(weaponStillFor(rig, null))
    layoutOf(rig, rig.clips.Idle, 0)
    layoutOf(rig, rig.clips.Idle, 1)
    expect(weaponStillFor(rig, "sword")).toBe(weaponStillFor(rig, "sword"))
    expect(weaponStillFor(rig, "sword").handSlot).toBe(rig.slots.indexOf("Right_Hand"))
    expect(weaponStillFor(rig, "sword").armSlot).toBe(rig.slots.indexOf("Right_Arm"))
  })

  describe("with an arm pose", () => {
    const original = { ...WEAPON_ARM_POSE.sword }
    afterEach(() => {
      Object.assign(WEAPON_ARM_POSE.sword, original)
    })

    it("turns the arm, the hand and the weapon by the angle", () => {
      const plainRig = freshRig()
      const plain = layoutOf(plainRig, plainRig.clips.Idle, 0)
      const plainAngles = plain.map((part) => part.transform.angle)
      WEAPON_ARM_POSE.sword = { dx: 0, dy: 0, angle: 0.4 }
      const posedRig = freshRig()

      const posed = layoutOf(posedRig, posedRig.clips.Idle, 0)

      posed.forEach((part, index) => {
        const turned =
          part.slot === "Right_Arm" || part.slot === "Right_Hand" || part.slot === "Weapon"
        expect(part.transform.angle - plainAngles[index], String(part.slot)).toBeCloseTo(
          turned ? 0.4 : 0,
          8
        )
      })
    })

    it("moves the arm, the hand and the weapon by (dx, dy) game px, scaled with the hero", () => {
      const plainRig = freshRig()
      const plain = layoutOf(plainRig, plainRig.clips.Idle, 0)
      WEAPON_ARM_POSE.sword = { dx: 4, dy: -6, angle: 0 }
      const posedRig = freshRig()
      const posed = layoutOf(posedRig, posedRig.clips.Idle, 0)

      // A part's offset from the Body in rig units: the layout is in px, one rig unit being
      // drawScale x atlas scale px (the Body is drawn at scale 1 in its bone), and the fit differs
      // between the two because the weapon moved
      const atlasScale = atlas().frames.meta.scale
      const offsetInRigUnits = (
        parts: ReturnType<typeof layoutOf>,
        slot: string
      ): { x: number; y: number } => {
        const body = parts.find((part) => part.slot === "Body")
        const other = parts.find((part) => part.slot === slot)
        if (!body || !other) throw new Error(`no ${slot} or Body part`)
        const pxPerUnit = body.transform.scaleX * atlasScale
        return {
          x: (other.transform.x - body.transform.x) / pxPerUnit,
          y: (other.transform.y - body.transform.y) / pxPerUnit,
        }
      }
      for (const slot of ["Right_Arm", "Right_Hand", "Weapon"]) {
        const before = offsetInRigUnits(plain, slot)
        const after = offsetInRigUnits(posed, slot)
        // 4 and -6 game px at 0.5 game px per rig unit
        expect(after.x - before.x, `${slot} x`).toBeCloseTo(4 / rigFile().runPxPerUnit, 6)
        expect(after.y - before.y, `${slot} y`).toBeCloseTo(-6 / rigFile().runPxPerUnit, 6)
      }
      // the Head is not moved
      expect(offsetInRigUnits(posed, "Head").x).toBeCloseTo(offsetInRigUnits(plain, "Head").x, 6)
    })

    it("gives the plain pose with all zero: the same arm and hand as with bare hands", () => {
      const rig = freshRig()
      const armed = layoutOf(rig, rig.clips.Idle, 1, "sword")
      const bare = layoutOf(rig, rig.clips.Idle, 1, null)

      for (const slot of ["Right_Arm", "Right_Hand"]) {
        // The weapon changes the fit, so only the turn is compared: all zero adds none
        const withSword = armed.find((part) => part.slot === slot)?.transform.angle
        const withoutSword = bare.find((part) => part.slot === slot)?.transform.angle
        expect(withSword, slot).toBe(withoutSword)
      }
    })
  })
})

// Feature 042 Revision 3, research R13: the portrait centres the drawn body, weapon excluded.
describe("opaqueColumnRange", () => {
  const pixelsOf = (width: number, height: number, opaque: Array<[number, number]>) => {
    const data = new Uint8ClampedArray(width * height * 4)
    for (const [column, row] of opaque) data[(row * width + column) * 4 + 3] = 255
    return data
  }

  it("is null for empty data and for alpha at or below the threshold", () => {
    expect(opaqueColumnRange(new Uint8ClampedArray(0), 0, 0)).toBeNull()
    expect(opaqueColumnRange(new Uint8ClampedArray(10 * 4 * 3), 10, 3)).toBeNull()
    const faint = new Uint8ClampedArray(4 * 4)
    faint[3] = 40
    expect(opaqueColumnRange(faint, 4, 1)).toBeNull()
  })

  it("returns one column for a single opaque pixel", () => {
    expect(opaqueColumnRange(pixelsOf(10, 4, [[6, 2]]), 10, 4)).toEqual({ minX: 6, maxX: 6 })
  })

  it("returns the first and last opaque column of an off-centre block", () => {
    const block: Array<[number, number]> = []
    for (let row = 1; row < 3; row++)
      for (let column = 3; column <= 7; column++) block.push([column, row])
    expect(opaqueColumnRange(pixelsOf(20, 4, block), 20, 4)).toEqual({ minX: 3, maxX: 7 })
  })
})

describe("bodyCentringShiftPx", () => {
  it("moves the body's centre onto the canvas centre", () => {
    // Body columns 100..159 centre at 130 (inclusive end), canvas centre 165
    expect(
      bodyCentringShiftPx({
        canvasWidth: 330,
        body: { minX: 100, maxX: 159 },
        full: { minX: 100, maxX: 200 },
      })
    ).toBe(35)
  })

  it("is 0 when either range is unknown", () => {
    const range = { minX: 1, maxX: 2 }
    expect(bodyCentringShiftPx({ canvasWidth: 330, body: null, full: range })).toBe(0)
    expect(bodyCentringShiftPx({ canvasWidth: 330, body: range, full: null })).toBe(0)
  })

  it("keeps the whole figure inside the canvas at the left edge", () => {
    expect(
      bodyCentringShiftPx({
        canvasWidth: 330,
        body: { minX: 200, maxX: 299 },
        full: { minX: 10, maxX: 320 },
      })
    ).toBe(-10)
  })

  it("keeps the whole figure inside the canvas at the right edge", () => {
    expect(
      bodyCentringShiftPx({
        canvasWidth: 330,
        body: { minX: 30, maxX: 99 },
        full: { minX: 20, maxX: 320 },
      })
    ).toBe(9)
  })
})

describe("drawHeroFrame shift and skipped weapon (feature 042 Revision 3)", () => {
  const translateXs = (calls: Call[]): number[] =>
    calls
      .filter(
        (call) => call.name === "setTransform" && call.args.length === 6 && call.args[4] !== 0
      )
      .map((call) => call.args[4] as number)

  it("moves every part by shiftXPx and 0 changes nothing", () => {
    const plain = recordingContext()
    drawHeroFrame(plain.ctx, atlas(), rigs, "warrior", looks({ weapon: "sword" }), clip(), 0, BOX)
    const zero = recordingContext()
    drawHeroFrame(zero.ctx, atlas(), rigs, "warrior", looks({ weapon: "sword" }), clip(), 0, {
      ...BOX,
      shiftXPx: 0,
    })
    const shifted = recordingContext()
    drawHeroFrame(shifted.ctx, atlas(), rigs, "warrior", looks({ weapon: "sword" }), clip(), 0, {
      ...BOX,
      shiftXPx: 12,
    })
    const base = translateXs(plain.calls)
    expect(base.length).toBeGreaterThan(0)
    expect(translateXs(zero.calls)).toEqual(base)
    expect(translateXs(shifted.calls)).toEqual(base.map((x) => x + 12))
  })

  it("draws no weapon part with skipWeapon, and the other parts as before", () => {
    const full = recordingContext()
    drawHeroFrame(full.ctx, atlas(), rigs, "warrior", looks({ weapon: "sword" }), clip(), 0, BOX)
    const bodyOnly = recordingContext()
    drawHeroFrame(
      bodyOnly.ctx,
      atlas(),
      rigs,
      "warrior",
      looks({ weapon: "sword" }),
      clip(),
      0,
      BOX,
      undefined,
      { skipWeapon: true }
    )
    const fullImages = drawImageCalls(full.calls).map(imageOf)
    const bodyImages = drawImageCalls(bodyOnly.calls).map(imageOf)
    expect(fullImages).toContain(swordImage)
    expect(bodyImages).not.toContain(swordImage)
    expect(bodyImages).toEqual(fullImages.filter((drawn) => drawn !== swordImage))
  })
})
