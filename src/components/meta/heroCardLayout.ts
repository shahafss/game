// Hero carousel layout numbers (feature 042, research R4). The styles and the size test both read
// these, so the two cannot drift apart.

/** Width of one carousel slot as a share of the container (the centre card plus half of each neighbour). */
export const HERO_SLOT_FRACTION = 0.5

/** Height of the hero picture on a card, in rem. */
export const HERO_PORTRAIT_REM = 12

/** Today's hero canvas at a 390 px wide screen, in px. Kept only for the size test (SC-004). */
export const LEGACY_PORTRAIT_BOX_390 = { width: 111, height: 72 } as const

/** HomeView's side padding (`spacing.md`). A test asserts the token still matches. */
export const HOME_SIDE_PADDING_REM = 0.75

/** The slot's side padding (`spacing.xs`). */
export const HERO_SLOT_GUTTER_REM = 0.25

/**
 * The card's border width. The centre card's glow border (0.125 rem) overrides it, a difference
 * well within the Cypress 4 px tolerance.
 */
export const HERO_CARD_BORDER_REM = 0.1

/** The hero canvas box in px on a screen `screenWidthPx` wide, with `pxPerRem` px to the rem. */
export function portraitBoxAt(
  screenWidthPx: number,
  pxPerRem: number
): { width: number; height: number } {
  const containerPx = screenWidthPx - 2 * HOME_SIDE_PADDING_REM * pxPerRem
  const slotPx = containerPx * HERO_SLOT_FRACTION
  const cardPx = slotPx - 2 * HERO_SLOT_GUTTER_REM * pxPerRem
  return {
    width: cardPx - 2 * HERO_CARD_BORDER_REM * pxPerRem,
    height: HERO_PORTRAIT_REM * pxPerRem,
  }
}
