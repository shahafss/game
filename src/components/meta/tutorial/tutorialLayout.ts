// Feature 044 (contracts/tutorial-ui.md U5 and U5a, research R7, R21, R22): the new-player tutorial's
// layout maths. Revision 1, FR-048: `layoutTutorial` replaces slice 1's `placeGuide`.
// A leaf module with no imports, like heroCardLayout.ts, so the overlay and its tests share it.

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

const hasArea = (box: Box): boolean => box.width > 0 && box.height > 0

/**
 * The dark panels for a lit rectangle inside `area` (both in the overlay's coordinates): top, bottom,
 * left and right of `lit`, clipped to `area`, zero-area panels left out. `lit === null` (or a `lit`
 * fully outside `area`) gives one panel = `area`.
 */
export const dimPanels = (area: Box, lit: Box | null): Box[] => {
  if (lit === null) return [area]
  const areaRight = area.left + area.width
  const areaBottom = area.top + area.height
  const litLeft = Math.max(lit.left, area.left)
  const litTop = Math.max(lit.top, area.top)
  const litRight = Math.min(lit.left + lit.width, areaRight)
  const litBottom = Math.min(lit.top + lit.height, areaBottom)
  if (litRight <= litLeft || litBottom <= litTop) return [area]

  const panels: Box[] = [
    { left: area.left, top: area.top, width: area.width, height: litTop - area.top },
    { left: area.left, top: litBottom, width: area.width, height: areaBottom - litBottom },
    { left: area.left, top: litTop, width: litLeft - area.left, height: litBottom - litTop },
    { left: litRight, top: litTop, width: areaRight - litRight, height: litBottom - litTop },
  ]
  return panels.filter(hasArea)
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max))

// ─── Revision 1 (contracts/tutorial-ui.md U5a, research R21, R22, R25) ────────────────────────

export type SkipSpot = "bottomRight" | "bottomLeft" | "aboveLit"
export type GuideSide = "left" | "below" | "above" | "cap" | "anchor" | "free"

export interface TutorialLayoutInput {
  /** The overlay's box. */
  area: Box
  /** The area minus the safe-area insets and side gutters. */
  safe: Box
  /** The tab bar's top edge. */
  barTop: number
  /** The lit box, already clipped to the area and the view. */
  lit: Box | null
  /** The gold and diamond counts (lines without a target). */
  anchor: Box | null
  /** The `data-tutorial-avoid` boxes (lines without a target). */
  avoid: readonly Box[]
  guide: { width: number; height: number }
  skip: { width: number; height: number }
  gap: number
}

export interface TutorialLayout {
  guide: Box
  side: GuideSide
  skip: Box
  skipSpot: SkipSpot
  /** The box to light: the input's, or its top part when capped or cut; null when nothing is left. */
  lit: Box | null
  capped: boolean
  fits: boolean
}

/** The smallest top part of a tall target worth lighting. */
const MIN_CAPPED_HEIGHT = 48

const boxesIntersect = (a: Box, b: Box): boolean =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height

/**
 * Places the guide block and the Skip button (U5a rules 1 to 5). Skip never meets the guide or the
 * returned lit box; the guide's left edge is always the safe box's left edge.
 */
