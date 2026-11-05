// The bake (feature 017; art source change, research R19.2, R19.4, R19.5): samples a hero's base
// character at 15 fps into the columnar HeroRigFile table of bone frames, reads every
// character's per-image placements (parts.json), and computes the anchor, bounds and heights.
// Pure: the images enter through the PackImages interface.

import type {
  BoneFrame,
  CharacterId,
  ClipData,
  HeroClip,
  HeroId,
  HeroRigFile,
  PackId,
  PartPlacement,
  PartTransform,
  RigBounds,
  RigSlot,
} from "../../src/types/heroArt.ts"
import { composePart } from "../../src/heroArt/compose.ts"
import {
  BAKE_FPS,
  CLIP_ANIMATIONS,
  HERO_SCREEN_HEIGHT_PX,
  PART_TIMELINES,
  SLOTS,
  SKILL_CLIPS_OF_HERO,
  clipsOf,
  slotsOf,
} from "./config.ts"
import type { ScmlEntity } from "./scml.ts"
import { sampleAnimation } from "./spriter.ts"
import type { SampledObject, ScreenTransform } from "./spriter.ts"

// Opaque pixel extents of an image, in the image's own pixels (top-left origin).
export interface TrimBox {
  x: number
  y: number
  w: number
  h: number
}

export interface PackImages {
  // The trimmed extents of a character's image in a slot (the union of the three faces for
  // Face), or null when the character draws nothing there
  slotTrim(character: CharacterId, slot: RigSlot): TrimBox | null
}

// A character's placements: parts.json holds one of these per character.
export type CharacterPlacements = Partial<Record<RigSlot, PartPlacement>>
export type PartsInput = Partial<Record<CharacterId, CharacterPlacements>>

export interface HeroBakeInput {
  heroId: HeroId
  pack: PackId
  // The character whose rig gives the animations
  baseLook: CharacterId
  entity: ScmlEntity
}

// The composition self-check (R19.2, plan review C3): on the unrounded bone frames the composed
// part must equal the sampled object within 0.01 units / 0.001 rad; the stored (rounded) frames
// are checked against the same sample with the tolerance the rounding allows (angles and scales
// at 4 decimals, part offsets up to ~600 units).
export const COMPOSE_TOLERANCE = {
  unrounded: { units: 0.01, radians: 0.001 },
  stored: { units: 0.1, radians: 0.0002 },
} as const

// Placements must be the same in every sampled pose.
const PLACEMENT_TOLERANCE = { units: 0.01, radians: 0.001, scale: 0.0001, pivot: 1e-6 }

const TWO_PI = 2 * Math.PI
const IDENTITY_BONE: BoneFrame = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1 }

// ---------------------------------------------------------------- rounding and angles

function round(value: number, decimals: number, what: string): number {
  if (!Number.isFinite(value)) throw new Error(`Bake produced a non-finite ${what}: ${value}`)
  const factor = 10 ** decimals
  const rounded = Math.round(value * factor) / factor
  // Never write -0
  return rounded === 0 ? 0 : rounded
}

// Wraps an angle into [-pi, pi].
function wrapAngle(angle: number): number {
  return angle - TWO_PI * Math.round(angle / TWO_PI)
}

function required<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null) throw new Error(`Bake bug: missing ${what}`)
  return value
}

// ---------------------------------------------------------------- frames of a clip

function frameCount(durationMs: number, loop: boolean): number {
  const base = Math.ceil((durationMs * BAKE_FPS) / 1000 - 1e-9)
  // A clip that plays once gets one more frame: its last frame is the end pose
  return loop ? base : base + 1
}

// Looping clips: frame i at i x duration / frames. Died: frame i at i x duration / (frames - 1).
function frameTime(index: number, frames: number, durationMs: number, loop: boolean): number {
  return loop ? (index * durationMs) / frames : (index * durationMs) / (frames - 1)
}

// ---------------------------------------------------------------- slot samples

interface SlotSample {
  slot: RigSlot
  object: SampledObject
  // The parent bone's world transform (the bone frame), identity without a parent bone
  bone: BoneFrame
  local: ScreenTransform
}

