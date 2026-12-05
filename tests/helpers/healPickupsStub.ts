import { vi } from "vitest"

/**
 * Feature 043: a stand-in for `HealPickupSystem` in the RunScene probes. Every method the scene
 * calls is a spy; a probe overrides one when its test looks at it.
 */
export const createHealPickupsStub = () => ({
  updateSchedule: vi.fn(),
  updateTouch: vi.fn(),
  updateArrows: vi.fn(),
  dropElixir: vi.fn(),
  setCursorFromStageTime: vi.fn(),
  jumpTo: vi.fn(),
  setObstacles: vi.fn(),
  resolveObstacles: vi.fn(),
  snapshot: vi.fn(() => []),
  restore: vi.fn(),
  clear: vi.fn(),
})

export type HealPickupsStub = ReturnType<typeof createHealPickupsStub>

/** Feature 043 Revision 3: the camera the scene hands to `updateArrows` (a 390 x 844 phone screen). */
export const createCamerasStub = () => ({
  main: { worldView: { left: 0, top: 0, right: 390, bottom: 844 }, width: 390, height: 844 },
})
