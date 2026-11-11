# Contract: Card icon sheet (feature 030)

## Build script

- Command: `npm run card-art:build` → `node scripts/card-art/build.ts`. Run by hand, never in CI.
- Input: `EFFECT_PACKS_DIR` (default `$HOME/Downloads`); missing dir or missing file → exit
  non-zero naming the folder/file, nothing written. Pack folders:

| CraftPix id | Folder | Files under |
|---|---|---|
| 213946 | `craftpix-net-213946-100-rpg-skill-icons` | `PNG/` |
| 550412 | `craftpix-net-550412-100-skill-game-icons` | `PNG/` |
| 473782 | `craftpix-net-473782-50-rpg-debuff-skill-icons` | `PNG/` |
| 390906 | `craftpix-net-390906-rpg-priest-skill-icons` | `PNG/` |
| 844646 | `craftpix-net-844646-rpg-buff-skill-icons` | `PNG/` |
| 606038 | `craftpix-net-606038-100-rpg-game-icons` | `PNG/` (Gold Purse: `PNG/background/4.png`) |

  The file per icon key is the spec's "Card icons" table, listed in `scripts/card-art/config.ts`.
- Processing: each source resized to 128 × 128 (cover, centre), placed at its cell from
  `src/assets/cardIcons/layout.ts`, edges extruded 2 px into the 4 px gutter on every side that
  touches a neighbour or the sheet edge.
- Output: `src/assets/cardIcons/card-icons.webp` only (quality 80, alphaQuality 100, effort 6).
  Over 102,400 bytes → exit non-zero and keep the previous file. `--dry-run` prints the size and
  writes nothing.
- The script never writes outside `src/assets/cardIcons/` and never touches `src/assets/skills/`.

## Module `src/assets/cardIcons/layout.ts`

No imports. Exports `CARD_ICON_KEYS` (readonly tuple, 21 keys, [data-model.md](../data-model.md)
§3), `CardIconKey`, `CARD_ICON_CELL_PX = 128`, `CARD_ICON_GUTTER_PX = 4`,
`CARD_ICON_COLUMNS = 7`, `CARD_ICON_ROWS = 3`.

## Module `src/assets/cardIcons/index.ts`

- `CARD_ICON_SHEET_URL: string` — Vite URL of the WebP. Nothing else (like
  `src/assets/items/index.ts`: asset modules export URLs only).

## Module `src/components/game/levelUp/cardIcon.ts`

- `cardIconSheetClass: string` — Emotion class: `backgroundImage` = the sheet URL,
  `backgroundRepeat: no-repeat`, `width`/`height` = `var(--icon-size)`.
- `cardIconStyle(key: CardIconKey): Record<string, string>` — inline style (dynamic position and
  size only, Principle IV) with `backgroundSize` and `backgroundPosition`, each written as
  `calc(var(--icon-size) * <factor>)` where factor = sheet px / 128 (size) and −origin px / 128
  (position). The caller's class sets `--icon-size` (e.g. `3.5rem`) and the element's width and
  height to `var(--icon-size)`.
- `warmCardIconSheet(): void` — once per page session, creates an `Image` with the sheet URL and
  calls `decode()` when the image has it; a rejection is swallowed. Called by `LevelUpModal` on
  the first `run:started`.

`src/assets/cardIcons/index.ts` and `cardIcon.ts` are imported only by
`src/components/game/LevelUpModal.tsx` and `src/components/game/levelUp/*` (`layout.ts` also by
the build script and the tests).

## Folder contents

`src/assets/cardIcons/` holds exactly: `card-icons.webp`, `layout.ts`, `index.ts`, `SOURCES.md`.

## `SOURCES.md`

Pack names, folders and CraftPix ids; one row per icon key with its source file; the licence
link https://craftpix.net/file-licenses/; how to rebuild (`EFFECT_PACKS_DIR=~/Downloads npm run
card-art:build`).

## Budgets (SC-004)

- `card-icons.webp` ≤ 102,400 bytes (unit test).
- `src/assets/skills/` unchanged; its existing budget test (≤ 524,288 B) stays green.
