# Effects art sources

The effect art (the staff's lightning beam, feature 018) is cut from one CraftPix pack, Free
Animated Explosion Sprite Pack (`craftpix-net-840730-free-animated-explosion-sprite-pack`,
CraftPix id 840730).

| Effect | Source files in the pack | Frames |
|--------|--------------------------|--------|
| `lightning` | `PNG/Explosion_7/3/Explosion_2_1.png` … `PNG/Explosion_7/3/Explosion_2_6.png` | 6 (`lightning/0` … `lightning/5`) |

The pack's readme also credits a font (Moon Get!). The font is not used.

## What is committed

The raw pack is kept outside the repository (the build reads it from `EFFECT_PACKS_DIR`,
default `$HOME/Downloads`) and is never copied into it. Only this build output is committed:

- `effects-atlas.webp` and `effects-atlas.json` (the six frames, resized by 0.7, trimmed and
  packed into one page)

Regenerate with `EFFECT_PACKS_DIR=~/Downloads npm run effect-art:build` (by hand, never in CI).
This file is written by hand and the script never touches it.

## Licence terms (CraftPix)

- Commercial use is allowed, including in a game with paid currency.
- Changes to the assets are allowed (here: resizing, trimming and packing into an atlas).
- Sharing the source files is not allowed (the raw pack stays out of the repository).
- Using the assets to train AI is not allowed.

The licence text is at https://craftpix.net/file-licenses/ (the pack's `TXT` file links to it).
