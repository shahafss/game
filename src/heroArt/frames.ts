// Shared frame lookup for the hero art (feature 017, contracts/hero-art-module.md; art source
// change, research R19.2, R19.4, R19.6). Pure: used by the Phaser run and by the Vue lobby. The
// place* functions write into a caller-owned object and never allocate (Constitution V).

import type {
  BoneFrame,
  ClipData,
  Facing,
  HeroRigFile,
  PartPlacement,
  PartTransform,
  RigSlot,
  SwingOffset,
  WeaponArmPose,
  WeaponArt,
} from "@/types/heroArt"
import { WEAPON_ARM, WEAPON_HAND, WEAPON_IMAGE_PX } from "@/data/heroArt.config"
import { composePart } from "./compose"

// The hero faces the horizontal movement once |vx| reaches this share of the speed.
export const FACING_DEAD_ZONE = 0.2

// Keeps `previous` unless |vx| >= FACING_DEAD_ZONE x hypot(vx, vy), then returns sign(vx). Pure
// up or down movement and (0, 0) keep `previous` (the art faces right, mirrored for -1).
export function pickFacing(previous: Facing, vx: number, vy: number): Facing {
  if (vx === 0) return previous
  if (Math.abs(vx) >= FACING_DEAD_ZONE * Math.hypot(vx, vy)) return vx > 0 ? 1 : -1
  return previous
}

// Frame index of a clip at `timeMs`. Looping clips wrap: floor(t / duration x frames) mod frames.
// A clip that plays once (Died) has its last frame at the end pose: min(frames - 1,
// floor(t / duration x (frames - 1))), clamped at both ends.
export function frameAt(clip: ClipData, timeMs: number): number {
  if (clip.loop) {
    const index = Math.floor((timeMs * clip.frames) / clip.durationMs)
    return ((index % clip.frames) + clip.frames) % clip.frames
  }
  const index = Math.floor((timeMs * (clip.frames - 1)) / clip.durationMs)
  return Math.min(Math.max(index, 0), clip.frames - 1)
}

export function clipDurationMs(clip: ClipData): number {
  return clip.durationMs
}

// The bone frame handed to composePart, filled per call (composePart reads it synchronously, so one
// module-level object is safe and placeSlot builds no object per call).
const BONE_SCRATCH: BoneFrame = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1 }
const STILL_SCRATCH: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
const FULL_TURN = Math.PI * 2

// The index of the frame after `frame`: looping clips wrap to frame 0 (the last baked frame leads
// into the first), a clip that plays once stays on its last frame.
function nextFrameOf(clip: ClipData, frame: number): number {
  const next = frame + 1
  if (next < clip.frames) return next
  return clip.loop ? 0 : clip.frames - 1
}

// Position along a clip: the frame index, with the share of the way to the next baked frame as its
// fraction. Looping clips wrap. The Character screen draws at these in-between positions, so the
// idle is smooth at any display rate (research R19.11); the run only ever uses whole frames.
export function framePositionAt(clip: ClipData, timeMs: number): number {
  if (clip.loop) {
    const position = (timeMs * clip.frames) / clip.durationMs
    return ((position % clip.frames) + clip.frames) % clip.frames
  }
  // A clip that plays once ends on its last frame at its duration (as frameAt)
  const position = (timeMs * (clip.frames - 1)) / clip.durationMs
  return Math.min(Math.max(position, 0), clip.frames - 1)
}

