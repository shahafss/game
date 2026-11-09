// Card icon sheet build (feature 030, contracts/card-icons.md). Run by hand, never in CI:
//   EFFECT_PACKS_DIR=~/Downloads npm run card-art:build
// The only file that reads the CraftPix icon packs of the level-up cards or writes
// src/assets/cardIcons/card-icons.webp. It never touches src/assets/skills/.
// `--dry-run` prints the size and writes nothing.

import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"
import type { OverlayOptions } from "sharp"
import {
  CARD_ICON_CELL_PX,
  CARD_ICON_COLUMNS,
  CARD_ICON_GUTTER_PX,
  CARD_ICON_ROWS,
} from "../../src/assets/cardIcons/layout.ts"
import {
  CARD_ICON_BUDGET_BYTES,
  CARD_ICON_OUTPUT_DIR,
  CARD_ICON_OUTPUT_FILE,
  CARD_ICON_SOURCES,
  CARD_ICON_WEBP_OPTIONS,
  checkCardIconInputs,
} from "./config.ts"

// Each icon's edge pixels are copied this far into the gutter on every side, so scaled sampling
// never bleeds a neighbour (or transparent black) into a frame.
const EXTRUDE_PX = CARD_ICON_GUTTER_PX / 2
const STEP_PX = CARD_ICON_CELL_PX + CARD_ICON_GUTTER_PX

function fail(message: string, code = 1): never {
  console.error(message)
  process.exit(code)
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run")
  const check = checkCardIconInputs(process.env, existsSync)
  if (!check.ok) fail(check.error)

  const sheetWidth = CARD_ICON_COLUMNS * STEP_PX - CARD_ICON_GUTTER_PX
  const sheetHeight = CARD_ICON_ROWS * STEP_PX - CARD_ICON_GUTTER_PX

  // Cells are drawn on a canvas that is EXTRUDE_PX larger on every side, then cropped back, so
  // the extrusion at the sheet edge is clipped instead of rejected by the compositor.
  const composites: OverlayOptions[] = []
  for (let index = 0; index < CARD_ICON_SOURCES.length; index++) {
    const source = CARD_ICON_SOURCES[index]
    const column = index % CARD_ICON_COLUMNS
    const row = Math.floor(index / CARD_ICON_COLUMNS)
    const cell = await sharp(check.paths[source.key])
      .ensureAlpha()
      .resize(CARD_ICON_CELL_PX, CARD_ICON_CELL_PX, {
        fit: "cover",
        position: "centre",
        kernel: "lanczos3",
      })
      .extend({
        top: EXTRUDE_PX,
        bottom: EXTRUDE_PX,
        left: EXTRUDE_PX,
        right: EXTRUDE_PX,
        extendWith: "copy",
      })
      .png()
      .toBuffer()
    // On the enlarged canvas the cell origin is shifted by +EXTRUDE_PX, its extrusion by -EXTRUDE_PX
    composites.push({ input: cell, left: column * STEP_PX, top: row * STEP_PX })
  }

  const canvas = await sharp({
    create: {
      width: sheetWidth + 2 * EXTRUDE_PX,
      height: sheetHeight + 2 * EXTRUDE_PX,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(composites)
    .png()
    .toBuffer()
  const sheet = await sharp(canvas)
    .extract({ left: EXTRUDE_PX, top: EXTRUDE_PX, width: sheetWidth, height: sheetHeight })
    .webp(CARD_ICON_WEBP_OPTIONS)
    .toBuffer()

  console.log(`Card icon sheet: ${sheetWidth} x ${sheetHeight} px, ${sheet.length} bytes`)
  if (sheet.length > CARD_ICON_BUDGET_BYTES) {
    fail(
      `Over budget: ${sheet.length} bytes > ${CARD_ICON_BUDGET_BYTES}. The previous sheet is kept.`
    )
  }
  if (dryRun) {
    console.log("Dry run: nothing written.")
    return
  }
  const outputDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..", CARD_ICON_OUTPUT_DIR)
  mkdirSync(outputDir, { recursive: true })
  writeFileSync(resolve(outputDir, CARD_ICON_OUTPUT_FILE), sheet)
  console.log(`Wrote ${CARD_ICON_OUTPUT_DIR}/${CARD_ICON_OUTPUT_FILE}`)
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? (error.stack ?? error.message) : String(error))
})
