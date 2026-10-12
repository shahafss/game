export interface ResumePosition {
  x: number
  y: number
}

/**
 * Where the hero stands after a resume: the saved point clamped to the world bounds, or the
 * origin when it is missing or not finite (a damaged save must never place the hero off the map).
 */
export const resolveResumePosition = (
  saved: ResumePosition | undefined,
  worldMin: number,
  worldMax: number
): ResumePosition => {
  if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return { x: 0, y: 0 }
  return {
    x: Math.min(Math.max(saved.x, worldMin), worldMax),
    y: Math.min(Math.max(saved.y, worldMin), worldMax),
  }
}