// Writes the bone frame of `slot` at `framePosition` into BONE_SCRATCH and returns the slot's
// alpha there. A whole position reads the baked frame; a fractional one blends the two baked
// frames around it: x, y, scales and alpha linearly, the angle along the shortest arc.
function readBoneFrame(
  clip: ClipData,
  slotCount: number,
  framePosition: number,
  slot: number
): number {
  const base = Math.floor(framePosition)
  const index = base * slotCount + slot
  const share = framePosition - base
  const bone = BONE_SCRATCH
  if (share === 0) {
    bone.x = clip.x[index]
    bone.y = clip.y[index]
    bone.angle = clip.angle[index]
    bone.scaleX = clip.scaleX[index]
    bone.scaleY = clip.scaleY[index]
    return clip.alpha[index]
  }
  const nextIndex = nextFrameOf(clip, base) * slotCount + slot
  bone.x = clip.x[index] + (clip.x[nextIndex] - clip.x[index]) * share
  bone.y = clip.y[index] + (clip.y[nextIndex] - clip.y[index]) * share
  let turn = clip.angle[nextIndex] - clip.angle[index]
  turn -= FULL_TURN * Math.round(turn / FULL_TURN)
  bone.angle = clip.angle[index] + turn * share
  bone.scaleX = clip.scaleX[index] + (clip.scaleX[nextIndex] - clip.scaleX[index]) * share
  bone.scaleY = clip.scaleY[index] + (clip.scaleY[nextIndex] - clip.scaleY[index]) * share
  return clip.alpha[index] + (clip.alpha[nextIndex] - clip.alpha[index]) * share
}

// A slot's pose in the Body bone's frame at Idle frame 0 (research R19.11): the holding hand and
// its arm keep it while the hero walks, so they move with the body's bob but not with the arm
// swing. `local` is a bone-in-bone offset (no pivot or canvas) composed with the Body bone by
// composePart, the same maths as a part in its bone.
export interface StillPose {
  bodySlot: number
  local: PartPlacement
}

// Builds the still pose of `slotName` from the rig's Idle frame 0. Allocates: call it in a
// constructor, never per frame.
export function buildStillPose(rigFile: HeroRigFile, slotName: RigSlot): StillPose {
  const bodySlot = rigFile.slots.indexOf("Body")
  const slot = rigFile.slots.indexOf(slotName)
  if (bodySlot < 0 || slot < 0) throw new Error(`The rig has no Body or ${slotName} slot`)
  // Idle frame 0: the arrays' index is the slot index
  const idle = rigFile.clips.Idle
  const bodyAngle = idle.angle[bodySlot]
  const bodyScaleX = idle.scaleX[bodySlot]
  const bodyScaleY = idle.scaleY[bodySlot]
  const offsetX = idle.x[slot] - idle.x[bodySlot]
  const offsetY = idle.y[slot] - idle.y[bodySlot]
  const cosine = Math.cos(-bodyAngle)
  const sine = Math.sin(-bodyAngle)
  const mirrored = bodyScaleX * bodyScaleY < 0
  return {
    bodySlot,
    local: {
      x: (offsetX * cosine - offsetY * sine) / bodyScaleX,
      y: (offsetX * sine + offsetY * cosine) / bodyScaleY,
      angle: mirrored ? bodyAngle - idle.angle[slot] : idle.angle[slot] - bodyAngle,
      scaleX: idle.scaleX[slot] / bodyScaleX,
      scaleY: idle.scaleY[slot] / bodyScaleY,
      pivotX: 0,
      pivotY: 0,
      w: 0,
      h: 0,
    },
  }
}

// The still poses of the weapon arm and the holding hand (research R19.11, R19.12): the Idle-frame-0
// poses in the Body bone's frame (`armBase`, `handBase`, never written after the build) and the
// poses actually used (`arm`, `hand`: the base poses with the arm's adjustment applied).
export interface WeaponStill {
  arm: StillPose
  hand: StillPose
  armBase: StillPose
  handBase: StillPose
}

function copyStillPose(source: StillPose): StillPose {
  return { bodySlot: source.bodySlot, local: { ...source.local } }
}

