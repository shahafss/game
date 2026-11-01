// Spriter sampler (feature 017, research R1/R2): evaluates one animation of a parsed .scml
// entity at a time. Pure maths, no IO.
//
// Spriter works in degrees, counter-clockwise, with y up. The output of sampleAnimation is in
// screen convention instead: y down, angles in radians, clockwise positive (Canvas and Phaser).

import type {
  Curve,
  ScmlAnimation,
  ScmlEntity,
  ScmlFile,
  ScmlMainlineKey,
  ScmlTimeline,
  ScmlTimelineKey,
} from "./scml.ts"

// A transform in screen convention: y down, angle in radians, clockwise positive.
export interface ScreenTransform {
  x: number
  y: number
  angle: number
  scaleX: number
  scaleY: number
  alpha: number
}

export interface SampledObject {
  timeline: string
  file: ScmlFile
  // World transform of the object's pivot, screen convention
  x: number
  y: number
  angle: number
  scaleX: number
  scaleY: number
  alpha: number
  // z_index from the mainline key (higher = drawn later)
  z: number
  // The pivot in Spriter convention (pivotY counts from the bottom): the object's own override,
  // else the file's. The bake converts it to the screen convention.
  pivotX: number
  pivotY: number
  // The ids of the mainline bone_refs above the object, direct parent first
  boneChain: number[]
  // The world transform of the object's parent bone (the "bone frame"), or null when the object
  // has no parent bone
  parent: ScreenTransform | null
  // The object's own transform inside its parent bone (its world transform when it has none)
  local: ScreenTransform
}

// A transform in Spriter space (degrees, counter-clockwise, y up).
interface Spatial {
  x: number
  y: number
  angle: number
  scaleX: number
  scaleY: number
  alpha: number
}

const DEG_TO_RAD = Math.PI / 180
const BEZIER_ITERATIONS = 60

function cubicBezier1d(p1: number, p2: number, s: number): number {
  const inverse = 1 - s
  return 3 * inverse * inverse * s * p1 + 3 * inverse * s * s * p2 + s * s * s
}

// Maps a time factor in 0..1 through the key's curve (Spriter's curve types). "instant" stays
// at 0 (the first key's value) until the next key.
export function applyCurve(curve: Curve, t: number): number {
  switch (curve.type) {
    case "instant":
      return 0
    case "linear":
      return t
    case "quadratic": {
      const inverse = 1 - t
      return 2 * inverse * t * curve.c1 + t * t
    }
    case "cubic": {
      const inverse = 1 - t
      return 3 * inverse * inverse * t * curve.c1 + 3 * inverse * t * t * curve.c2 + t * t * t
    }
    case "bezier": {
      // Control points (c1, c2) and (c3, c4); solve x(s) = t, return y(s)
      if (t <= 0) return 0
      if (t >= 1) return 1
      let low = 0
      let high = 1
      for (let iteration = 0; iteration < BEZIER_ITERATIONS; iteration++) {
        const middle = (low + high) / 2
        if (cubicBezier1d(curve.c1, curve.c3, middle) < t) low = middle
        else high = middle
      }
      return cubicBezier1d(curve.c2, curve.c4, (low + high) / 2)
    }
  }
}

function toScreen(spatial: Spatial): ScreenTransform {
  return {
    x: spatial.x,
    y: -spatial.y,
    angle: -spatial.angle * DEG_TO_RAD,
    scaleX: spatial.scaleX,
    scaleY: spatial.scaleY,
    alpha: spatial.alpha,
  }
}

function lerp(from: number, to: number, factor: number): number {
  return from + (to - from) * factor
}

function lerpAngle(from: number, to: number, spin: number, factor: number): number {
  if (spin === 0) return from
  let target = to
  if (spin > 0 && target < from) target += 360
  if (spin < 0 && target > from) target -= 360
  return lerp(from, target, factor)
}

