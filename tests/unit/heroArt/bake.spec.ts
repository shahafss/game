import { describe, it, expect } from "vitest"
import {
  COMPOSE_TOLERANCE,
  bakeHero,
  bakeHeroes,
  bakeParts,
  bakePlacements,
  checkComposition,
} from "../../../scripts/hero-art/bake.ts"
import type { HeroBakeInput, PackImages, TrimBox } from "../../../scripts/hero-art/bake.ts"
import { HERO_SCREEN_HEIGHT_PX, SLOTS } from "../../../scripts/hero-art/config.ts"
import { chibiRig } from "./fixtures/chibiRig.ts"
import type { RigOptions } from "./fixtures/chibiRig.ts"
import type {
  CharacterId,
  ClipData,
  GearCharacterId,
  HeroClip,
  HeroId,
  PartPlacement,
  RigSlot,
} from "../../../src/types/heroArt.ts"

// Feature 017 (T046; art source change, research R19.1, R19.2, R19.4, R19.5): the bake on fixture
// rigs modelled on the chibi packs (tests/unit/heroArt/fixtures/chibiRig.ts). Expected numbers
// are worked out by hand in the comments, in screen convention (y down, angles clockwise).
//
// The fixture: the Body bone sits at (x, 300) in Spriter space with x = 100 at the first key and
// 200 at the middle key; the Head bone is a child 50 above it, turned 90 degrees. The objects'
// local positions put each image's top-left corner at (-160, +160) etc. in its bone.

const SLOT_INDEX = new Map<RigSlot, number>(SLOTS.map((slot, index) => [slot, index]))

function present<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null) throw new Error(`missing ${what}`)
  return value
}

function at(
  clip: ClipData,
  field: "x" | "y" | "angle" | "scaleX" | "scaleY" | "alpha" | "order",
  frame: number,
  slot: RigSlot
): number {
  return clip[field][frame * SLOTS.length + present(SLOT_INDEX.get(slot), slot)]
}

const NO_TRIM: PackImages = { slotTrim: () => null }

function trimsFor(
  trims: Partial<Record<CharacterId, Partial<Record<RigSlot, TrimBox>>>>
): PackImages {
  return { slotTrim: (character, slot) => trims[character]?.[slot] ?? null }
}

const BODY_TRIM: TrimBox = { x: 20, y: 30, w: 200, h: 260 }

function inputOf(options: RigOptions = {}, overrides: Partial<HeroBakeInput> = {}): HeroBakeInput {
  return {
    heroId: "warrior",
    pack: "knight",
    baseLook: "knight1",
    entity: chibiRig(options),
    ...overrides,
  }
}

function bakeOne(
  options: RigOptions = {},
  images: PackImages = trimsFor({ knight1: { Body: BODY_TRIM } })
) {
  const input = inputOf(options)
  const parts = bakeParts({ knight1: input.entity })
  return { input, parts, rig: bakeHero(input, parts, images, 260) }
}