// Builds the weapon arm's still poses for `pose` from the rig's Idle frame 0. Allocates: call it
// once per rig and weapon (a constructor, a cache), never per frame.
export function buildWeaponStill(rigFile: HeroRigFile, pose: WeaponArmPose): WeaponStill {
  const armBase = buildStillPose(rigFile, WEAPON_ARM)
  const handBase = buildStillPose(rigFile, WEAPON_HAND)
  const still: WeaponStill = {
    arm: copyStillPose(armBase),
    hand: copyStillPose(handBase),
    armBase,
    handBase,
  }
  setArmPose(rigFile, still, pose)
  return still
}

// Rewrites `still.arm` and `still.hand` from the base poses and `pose`, in place (no allocation):
// the arm turns by `pose.angle` about its own bone origin and moves by (dx, dy) game px, both in
// the Body bone's frame, and the hand takes the same turn about the arm's origin, so the two stay
// rigid. Call it when the weapon changes, not per frame. Maths of the unmirrored Body (the
// shipped rigs); the pose's lengths are converted with the rig's run scale and the Body's scale.
export function setArmPose(rigFile: HeroRigFile, still: WeaponStill, pose: WeaponArmPose): void {
  const arm = still.arm.local
  const hand = still.hand.local
  const armBase = still.armBase.local
  const handBase = still.handBase.local
  if (pose.dx === 0 && pose.dy === 0 && pose.angle === 0) {
    Object.assign(arm, armBase)
    Object.assign(hand, handBase)
    return
  }
  // The Idle frame 0 bone of the Body: its scale turns game px into the pose's local units
  const idle = rigFile.clips.Idle
  const bodySlot = still.armBase.bodySlot
  const shiftX = pose.dx / rigFile.runPxPerUnit / idle.scaleX[bodySlot]
  const shiftY = pose.dy / rigFile.runPxPerUnit / idle.scaleY[bodySlot]
  const cosine = Math.cos(pose.angle)
  const sine = Math.sin(pose.angle)
  // The hand's offset from the arm's origin, turned about it
  const reachX = handBase.x - armBase.x
  const reachY = handBase.y - armBase.y
  arm.x = armBase.x + shiftX
  arm.y = armBase.y + shiftY
  arm.angle = armBase.angle + pose.angle
  hand.x = armBase.x + reachX * cosine - reachY * sine + shiftX
  hand.y = armBase.y + reachX * sine + reachY * cosine + shiftY
  hand.angle = handBase.angle + pose.angle
}

// Loads the bone frame to place `slot` from into BONE_SCRATCH and returns its alpha: the slot's
// own bone frame, or, with `still`, the current Body bone frame composed with the still pose.
function loadPlacementBone(
  rigFile: HeroRigFile,
  clip: ClipData,
  framePosition: number,
  slot: number,
  still: StillPose | null
): number {
  const slotCount = rigFile.slots.length
  if (still === null) return readBoneFrame(clip, slotCount, framePosition, slot)
  const alpha = readBoneFrame(clip, slotCount, framePosition, slot)
  readBoneFrame(clip, slotCount, framePosition, still.bodySlot)
  composePart(BONE_SCRATCH, still.local, STILL_SCRATCH)
  BONE_SCRATCH.x = STILL_SCRATCH.x
  BONE_SCRATCH.y = STILL_SCRATCH.y
  BONE_SCRATCH.angle = STILL_SCRATCH.angle
  BONE_SCRATCH.scaleX = STILL_SCRATCH.scaleX
  BONE_SCRATCH.scaleY = STILL_SCRATCH.scaleY
  return alpha
}

