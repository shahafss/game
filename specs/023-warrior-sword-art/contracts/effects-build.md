# Contract: effects build changes (`npm run effect-art:build`)

Feature 018's contract ([018 effects-build](../../018-mage-lightning-art/contracts/effects-build.md))
and 019's changes ([019 effects-build](../../019-archer-arrow-art/contracts/effects-build.md))
hold, with this change:

## Inputs

`EFFECTS` in `scripts/effect-art/config.ts` lists four entries (data-model.md): `lightning`,
`arrow`, `blood` (all unchanged) and `slash` (pack
`craftpix-net-837255-free-magic-slash-effects-asset-pack`, folder `Fire Slash/PNG`, files
`Fire Slash_Frame_01.png` … `Fire Slash_Frame_12.png`, scale 0.5). All four packs are read from
`EFFECT_PACKS_DIR` (default `$HOME/Downloads`). Folder and file names with spaces are used as is.

`checkEffectInputs` is unchanged: a missing 837255 pack folder is reported once, each missing
frame by its path.

## Steps

Unchanged (per-effect resize, trim, pack, WebP, report, budget exit 2, write nothing on error,
byte-identical re-runs). No change to `scripts/effect-art/build.ts`.

## Outputs (committed)

`src/assets/effects/effects-atlas.webp`, `effects-atlas.json` (27 frames: `lightning/0` … `5`,
`arrow/0`, `blood/0` … `7`, `slash/0` … `11`), and the hand-written `SOURCES.md` updated for the
new pack. Total ≤ 262,144 bytes; over budget → lower the slash scale (0.4) and say so.