// The part objects of one sample, by slot. Every timeline outside the whitelist is ignored.
function slotSamples(
  entity: ScmlEntity,
  animationName: string,
  timeMs: number,
  loop: boolean,
  where: string
): SlotSample[] {
  const found = new Map<RigSlot, SlotSample>()
  for (const object of sampleAnimation(entity, animationName, timeMs, { loop })) {
    if (!Object.hasOwn(PART_TIMELINES, object.timeline)) continue
    const slot = PART_TIMELINES[object.timeline]
    if (found.has(slot)) throw new Error(`${where}: two objects feed the ${slot} slot`)
    const bone: BoneFrame = object.parent
      ? {
          x: object.parent.x,
          y: object.parent.y,
          angle: object.parent.angle,
          scaleX: object.parent.scaleX,
          scaleY: object.parent.scaleY,
        }
      : IDENTITY_BONE
    found.set(slot, { slot, object, bone, local: object.local })
  }
  // Back to front by z (sampleAnimation sorts by z already)
  return [...found.values()]
}

function placementOf(sample: SlotSample): PartPlacement {
  return {
    x: sample.local.x,
    y: sample.local.y,
    angle: wrapAngle(sample.local.angle),
    scaleX: sample.local.scaleX,
    scaleY: sample.local.scaleY,
    // Spriter counts the pivot from the bottom; the screen convention from the top
    pivotX: sample.object.pivotX,
    pivotY: 1 - sample.object.pivotY,
    w: sample.object.file.width,
    h: sample.object.file.height,
  }
}

function roundedPlacement(placement: PartPlacement, where: string): PartPlacement {
  return {
    x: round(placement.x, 2, `${where} x`),
    y: round(placement.y, 2, `${where} y`),
    angle: round(placement.angle, 4, `${where} angle`),
    scaleX: round(placement.scaleX, 4, `${where} scaleX`),
    scaleY: round(placement.scaleY, 4, `${where} scaleY`),
    pivotX: round(placement.pivotX, 4, `${where} pivotX`),
    pivotY: round(placement.pivotY, 4, `${where} pivotY`),
    w: placement.w,
    h: placement.h,
  }
}

// ---------------------------------------------------------------- placements (parts.json)

function sampleTimes(
  entity: ScmlEntity,
  animationName: string,
  loop: boolean
): { times: number[]; length: number } {
  const animation = entity.animations.find((candidate) => candidate.name === animationName)
  if (!animation) throw new Error(`animation "${animationName}" is missing in the rig`)
  const frames = frameCount(animation.length, loop)
  const times = new Set<number>()
  for (let index = 0; index < frames; index++) {
    times.add(frameTime(index, frames, animation.length, loop))
  }
  // Every key time too, so a move in one key cannot hide between two frames
  for (const timeline of animation.timelines) {
    for (const key of timeline.keys) if (key.time < animation.length) times.add(key.time)
  }
  return { times: [...times].sort((left, right) => left - right), length: animation.length }
}

// A character's placements, unrounded, from Idle key 0.
function extractPlacements(entity: ScmlEntity, where: string): CharacterPlacements {
  const placements: CharacterPlacements = {}
  for (const sample of slotSamples(entity, CLIP_ANIMATIONS.Idle.animation, 0, true, where)) {
    placements[sample.slot] = placementOf(sample)
  }
  return placements
}

function differs(left: PartPlacement, right: PartPlacement): string | null {
  const tolerance = PLACEMENT_TOLERANCE
  if (Math.hypot(left.x - right.x, left.y - right.y) > tolerance.units) return "position"
  if (Math.abs(wrapAngle(left.angle - right.angle)) > tolerance.radians) return "angle"
  if (
    Math.abs(left.scaleX - right.scaleX) > tolerance.scale ||
    Math.abs(left.scaleY - right.scaleY) > tolerance.scale
  ) {
    return "scale"
  }
  if (
    Math.abs(left.pivotX - right.pivotX) > tolerance.pivot ||
    Math.abs(left.pivotY - right.pivotY) > tolerance.pivot
  ) {
    return "pivot"
  }
  if (left.w !== right.w || left.h !== right.h) return "canvas size"
  return null
}

