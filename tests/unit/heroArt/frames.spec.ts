import { describe, it, expect } from "vitest"
import type {
  ClipData,
  HeroRigFile,
  PartPlacement,
  PartTransform,
  RigSlot,
  SwingOffset,
  WeaponArmPose,
  WeaponArt,
} from "@/types/heroArt"
import {
  FACING_DEAD_ZONE,
  buildStillPose,
  buildWeaponStill,
  clipDurationMs,
  frameAt,
  framePositionAt,
  pickFacing,
  placeSlot,
  placeWeapon,
  setArmPose,
} from "@/heroArt/frames"
import { WEAPON_ARM, WEAPON_HAND } from "@/data/heroArt.config"
import { HERO_ART_URLS, RUN_ATLAS_KEY, rigJsonKey } from "@/heroArt/assets"

// Feature 017 (T010; rewritten in T048 for the art source change, R19.2, R19.4, R19.6): the
// shared frame lookup and the asset URLs. Every expected value is worked out by hand.

const SLOTS: readonly RigSlot[] = [
  "Body",
  "Head",
  "Face",
  "Left_Arm",
  "Right_Arm",
  "Left_Hand",
  "Right_Hand",
  "Left_Leg",
  "Right_Leg",
]

function clipOf(frames: number, durationMs: number, loop = true): ClipData {
  const size = frames * SLOTS.length
  return {
    frames,
    durationMs,
    loop,
    x: new Array<number>(size).fill(0),
    y: new Array<number>(size).fill(0),
    angle: new Array<number>(size).fill(0),
    scaleX: new Array<number>(size).fill(1),
    scaleY: new Array<number>(size).fill(1),
    alpha: new Array<number>(size).fill(1),
    order: Array.from({ length: size }, (_unused, index) => index % SLOTS.length),
    face: new Array<number>(frames).fill(1),
  }
}

function rigOf(clip: ClipData, runPxPerUnit = 0.1): HeroRigFile {
  return {
    version: 3,
    heroId: "warrior",
    pack: "knight",
    baseLook: "knight1",
    fps: 15,
    anchor: { x: 10, y: 20 },
    bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    armorBounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    idleBounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    heroHeight: 500,
    runPxPerUnit,
    slots: [...SLOTS],
    clips: { Idle: clip, IdleBlinking: clip, Walk: clip, Run: clip, Died: clip },
  }
}

function setBone(
  clip: ClipData,
  frame: number,
  slot: RigSlot,
  bone: { x: number; y: number; angle?: number; scaleX?: number; scaleY?: number; alpha?: number }
): void {
  const index = frame * SLOTS.length + SLOTS.indexOf(slot)
  clip.x[index] = bone.x
  clip.y[index] = bone.y
  clip.angle[index] = bone.angle ?? 0
  clip.scaleX[index] = bone.scaleX ?? 1
  clip.scaleY[index] = bone.scaleY ?? 1
  clip.alpha[index] = bone.alpha ?? 1
}

function placementOf(overrides: Partial<PartPlacement> = {}): PartPlacement {
  return {
    x: 0,
    y: 0,
    angle: 0,
    scaleX: 1,
    scaleY: 1,
    pivotX: 0,
    pivotY: 0,
    w: 100,
    h: 100,
    ...overrides,
  }
}

