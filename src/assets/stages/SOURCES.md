# Stage art sources

The stage art (the Sunlit Meadow look of stage 1, feature 020) is cut from one CraftPix pack:

- 2D RPG Summer Tileset (`craftpix-901235-2d-rpg-summer-tileset`, CraftPix id 901235)

All source files are in the pack's `PNG` folder. Props are at most 24 px tall once built (half of the
hero's 48 px), so each piece has its own scale (0.4 where it fits, smaller where it would be taller).

| Role | Source files in the pack | Build scale |
|------|--------------------------|-------------|
| ground (`ground.webp`) | `PNG/bg.png` | 0.5 |
| edge band (`edge.webp`) | the bottom 48 rows of `PNG/land_18.png` (the grass lip) above the top 237 rows of `PNG/land_17.png` (the fully opaque cobble rows), composed, then scaled | 0.225 |
| prop `greenery_1` | `PNG/greenery_1.png` | 0.24 |
| prop `greenery_2` | `PNG/greenery_2.png` | 0.24 |
| prop `greenery_3` | `PNG/greenery_3.png` | 0.27 |
| prop `greenery_4` | `PNG/greenery_4.png` | 0.4 |
| prop `greenery_5` | `PNG/greenery_5.png` | 0.4 |
| prop `greenery_6` | `PNG/greenery_6.png` | 0.24 |
| prop `greenery_7` | `PNG/greenery_7.png` | 0.4 |
| prop `greenery_8` | `PNG/greenery_8.png` | 0.4 |
| prop `greenery_9` | `PNG/greenery_9.png` | 0.19 |
| prop `greenery_10` | `PNG/greenery_10.png` | 0.4 |
| prop `stones_2` | `PNG/stones_2.png` | 0.15 |
| prop `stones_3` | `PNG/stones_3.png` | 0.4 |
| prop `stones_4` | `PNG/stones_4.png` | 0.17 |
| prop `stones_5` | `PNG/stones_5.png` | 0.28 |
| prop `stones_6` | `PNG/stones_6.png` | 0.25 |
| prop `stones_7` | `PNG/stones_7.png` | 0.31 |
| prop `tree_13` | `PNG/tree_13.png` | 0.29 |
| prop `tree_14` | `PNG/tree_14.png` | 0.26 |
| prop `tree_15` | `PNG/tree_15.png` | 0.24 |
| prop `decor_5` | `PNG/decor_5.png` | 0.37 |
| prop `decor_6` | `PNG/decor_6.png` | 0.4 |
| prop `decor_7` | `PNG/decor_7.png` | 0.4 |

The props form `props-atlas.webp` and `props-atlas.json`; each frame is named after its pack file
without `.png` (for example `greenery_3`). The berry bush (`greenery_9`) is the flowering piece, as
the pack has no separate flower.

## What is committed

The raw pack is kept outside the repository (the build reads it from `STAGE_PACKS_DIR`, default
`$HOME/Downloads`) and is never copied into it. Only this build output is committed, per look, in
`src/assets/stages/<lookId>/` (today `sunlitMeadow/`):

- `ground.webp`
- `edge.webp`
- `props-atlas.webp` and `props-atlas.json` (the 22 pieces, resized per piece, trimmed and packed
  into one page)

Regenerate with `STAGE_PACKS_DIR=~/Downloads npm run stage-art:build` (by hand, never in CI). This
file is written by hand and the script never touches it.

## Licence terms (CraftPix)

- Commercial use is allowed, including in a game with paid currency.
- Changes to the assets are allowed (here: resizing, cropping, composing and packing into an atlas).
- Sharing the source files is not allowed (the raw pack stays out of the repository).
- Using the assets to train AI is not allowed.

The licence text is at https://craftpix.net/file-licenses/ (the pack's `TXT/license.txt` links to
it).
