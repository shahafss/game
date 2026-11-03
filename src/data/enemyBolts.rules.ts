import { ENEMY_BOLT_LIFE_MS, ENEMY_BOLT_SPEED_PX_S } from "@/data/enemyTypes.config"

// Feature 016 T006 (research R6; data-model "Enemy bolt"): pure bolt simulation over typed
// arrays. The buffers are allocated once; firing and stepping allocate nothing.

export interface BoltBuffers {
  x: Float32Array
  y: Float32Array
  /** Velocity in px per second. */
  vx: Float32Array
  vy: Float32Array
  lifeMs: Float32Array
  damage: Float32Array
  alive: Uint8Array
  capacity: number
}

export const createBoltBuffers = (capacity: number): BoltBuffers => ({
  x: new Float32Array(capacity),
  y: new Float32Array(capacity),
  vx: new Float32Array(capacity),
  vy: new Float32Array(capacity),
  lifeMs: new Float32Array(capacity),
  damage: new Float32Array(capacity),
  alive: new Uint8Array(capacity),
  capacity,
})

/** Fires a bolt at the target point. Returns the slot, or -1 when every slot is alive. */
export const fireBolt = (
  buffers: BoltBuffers,
  x: number,
  y: number,
  targetX: number,
  targetY: number,
  damage: number,
): number => {
  for (let slot = 0; slot < buffers.capacity; slot++) {
    if (buffers.alive[slot] === 1) continue
    const dx = targetX - x
    const dy = targetY - y
    const length = Math.sqrt(dx * dx + dy * dy)
    buffers.x[slot] = x
    buffers.y[slot] = y
    buffers.vx[slot] = length > 0 ? (dx / length) * ENEMY_BOLT_SPEED_PX_S : ENEMY_BOLT_SPEED_PX_S
    buffers.vy[slot] = length > 0 ? (dy / length) * ENEMY_BOLT_SPEED_PX_S : 0
    buffers.lifeMs[slot] = ENEMY_BOLT_LIFE_MS
    buffers.damage[slot] = damage
    buffers.alive[slot] = 1
    return slot
  }
  return -1
}

/**
 * Moves every bolt, expires those past their life, and returns the slot of the first bolt within
 * hitRadius of the hero (killing it so it hits once), or -1.
 */
export const stepBolts = (
  buffers: BoltBuffers,
  deltaMs: number,
  heroX: number,
  heroY: number,
  hitRadius: number,
): number => {
  const deltaSeconds = deltaMs / 1000
  const hitRadiusSq = hitRadius * hitRadius
  let firstHit = -1
  for (let slot = 0; slot < buffers.capacity; slot++) {
    if (buffers.alive[slot] === 0) continue
    buffers.lifeMs[slot] -= deltaMs
    if (buffers.lifeMs[slot] <= 0) {
      buffers.alive[slot] = 0
      continue
    }
    buffers.x[slot] += buffers.vx[slot] * deltaSeconds
    buffers.y[slot] += buffers.vy[slot] * deltaSeconds
    if (firstHit >= 0) continue
    const dx = buffers.x[slot] - heroX
    const dy = buffers.y[slot] - heroY
    if (dx * dx + dy * dy <= hitRadiusSq) {
      buffers.alive[slot] = 0
      firstHit = slot
    }
  }
  return firstHit
}

export const aliveBolts = (buffers: BoltBuffers): number => {
  let count = 0
  for (let slot = 0; slot < buffers.capacity; slot++) count += buffers.alive[slot]
  return count
}
