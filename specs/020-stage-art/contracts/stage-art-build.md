# Contract: Stage art build (`scripts/stage-art`)

Run by hand, never in CI:

```bash
STAGE_PACKS_DIR=~/Downloads npm run stage-art:build
```

`package.json` gains `"stage-art:build": "node scripts/stage-art/build.ts"`. The script is the only
code that reads the CraftPix packs for stage art or writes `src/assets/stages/<lookId>/`.

## `scripts/stage-art/config.ts` (pure, no `src/` imports, no Vite features)

```ts
interface StagePieceSource { key: string; file: string; scale: number }   // key = atlas frame name
interface EdgeBandSource {
  fillFile: string          // fill that repeats along x: "land_17.png"
  fillRows: number          // source rows kept from the top of fillFile (237: its fully opaque rows)
  lipFile: string           // tile whose bottom rows hold the grass lip, e.g. "land_18.png"
  lipRows: number           // source rows cut from the bottom of lipFile
  scale: number             // applied to the composed band
}
interface StageLookBuild {
  lookId: string            // must be a LookId (checked by a unit test against LOOK_IDS)
  packFolder: string        // "craftpix-901235-2d-rpg-summer-tileset"
  pngDir: string            // "PNG"
  groundFile: string        // "bg.png"
  groundScale: number       // 0.5
  edge: EdgeBandSource
  props: StagePieceSource[] // the allowed pieces only (research R12)
}
export const STAGE_LOOK_BUILDS: StageLookBuild[]   // slice A: one entry, sunlitMeadow
export const STAGES_OUTPUT_DIR = "src/assets/stages"
export const STAGE_LOOK_BUDGET_BYTES = 524_288
export function checkStageInputs(env, exists): { ok: true; packsDir; paths } | { ok: false; error }
```

`checkStageInputs` mirrors `checkEffectInputs`: `STAGE_PACKS_DIR` or `$HOME/Downloads`; one
message per missing pack folder; one per missing file; a clear error naming the variable when both
are unset. A unit test pins the allowed piece list: no key starting with `tree_` other than
`tree_13`–`tree_15`, no `stones_1`, no `decor_` other than `decor_5`–`decor_7`, no `building_`,
`road_`, `river`.

## `scripts/stage-art/build.ts`

For each `STAGE_LOOK_BUILDS` entry:

1. `ground.webp`: `groundFile` resized by `groundScale` (lanczos3), WebP (`WEBP_OPTIONS`).
2. `edge.webp`: a band `fill width × (lipRows + fillRows)` scaled by `edge.scale`: the lip rows on
   top, the fill's top `fillRows` rows below; tileable along x because both sources are; fully
   opaque (no transparent rows, so the camera background never shows through the strip).
3. Props: each piece resized by its own `scale`, trimmed to its opaque box (`alphaBox`), packed
   with `packAtlas(entries, ATLAS_MAX_SIZE, "props-atlas")` into one page; JSON via
   `toPhaserJsonHash("props-atlas.webp", page, entries, 1)`. Frame name = piece `key`.
4. Report each file's bytes and the look total (WebP bytes + gzipped JSON) against
   `STAGE_LOOK_BUDGET_BYTES`; over budget → message `OVER BUDGET: …`, exit code 2, nothing written
   for any look. A page that does not fit 2048 px fails (the packer throws).
5. Write the four files to `src/assets/stages/<lookId>/`.

`src/assets/stages/SOURCES.md` is written by hand (pack, id, files per role, scales, the CraftPix
licence terms as in `src/assets/effects/SOURCES.md`); the script never touches it.

## Checks (Vitest)

- `tests/unit/stageArt/buildConfig.spec.ts`: `checkStageInputs` cases; allowed-piece rules; every
  `lookId` is in `LOOK_IDS`; keys unique; scales > 0.
- `tests/unit/stageArt/stageAssetsBudget.spec.ts`: per built look, exactly the four files; total ≤
  524,288; page ≤ 2048; the atlas JSON's frames equal the build config keys and include every
  `PropPiece.frame` of that look in `LOOKS`; every frame's height ≤ `PROP_MAX_HEIGHT_PX`;
  `meta.image` is `props-atlas.webp`; every frame's width ≤ `2 × PROP_FIELD_MARGIN_PX` (a prop drawn
  at a placement inside the margin stays inside the field, FR-014); `ground.webp` and `edge.webp`
  are each ≤ 2048 px on both sides and `edge.webp` has no alpha channel or an alpha minimum of 255.
