import {
  BLINK_AURA_MIN_SCALE,
  BLINK_CIRCLE_PULSE_MS,
  CLEAVE_JUMP_HEIGHT_PX,
  CLEAVE_JUMP_MS,
  CLEAVE_RISE_MS,
  CLEAVE_SHADOW_MIN_SCALE,
  CRACK_FADE_MS,
  CRACK_FPS,
  CRACK_HOLD_MS,
  DUST_RING_MS,
  SPIKE_HOLD_MS,
  SPIKE_INNER_COUNT,
  SPIKE_INNER_RADIUS,
  SPIKE_OUTER_DELAY_MS,
  SPIKE_OUTER_COUNT,
  SPIKE_OUTER_RADIUS,
  SPIKE_RISE_FPS,
  SPIKE_SINK_FPS,
  STORM_ARROWS_PER_ORBIT,
  STORM_ORBIT_DIRECTION,
  STORM_ORBIT_MAX_PX,
  STORM_ORBIT_MIN_PX,
  STORM_ORBIT_MS,
  STORM_ORBITS,
} from "@/data/specialSkills.config"

// Feature 027 (data-model.md section 2): the pure rules of the three special skills. No Phaser, Vue
// or DOM (Principles I and IX). Allocation-free: the functions that return a point write it into
// the caller's `out` object.

/** A point the rules write their result into. */
export interface SkillPointOut {
  x: number
  y: number
}

/** The two spike rings of Titan's Cleave. */
export type SpikeRing = "inner" | "outer"

const MS_PER_SECOND = 1_000
const TWO_PI = Math.PI * 2
/** Arrows fired in one Arrow Storm. */
const STORM_ARROW_COUNT = STORM_ARROWS_PER_ORBIT * STORM_ORBITS
/** Time between two Storm arrows, ms. */
const STORM_ARROW_STEP_MS = STORM_ORBIT_MS / STORM_ARROW_COUNT

/** Damage of one skill hit: the basic attack formula with the skill's multiplier, at least 1. */
export function skillHitDamage(
  attack: number,
  multiplier: number,
  isCrit: boolean,
  critDamage: number
): number {
  return Math.max(1, Math.round(attack * multiplier * (isCrit ? critDamage : 1)))
}

/** True when the offset (dx, dy) is inside the radius or exactly on its edge. */
export function isInsideRadius(dx: number, dy: number, radius: number): boolean {
  return dx * dx + dy * dy <= radius * radius
}

/**
 * True when the offset (dx, dy) is inside the ellipse with x radius `radius` and y radius
 * `radius * yScale`, or exactly on its edge. A `yScale` of 1 is the circle `isInsideRadius` tests.
 * A non-positive `yScale` has no inside.
 */
export function isInsideEllipse(dx: number, dy: number, radius: number, yScale: number): boolean {
  if (yScale <= 0) return false
  const scaledDy = dy / yScale
  return dx * dx + scaledDy * scaledDy <= radius * radius
}

/**
 * Offset of the orbiting bow from the hero at `orbitMs` into the orbit: the radius runs from the
 * minimum to the maximum and back (both 50 px since the play-test, a fixed orbit), the angle turns `STORM_ORBITS` times. `orbitMs` is clamped.
 */
export function stormOrbitOffset(
  orbitMs: number,
  startAngle: number,
  out: SkillPointOut
): SkillPointOut {
  const clamped = Math.min(STORM_ORBIT_MS, Math.max(0, orbitMs))
  const radius =
    STORM_ORBIT_MIN_PX +
    (STORM_ORBIT_MAX_PX - STORM_ORBIT_MIN_PX) * Math.sin((Math.PI * clamped) / STORM_ORBIT_MS)
  const angle =
    startAngle + STORM_ORBIT_DIRECTION * TWO_PI * STORM_ORBITS * (clamped / STORM_ORBIT_MS)
  out.x = Math.cos(angle) * radius
  out.y = Math.sin(angle) * radius
  return out
}

/** Orbit time at which arrow `index` is fired, ms (0, 50, ... 2350). */
export function stormArrowTimeMs(index: number): number {
  return index * STORM_ARROW_STEP_MS
}

/**
 * How many arrows are due now: those with fire time <= `toMs` that are not fired yet, never more
 * than the Storm's 48 in all. `fromMs` is the orbit time of the previous update; a step that goes
 * backwards fires nothing.
 */
export function stormArrowsDue(fromMs: number, toMs: number, firedSoFar: number): number {
  if (toMs < fromMs) return 0
  const reachable = Math.min(STORM_ARROW_COUNT, Math.floor(toMs / STORM_ARROW_STEP_MS) + 1)
  return Math.max(0, reachable - firedSoFar)
}