/**
 * One character's placements (parts.json entry): the position, angle, scale, pivot and canvas of
 * each part image inside its bone, read at Idle key 0 and checked constant in every clip the
 * character's rig has (R19.1: all motion is in the bones). A slot whose object moves relative to
 * its bone fails the bake, naming the character and the slot.
 */
export function bakePlacements(character: CharacterId, entity: ScmlEntity): CharacterPlacements {
  const where = character
  const reference = extractPlacements(entity, where)
  // Only the slots of slotsOf(character) are checked (the bare characters give only some slots, R19.10, R19.13)
  const usedSlots = new Set<RigSlot>(slotsOf(character))
  for (const clip of clipsOf(character)) {
    const definition = CLIP_ANIMATIONS[clip]
    const { times } = sampleTimes(entity, definition.animation, definition.loop)
    for (const time of times) {
      const label = `${character} ${definition.animation} at ${time.toFixed(1)} ms`
      for (const sample of slotSamples(
        entity,
        definition.animation,
        time,
        definition.loop,
        label
      )) {
        if (!usedSlots.has(sample.slot)) continue
        const expected = reference[sample.slot]
        if (!expected) {
          throw new Error(`${label}: ${sample.slot} is not in Idle, so it has no placement`)
        }
        const mismatch = differs(placementOf(sample), expected)
        if (mismatch) {
          throw new Error(
            `${label}: the ${sample.slot} part moves in its bone (${mismatch} differs from Idle key 0), so one placement cannot describe ${character} ${sample.slot}`
          )
        }
      }
    }
  }
  const stored: CharacterPlacements = {}
  for (const slot of slotsOf(character)) {
    const placement = reference[slot]
    if (placement) stored[slot] = roundedPlacement(placement, `${character} ${slot}`)
  }
  return stored
}

/** parts.json: the placements of every given character. */
export function bakeParts(entities: Partial<Record<CharacterId, ScmlEntity>>): PartsInput {
  const parts: PartsInput = {}
  for (const character of Object.keys(entities).sort() as CharacterId[]) {
    parts[character] = bakePlacements(character, required(entities[character], character))
  }
  return parts
}

// ---------------------------------------------------------------- composition check

/**
 * Throws, naming `where`, when the part composed from `bone` and `placement` is not the sampled
 * object `expected` within the tolerance.
 */
export function checkComposition(
  where: string,
  bone: BoneFrame,
  placement: PartPlacement,
  expected: Omit<PartTransform, "alpha"> & { alpha?: number },
  tolerance: { units: number; radians: number }
): void {
  const composed: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
  composePart(bone, placement, composed)
  const offset = Math.hypot(composed.x - expected.x, composed.y - expected.y)
  const turned = Math.abs(wrapAngle(composed.angle - expected.angle))
  const scaled = Math.max(
    Math.abs(composed.scaleX - expected.scaleX),
    Math.abs(composed.scaleY - expected.scaleY)
  )
  if (offset > tolerance.units || turned > tolerance.radians || scaled > 0.001) {
    throw new Error(
      `${where}: composing the bone frame with the placement misses the sampled part by ${offset.toFixed(4)} units, ${turned.toFixed(6)} rad, scale ${scaled.toFixed(5)} (allowed ${tolerance.units} units, ${tolerance.radians} rad)`
    )
  }
}

// ---------------------------------------------------------------- bounds

class BoundsAccumulator {
  minX = Infinity
  minY = Infinity
  maxX = -Infinity
  maxY = -Infinity

  addBox(transform: PartTransform, placement: PartPlacement, trim: TrimBox): void {
    const cosine = Math.cos(transform.angle)
    const sine = Math.sin(transform.angle)
    const pivotPxX = placement.pivotX * placement.w
    const pivotPxY = placement.pivotY * placement.h
    for (const [cornerX, cornerY] of [
      [trim.x, trim.y],
      [trim.x + trim.w, trim.y],
      [trim.x, trim.y + trim.h],
      [trim.x + trim.w, trim.y + trim.h],
    ]) {
      const localX = (cornerX - pivotPxX) * transform.scaleX
      const localY = (cornerY - pivotPxY) * transform.scaleY
      // Clockwise on screen (y down)
      const worldX = transform.x + localX * cosine - localY * sine
      const worldY = transform.y + localX * sine + localY * cosine
      this.minX = Math.min(this.minX, worldX)
      this.minY = Math.min(this.minY, worldY)
      this.maxX = Math.max(this.maxX, worldX)
      this.maxY = Math.max(this.maxY, worldY)
    }
  }