export const layoutTutorial = (input: TutorialLayoutInput): TutorialLayout => {
  const { safe, barTop, lit, anchor, avoid, guide, skip, gap } = input
  const safeRight = safe.left + safe.width
  const skipBox = (left: number, top: number): Box => ({
    left,
    top,
    width: skip.width,
    height: skip.height,
  })
  const bottomTop = barTop - gap - skip.height
  const bottomRight = skipBox(safeRight - skip.width, bottomTop)
  const bottomLeft = skipBox(safe.left, bottomTop)

  /** The guide's room: the safe box from its top down to one gap above Skip's top. */
  const roomOf = (skipTop: number): { top: number; bottom: number } => ({
    top: safe.top,
    bottom: skipTop - gap,
  })
  const guideAt = (top: number): Box => ({
    left: safe.left,
    top,
    width: guide.width,
    height: guide.height,
  })

  if (lit === null) {
    const room = roomOf(bottomRight.top)
    const roomHeight = Math.max(0, room.bottom - room.top)
    const maxTop = room.bottom - guide.height
    if (anchor !== null) {
      const anchored = guideAt(clamp(anchor.top + anchor.height + gap, room.top, maxTop))
      const meetsAvoid = (box: Box): boolean => avoid.some((other) => boxesIntersect(box, other))
      if (!meetsAvoid(anchored)) {
        return {
          guide: anchored,
          side: "anchor",
          skip: bottomRight,
          skipSpot: "bottomRight",
          lit: null,
          capped: false,
          fits: true,
        }
      }
      const highestAvoidTop = Math.min(...avoid.map((other) => other.top))
      const freed = guideAt(Math.max(room.top, highestAvoidTop - gap - guide.height))
      return {
        guide: freed,
        side: "free",
        skip: bottomRight,
        skipSpot: "bottomRight",
        lit: null,
        capped: false,
        fits: !meetsAvoid(freed),
      }
    }
    const centred = room.top + (roomHeight * 2) / 3 - guide.height / 2
    return {
      guide: guideAt(clamp(centred, room.top, maxTop)),
      side: "free",
      skip: bottomRight,
      skipSpot: "bottomRight",
      lit: null,
      capped: false,
      fits: true,
    }
  }

  // Rule 1: the Skip spot.
  let skipRect = bottomRight
  let skipSpot: SkipSpot = "bottomRight"
  let straightToCap = false
  if (boxesIntersect(bottomRight, lit)) {
    if (!boxesIntersect(bottomLeft, lit)) {
      skipRect = bottomLeft
      skipSpot = "bottomLeft"
    } else {
      const aboveTop = Math.max(safe.top, lit.top - gap - skip.height)
      const aboveLit = skipBox(bottomRight.left, aboveTop)
      if (boxesIntersect(aboveLit, lit)) {
        straightToCap = true
      } else {
        skipRect = aboveLit
        skipSpot = "aboveLit"
      }
    }
  }

  // Rule 3: the first side that fits inside the room.
  const litBottom = lit.top + lit.height
  const room = roomOf(skipRect.top)
  const roomHeight = room.bottom - room.top
  const roomFits = guide.height <= roomHeight
  if (!straightToCap && roomFits) {
    const maxTop = room.bottom - guide.height
    if (lit.left - gap - safe.left >= guide.width) {
      return {
        guide: guideAt(clamp(lit.top, room.top, maxTop)),
        side: "left",
        skip: skipRect,
        skipSpot,
        lit,
        capped: false,
        fits: true,
      }
    }
    if (litBottom + gap + guide.height <= room.bottom) {
      return {
        guide: guideAt(litBottom + gap),
        side: "below",
        skip: skipRect,
        skipSpot,
        lit,
        capped: false,
        fits: true,
      }
    }
    const aboveBottom = Math.min(lit.top - gap, room.bottom)
    if (aboveBottom - guide.height >= room.top) {
      return {
        guide: guideAt(aboveBottom - guide.height),
        side: "above",
        skip: skipRect,
        skipSpot,
        lit,
        capped: false,
        fits: true,
      }
    }
  }

  // Cap: Skip in the bottom band, the guide at the bottom of the rebuilt room, the lit box's top part.
  const capRoom = roomOf(bottomRight.top)
  const cappedHeight = capRoom.bottom - guide.height - gap - lit.top
  if (cappedHeight >= MIN_CAPPED_HEIGHT && guide.height <= capRoom.bottom - capRoom.top) {
    return {
      guide: guideAt(capRoom.bottom - guide.height),
      side: "cap",
      skip: bottomRight,
      skipSpot: "bottomRight",
      lit: cappedHeight < lit.height ? { ...lit, height: cappedHeight } : lit,
      capped: cappedHeight < lit.height,
      fits: true,
    }
  }

  // Nothing fits: Skip stays in the bottom band, the lit box ends one gap above it and the guide gives way.
  // U5a names no side for this case: "below" names the formula used (lit bottom + gap, clamped), and
  // `fits: false` is the real signal. A lit box that starts at or under that limit has nothing left
  // after the cut, so nothing is lit.
  const litLimit = bottomRight.top - gap
  const cutLit = litBottom > litLimit ? { ...lit, height: Math.max(0, litLimit - lit.top) } : lit
  const cutBottom = cutLit.top + cutLit.height
  return {
    guide: guideAt(clamp(cutBottom + gap, capRoom.top, capRoom.bottom - guide.height)),
    side: "below",
    skip: bottomRight,
    skipSpot: "bottomRight",
    lit: hasArea(cutLit) ? cutLit : null,
    capped: false,
    fits: false,
  }
}

/** The four radius x radius corner boxes of a lit box (top left, top right, bottom left, bottom right). */
export const holeCorners = (lit: Box, radius: number): Box[] => {
  const right = lit.left + lit.width - radius
  const bottom = lit.top + lit.height - radius
  return [
    { left: lit.left, top: lit.top, width: radius, height: radius },
    { left: right, top: lit.top, width: radius, height: radius },
    { left: lit.left, top: bottom, width: radius, height: radius },
    { left: right, top: bottom, width: radius, height: radius },
  ]
}

/**
 * The target and the guide under it do not fit above the Skip band (the same room the cap uses):
 * height + gap + guideHeight > viewHeight - (skipHeight + 2 x gap).
 */
export const isTallTarget = (
  height: number,
  viewHeight: number,
  guideHeight: number,
  skipHeight: number,
  gap: number
): boolean => height + gap + guideHeight > viewHeight - (skipHeight + 2 * gap)
