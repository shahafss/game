import { css } from "@emotion/css"
import { CARD_ICON_SHEET_URL } from "@/assets/cardIcons"
import {
  CARD_ICON_CELL_PX,
  CARD_ICON_COLUMNS,
  CARD_ICON_GUTTER_PX,
  CARD_ICON_KEYS,
  CARD_ICON_ROWS,
} from "@/assets/cardIcons/layout"
import type { CardIconKey } from "@/assets/cardIcons/layout"

// Feature 030 (contracts/card-icons.md): the card icon sheet as a CSS sprite. A caller's class sets
// `--icon-size` (for example 3.5rem); the sprite classes and styles scale with it.

const STEP_PX = CARD_ICON_CELL_PX + CARD_ICON_GUTTER_PX
const SHEET_WIDTH_PX = CARD_ICON_COLUMNS * STEP_PX - CARD_ICON_GUTTER_PX
const SHEET_HEIGHT_PX = CARD_ICON_ROWS * STEP_PX - CARD_ICON_GUTTER_PX

const ofIconSize = (factor: number): string => `calc(var(--icon-size) * ${factor})`

const SHEET_SIZE = `${ofIconSize(SHEET_WIDTH_PX / CARD_ICON_CELL_PX)} ${ofIconSize(
  SHEET_HEIGHT_PX / CARD_ICON_CELL_PX
)}`

/**
 * The dynamic part of an icon: the sheet's size and the cell's position, both in multiples of
 * `--icon-size` (inline style is for dynamic position and size only, Principle IV).
 */
export const cardIconStyle = (key: CardIconKey): Record<string, string> => {
  const index = CARD_ICON_KEYS.indexOf(key)
  const column = index % CARD_ICON_COLUMNS
  const row = Math.floor(index / CARD_ICON_COLUMNS)
  const shiftOf = (cellIndex: number): number =>
    cellIndex === 0 ? 0 : -(cellIndex * STEP_PX) / CARD_ICON_CELL_PX
  return {
    backgroundSize: SHEET_SIZE,
    backgroundPosition: `${ofIconSize(shiftOf(column))} ${ofIconSize(shiftOf(row))}`,
  }
}

let warmed = false

/**
 * Loads and decodes the sheet once per page session so the first level-up never shows empty
 * frames. Errors are ignored (the icons then load on first use).
 */
export const warmCardIconSheet = (): void => {
  if (warmed) return
  warmed = true
  const image = new Image()
  image.src = CARD_ICON_SHEET_URL
  if (typeof image.decode === "function") {
    image.decode().catch(() => {})
  }
}

// Styles

/** The sheet as the background of a square box of `--icon-size`. */
export const cardIconSheetClass = css({
  backgroundImage: `url("${CARD_ICON_SHEET_URL}")`,
  backgroundRepeat: "no-repeat",
  width: "var(--icon-size)",
  height: "var(--icon-size)",
})