describe("clips (R19.4)", () => {
  const { rig } = bakeOne()

  // feature 027: the Warrior's rig also holds JumpStart and JumpLoop
  it("bakes the five clips and the Warrior's two skill clips with the pack's lengths at 15 fps", () => {
    const expected: Array<[HeroClip, number, number, boolean]> = [
      ["JumpStart", 7, 400, false],
      ["JumpLoop", 5, 300, true],
      ["Idle", 9, 600, true],
      ["IdleBlinking", 9, 600, true],
      ["Walk", 12, 800, true],
      ["Run", 6, 400, true],
      ["Died", 9, 500, false],
    ]
    expect(Object.keys(rig.clips).sort()).toEqual(expected.map(([clip]) => clip).sort())
    for (const [clip, frames, durationMs, loop] of expected) {
      expect(rig.clips[clip]).toMatchObject({ frames, durationMs, loop })
    }
  })

  // feature 027: each hero bakes today's five clips plus its own skill clips (the mage none)
  it("bakes the skill clips of each hero, JumpStart and Throwing once, JumpLoop looping", () => {
    const bakeHeroOf = (heroId: HeroId, baseLook: GearCharacterId) => {
      const input = inputOf({}, { heroId, baseLook })
      const parts = bakeParts({ [baseLook]: input.entity })
      return bakeHero(input, parts, trimsFor({ [baseLook]: { Body: BODY_TRIM } }), 260)
    }
    const warrior = bakeHeroOf("warrior", "knight1")
    expect(Object.keys(warrior.clips).sort()).toEqual(
      ["Idle", "IdleBlinking", "Walk", "Run", "Died", "JumpStart", "JumpLoop"].sort()
    )
    expect(warrior.clips.JumpStart).toMatchObject({ frames: 7, durationMs: 400, loop: false })
    expect(warrior.clips.JumpLoop).toMatchObject({ frames: 5, durationMs: 300, loop: true })
    const archer = bakeHeroOf("archer", "archer1")
    expect(Object.keys(archer.clips).sort()).toEqual(
      ["Idle", "IdleBlinking", "Walk", "Run", "Died", "Throwing"].sort()
    )
    expect(archer.clips.Throwing).toMatchObject({ frames: 9, durationMs: 500, loop: false })
    const mage = bakeHeroOf("mage", "shaman1")
    expect(Object.keys(mage.clips).sort()).toEqual(
      ["Idle", "IdleBlinking", "Walk", "Run", "Died"].sort()
    )
  })

  it("counts the skill clips' frames in bounds and armorBounds but not idleBounds", () => {
    const warrior = bakeOne({ skillBodyEndX: 400 }, trimsFor({ knight1: { Body: BODY_TRIM } })).rig
    const input = inputOf(
      { skillBodyEndX: 400 },
      { heroId: "mage", pack: "shaman", baseLook: "shaman1" }
    )
    const mage = bakeHero(
      input,
      bakeParts({ shaman1: input.entity }),
      trimsFor({ shaman1: { Body: BODY_TRIM } }),
      260
    )
    expect(warrior.idleBounds).toEqual(mage.idleBounds)
    expect(warrior.bounds.maxX).toBeGreaterThan(mage.bounds.maxX)
    expect(warrior.armorBounds.maxX).toBeGreaterThan(mage.armorBounds.maxX)
  })

  it("refuses a rig with a non-looping clip its hero does not own", () => {
    // The archer look carries Throwing (non-looping); the mage may not
    const input = inputOf({}, { heroId: "mage", pack: "shaman", baseLook: "archer1" })
    expect(() =>
      bakeHero(
        input,
        bakeParts({ archer1: input.entity }),
        trimsFor({ archer1: { Body: BODY_TRIM } }),
        260
      )
    ).toThrow(/Only Died/)
  })

  it("samples looping clips at i x durationMs / frames", () => {
    const idle = rig.clips.Idle
    // Body bone x runs 100 -> 200 over 0-300 ms, then back to 100 at 600 ms.
    // Frame i is at i * 600 / 9 ms.
    const expectedX = [100, 122.22, 144.44, 166.67, 188.89, 188.89, 166.67, 144.44, 122.22]
    expectedX.forEach((x, frame) => expect(at(idle, "x", frame, "Body")).toBeCloseTo(x, 2))
    // Walk: keys at 0 and 400 ms; frame 6 is at 400 ms exactly
    expect(at(rig.clips.Walk, "x", 6, "Body")).toBeCloseTo(200, 2)
    // Run: keys at 0 and 200 ms; frame 3 is at 200 ms exactly
    expect(at(rig.clips.Run, "x", 3, "Body")).toBeCloseTo(200, 2)
    expect(at(rig.clips.Run, "x", 1, "Body")).toBeCloseTo(133.33, 2)
  })

  it("samples Died at i x 500 / 8 so the last frame is the end pose, and does not loop", () => {
    const died = rig.clips.Died
    expect(died.loop).toBe(false)
    expect(at(died, "x", 0, "Body")).toBeCloseTo(100, 2)
    expect(at(died, "x", 4, "Body")).toBeCloseTo(150, 2)
    expect(at(died, "x", 8, "Body")).toBeCloseTo(200, 2)
  })

  it("stores each slot's bone frame (the parent bone's world transform)", () => {
    const idle = rig.clips.Idle
    // frame 3: body bone x = 166.67
    expect(at(idle, "x", 3, "Body")).toBeCloseTo(166.67, 2)
    expect(at(idle, "y", 3, "Body")).toBeCloseTo(-300, 2)
    expect(at(idle, "angle", 3, "Body")).toBe(0)
    // Head bone: 50 above the body bone, turned 90 degrees (screen: -pi/2)
    expect(at(idle, "x", 3, "Head")).toBeCloseTo(166.67, 2)
    expect(at(idle, "y", 3, "Head")).toBeCloseTo(-350, 2)
    expect(at(idle, "angle", 3, "Head")).toBeCloseTo(-Math.PI / 2, 4)
    // The Face rides on the Head bone
    expect(at(idle, "y", 3, "Face")).toBeCloseTo(-350, 2)
    // Arm and hand bones: the hand bone hangs 20 below the arm bone
    expect(at(idle, "x", 0, "Left_Arm")).toBeCloseTo(70, 2)
    expect(at(idle, "y", 0, "Left_Arm")).toBeCloseTo(-340, 2)
    expect(at(idle, "y", 0, "Left_Hand")).toBeCloseTo(-320, 2)
    expect(at(idle, "x", 0, "Right_Hand")).toBeCloseTo(130, 2)
    // Leg bones are roots at y = 0
    expect(at(idle, "x", 0, "Left_Leg")).toBeCloseTo(-20, 2)
    expect(at(idle, "y", 0, "Right_Leg")).toBeCloseTo(0, 2)
    expect(at(idle, "alpha", 0, "Body")).toBe(1)
  })

  it("finds the Head bone through its object, not by bone id", () => {
    const other = bakeOne({ headBoneId: 7, handRightBoneId: 3 }).rig
    for (const clip of Object.keys(rig.clips) as HeroClip[]) {
      expect(other.clips[clip]).toEqual(rig.clips[clip])
    }
  })

  it("orders the slots back to front by z_index among the part slots only", () => {
    // Left_Hand, Left_Arm, Left_Leg, Right_Leg, Body, Head, Face, Right_Hand, Right_Arm
    const expected: Record<RigSlot, number> = {
      Left_Hand: 0,
      Left_Arm: 1,
      Left_Leg: 2,
      Right_Leg: 3,
      Body: 4,
      Head: 5,
      Face: 6,
      Right_Hand: 7,
      Right_Arm: 8,
    }
    for (const slot of SLOTS) expect(at(rig.clips.Idle, "order", 0, slot)).toBe(expected[slot])
  })

  it("stores the face index from the key's file: 1, 2 at the blink, 3 when dying", () => {
    expect(rig.clips.Idle.face).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1])
    // The blink expression starts at 300 ms: frame 5 is at 333 ms
    expect(rig.clips.IdleBlinking.face).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 2])
    expect(rig.clips.Died.face).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 3])
    expect(rig.clips.Walk.face.every((face) => face === 1)).toBe(true)
  })

  it("hides the Face (order -1, face 0) when the rig has no Face timeline", () => {
    const { rig: noFace } = bakeOne({ withFace: false })
    expect(noFace.clips.Idle.face.every((face) => face === 0)).toBe(true)
    expect(at(noFace.clips.Idle, "order", 0, "Face")).toBe(-1)
    // The other slots are still ordered and unique
    const orders = SLOTS.filter((slot) => slot !== "Face").map((slot) =>
      at(noFace.clips.Idle, "order", 0, slot)
    )
    expect(new Set(orders).size).toBe(8)
    expect(Math.min(...orders)).toBe(0)
    expect(Math.max(...orders)).toBe(7)
  })
})