function interpolateKeys(keyA: ScmlTimelineKey, keyB: ScmlTimelineKey, factor: number): Spatial {
  return {
    x: lerp(keyA.x, keyB.x, factor),
    y: lerp(keyA.y, keyB.y, factor),
    angle: lerpAngle(keyA.angle, keyB.angle, keyA.spin, factor),
    scaleX: lerp(keyA.scaleX, keyB.scaleX, factor),
    scaleY: lerp(keyA.scaleY, keyB.scaleY, factor),
    alpha: lerp(keyA.alpha, keyB.alpha, factor),
  }
}

// Spriter's child-in-parent rule: position scaled then rotated by the parent, angles add (they
// subtract when the parent is mirrored), scales multiply, alpha multiplies.
function composeSpatial(parent: Spatial, local: Spatial): Spatial {
  const scaledX = local.x * parent.scaleX
  const scaledY = local.y * parent.scaleY
  const radians = parent.angle * DEG_TO_RAD
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  const mirrored = parent.scaleX * parent.scaleY < 0
  return {
    x: parent.x + scaledX * cosine - scaledY * sine,
    y: parent.y + scaledX * sine + scaledY * cosine,
    angle: mirrored ? parent.angle - local.angle : parent.angle + local.angle,
    scaleX: parent.scaleX * local.scaleX,
    scaleY: parent.scaleY * local.scaleY,
    alpha: parent.alpha * local.alpha,
  }
}

// The last mainline key at or before the time, and the key after it (null when the clip does
// not loop and this is the last key).
function findMainlineKeys(
  animation: ScmlAnimation,
  timeMs: number
): { key: ScmlMainlineKey; next: ScmlMainlineKey | null; nextTime: number } {
  const keys = animation.mainlineKeys
  let index = 0
  for (let candidate = 0; candidate < keys.length; candidate++) {
    if (keys[candidate].time <= timeMs) index = candidate
  }
  const key = keys[index]
  if (index + 1 < keys.length) {
    return { key, next: keys[index + 1], nextTime: keys[index + 1].time }
  }
  if (!animation.looping) return { key, next: null, nextTime: key.time }
  // Wrap: back to key 0 at the end of the clip
  return { key, next: keys[0], nextTime: animation.length }
}

// The mainline key's curve remaps the time between it and the next mainline key before the
// timeline keys are looked up (as Spriter runtimes do).
function adjustedTime(
  animation: ScmlAnimation,
  timeMs: number
): { key: ScmlMainlineKey; at: number } {
  const { key, next, nextTime } = findMainlineKeys(animation, timeMs)
  if (!next || nextTime <= key.time) return { key, at: timeMs }
  const factor = Math.min(1, Math.max(0, (timeMs - key.time) / (nextTime - key.time)))
  return { key, at: key.time + applyCurve(key.curve, factor) * (nextTime - key.time) }
}

function sampleTimeline(
  timeline: ScmlTimeline,
  keyIndex: number,
  timeMs: number,
  animation: ScmlAnimation
): { spatial: Spatial; key: ScmlTimelineKey } {
  const keys = timeline.keys
  const keyA = keys[keyIndex]
  if (!keyA) {
    throw new Error(`Timeline "${timeline.name}" has no key ${keyIndex}`)
  }
  const isLast = keyIndex + 1 >= keys.length
  if (keys.length === 1 || (isLast && !animation.looping)) {
    return { spatial: interpolateKeys(keyA, keyA, 0), key: keyA }
  }
  const keyB = keys[(keyIndex + 1) % keys.length]
  const timeA = keyA.time
  let timeB = keyB.time
  // The pair wraps around the end of the clip
  if (timeB <= timeA) timeB += animation.length
  const now = timeMs < timeA ? timeMs + animation.length : timeMs
  const factor = Math.min(1, Math.max(0, (now - timeA) / (timeB - timeA)))
  return { spatial: interpolateKeys(keyA, keyB, applyCurve(keyA.curve, factor)), key: keyA }
}

