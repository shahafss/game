// Feature 043 (FR-019 to FR-021, research R7, contracts/rules.md "visibleView.rules.ts"): the
// visible view, the part of the world shown on the player's screen, and the pure "in view" test
// the attacks choose their targets with (Principle IX). No Phaser import; nothing here allocates.

/**
 * A world-space rectangle: the camera's visible view (Phaser's `worldView` fits it as is), or a
 * spawn view built from it (moved here from eventShapes.rules.ts).
 */
export interface ViewRect {
  left: number
  top: number
  right: number
  bottom: number
}

/** True when (x, y) lies inside the view; the edges count as inside. */
export const isInView = (x: number, y: number, view: ViewRect): boolean =>
  x >= view.left && x <= view.right && y >= view.top && y <= view.bottom