describe("slot whitelist (R19.1)", () => {
  it("makes slots only from the nine part timelines and ignores every other timeline", () => {
    const { rig } = bakeOne({
      extraTimelines: ["Weapon", "Bow", "Arrow", "Mystery Object"],
    })
    expect(rig.slots).toEqual([...SLOTS])
    // Same table as without the extras: nothing shifted, nothing thrown
    expect(rig.clips.Idle).toEqual(bakeOne().rig.clips.Idle)
    expect(JSON.stringify(rig)).not.toMatch(/Sword|SlashFX|Weapon|Bow|Arrow|Mystery/)
  })

  it("maps Left Arm to Left_Arm and Face 01 to Face", () => {
    const placements = bakePlacements("knight1", chibiRig())
    expect(Object.keys(placements).sort()).toEqual([...SLOTS].sort())
    expect(placements.Left_Arm).toMatchObject({ w: 128, h: 128 })
    expect(placements.Face).toMatchObject({ w: 320, h: 240 })
  })
})

describe("placements (R19.2)", () => {
  it("reads each slot's placement from Idle key 0, in screen convention", () => {
    const placements = bakePlacements("knight1", chibiRig())
    // Spriter (-160, +160) with pivot (0, 1) = top-left -> screen (-160, -160), pivot (0, 0)
    expect(placements.Body).toEqual({
      x: -160,
      y: -160,
      angle: 0,
      scaleX: 1,
      scaleY: 1,
      pivotX: 0,
      pivotY: 0,
      w: 320,
      h: 320,
    })
    expect(placements.Head).toMatchObject({ x: -240, y: -240, w: 480, h: 480 })
    expect(placements.Face).toMatchObject({ x: -100, y: -100, pivotX: 0, pivotY: 0 })
    expect(placements.Left_Hand).toMatchObject({ x: -64, y: -64 })
  })

  it("keeps a (0.5, 0.5) pivot and converts (0, 1) to (0, 0)", () => {
    const centred = bakePlacements("knight1", chibiRig({ bodyPivot: [0.5, 0.5] }))
    expect(centred.Body).toMatchObject({ pivotX: 0.5, pivotY: 0.5 })
    expect(bakePlacements("knight1", chibiRig()).Body).toMatchObject({ pivotX: 0, pivotY: 0 })
  })

  it("takes the canvas size from the character's own files (a 600 px head)", () => {
    expect(bakePlacements("knight2", chibiRig({ headSize: 600 })).Head).toMatchObject({
      w: 600,
      h: 600,
    })
  })

  it("bakes a character without Idle Blinking and without a Face (knight3)", () => {
    const placements = bakePlacements("knight3", chibiRig({ withFace: false, withBlinking: false }))
    expect(placements.Face).toBeUndefined()
    expect(Object.keys(placements)).toHaveLength(8)
  })

  // Feature 017 T053 (R19.10), T063 (R19.13): the barbarian gives the bare Body, arms, Head and
  // Face; archerGuy and magician2 only Head and Face. Only those placements are stored, and a
  // part the game never draws cannot fail the bake.
  it("stores Body, Head, Face and the arms for the barbarian", () => {
    const placements = bakePlacements("barbarian", chibiRig())
    expect(Object.keys(placements).sort()).toEqual(
      ["Body", "Face", "Head", "Left_Arm", "Right_Arm"].sort()
    )
    expect(placements.Body).toMatchObject({ x: -160, y: -160, w: 320, h: 320 })
    expect(Object.keys(bakeParts({ barbarian: chibiRig() }).barbarian ?? {}).sort()).toEqual(
      ["Body", "Face", "Head", "Left_Arm", "Right_Arm"].sort()
    )
  })

  it("stores only Head and Face for archerGuy and magician2, with their own placements", () => {
    for (const character of ["archerGuy", "magician2"] as const) {
      const placements = bakePlacements(character, chibiRig({ headLocal: [-240.123456, 240.5] }))
      expect(Object.keys(placements).sort()).toEqual(["Face", "Head"])
      expect(placements.Head).toMatchObject({ x: -240.12, y: -240.5 })
    }
  })

  it("does not fail the bake when a part archerGuy or magician2 never draws moves in its bone", () => {
    expect(() => bakePlacements("magician2", chibiRig({ moveBodyInWalk: true }))).not.toThrow()
  })

  it("fails, naming the character and the slot, when an object moves in its bone", () => {
    expect(() => bakePlacements("knight1", chibiRig({ moveBodyInWalk: true }))).toThrow(
      /knight1.*Body|Body.*knight1/
    )
  })

  it("stores positions and alpha at 2 decimals and angles and scales at 4", () => {
    const placements = bakeParts({ knight1: chibiRig({ headLocal: [-240.123456, 240.987654] }) })
    expect(placements.knight1?.Head?.x).toBe(-240.12)
    expect(placements.knight1?.Head?.y).toBe(-240.99)
  })
})

