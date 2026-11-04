# Contract: item art build (`scripts/item-art/`)

```bash
HERO_PACKS_DIR=~/Downloads npm run item-art:build            # writes the outputs
HERO_PACKS_DIR=~/Downloads npm run item-art:build -- --preview  # also writes a contact sheet to the OS temp folder
```

Run by hand, never in CI (FR-008). The only code that reads the CraftPix jewelry, gems and scroll
packs or writes `src/assets/items/icons/` and `src/assets/items/loot-atlas.*`. Uses Node's type
stripping (`node scripts/item-art/build.ts`), `sharp` (already a dev dependency), and only
relative imports (the scripts' ESLint block forbids the `@/` alias): it reuses
`scripts/hero-art/config.ts` (pack folders, `imagePath`, `WEBP_OPTIONS`, `ATLAS_MAX_SIZE`),
`scripts/hero-art/atlas.ts` (`packAtlas`, `toPhaserJsonHash`),
`scripts/hero-art/raw.ts` (`readRaw`, `alphaBox`) and `src/heroArt/compose.ts` (`composePart`).

## Inputs

- `HERO_PACKS_DIR`: the folder with the hero packs (as the hero build) **and** the three new packs
  (`craftpix-net-991553-50-rpg-jewelry-icons`, `craftpix-net-668473-rpg-gems-icons-pack`,
  `craftpix-net-435936-scroll-rpg-icons`; the chosen files are in `config.ts`, research R5).
- Committed: `src/assets/heroes/{warrior,archer,mage}.rig.json`, `parts.json` (pose and placements),
  `src/assets/items/dex_sword.png`, `dex_bow.png`, `dex_staff.png`.

## Checks (any failure: message, exit 1, nothing written)

1. `HERO_PACKS_DIR` set and every pack folder present (named list of what is missing).
2. Every source entry filled (`JEWELRY_SOURCES` 6, `GEM_SOURCES` 2, `SCROLL_SOURCE` 1 +
   `SCROLL_RANK_TINT` 4) and every file present.
3. Every hero part image an icon needs exists (`imagePath(packsDir, look, image)`).
4. The output keys equal the client's 52 art keys (the config's list is checked against
   `src/itemArt/art.ts` by a unit test, not at run time, since the script cannot import `@/`).

## Steps

1. Compose the 36 armor-like pictures (research R2), the 3 weapon pictures (the PNGs), the 6
   jewelry and 2 gem pictures (the pack files, trimmed), the 4 scroll pictures (the one file
   tinted per rank, R6) and the fallback (inline SVG), each as a trimmed full-resolution RGBA image.
2. Lobby: fit each into 128 × 128 (6 % padding, centred, lanczos3), encode WebP.
3. Run: fit each into 56 × 56 (no padding, centred, lanczos3), pack into one page, encode WebP and the Phaser JSON hash
   (frame name = art key; `sourceSize` 56 × 56 so the sprite's origin is the square's centre).
4. Budgets: lobby total (sum of the 52 WebP files) ≤ 614 400 bytes; run total (atlas WebP + gzipped
   JSON) ≤ 153 600 bytes. Report every size; over either budget → "OVER BUDGET", exit 2, nothing
   written.
5. Write: delete `src/assets/items/icons/*.webp` not in the key list, write the 52 icons, the atlas
   pair, and print `wrote 52 icons and the loot atlas`. With `--preview`, the contact sheet path is printed.

## Pure parts (unit-tested without packs)

- `iconLayout(rig, parts, look, slot, faceLook, opaqueBoxOf?)` in `scripts/item-art/layout.ts`: the list of
  `{ character, image, transform, order }` to draw for one armor-like icon (pose from Idle frame 0,
  `composePart`, the gloves side-by-side rule, the face hidden for `knight3`). The optional
  `opaqueBoxOf` gives a part image's opaque box, so the gloves overlap is measured on the visible
  hand; without it the whole canvas is used.
- `fitBox(w, h, cell, padding)`: the scaled size and offset of a picture in its square; `padding`
  is a fraction of the cell on each side (0.06 leaves 112.64 px of 128).
- `checkItemPackInputs(env, exists)`: as `checkPackInputs`, injected `exists`.

## Outputs (committed)

- `src/assets/items/icons/<key>.webp` × 52
- `src/assets/items/loot-atlas.webp`, `src/assets/items/loot-atlas.json`

`src/assets/items/SOURCES.md` is written by hand and never touched by the script (FR-009).
