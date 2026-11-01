# Contract: effects build changes (`npm run effect-art:build`)

Feature 018's contract ([018 effects-build](../../018-mage-lightning-art/contracts/effects-build.md))
holds, with these changes:

## Inputs

`EFFECTS` in `scripts/effect-art/config.ts` lists three entries (data-model.md): `lightning`
(unchanged), `arrow` (pack `craftpix-341176-archer-chibi-2d-game-sprites`, `Archer_3/PNG/Vector
Parts/Arrow.png`, scale 0.3) and `blood` (pack
`craftpix-net-538115-blood-splash-sprite-effects-asset-pack`, `PNG/9/1.png` … `8.png`, scale
0.35). All three packs are read from `EFFECT_PACKS_DIR` (default `$HOME/Downloads`).

`checkEffectInputs` is unchanged in behaviour: each missing pack folder is reported once, each
missing frame by path. The folder name with a space (`Vector Parts`) is used as is.

## Steps

- Step 2 resizes each frame by **its own effect's** `scale` (unchanged code path).
- The "all effects must share one build scale" check is removed. `toPhaserJsonHash` gets scale
  `1`: the meta value is informational (Phaser's JSON-hash parser ignores it) and frames now carry
  per-effect build scales; the game sizes every effect from its tuning values.
- Everything else (trim, pack, WebP, report, budget exit 2, write nothing on error,
  byte-identical re-runs) unchanged.

## Outputs (committed)

`src/assets/effects/effects-atlas.webp`, `effects-atlas.json` (15 frames: `lightning/0` … `5`,
`arrow/0`, `blood/0` … `7`), and the hand-written `SOURCES.md` updated for the two new packs.
Total ≤ 262,144 bytes.