describe("rounding and the composition self-check (R19.2, plan review C3)", () => {
  it("stores angles and scales at 4 decimals, positions and alpha at 2", () => {
    const { rig } = bakeOne({ headBoneAngle: 37.123456 })
    const headAngle = at(rig.clips.Idle, "angle", 0, "Head")
    // -37.123456 degrees clockwise on screen = -0.647938... rad, kept at 4 decimals
    expect(headAngle).toBe(-0.6479)
    for (const clip of Object.values(rig.clips)) {
      for (const value of clip.x) expect(Number(value.toFixed(2))).toBe(value)
      for (const value of clip.alpha) expect(Number(value.toFixed(2))).toBe(value)
      for (const value of clip.angle) expect(Number(value.toFixed(4))).toBe(value)
      for (const value of clip.scaleX) expect(Number(value.toFixed(4))).toBe(value)
    }
  })

  it("passes on unrounded frames and on stored frames with a part offset of ~600 units", () => {
    // A head 600 units from its bone and a bone turned by an angle with many decimals: the
    // stored (rounded) composition still lands within 0.1 units / 0.0002 rad
    expect(() => bakeOne({ headLocal: [-600, 600], headBoneAngle: 37.123456 })).not.toThrow()
  })

  it("checkComposition passes within the tolerance and fails, naming the place, outside it", () => {
    const bone = { x: 10, y: -20, angle: 0.4, scaleX: 1, scaleY: 1 }
    const placement: PartPlacement = {
      x: 5,
      y: -7,
      angle: 0.1,
      scaleX: 1,
      scaleY: 1,
      pivotX: 0,
      pivotY: 0,
      w: 10,
      h: 10,
    }
    const cosine = Math.cos(0.4)
    const sine = Math.sin(0.4)
    const expected = {
      x: 10 + 5 * cosine - -7 * sine,
      y: -20 + 5 * sine + -7 * cosine,
      angle: 0.5,
      scaleX: 1,
      scaleY: 1,
      alpha: 1,
    }
    expect(() =>
      checkComposition("ok", bone, placement, expected, COMPOSE_TOLERANCE.unrounded)
    ).not.toThrow()
    expect(() =>
      checkComposition(
        "knight1 Idle frame 3 Head",
        { ...bone, x: bone.x + 1 },
        placement,
        expected,
        COMPOSE_TOLERANCE.unrounded
      )
    ).toThrow(/knight1 Idle frame 3 Head/)
    expect(() =>
      checkComposition(
        "angle",
        { ...bone, angle: bone.angle + 0.01 },
        placement,
        { ...expected, x: expected.x, y: expected.y },
        { units: 1000, radians: 0.001 }
      )
    ).toThrow(/angle/)
  })

  it("fails when the shipped placements do not match the rig the frames were sampled from", () => {
    const input = inputOf()
    const parts = bakeParts({ knight1: input.entity })
    const head = present(parts.knight1?.Head, "Head placement")
    const corrupted = { knight1: { ...parts.knight1, Head: { ...head, x: head.x + 5 } } }
    expect(() => bakeHero(input, corrupted, NO_TRIM, 260)).toThrow(/Head/)
  })
})