  toBounds(anchor: { x: number; y: number }): RigBounds {
    if (!Number.isFinite(this.minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 }
    return {
      minX: round(this.minX - anchor.x, 2, "bounds"),
      minY: round(this.minY - anchor.y, 2, "bounds"),
      maxX: round(this.maxX - anchor.x, 2, "bounds"),
      maxY: round(this.maxY - anchor.y, 2, "bounds"),
    }
  }
}

const ARMOR_BOUND_SLOTS: ReadonlySet<RigSlot> = new Set<RigSlot>(["Body", "Left_Arm", "Right_Arm"])

// ---------------------------------------------------------------- one clip

function bakeClip(
  input: HeroBakeInput,
  clip: HeroClip,
  ownPlacements: CharacterPlacements,
  storedPlacements: CharacterPlacements
): ClipData {
  const definition = CLIP_ANIMATIONS[clip]
  const where = `${input.baseLook} ${definition.animation}`
  const animation = input.entity.animations.find(
    (candidate) => candidate.name === definition.animation
  )
  if (!animation) {
    throw new Error(`${where}: animation "${definition.animation}" is missing in the rig`)
  }
  const frames = frameCount(animation.length, definition.loop)
  const slotCount = SLOTS.length
  const size = frames * slotCount
  const data: ClipData = {
    frames,
    durationMs: animation.length,
    loop: definition.loop,
    x: new Array<number>(size).fill(0),
    y: new Array<number>(size).fill(0),
    angle: new Array<number>(size).fill(0),
    scaleX: new Array<number>(size).fill(1),
    scaleY: new Array<number>(size).fill(1),
    alpha: new Array<number>(size).fill(0),
    order: new Array<number>(size).fill(-1),
    face: new Array<number>(frames).fill(0),
  }
  for (let frame = 0; frame < frames; frame++) {
    const time = frameTime(frame, frames, animation.length, definition.loop)
    const label = `${where} frame ${frame}`
    const samples = slotSamples(input.entity, definition.animation, time, definition.loop, label)
    // Draw order: rank by z among the part slots only (weapon objects do not count)
    const byZ = [...samples].sort((left, right) => left.object.z - right.object.z)
    byZ.forEach((sample, rank) => {
      const index = frame * slotCount + SLOTS.indexOf(sample.slot)
      const placementLabel = `${label} ${sample.slot}`
      const own = required(ownPlacements[sample.slot], `${placementLabel} placement`)
      const stored = storedPlacements[sample.slot]
      if (!stored) {
        throw new Error(`${placementLabel}: parts has no placement for ${input.baseLook}`)
      }
      const sampled = sample.object
      // 1. Unrounded: the composition is the sampler's maths
      checkComposition(placementLabel, sample.bone, own, sampled, COMPOSE_TOLERANCE.unrounded)
      // 2. Stored: round the bone frame as it is written, then compose with the shipped placement
      const bone: BoneFrame = {
        x: round(sample.bone.x, 2, `${placementLabel} x`),
        y: round(sample.bone.y, 2, `${placementLabel} y`),
        angle: round(wrapAngle(sample.bone.angle), 4, `${placementLabel} angle`),
        scaleX: round(sample.bone.scaleX, 4, `${placementLabel} scaleX`),
        scaleY: round(sample.bone.scaleY, 4, `${placementLabel} scaleY`),
      }
      checkComposition(
        `${placementLabel} (stored)`,
        bone,
        stored,
        sampled,
        COMPOSE_TOLERANCE.stored
      )
      data.x[index] = bone.x
      data.y[index] = bone.y
      data.angle[index] = bone.angle
      data.scaleX[index] = bone.scaleX
      data.scaleY[index] = bone.scaleY
      data.alpha[index] = round(sampled.alpha, 2, `${placementLabel} alpha`)
      data.order[index] = rank
      if (sample.slot === "Face") {
        const faceMatch = /^Face (\d+)\.png$/.exec(sampled.file.name)
        if (!faceMatch) throw new Error(`${placementLabel}: "${sampled.file.name}" is not a face`)
        data.face[frame] = Number(faceMatch[1])
      }
    })
  }
  return data
}

// ---------------------------------------------------------------- validation

function validateRig(rig: Omit<HeroRigFile, "runPxPerUnit">): void {
  for (const [name, clip] of Object.entries(rig.clips)) {
    const expected = clip.frames * rig.slots.length
    for (const field of ["x", "y", "angle", "scaleX", "scaleY", "alpha", "order"] as const) {
      if (clip[field].length !== expected) {
        throw new Error(`${name}: ${field} has ${clip[field].length} entries, expected ${expected}`)
      }
      if (clip[field].some((value) => !Number.isFinite(value))) {
        throw new Error(`${name}: ${field} contains a non-finite number`)
      }
    }
    if (clip.face.length !== clip.frames) throw new Error(`${name}: face length is wrong`)
    for (let frame = 0; frame < clip.frames; frame++) {
      const orders = clip.order
        .slice(frame * rig.slots.length, (frame + 1) * rig.slots.length)
        .filter((order) => order >= 0)
      if (new Set(orders).size !== orders.length) {
        throw new Error(`${name} frame ${frame}: draw orders are not unique`)
      }
    }
  }
  // Died, and the hero's own non-looping skill clips (feature 027), may play once; no other clip
  const allowedOnce = new Set<string>([
    "Died",
    ...SKILL_CLIPS_OF_HERO[rig.heroId].filter((clip) => !CLIP_ANIMATIONS[clip].loop),
  ])
  const nonLooping = Object.entries(rig.clips)
    .filter(([, clip]) => !clip.loop)
    .map(([name]) => name)
  if (!nonLooping.includes("Died") || nonLooping.some((name) => !allowedOnce.has(name))) {
    throw new Error(
      `Only Died and the hero's own skill clips may be non-looping, found: ${nonLooping.join(", ")}`
    )
  }
}

// ---------------------------------------------------------------- the hero

function bakeHeroTable(
  input: HeroBakeInput,
  parts: PartsInput,
  images: PackImages
): Omit<HeroRigFile, "runPxPerUnit"> {
  const stored = parts[input.baseLook]
  if (!stored) throw new Error(`parts has no placements for the base look ${input.baseLook}`)
  const own = extractPlacements(input.entity, input.baseLook)
  const clipNames = clipsOf(input.baseLook)
  const clips = {} as Record<HeroClip, ClipData>
  for (const clip of clipNames) clips[clip] = bakeClip(input, clip, own, stored)

  // Anchor: the centre of the Body canvas at Idle frame 0
  const slotCount = SLOTS.length
  const bodyIndex = SLOTS.indexOf("Body")
  const idle = clips.Idle
  if (idle.order[bodyIndex] < 0) {
    throw new Error(`${input.baseLook}: Idle has no Body, cannot place the anchor`)
  }
  const bodyPlacement = required(stored.Body, `${input.baseLook} Body placement`)
  const bodyWorld: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
  composePart(
    {
      x: idle.x[bodyIndex],
      y: idle.y[bodyIndex],
      angle: idle.angle[bodyIndex],
      scaleX: idle.scaleX[bodyIndex],
      scaleY: idle.scaleY[bodyIndex],
    },
    bodyPlacement,
    bodyWorld
  )
  const centreX = (0.5 - bodyPlacement.pivotX) * bodyPlacement.w * bodyWorld.scaleX
  const centreY = (0.5 - bodyPlacement.pivotY) * bodyPlacement.h * bodyWorld.scaleY
  const cosine = Math.cos(bodyWorld.angle)
  const sine = Math.sin(bodyWorld.angle)
  const anchor = {
    x: round(bodyWorld.x + centreX * cosine - centreY * sine, 2, "anchor x"),
    y: round(bodyWorld.y + centreX * sine + centreY * cosine, 2, "anchor y"),
  }

  // Boxes over every character's trimmed image per slot (any look can be worn)
  const everything = new BoundsAccumulator()
  const armor = new BoundsAccumulator()
  const idleBox = new BoundsAccumulator()
  const characters = Object.keys(parts) as CharacterId[]
  const scratch: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
  const bone: BoneFrame = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1 }
  for (const clipName of clipNames) {
    const clip = clips[clipName]
    const isIdle = clipName === "Idle" || clipName === "IdleBlinking"
    for (let frame = 0; frame < clip.frames; frame++) {
      SLOTS.forEach((slot, slotPosition) => {
        const index = frame * slotCount + slotPosition
        if (clip.order[index] < 0) return
        bone.x = clip.x[index]
        bone.y = clip.y[index]
        bone.angle = clip.angle[index]
        bone.scaleX = clip.scaleX[index]
        bone.scaleY = clip.scaleY[index]
        for (const character of characters) {
          const placement = parts[character]?.[slot]
          const trim = images.slotTrim(character, slot)
          if (!placement || !trim) continue
          composePart(bone, placement, scratch)
          everything.addBox(scratch, placement, trim)
          if (ARMOR_BOUND_SLOTS.has(slot)) armor.addBox(scratch, placement, trim)
          if (isIdle) idleBox.addBox(scratch, placement, trim)
        }
      })
    }
  }