// Writes the screen transform of slot `slot`'s pivot point at `frame` into `out`:
// composePart(bone frame, placement), then position = (rig - anchor) x pxPerUnit, scale x
// drawScale, angle as composed, alpha from the clip. The written position is the placement's
// pivot point (the image's top-left corner for these packs): callers use the pivot as the sprite
// origin or the draw anchor (research R19.2). `frame` may be fractional (the Character screen
// blends the two baked frames around it). With `still`, the slot keeps its Idle-frame-0 pose in
// the Body bone's frame instead of its own bone's motion (research R19.11).
export function placeSlot(
  rigFile: HeroRigFile,
  clip: ClipData,
  frame: number,
  slot: number,
  placement: PartPlacement,
  pxPerUnit: number,
  drawScale: number,
  out: PartTransform,
  still: StillPose | null = null
): void {
  const alpha = loadPlacementBone(rigFile, clip, frame, slot, still)
  composePart(BONE_SCRATCH, placement, out)
  out.x = (out.x - rigFile.anchor.x) * pxPerUnit
  out.y = (out.y - rigFile.anchor.y) * pxPerUnit
  out.scaleX *= drawScale
  out.scaleY *= drawScale
  out.alpha = alpha
}

// Writes the screen transform of the weapon into `out` (research R19.6): the holding hand's bone
// frame (WEAPON_HAND), then the weapon art (offset rotated by the bone's angle, angle, size,
// flipX), then the swing (screen px). `dx`, `dy`, `heightPx` and the swing are game px of the
// run; they are multiplied by heroScale = pxPerUnit / runPxPerUnit (1 in the run). There is no
// direction or mirror here: the facing mirror is the parts container's scaleX. flipX mirrors the
// image and the swing's x and rotation, so the swing always follows the image. `frame` may be
// fractional and `still` is the holding hand's still pose, as in placeSlot: the swing is added
// whatever the pose, so an attack always plays in full.
export function placeWeapon(
  rigFile: HeroRigFile,
  clip: ClipData,
  frame: number,
  art: WeaponArt,
  swing: SwingOffset,
  pxPerUnit: number,
  out: PartTransform,
  still: StillPose | null = null
): void {
  const handSlot = rigFile.slots.indexOf(WEAPON_HAND)
  if (handSlot < 0) throw new Error(`The rig has no holding hand slot "${WEAPON_HAND}"`)
  const alpha = loadPlacementBone(rigFile, clip, frame, handSlot, still)
  const heroScale = pxPerUnit / rigFile.runPxPerUnit
  const swingSign = art.flipX ? -1 : 1
  const boneAngle = BONE_SCRATCH.angle
  const localX = art.dx * heroScale
  const localY = art.dy * heroScale
  const cosine = Math.cos(boneAngle)
  const sine = Math.sin(boneAngle)
  out.x =
    (BONE_SCRATCH.x - rigFile.anchor.x) * pxPerUnit +
    localX * cosine -
    localY * sine +
    swing.x * swingSign * heroScale
  out.y =
    (BONE_SCRATCH.y - rigFile.anchor.y) * pxPerUnit +
    localX * sine +
    localY * cosine +
    swing.y * heroScale
  out.angle = boneAngle + art.angle + swing.rotation * swingSign
  const scale = (art.heightPx / WEAPON_IMAGE_PX) * heroScale * swing.scaleMul
  out.scaleX = art.flipX ? -scale : scale
  out.scaleY = scale
  out.alpha = alpha
}

// Writes the position of the image point (u, v) of the weapon (0-1, y from the top) into `out`, in
// the frame the weapon's transform is in (feature 018, research R4). `transform` is the weapon's
// drawn transform (position, angle in radians, scale incl. a negative scaleX for flipX); the
// sprite origin is the handle point. Allocates nothing.
export function weaponImagePointToParts(
  transform: Pick<PartTransform, "x" | "y" | "angle" | "scaleX" | "scaleY">,
  art: Pick<WeaponArt, "handleX" | "handleY">,
  u: number,
  v: number,
  out: { x: number; y: number }
): void {
  const localX = (u - art.handleX) * WEAPON_IMAGE_PX * transform.scaleX
  const localY = (v - art.handleY) * WEAPON_IMAGE_PX * transform.scaleY
  const cosine = Math.cos(transform.angle)
  const sine = Math.sin(transform.angle)
  out.x = transform.x + localX * cosine - localY * sine
  out.y = transform.y + localX * sine + localY * cosine
}