describe("anchor, boxes and heights (R19.5)", () => {
  it("puts the anchor at the centre of the base look's Body canvas at Idle frame 0", () => {
    // Body bone (100, -300); the 320 x 320 canvas has its top-left corner at (-160, -160) in the
    // bone, so its centre is the bone origin
    const { rig } = bakeOne()
    expect(rig.anchor).toEqual({ x: 100, y: -300 })
  })

  it("measures the boxes from trimmed extents relative to the anchor", () => {
    // Body trim x 20-220, y 30-290 inside the canvas; the canvas corner is at (x - 160, -460)
    // so the trim spans X = x - 140 .. x + 60, Y = -430 .. -170. The Body bone x runs 100 .. 200
    // over all clips (200 is reached by Walk and Died), 100 .. 188.89 over the idle clips.
    const { rig } = bakeOne()
    expect(rig.bounds).toEqual({ minX: -140, minY: -130, maxX: 160, maxY: 130 })
    expect(rig.idleBounds.minX).toBe(-140)
    expect(rig.idleBounds.maxX).toBeCloseTo(148.89, 2)
    expect(rig.idleBounds.minY).toBe(-130)
    expect(rig.idleBounds.maxY).toBe(130)
  })

  it("keeps armorBounds to Body and the arms", () => {
    const withHead = trimsFor({
      knight1: { Body: BODY_TRIM, Head: { x: 0, y: 0, w: 400, h: 400 } },
    })
    const { rig } = bakeOne({}, withHead)
    // The head is not armor: armorBounds is still the Body box
    expect(rig.armorBounds).toEqual({ minX: -140, minY: -130, maxX: 160, maxY: 130 })
    // but it widens the whole bounds
    expect(rig.bounds.minY).toBeLessThan(-130)
    // An arm alone: the Left Arm bone is at (x - 30, -340) and its 128 px image has its corner at
    // (-60, -60) in the bone, so X = x - 90 .. x + 38 and Y = -400 .. -272 (x runs 100 .. 200)
    const withArm = trimsFor({ knight1: { Left_Arm: { x: 0, y: 0, w: 128, h: 128 } } })
    expect(bakeOne({}, withArm).rig.armorBounds).toEqual({
      minX: -90,
      minY: -100,
      maxX: 138,
      maxY: 28,
    })
  })

  it("covers every character's trimmed image of a slot (a large second head grows bounds)", () => {
    const parts = bakeParts({
      knight1: chibiRig(),
      knight2: chibiRig({ headSize: 600 }),
    })
    const small = trimsFor({
      knight1: { Head: { x: 0, y: 0, w: 100, h: 100 } },
      knight2: { Head: { x: 0, y: 0, w: 100, h: 100 } },
    })
    const large = trimsFor({
      knight1: { Head: { x: 0, y: 0, w: 100, h: 100 } },
      knight2: { Head: { x: 0, y: 0, w: 600, h: 600 } },
    })
    const input = inputOf()
    const before = bakeHero(input, parts, small, 260)
    const after = bakeHero(input, parts, large, 260)
    expect(after.bounds.maxX).toBeGreaterThan(before.bounds.maxX + 400)
    // The head bone is turned 90 degrees, so the bigger head reaches further up
    expect(after.idleBounds.minY).toBeLessThan(before.idleBounds.minY - 400)
  })

  it("covers the barbarian's Body and arms in bounds and armorBounds (T053)", () => {
    const parts = bakeParts({ knight1: chibiRig(), barbarian: chibiRig() })
    const small = trimsFor({ knight1: { Body: BODY_TRIM }, barbarian: { Body: BODY_TRIM } })
    const large = trimsFor({
      knight1: { Body: BODY_TRIM },
      barbarian: { Body: { x: 0, y: 0, w: 320, h: 320 } },
    })
    const before = bakeHero(inputOf(), parts, small, 260)
    const after = bakeHero(inputOf(), parts, large, 260)
    expect(after.armorBounds.maxY).toBeGreaterThan(before.armorBounds.maxY)
    expect(after.bounds.maxY).toBeGreaterThan(before.bounds.maxY)
    // The bare body is not the base look: the hero height stays the base look's
    expect(after.heroHeight).toBe(before.heroHeight)
  })

  it("covers the bare heads and faces of archerGuy and magician2 in bounds, not in armorBounds (T063)", () => {
    const parts = bakeParts({ knight1: chibiRig(), archerGuy: chibiRig(), magician2: chibiRig() })
    const small = trimsFor({ knight1: { Body: BODY_TRIM } })
    const large = trimsFor({
      knight1: { Body: BODY_TRIM },
      archerGuy: { Head: { x: 0, y: 0, w: 600, h: 600 } },
      magician2: { Face: { x: 0, y: 0, w: 600, h: 600 } },
    })
    const before = bakeHero(inputOf(), parts, small, 260)
    const after = bakeHero(inputOf(), parts, large, 260)
    expect(after.bounds.maxX).toBeGreaterThan(before.bounds.maxX + 400)
    expect(after.armorBounds).toEqual(before.armorBounds)
    expect(after.heroHeight).toBe(before.heroHeight)
  })

  it("takes heroHeight from the base look's trimmed Idle frame 0", () => {
    const images = trimsFor({
      knight1: { Body: BODY_TRIM },
      // Another character's bigger body does not count
      knight2: { Body: { x: 0, y: 0, w: 320, h: 320 } },
    })
    const parts = bakeParts({ knight1: chibiRig(), knight2: chibiRig() })
    expect(bakeHero(inputOf(), parts, images, 260).heroHeight).toBe(260)
  })

  it("sets runPxPerUnit from the reference height", () => {
    const rig = bakeOne().rig
    expect(rig.runPxPerUnit).toBeCloseTo(HERO_SCREEN_HEIGHT_PX / 260, 6)
  })

  it("gives the three heroes the same runPxPerUnit from the largest hero height", () => {
    const entity = chibiRig()
    const inputs: HeroBakeInput[] = [
      { heroId: "warrior", pack: "knight", baseLook: "knight1", entity },
      { heroId: "archer", pack: "archer", baseLook: "archer1", entity },
      { heroId: "mage", pack: "shaman", baseLook: "shaman1", entity },
    ]
    const parts = bakeParts({ knight1: entity, archer1: entity, shaman1: entity })
    const images = trimsFor({
      knight1: { Body: { x: 0, y: 0, w: 100, h: 260 } },
      archer1: { Body: { x: 0, y: 0, w: 100, h: 300 } },
      shaman1: { Body: { x: 0, y: 0, w: 100, h: 280 } },
    })
    const rigs = bakeHeroes(inputs, parts, images)
    expect(rigs.warrior.heroHeight).toBe(260)
    expect(rigs.archer.heroHeight).toBe(300)
    expect(rigs.mage.heroHeight).toBe(280)
    for (const heroId of ["warrior", "archer", "mage"] as const) {
      expect(rigs[heroId].runPxPerUnit).toBeCloseTo(HERO_SCREEN_HEIGHT_PX / 300, 6)
    }
  })
})