  // heroHeight: the base look's trimmed Idle frame 0
  const height = new BoundsAccumulator()
  SLOTS.forEach((slot, slotPosition) => {
    if (idle.order[slotPosition] < 0) return
    const placement = stored[slot]
    const trim = images.slotTrim(input.baseLook, slot)
    if (!placement || !trim) return
    composePart(
      {
        x: idle.x[slotPosition],
        y: idle.y[slotPosition],
        angle: idle.angle[slotPosition],
        scaleX: idle.scaleX[slotPosition],
        scaleY: idle.scaleY[slotPosition],
      },
      placement,
      scratch
    )
    height.addBox(scratch, placement, trim)
  })
  if (!Number.isFinite(height.minY)) {
    throw new Error(`${input.baseLook}: no image extents, cannot measure the hero height`)
  }
  const heroHeight = round(height.maxY - height.minY, 2, "heroHeight")

  const table = {
    version: 3 as const,
    heroId: input.heroId,
    pack: input.pack,
    baseLook: input.baseLook,
    fps: 15 as const,
    anchor,
    bounds: everything.toBounds(anchor),
    armorBounds: armor.toBounds(anchor),
    idleBounds: idleBox.toBounds(anchor),
    heroHeight,
    slots: [...SLOTS],
    clips,
  }
  validateRig(table)
  return table
}