export interface SampleOptions {
  // Replaces the file's looping flag (the bake passes false for Died)
  loop?: boolean
}

export function sampleAnimation(
  entity: ScmlEntity,
  animationName: string,
  timeMs: number,
  options: SampleOptions = {}
): SampledObject[] {
  const found = entity.animations.find((candidate) => candidate.name === animationName)
  if (!found) {
    throw new Error(`Animation "${animationName}" not found in entity "${entity.name}"`)
  }
  const animation =
    options.loop === undefined || options.loop === found.looping
      ? found
      : { ...found, looping: options.loop }
  if (animation.mainlineKeys.length === 0) {
    throw new Error(`Animation "${animationName}" has no mainline keys`)
  }

  const length = animation.length
  const wrapped = animation.looping
    ? ((timeMs % length) + length) % length
    : Math.min(Math.max(timeMs, 0), length)
  const mainline = adjustedTime(animation, wrapped)
  const timelineById = new Map<number, ScmlTimeline>()
  for (const timeline of animation.timelines) timelineById.set(timeline.id, timeline)

  // Bones in mainline order (parents come first)
  const boneWorld = new Map<number, Spatial>()
  const boneParent = new Map<number, number | null>()
  for (const ref of mainline.key.boneRefs) {
    const timeline = timelineById.get(ref.timeline)
    if (!timeline) throw new Error(`Bone ref ${ref.id} points at missing timeline ${ref.timeline}`)
    const { spatial } = sampleTimeline(timeline, ref.key, mainline.at, animation)
    let world = spatial
    if (ref.parent !== null) {
      const parentWorld = boneWorld.get(ref.parent)
      if (!parentWorld) throw new Error(`Bone ref ${ref.id} comes before its parent ${ref.parent}`)
      world = composeSpatial(parentWorld, spatial)
    }
    boneWorld.set(ref.id, world)
    boneParent.set(ref.id, ref.parent)
  }

  const objects = [...mainline.key.objectRefs].sort((left, right) => left.zIndex - right.zIndex)
  return objects.map((ref) => {
    const timeline = timelineById.get(ref.timeline)
    if (!timeline)
      throw new Error(`Object ref ${ref.id} points at missing timeline ${ref.timeline}`)
    const { spatial, key } = sampleTimeline(timeline, ref.key, mainline.at, animation)
    let world = spatial
    let parentFrame: ScreenTransform | null = null
    const boneChain: number[] = []
    if (ref.parent !== null) {
      const parentWorld = boneWorld.get(ref.parent)
      if (!parentWorld) throw new Error(`Object ref ${ref.id} has unknown parent ${ref.parent}`)
      parentFrame = toScreen(parentWorld)
      world = composeSpatial(parentWorld, spatial)
      let ancestor: number | null = ref.parent
      while (ancestor !== null) {
        boneChain.push(ancestor)
        ancestor = boneParent.get(ancestor) ?? null
      }
    }
    if (key.folder === null || key.file === null) {
      throw new Error(`Object timeline "${timeline.name}" has no folder/file`)
    }
    const folder = entity.folders.find((candidate) => candidate.id === key.folder)
    const file = folder?.files.find((candidate) => candidate.id === key.file)
    if (!folder || !file) {
      throw new Error(`Timeline "${timeline.name}" uses missing file ${key.folder}/${key.file}`)
    }
    return {
      timeline: timeline.name,
      file,
      x: world.x,
      y: -world.y,
      angle: -world.angle * DEG_TO_RAD,
      scaleX: world.scaleX,
      scaleY: world.scaleY,
      alpha: world.alpha,
      z: ref.zIndex,
      pivotX: key.pivotX ?? file.pivotX,
      pivotY: key.pivotY ?? file.pivotY,
      boneChain,
      parent: parentFrame,
      local: toScreen(spatial),
    }
  })
}