describe("the rig file (data-model.md)", () => {
  const { rig } = bakeOne()

  it("is version 3 and names the hero, its pack and its base look", () => {
    expect(rig).toMatchObject({
      version: 3,
      heroId: "warrior",
      pack: "knight",
      baseLook: "knight1",
      fps: 15,
    })
    expect(rig.slots).toEqual([...SLOTS])
    expect(rig).not.toHaveProperty("directions")
    expect(rig).not.toHaveProperty("grips")
    expect(rig).not.toHaveProperty("frontIdleBounds")
  })

  it("has arrays of frames x slots, unique visible orders and no NaN", () => {
    for (const clip of Object.values(rig.clips)) {
      const size = clip.frames * SLOTS.length
      for (const field of ["x", "y", "angle", "scaleX", "scaleY", "alpha", "order"] as const) {
        expect(clip[field]).toHaveLength(size)
        expect(clip[field].every((value) => Number.isFinite(value))).toBe(true)
      }
      expect(clip.face).toHaveLength(clip.frames)
      for (let frame = 0; frame < clip.frames; frame++) {
        const orders = SLOTS.map((slot) => at(clip, "order", frame, slot)).filter(
          (order) => order >= 0
        )
        expect(new Set(orders).size).toBe(orders.length)
      }
    }
    expect(rig.clips.Died.loop).toBe(false)
    expect(
      Object.entries(rig.clips)
        .filter(([, clip]) => !clip.loop)
        .map(([name]) => name)
    ).toEqual(["Died", "JumpStart"]) // feature 027: the Warrior's JumpStart plays once too
  })

  it("bakes a hero whose rig has no Idle Blinking only when the clip is not required", () => {
    // knight3-like rigs are placement sources, not hero rigs: a hero rig needs all five clips
    const input = inputOf({ withBlinking: false })
    const parts = bakeParts({ knight1: chibiRig() })
    expect(() => bakeHero(input, parts, NO_TRIM, 260)).toThrow(/Idle Blinking/)
  })
})