function withScale(table: Omit<HeroRigFile, "runPxPerUnit">, referenceHeight: number): HeroRigFile {
  // Stable key order: runPxPerUnit sits after heroHeight
  return {
    version: table.version,
    heroId: table.heroId,
    pack: table.pack,
    baseLook: table.baseLook,
    fps: table.fps,
    anchor: table.anchor,
    bounds: table.bounds,
    armorBounds: table.armorBounds,
    idleBounds: table.idleBounds,
    heroHeight: table.heroHeight,
    runPxPerUnit: round(HERO_SCREEN_HEIGHT_PX / referenceHeight, 6, "runPxPerUnit"),
    slots: table.slots,
    clips: table.clips,
  }
}

/**
 * One hero's rig file. `referenceHeight` is the largest base-look height of the three heroes
 * (runPxPerUnit = HERO_SCREEN_HEIGHT_PX / referenceHeight, the same in all three files).
 */
export function bakeHero(
  input: HeroBakeInput,
  parts: PartsInput,
  images: PackImages,
  referenceHeight: number
): HeroRigFile {
  return withScale(bakeHeroTable(input, parts, images), referenceHeight)
}

/** All heroes at once: the reference height is the largest hero height. */
export function bakeHeroes(
  inputs: readonly HeroBakeInput[],
  parts: PartsInput,
  images: PackImages
): Record<HeroId, HeroRigFile> {
  const tables = inputs.map((input) => bakeHeroTable(input, parts, images))
  const referenceHeight = Math.max(...tables.map((table) => table.heroHeight))
  const rigs = {} as Record<HeroId, HeroRigFile>
  for (const table of tables) rigs[table.heroId] = withScale(table, referenceHeight)
  return rigs
}