function blank(): PartTransform {
  return { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
}

describe("pickFacing (R19.4)", () => {
  it("uses the dead zone 0.2", () => {
    expect(FACING_DEAD_ZONE).toBe(0.2)
  })

  it("faces the horizontal movement: vx > 0 is 1, vx < 0 is -1", () => {
    expect(pickFacing(-1, 1, 0)).toBe(1)
    expect(pickFacing(1, -1, 0)).toBe(-1)
    expect(pickFacing(1, 3, 4)).toBe(1)
    expect(pickFacing(-1, -3, -4)).toBe(-1)
  })

  it("keeps the previous facing for pure up or down movement and for the zero vector", () => {
    for (const previous of [1, -1] as const) {
      expect(pickFacing(previous, 0, 1)).toBe(previous)
      expect(pickFacing(previous, 0, -1)).toBe(previous)
      expect(pickFacing(previous, 0, 0)).toBe(previous)
    }
  })

  it("keeps the previous facing just under |vx| = 0.2 x |v| and changes just over it", () => {
    // |vx| / hypot(vx, vy) with vy = 1: 0.2 / 1.0198 = 0.196 (under), 0.21 / 1.0217 = 0.2055 (over)
    expect(pickFacing(-1, 0.2, 1)).toBe(-1)
    expect(pickFacing(1, -0.2, 1)).toBe(1)
    expect(pickFacing(-1, 0.21, 1)).toBe(1)
    expect(pickFacing(1, -0.21, 1)).toBe(-1)
  })
})

describe("frameAt", () => {
  it("is frame 0 at time 0", () => {
    expect(frameAt(clipOf(9, 600), 0)).toBe(0)
    expect(frameAt(clipOf(9, 500, false), 0)).toBe(0)
  })

  it("wraps looping clips: floor(t / durationMs x frames) mod frames", () => {
    const idle = clipOf(9, 600)
    // 66.7 ms is the second frame (600 / 9 = 66.67 ms per frame)
    expect(frameAt(idle, 66.7)).toBe(1)
    expect(frameAt(idle, 599)).toBe(8)
    expect(frameAt(idle, 600)).toBe(0)
    expect(frameAt(idle, 1250)).toBe(0)
    expect(frameAt(idle, 1300)).toBe(1)
    expect(frameAt(idle, -10)).toBe(8)
  })

  it("loops Run's 6 frames every 400 ms", () => {
    const run = clipOf(6, 400)
    expect(frameAt(run, 399)).toBe(5)
    expect(frameAt(run, 400)).toBe(0)
    expect(frameAt(run, 466.7)).toBe(1)
  })

  it("plays Died once: min(frames - 1, floor(t / d x (frames - 1))), end pose from 500 ms on", () => {
    const died = clipOf(9, 500, false)
    expect(frameAt(died, 62.5)).toBe(1)
    expect(frameAt(died, 250)).toBe(4)
    expect(frameAt(died, 499)).toBe(7)
    expect(frameAt(died, 500)).toBe(8)
    expect(frameAt(died, 700)).toBe(8)
    expect(frameAt(died, 100000)).toBe(8)
    expect(frameAt(died, -5)).toBe(0)
  })

  it("returns the stored duration", () => {
    expect(clipDurationMs(clipOf(9, 600))).toBe(600)
    expect(clipDurationMs(clipOf(9, 500, false))).toBe(500)
  })
})

describe("placeSlot", () => {
  it("composes the bone frame with the placement, then (rig - anchor) x pxPerUnit and scale x drawScale", () => {
    const clip = clipOf(2, 600)
    // Head bone at (110, 220), turned 90 degrees clockwise
    setBone(clip, 1, "Head", { x: 110, y: 220, angle: Math.PI / 2, alpha: 0.5 })
    const out = blank()
    const head = SLOTS.indexOf("Head")
    placeSlot(rigOf(clip), clip, 1, head, placementOf({ x: 5, y: 0, angle: 0.25 }), 0.1, 0.5, out)
    // R(90 cw)(5, 0) = (0, 5): world (110, 225); minus the anchor (10, 20) = (100, 205);
    // x 0.1 = (10, 20.5)
    expect(out.x).toBeCloseTo(10, 10)
    expect(out.y).toBeCloseTo(20.5, 10)
    expect(out.angle).toBeCloseTo(Math.PI / 2 + 0.25, 10)
    expect(out.scaleX).toBeCloseTo(0.5, 10)
    expect(out.scaleY).toBeCloseTo(0.5, 10)
    expect(out.alpha).toBe(0.5)
  })

  it("scales the offset by the bone scale and the part by drawScale", () => {
    const clip = clipOf(1, 600)
    setBone(clip, 0, "Body", { x: 30, y: 40, scaleX: 2, scaleY: 2 })
    const out = blank()
    placeSlot(
      rigOf(clip),
      clip,
      0,
      SLOTS.indexOf("Body"),
      placementOf({ x: 3, y: 4, scaleX: 0.5, scaleY: 0.5 }),
      0.2,
      0.5,
      out
    )
    // (30 + 3 x 2, 40 + 4 x 2) = (36, 48); minus (10, 20) = (26, 28); x 0.2 = (5.2, 5.6)
    expect(out.x).toBeCloseTo(5.2, 10)
    expect(out.y).toBeCloseTo(5.6, 10)
    // bone scale 2 x local 0.5 x drawScale 0.5
    expect(out.scaleX).toBeCloseTo(0.5, 10)
    expect(out.scaleY).toBeCloseTo(0.5, 10)
  })

  it("writes the placement's pivot point: with a (0, 0) pivot, the image's top-left corner", () => {
    const clip = clipOf(1, 600)
    setBone(clip, 0, "Left_Arm", { x: 50, y: 60 })
    const out = blank()
    placeSlot(
      rigOf(clip),
      clip,
      0,
      SLOTS.indexOf("Left_Arm"),
      // a 128 px image whose top-left corner is at (-20, -30) in the bone; no centre offset
      placementOf({ x: -20, y: -30, w: 128, h: 128, pivotX: 0, pivotY: 0 }),
      1,
      1,
      out
    )
    expect(out.x).toBeCloseTo(50 - 20 - 10, 10)
    expect(out.y).toBeCloseTo(60 - 30 - 20, 10)
  })

  it("mirrors the angle for a mirrored bone and writes in place", () => {
    const clip = clipOf(1, 600)
    setBone(clip, 0, "Right_Leg", { x: 10, y: 20, angle: 0.5, scaleX: -1 })
    const out = blank()
    const result = placeSlot(
      rigOf(clip),
      clip,
      0,
      SLOTS.indexOf("Right_Leg"),
      placementOf({ angle: 0.2 }),
      1,
      1,
      out
    )
    expect(result).toBeUndefined()
    expect(out.angle).toBeCloseTo(0.3, 10)
    expect(out.scaleX).toBeCloseTo(-1, 10)
  })
})

describe("placeWeapon", () => {
  const ART: WeaponArt = {
    handleX: 0.3,
    handleY: 0.8,
    angle: 0.3,
    heightPx: 64,
    dx: 4,
    dy: 2,
    flipX: false,
    opaque: { x0: 0, y0: 0, x1: 1, y1: 1 },
  }
  const SWING: SwingOffset = { x: 3, y: 1, rotation: 0.2, scaleMul: 1.2 }

  function handClip(alpha = 1): ClipData {
    const clip = clipOf(2, 600)
    // The holding hand's bone frame at frame 1: (110, 220), turned 90 degrees clockwise
    setBone(clip, 1, WEAPON_HAND, { x: 110, y: 220, angle: Math.PI / 2, alpha })
    return clip
  }

  it("places the weapon from the holding hand's bone frame, the art and the swing", () => {
    const clip = handClip(0.8)
    const out = blank()
    placeWeapon(rigOf(clip, 0.1), clip, 1, ART, SWING, 0.1, out)
    // bone (110, 220) - anchor (10, 20) = (100, 200); x 0.1 = (10, 20)
    // art offset R(90 cw)(4, 2) = (4 cos - 2 sin, 4 sin + 2 cos) = (-2, 4): (8, 24)
    // swing (3, 1) in screen px: (11, 25)
    expect(out.x).toBeCloseTo(11, 10)
    expect(out.y).toBeCloseTo(25, 10)
    // bone angle + art angle + swing rotation
    expect(out.angle).toBeCloseTo(Math.PI / 2 + 0.3 + 0.2, 10)
    // 64 / 256 = 0.25, x swing.scaleMul 1.2, heroScale 1
    expect(out.scaleX).toBeCloseTo(0.3, 10)
    expect(out.scaleY).toBeCloseTo(0.3, 10)
    expect(out.alpha).toBe(0.8)
  })

  it("scales the offset, the swing and the size by heroScale = pxPerUnit / runPxPerUnit (lobby)", () => {
    const clip = handClip()
    const out = blank()
    // pxPerUnit 0.4 against runPxPerUnit 0.1: heroScale 4
    placeWeapon(rigOf(clip, 0.1), clip, 1, ART, SWING, 0.4, out)
    // (100, 200) x 0.4 = (40, 80); offset (-2, 4) x 4 = (-8, 16); swing (3, 1) x 4 = (12, 4)
    expect(out.x).toBeCloseTo(44, 10)
    expect(out.y).toBeCloseTo(100, 10)
    expect(out.scaleX).toBeCloseTo(0.25 * 4 * 1.2, 10)
    // the angle does not scale
    expect(out.angle).toBeCloseTo(Math.PI / 2 + 0.5, 10)
  })

  it("flipX mirrors the image and the swing's x and rotation", () => {
    const clip = handClip()
    const out = blank()
    placeWeapon(rigOf(clip), clip, 1, { ...ART, flipX: true }, SWING, 0.1, out)
    // swing x negated: (8 - 3, 24 + 1) = (5, 25); y is not mirrored
    expect(out.x).toBeCloseTo(5, 10)
    expect(out.y).toBeCloseTo(25, 10)
    // swing rotation negated
    expect(out.angle).toBeCloseTo(Math.PI / 2 + 0.3 - 0.2, 10)
    expect(out.scaleX).toBeCloseTo(-0.3, 10)
    expect(out.scaleY).toBeCloseTo(0.3, 10)
  })

  it("multiplies the size by swing.scaleMul and writes in place", () => {
    const clip = handClip()
    const out = blank()
    const result = placeWeapon(
      rigOf(clip),
      clip,
      1,
      ART,
      { x: 0, y: 0, rotation: 0, scaleMul: 1.5 },
      0.1,
      out
    )
    expect(result).toBeUndefined()
    expect(out.scaleX).toBeCloseTo(0.25 * 1.5, 10)
    // no swing: the art offset only
    expect(out.x).toBeCloseTo(8, 10)
    expect(out.y).toBeCloseTo(24, 10)
  })
})

// feature 017: T056 re-check, R19.11 (T057 still weapon arm, T058 smooth lobby idle).

describe("framePositionAt (R19.11)", () => {
  it("is the frame index with the share to the next baked frame as its fraction, wrapping a loop", () => {
    const clip = clipOf(4, 400)
    expect(framePositionAt(clip, 0)).toBe(0)
    expect(framePositionAt(clip, 150)).toBeCloseTo(1.5, 10)
    expect(framePositionAt(clip, 399)).toBeCloseTo(3.99, 10)
    expect(framePositionAt(clip, 400)).toBe(0)
    expect(framePositionAt(clip, 1250)).toBeCloseTo(0.5, 10)
  })

  it("agrees with frameAt on whole frames", () => {
    const clip = clipOf(9, 600)
    for (let frame = 0; frame < 9; frame++) {
      const position = framePositionAt(clip, (frame * 600) / 9 + 1)
      expect(Math.floor(position)).toBe(frameAt(clip, (frame * 600) / 9 + 1))
    }
  })

  it("clamps a clip that plays once to its last frame", () => {
    const clip = clipOf(3, 500, false)
    expect(framePositionAt(clip, -10)).toBe(0)
    // end pose at the duration: (frames - 1) frames over 500 ms
    expect(framePositionAt(clip, 250)).toBeCloseTo(1, 10)
    expect(framePositionAt(clip, 500)).toBe(2)
    expect(framePositionAt(clip, 9000)).toBe(2)
  })
})

describe("placeSlot between two baked frames (R19.11)", () => {
  const head = SLOTS.indexOf("Head")
  const place = (clip: ClipData, frame: number): PartTransform => {
    const out = blank()
    placeSlot(rigOf(clip, 1), clip, frame, head, placementOf(), 1, 1, out)
    return out
  }

  it("blends the bone frame: positions, scales and alpha linearly", () => {
    const clip = clipOf(2, 200)
    setBone(clip, 0, "Head", { x: 10, y: 20, scaleX: 1, scaleY: 1, alpha: 1 })
    setBone(clip, 1, "Head", { x: 30, y: 60, scaleX: 3, scaleY: 2, alpha: 0.5 })

    const out = place(clip, 0.25)

    // anchor (10, 20): x (10 + 0.25 x 20) - 10, y (20 + 0.25 x 40) - 20
    expect(out.x).toBeCloseTo(5, 10)
    expect(out.y).toBeCloseTo(10, 10)
    expect(out.scaleX).toBeCloseTo(1.5, 10)
    expect(out.scaleY).toBeCloseTo(1.25, 10)
    expect(out.alpha).toBeCloseTo(0.875, 10)
  })

  it("equals the baked frame at a whole position and at the start of the blend", () => {
    const clip = clipOf(3, 300)
    setBone(clip, 1, "Head", { x: 50, y: 60, angle: 0.4 })
    setBone(clip, 2, "Head", { x: 70, y: 80, angle: 0.6 })
    expect(place(clip, 1)).toEqual(place(clip, 1 + 0))
    expect(place(clip, 1).x).toBeCloseTo(40, 10)
    expect(place(clip, 1).angle).toBeCloseTo(0.4, 10)
  })

  it("turns the angle along the shortest arc, not through the long way round", () => {
    const clip = clipOf(2, 200)
    // 350 deg to 10 deg: the short way is +20 deg through 0, so the middle is 0 deg
    setBone(clip, 0, "Head", { x: 10, y: 20, angle: (350 * Math.PI) / 180 })
    setBone(clip, 1, "Head", { x: 10, y: 20, angle: (10 * Math.PI) / 180 })

    const out = place(clip, 0.5)

    expect(Math.sin(out.angle)).toBeCloseTo(0, 10)
    expect(Math.cos(out.angle)).toBeCloseTo(1, 10)
    // and the opposite direction too
    const reverse = clipOf(2, 200)
    setBone(reverse, 0, "Head", { x: 10, y: 20, angle: (10 * Math.PI) / 180 })
    setBone(reverse, 1, "Head", { x: 10, y: 20, angle: (350 * Math.PI) / 180 })
    expect(Math.sin(place(reverse, 0.5).angle)).toBeCloseTo(0, 10)
  })

  it("blends a small turn linearly", () => {
    const clip = clipOf(2, 200)
    setBone(clip, 0, "Head", { x: 10, y: 20, angle: 0.2 })
    setBone(clip, 1, "Head", { x: 10, y: 20, angle: 0.6 })
    expect(place(clip, 0.5).angle).toBeCloseTo(0.4, 10)
  })

  it("leads the last baked frame of a loop into the first, so the loop has no seam", () => {
    const clip = clipOf(2, 200)
    setBone(clip, 0, "Head", { x: 10, y: 20 })
    setBone(clip, 1, "Head", { x: 50, y: 20 })

    // between frame 1 (x 50) and frame 0 (x 10): the middle is 30
    expect(place(clip, 1.5).x).toBeCloseTo(20, 10)
  })

  it("does not wrap a clip that plays once: the last frame stays", () => {
    const clip = clipOf(2, 200, false)
    setBone(clip, 0, "Head", { x: 10, y: 20 })
    setBone(clip, 1, "Head", { x: 50, y: 20 })

    expect(place(clip, 1.5).x).toBeCloseTo(40, 10)
  })

  it("places the weapon from the blended hand bone", () => {
    const clip = clipOf(2, 200)
    setBone(clip, 0, WEAPON_HAND, { x: 10, y: 20, angle: 0 })
    setBone(clip, 1, WEAPON_HAND, { x: 30, y: 20, angle: 0.4 })
    const art: WeaponArt = {
      handleX: 0.5,
      handleY: 0.5,
      angle: 0.1,
      heightPx: 128,
      dx: 0,
      dy: 0,
      flipX: false,
      opaque: { x0: 0, y0: 0, x1: 1, y1: 1 },
    }
    const out = blank()

    placeWeapon(rigOf(clip, 1), clip, 0.5, art, { x: 0, y: 0, rotation: 0, scaleMul: 1 }, 1, out)

    expect(out.x).toBeCloseTo(10, 10)
    expect(out.angle).toBeCloseTo(0.2 + 0.1, 10)
  })
})

describe("buildStillPose and the still placement (R19.11)", () => {
  // Idle frame 0: Body bone at (100, 200), angle 0.5, scale 2; Right_Arm bone at
  // (100 + R(0.5)(8 x 2, 0)), angle 0.5 + 0.3, scale 2. The arm's pose in the Body's frame is
  // (8, 0), angle 0.3, scale 1.
  const stillRig = (): { rig: HeroRigFile; walk: ClipData } => {
    const idle = clipOf(1, 600)
    const walk = clipOf(3, 400)
    const bodyAngle = 0.5
    for (const clip of [idle, walk]) {
      setBone(clip, 0, "Body", { x: 100, y: 200, angle: bodyAngle, scaleX: 2, scaleY: 2 })
    }
    setBone(idle, 0, "Right_Arm", {
      x: 100 + 16 * Math.cos(bodyAngle),
      y: 200 + 16 * Math.sin(bodyAngle),
      angle: bodyAngle + 0.3,
      scaleX: 2,
      scaleY: 2,
    })
    // The Walk clip: the Body moves and turns, the arm's own bone swings wildly
    for (let frame = 1; frame < 3; frame++) {
      setBone(walk, frame, "Body", {
        x: 100 + 10 * frame,
        y: 200 - 6 * frame,
        angle: 0.5 + 0.3 * frame,
        scaleX: 2,
        scaleY: 2,
      })
    }
    for (let frame = 0; frame < 3; frame++) {
      setBone(walk, frame, "Right_Arm", { x: 0, y: 0, angle: 2 * frame, scaleX: 5, scaleY: 5 })
    }
    const rig = rigOf(idle, 1)
    rig.clips.Walk = walk
    return { rig, walk }
  }

  it("holds the slot's pose in the Body's frame at Idle frame 0 (offset, angle, scale)", () => {
    const { rig } = stillRig()

    const still = buildStillPose(rig, "Right_Arm")

    expect(still.bodySlot).toBe(SLOTS.indexOf("Body"))
    expect(still.local.x).toBeCloseTo(8, 10)
    expect(still.local.y).toBeCloseTo(0, 10)
    expect(still.local.angle).toBeCloseTo(0.3, 10)
    expect(still.local.scaleX).toBeCloseTo(1, 10)
    expect(still.local.scaleY).toBeCloseTo(1, 10)
  })

  it("places the slot on the current Body bone with the still pose, ignoring its own bone", () => {
    const { rig, walk } = stillRig()
    const still = buildStillPose(rig, "Right_Arm")
    const arm = SLOTS.indexOf("Right_Arm")
    const out = blank()

    placeSlot(rig, walk, 2, arm, placementOf(), 1, 1, out, still)

    // Body bone in frame 2: (120, 188), angle 1.1, scale 2; arm at +R(1.1)(16, 0), angle 1.4
    expect(out.x).toBeCloseTo(120 + 16 * Math.cos(1.1) - rig.anchor.x, 10)
    expect(out.y).toBeCloseTo(188 + 16 * Math.sin(1.1) - rig.anchor.y, 10)
    expect(out.angle).toBeCloseTo(1.4, 10)
    expect(out.scaleX).toBeCloseTo(2, 10)
  })

  it("equals the arm's own bone at Idle frame 0 (the pose is taken from there)", () => {
    const { rig } = stillRig()
    const idle = rig.clips.Idle
    const still = buildStillPose(rig, "Right_Arm")
    const arm = SLOTS.indexOf("Right_Arm")
    const own = blank()
    const held = blank()

    placeSlot(rig, idle, 0, arm, placementOf({ x: 3, y: -2, angle: 0.1 }), 1, 1, own)
    placeSlot(rig, idle, 0, arm, placementOf({ x: 3, y: -2, angle: 0.1 }), 1, 1, held, still)

    expect(held.x).toBeCloseTo(own.x, 10)
    expect(held.y).toBeCloseTo(own.y, 10)
    expect(held.angle).toBeCloseTo(own.angle, 10)
    expect(held.scaleX).toBeCloseTo(own.scaleX, 10)
  })

  it("keeps the arm's alpha from its own timeline", () => {
    const { rig, walk } = stillRig()
    setBone(walk, 1, "Right_Arm", { x: 0, y: 0, alpha: 0.25 })
    const out = blank()

    placeSlot(
      rig,
      walk,
      1,
      SLOTS.indexOf("Right_Arm"),
      placementOf(),
      1,
      1,
      out,
      buildStillPose(rig, "Right_Arm")
    )

    expect(out.alpha).toBe(0.25)
  })

  it("places the weapon from the still hand and adds the swing on top", () => {
    const { rig, walk } = stillRig()
    // the holding hand is the Right_Hand in this fixture
    const handSlot = SLOTS.indexOf(WEAPON_HAND)
    for (const clip of [rig.clips.Idle, walk]) {
      setBone(clip, 0, WEAPON_HAND, {
        x: 100 + 16 * Math.cos(0.5),
        y: 200 + 16 * Math.sin(0.5),
        angle: 0.5 + 0.3,
        scaleX: 2,
        scaleY: 2,
      })
    }
    for (let frame = 1; frame < 3; frame++)
      setBone(walk, frame, WEAPON_HAND, { x: 0, y: 0, angle: 3, scaleX: 9, scaleY: 9 })
    const still = buildStillPose(rig, WEAPON_HAND)
    expect(handSlot).toBeGreaterThanOrEqual(0)
    const art: WeaponArt = {
      handleX: 0.5,
      handleY: 0.5,
      angle: 0.2,
      heightPx: 256,
      dx: 0,
      dy: 0,
      flipX: false,
      opaque: { x0: 0, y0: 0, x1: 1, y1: 1 },
    }
    const resting = blank()
    const swung = blank()

    placeWeapon(rig, walk, 2, art, { x: 0, y: 0, rotation: 0, scaleMul: 1 }, 1, resting, still)
    placeWeapon(rig, walk, 2, art, { x: 5, y: -3, rotation: 0.7, scaleMul: 1 }, 1, swung, still)

    // Body in frame 2: (120, 188), angle 1.1, scale 2; the hand's pose in it is (8, 0), angle 0.3
    expect(resting.x).toBeCloseTo(120 + 16 * Math.cos(1.1) - rig.anchor.x, 10)
    expect(resting.y).toBeCloseTo(188 + 16 * Math.sin(1.1) - rig.anchor.y, 10)
    expect(resting.angle).toBeCloseTo(1.4 + 0.2, 10)
    // the swing is added in full on the still hand
    expect(swung.x - resting.x).toBeCloseTo(5, 10)
    expect(swung.y - resting.y).toBeCloseTo(-3, 10)
    expect(swung.angle - resting.angle).toBeCloseTo(0.7, 10)
  })
})

// feature 017: T056 second re-check, R19.12 (T062): the weapon arm's adjustable pose on top of the
// still pose. The arm turns about its own bone origin and moves in the Body bone's frame; the hand
// (with the weapon) follows it rigidly.
describe("the weapon arm pose (R19.12)", () => {
  const ZERO: WeaponArmPose = { dx: 0, dy: 0, angle: 0 }
  // Body bone (100, 200), angle 0.5, scale 2, at Idle frame 0 and in a Walk frame that moved and
  // turned it. The arm and the hand sit in the Body's frame at (8, 0) and (14, 0) (in local units,
  // before the body's scale), with angles 0.3 and 0.1. runPxPerUnit 0.5: 1 game px = 2 rig units.
  const armRig = (): { rig: HeroRigFile; walk: ClipData } => {
    const idle = clipOf(1, 600)
    const walk = clipOf(2, 400)
    const bodyAngle = 0.5
    for (const clip of [idle, walk]) {
      setBone(clip, 0, "Body", { x: 100, y: 200, angle: bodyAngle, scaleX: 2, scaleY: 2 })
    }
    const along = (local: number): { x: number; y: number } => ({
      x: 100 + 2 * local * Math.cos(bodyAngle),
      y: 200 + 2 * local * Math.sin(bodyAngle),
    })
    setBone(idle, 0, WEAPON_ARM, { ...along(8), angle: bodyAngle + 0.3, scaleX: 2, scaleY: 2 })
    setBone(idle, 0, WEAPON_HAND, { ...along(14), angle: bodyAngle + 0.1, scaleX: 2, scaleY: 2 })
    // The Walk clip: the Body moves and turns, the arm and the hand swing wildly on their own
    setBone(walk, 1, "Body", { x: 120, y: 188, angle: 1.1, scaleX: 2, scaleY: 2 })
    setBone(walk, 1, WEAPON_ARM, { x: 0, y: 0, angle: 3, scaleX: 5, scaleY: 5 })
    setBone(walk, 1, WEAPON_HAND, { x: 0, y: 0, angle: 4, scaleX: 5, scaleY: 5 })
    const rig = rigOf(idle, 0.5)
    rig.clips.Walk = walk
    return { rig, walk }
  }

  it("with all zero gives exactly today's still poses of the arm and the hand", () => {
    const { rig } = armRig()

    const still = buildWeaponStill(rig, ZERO)

    expect(still.arm.local).toEqual(buildStillPose(rig, WEAPON_ARM).local)
    expect(still.hand.local).toEqual(buildStillPose(rig, WEAPON_HAND).local)
    expect(still.arm.bodySlot).toBe(SLOTS.indexOf("Body"))
    expect(still.hand.bodySlot).toBe(SLOTS.indexOf("Body"))
  })

  it("moves the arm by (dx, dy) game px in the Body's frame and turns it by the angle", () => {
    const { rig } = armRig()

    // 2 and -1 game px = 4 and -2 rig units = 2 and -1 local units (the body's scale is 2)
    const still = buildWeaponStill(rig, { dx: 2, dy: -1, angle: 0 })

    expect(still.arm.local.x).toBeCloseTo(8 + 2, 10)
    expect(still.arm.local.y).toBeCloseTo(0 - 1, 10)
    expect(still.arm.local.angle).toBeCloseTo(0.3, 10)
    // the hand moves with it, unturned
    expect(still.hand.local.x).toBeCloseTo(14 + 2, 10)
    expect(still.hand.local.y).toBeCloseTo(0 - 1, 10)
    expect(still.hand.local.angle).toBeCloseTo(0.1, 10)
  })

  it("turns the arm about its own bone origin and the hand rigidly about the same point", () => {
    const { rig } = armRig()

    const still = buildWeaponStill(rig, { dx: 0, dy: 0, angle: Math.PI / 2 })

    // the arm stays where its bone origin is and turns
    expect(still.arm.local.x).toBeCloseTo(8, 10)
    expect(still.arm.local.y).toBeCloseTo(0, 10)
    expect(still.arm.local.angle).toBeCloseTo(0.3 + Math.PI / 2, 10)
    // the hand was 6 along the arm's x axis (clockwise on screen, y down): now 6 down
    expect(still.hand.local.x).toBeCloseTo(8, 10)
    expect(still.hand.local.y).toBeCloseTo(6, 10)
    expect(still.hand.local.angle).toBeCloseTo(0.1 + Math.PI / 2, 10)
  })

  it("combines the turn with the offset: rotate about the arm's origin, then move", () => {
    const { rig } = armRig()

    const still = buildWeaponStill(rig, { dx: 2, dy: -1, angle: Math.PI / 2 })

    expect(still.hand.local.x).toBeCloseTo(8 + 2, 10)
    expect(still.hand.local.y).toBeCloseTo(6 - 1, 10)
    expect(still.arm.local.x).toBeCloseTo(8 + 2, 10)
  })

  it("keeps the hand and the weapon rigid with the arm on screen, in a moving Body frame", () => {
    const { rig, walk } = armRig()
    const flat = buildWeaponStill(rig, ZERO)
    const posed = buildWeaponStill(rig, { dx: 3, dy: 2, angle: 0.7 })
    const armSlot = SLOTS.indexOf(WEAPON_ARM)
    const handSlot = SLOTS.indexOf(WEAPON_HAND)
    const place = (still: typeof flat, slot: number): PartTransform => {
      const out = blank()
      placeSlot(
        rig,
        walk,
        1,
        slot,
        placementOf(),
        1,
        1,
        out,
        slot === armSlot ? still.arm : still.hand
      )
      return { ...out }
    }

    const armFlat = place(flat, armSlot)
    const handFlat = place(flat, handSlot)
    const armPosed = place(posed, armSlot)
    const handPosed = place(posed, handSlot)

    // the hand keeps its distance from the arm's origin and its angle relative to the arm
    expect(Math.hypot(handPosed.x - armPosed.x, handPosed.y - armPosed.y)).toBeCloseTo(
      Math.hypot(handFlat.x - armFlat.x, handFlat.y - armFlat.y),
      8
    )
    expect(handPosed.angle - armPosed.angle).toBeCloseTo(handFlat.angle - armFlat.angle, 10)
    // and the arm itself turned by 0.7 rad
    expect(armPosed.angle - armFlat.angle).toBeCloseTo(0.7, 10)
  })

  it("places the weapon from the adjusted hand (the weapon follows the hand)", () => {
    const { rig, walk } = armRig()
    const art: WeaponArt = {
      handleX: 0.5,
      handleY: 0.5,
      angle: 0.2,
      heightPx: 256,
      dx: 0,
      dy: 0,
      flipX: false,
      opaque: { x0: 0, y0: 0, x1: 1, y1: 1 },
    }
    const posed = buildWeaponStill(rig, { dx: 0, dy: 0, angle: Math.PI / 2 })
    const weapon = blank()
    const hand = blank()

    placeWeapon(
      rig,
      walk,
      1,
      art,
      { x: 0, y: 0, rotation: 0, scaleMul: 1 },
      0.5,
      weapon,
      posed.hand
    )
    placeSlot(rig, walk, 1, SLOTS.indexOf(WEAPON_HAND), placementOf(), 0.5, 1, hand, posed.hand)

    expect(weapon.x).toBeCloseTo(hand.x, 10)
    expect(weapon.y).toBeCloseTo(hand.y, 10)
    expect(weapon.angle).toBeCloseTo(hand.angle + 0.2, 10)
  })

  it("setArmPose rewrites the same objects (no allocation) and zero restores the exact pose", () => {
    const { rig } = armRig()
    const still = buildWeaponStill(rig, ZERO)
    const { arm, hand } = still
    const armLocal = still.arm.local
    const handLocal = still.hand.local
    const flatArm = { ...armLocal }
    const flatHand = { ...handLocal }

    setArmPose(rig, still, { dx: 3, dy: 1, angle: 0.4 })
    expect(still.hand.local.x).not.toBeCloseTo(flatHand.x, 3)
    setArmPose(rig, still, ZERO)

    expect(still.arm).toBe(arm)
    expect(still.hand).toBe(hand)
    expect(still.arm.local).toBe(armLocal)
    expect(still.hand.local).toBe(handLocal)
    expect(still.arm.local).toEqual(flatArm)
    expect(still.hand.local).toEqual(flatHand)
  })

  it("leaves the base poses alone, so a second pose starts from the Idle pose, not the last one", () => {
    const { rig } = armRig()
    const still = buildWeaponStill(rig, ZERO)

    setArmPose(rig, still, { dx: 3, dy: 1, angle: 0.4 })
    const once = { ...still.hand.local }
    setArmPose(rig, still, { dx: 3, dy: 1, angle: 0.4 })

    expect(still.hand.local).toEqual(once)
  })
})

describe("asset URLs", () => {
  it("names the atlas, the rig files and the Phaser keys", () => {
    expect(HERO_ART_URLS.runAtlasImage).toBeTruthy()
    expect(HERO_ART_URLS.runAtlasJson).toBeTruthy()
    expect(HERO_ART_URLS.lobbyAtlasImage).toBeTruthy()
    expect(HERO_ART_URLS.lobbyAtlasJson).toBeTruthy()
    for (const hero of ["warrior", "archer", "mage"] as const) {
      expect(HERO_ART_URLS.rigs[hero]).toBeTruthy()
    }
    expect(RUN_ATLAS_KEY).toBe("hero_run")
    expect(rigJsonKey("warrior")).toBe("hero_rig_warrior")
  })
})
