# Effects art sources

The effect art (the staff's lightning beam, feature 018; the bow's arrow and the hit splash,
feature 019) is cut from three CraftPix packs:

- Free Animated Explosion Sprite Pack (`craftpix-net-840730-free-animated-explosion-sprite-pack`,
  CraftPix id 840730)
- Archer Chibi 2D Game Sprites (`craftpix-341176-archer-chibi-2d-game-sprites`, CraftPix id 341176;
  the same pack as the hero art)
- Blood Splash Sprite Effects Asset Pack (`craftpix-net-538115-blood-splash-sprite-effects-asset-pack`,
  CraftPix id 538115)

| Effect | Pack | Source files in the pack | Frames | Build scale |
|--------|------|--------------------------|--------|-------------|
| `lightning` | `craftpix-net-840730-free-animated-explosion-sprite-pack` (840730) | `PNG/Explosion_7/3/Explosion_2_1.png` … `PNG/Explosion_7/3/Explosion_2_6.png` | 6 (`lightning/0` … `lightning/5`) | 0.7 |
| `arrow` | `craftpix-341176-archer-chibi-2d-game-sprites` (341176) | `Archer_3/PNG/Vector Parts/Arrow.png` | 1 (`arrow/0`) | 0.3 |
| `blood` | `craftpix-net-538115-blood-splash-sprite-effects-asset-pack` (538115) | `PNG/9/1.png` … `PNG/9/8.png` | 8 (`blood/0` … `blood/7`) | 0.35 |

The readmes of packs 840730 and 538115 also credit a font (Moon Get!). The font is not used.

## What is committed

The raw packs are kept outside the repository (the build reads them from `EFFECT_PACKS_DIR`,
default `$HOME/Downloads`) and are never copied into it. Only this build output is committed:

- `effects-atlas.webp` and `effects-atlas.json` (the 15 frames, resized per effect (0.7 / 0.3 /
  0.35), trimmed and packed into one page)

Regenerate with `EFFECT_PACKS_DIR=~/Downloads npm run effect-art:build` (by hand, never in CI).
This file is written by hand and the script never touches it.

## Licence terms (CraftPix)

- Commercial use is allowed, including in a game with paid currency.
- Changes to the assets are allowed (here: resizing, trimming and packing into an atlas).
- Sharing the source files is not allowed (the raw packs stay out of the repository).
- Using the assets to train AI is not allowed.

The licence text is at https://craftpix.net/file-licenses/ (each pack's `TXT` file links to it).