/** Lift of the jumping Warrior at `ms`, px: ease-out rise, ease-in fall, 0 outside the jump. */
export function cleaveJumpHeight(ms: number): number {
  if (ms <= 0 || ms >= CLEAVE_JUMP_MS) return 0
  if (ms <= CLEAVE_RISE_MS) {
    return CLEAVE_JUMP_HEIGHT_PX * Math.sin((Math.PI / 2) * (ms / CLEAVE_RISE_MS))
  }
  const fall = (ms - CLEAVE_RISE_MS) / (CLEAVE_JUMP_MS - CLEAVE_RISE_MS)
  return CLEAVE_JUMP_HEIGHT_PX * (1 - fall * fall)
}

/** Shadow scale for a lift: 1 on the ground, the minimum scale at the apex. */
export function cleaveShadowScale(height: number): number {
  return 1 - (1 - CLEAVE_SHADOW_MIN_SCALE) * (height / CLEAVE_JUMP_HEIGHT_PX)
}

function crackFramesMs(frameCount: number): number {
  return (frameCount / CRACK_FPS) * MS_PER_SECOND
}

/** Crack frame at `ms`: 0 ... frameCount - 1 at `CRACK_FPS`, then the last; -1 once it is done. */
export function crackFrame(ms: number, frameCount: number): number {
  if (ms < 0 || ms >= crackFramesMs(frameCount) + CRACK_HOLD_MS + CRACK_FADE_MS) return -1
  return Math.min(frameCount - 1, Math.floor((ms * CRACK_FPS) / MS_PER_SECOND))
}

/** Crack alpha at `ms`: 1 until the frames and the hold are over, then linear to 0; -1 when done. */
export function crackAlpha(ms: number, frameCount: number): number {
  const fadeStartMs = crackFramesMs(frameCount) + CRACK_HOLD_MS
  if (ms < 0 || ms >= fadeStartMs + CRACK_FADE_MS) return -1
  if (ms <= fadeStartMs) return 1
  return 1 - (ms - fadeStartMs) / CRACK_FADE_MS
}

/**
 * Spike frame at `ms` since the spike's own start: -1 before it and after it, a rise through all
 * frames at `SPIKE_RISE_FPS`, the last frame during the hold, a sink back to 0 at `SPIKE_SINK_FPS`.
 */
export function spikeFrame(ms: number, frameCount: number): number {
  if (ms < 0) return -1
  const riseMs = (frameCount / SPIKE_RISE_FPS) * MS_PER_SECOND
  if (ms < riseMs)
    return Math.min(frameCount - 1, Math.floor((ms * SPIKE_RISE_FPS) / MS_PER_SECOND))
  const sinkStartMs = riseMs + SPIKE_HOLD_MS
  if (ms < sinkStartMs) return frameCount - 1
  const frame = frameCount - 1 - Math.floor(((ms - sinkStartMs) * SPIKE_SINK_FPS) / MS_PER_SECOND)
  return frame >= 0 ? frame : -1
}

/**
 * Time after the landing at which every part of the impact art is done: the crack (frames, hold and
 * fade), the dust ring and the last (outer) spike (delay, rise, hold and sink). Derived from the
 * config, so tuning a hold or a speed never cuts a part short.
 */
export function cleaveImpactEndMs(crackCount: number, spikeCount: number): number {
  const crackEndMs = crackFramesMs(crackCount) + CRACK_HOLD_MS + CRACK_FADE_MS
  const spikeRiseMs = (spikeCount / SPIKE_RISE_FPS) * MS_PER_SECOND
  const spikeSinkMs = (spikeCount / SPIKE_SINK_FPS) * MS_PER_SECOND
  const lastSpikeEndMs = SPIKE_OUTER_DELAY_MS + spikeRiseMs + SPIKE_HOLD_MS + spikeSinkMs
  return Math.max(crackEndMs, DUST_RING_MS, lastSpikeEndMs)
}

/** Offset of spike `index` on a ring; the outer ring is turned by half a step. */
export function spikeRingPoint(ring: SpikeRing, index: number, out: SkillPointOut): SkillPointOut {
  const isInner = ring === "inner"
  const count = isInner ? SPIKE_INNER_COUNT : SPIKE_OUTER_COUNT
  const radius = isInner ? SPIKE_INNER_RADIUS : SPIKE_OUTER_RADIUS
  const angle = ((isInner ? index : index + 0.5) / count) * TWO_PI
  out.x = Math.cos(angle) * radius
  out.y = Math.sin(angle) * radius
  return out
}

/** Targeting circle scale: 1 at share 0, shrinking to the minimum at share 1. */
export function blinkCircleScale(share: number): number {
  return Math.max(
    BLINK_AURA_MIN_SCALE,
    BLINK_AURA_MIN_SCALE + (1 - BLINK_AURA_MIN_SCALE) * (1 - share)
  )
}

/** Targeting circle alpha: 0.35 at 0, 1 half a pulse later, one full pulse every 960 ms. */
export function blinkCirclePulseAlpha(ms: number): number {
  return 0.35 + 0.65 * (0.5 - 0.5 * Math.cos((TWO_PI * ms) / BLINK_CIRCLE_PULSE_MS))
}
