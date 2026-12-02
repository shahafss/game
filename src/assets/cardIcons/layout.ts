// Feature 030 (contracts/card-icons.md): the layout of the card icon sheet. No imports: the build
// script (scripts/card-art/build.ts), the level-up components and the tests all read it.

/** The icon keys in sheet order: cell `i` is column `i % 7`, row `floor(i / 7)`. */
export const CARD_ICON_KEYS = [
  // Actives
  "twin_fang",
  "fireball",
  "shuriken",
  "toxic_pool",
  "wind_boomerang",
  "golden_ward",
  // Mega forms
  "twin_fang_mega",
  "fireball_mega",
  "shuriken_mega",
  "toxic_pool_mega",
  "wind_boomerang_mega",
  "golden_ward_mega",
  // Passives
  "might",
  "haste",
  "swift_feet",
  "vitality",
  "critical_eye",
  "deadly_strikes",
  "focus",
  // Fallback rewards
  "fallback_heal",
  "fallback_gold",
  // Basic-attack cards (feature 040): the three cards, then their Megas
  "cleave",
  "multishot",
  "chain_lightning",
  "cleave_mega",
  "multishot_mega",
  "chain_lightning_mega",
] as const

export type CardIconKey = (typeof CARD_ICON_KEYS)[number]

/** Each icon is resized to a square cell of this many px. */
export const CARD_ICON_CELL_PX = 128
/** Space between cells; the build extrudes 2 px of each icon's edge into it. */
export const CARD_ICON_GUTTER_PX = 4
export const CARD_ICON_COLUMNS = 7
export const CARD_ICON_ROWS = 4
