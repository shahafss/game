// Touch damage (feature 013, FR-023): one 400 ms window shared by regular enemies, elites and
// bosses. Pure and allocation-free: primitive arguments, one state object made with the scene.

export const TOUCH_HURT_COOLDOWN_MS = 400

export interface TouchWindowState {
  windowMs: number
}

export function createTouchWindowState(): TouchWindowState {
  return { windowMs: 0 }
}

/**
 * Returns the damage to apply for a body overlap, or 0. A hit starts the shared window; a dead
 * or frozen enemy and the victory collection never hit and never start the window.
 */
export function tryTouchHit(
  state: TouchWindowState,
  damage: number,
  alive: boolean,
  frozen: boolean,
  collecting: boolean
): number {
  if (!alive || frozen || collecting) return 0
  if (state.windowMs > 0) return 0
  state.windowMs = TOUCH_HURT_COOLDOWN_MS
  return damage
}

/** Counts the window down to 0, never below. */
export function tickTouchWindow(state: TouchWindowState, deltaMs: number): void {
  if (state.windowMs <= 0) return
  state.windowMs = Math.max(0, state.windowMs - deltaMs)
}
