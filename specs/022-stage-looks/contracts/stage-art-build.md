# Contract: Stage art build for the four looks (`scripts/stage-art`)

Extends [020 contracts/stage-art-build.md](../../020-stage-art/contracts/stage-art-build.md) and
the build part of [021 contracts/obstacles-in-run.md](../../021-meadow-obstacles/contracts/obstacles-in-run.md).
Run by hand, never in CI. Types: [data-model.md](../data-model.md) "Build config".

```bash
STAGE_PACKS_DIR=~/Downloads npm run stage-art:build -- autumnForest emeraldJungle frostpeakPass darkCrypt
```

## Look filter (new, research R9)

- `build.ts` reads look ids from its arguments (`process.argv.slice(2)`). No argument: every entry
  of `STAGE_LOOK_BUILDS`. An id that is not an entry's `lookId`: message `Unknown look: <id>` and
  exit code 1, nothing written. Only the named looks are checked, built, budget-checked and written.
- The parsing is a pure exported function in `config.ts`
  (`selectLookBuilds(args: readonly string[]): { ok: true; builds } | { ok: false; error }`), so it
  is unit-tested; `checkStageInputs` gains an optional `builds` argument (default all) and checks
  only those.

## Config changes (`config.ts`)

- `StagePieceSource.sourceDir?`: when set, the piece is read from `<packsDir>/<sourceDir>/<file>`.
  `checkStageInputs` includes those paths; a missing folder is reported once as
  `Missing pack folder: <packsDir>/<first segment of sourceDir>`; the "STAGE_PACKS_DIR is not set"
  hint lists those pack folders too.
- `StagePieceSource.cropToAlpha?` (added in T007 after the T004 review): when set, the piece is
  cropped to its opaque box before the resize. Only the Skull and Bone icons set it; the torch
  handle and the fire frames never do (the fire frames keep their shared canvas).
- `EdgeBandSource`: `fillTop?` (default 0) and optional `lipFile`/`lipRows` (both or neither; a
  unit test checks it). `StageLookPaths.edgeLip` becomes optional.
- `StageLookBuild.groundModulate?`, `StageLookBuild.torch?` (`handle`, `fireFrames`); the torch
  paths are in `StageLookPaths.torch?: { handle: string; fireFrames: Record<string, string> }`.
- `STAGE_LOOK_BUILDS`: five entries in `LOOK_IDS` order; the meadow entry is unchanged.

## Build changes (`build.ts`)

1. **Ground**: when `groundModulate` is set, `sharp.modulate({ brightness, saturation })` after the
   resize; otherwise unchanged.
2. **Edge**: the fill crop starts at `fillTop`; with no lip the band is the fill rows only
   (`composedHeight = fillRows`); `groundModulate` applies to the band too (the lip shows the
   ground). Still fully opaque, still one image.
3. **Atlas**: props, obstacles and (crypt) the torch handle are resized, trimmed and packed as
   today. The fire frames are resized by their scales, each composited bottom-centred onto one
   canvas of the largest scaled width × height, then trimmed with that canvas as `sourceW`/`sourceH`
   (so every fire frame has the same pivot). A piece with `cropToAlpha` is cropped to its opaque
   box first, so the resize halo falls off the canvas and the trim leaves the frame untrimmed. Frame names: piece keys (`torch`, `fire_1`–`fire_7`,
   `bone_<n>`).
4. Budget, page limit, exit code 2 over budget and "nothing written for any look" are unchanged
   (for the selected looks).

## `src/assets/stages/SOURCES.md` (by hand)

One section per pack (Summer, Autumn, Tropical, Winter, Top Down Dungeon, Skull and Bone RPG
Icons): CraftPix id and folder, every file per role (ground, edge band with its rows, each prop,
obstacle, torch handle and fire frame) with its scale, the height caps, and the CraftPix licence
terms as for the meadow.

## Checks (Vitest)

- `tests/unit/stageArt/buildConfig.spec.ts`: five entries, one per `LOOK_IDS` id, in order; each
  look's folders and files (research R2, R4); keys unique per look across props, obstacles and
  torch frames; scales > 0; allowed-piece rules per look (the R2 "not used" pieces never appear;
  no `building_`, `road_`, `river`, `lake`; crypt: no gold, gem, key, trophy, chest or acid piece);
  the build lists equal the look's `props`/`obstacles` frames and its torch frames; only the bone
  pieces set `cropToAlpha`, and each bone scale is `24 / cropped height` rounded down to 0.01; lip fields both
  or neither; `selectLookBuilds` cases; `checkStageInputs` with `sourceDir` (paths, a missing
  folder reported once) and with a build subset.
- `tests/unit/stageArt/stageAssetsBudget.spec.ts`, for each built look: exactly the four files;
  total ≤ 524,288; page ≤ 2048; frames = props ∪ obstacles ∪ torch keys; prop heights ≤
  `PROP_MAX_HEIGHT_PX`, obstacle heights ≤ `OBSTACLE_MAX_HEIGHT_PX`, frame widths ≤ `2 ×
  PROP_FIELD_MARGIN_PX` (every atlas frame, torch frames included); every prop and obstacle frame
  untrimmed (`sourceSize` equals the frame size, so the layout box is the visible picture); every
  obstacle shape inside its frame; torch and fire frames ≤
  `edgeWidthPx` tall together (handle height + fire height ≤ `edgeWidthPx`), all fire frames with
  the same `sourceSize`, each bottom-aligned and centred within 1 px; ground and edge ≤ 2048 px;
  edge fully opaque; the ground luminance band (research R7 formula: mean sRGB colour tinted per
  channel, WCAG-linearised, `Y = 0.2126 R + 0.7152 G + 0.0722 B`) with the tier I tint in `[0.08,
  0.45]`, with the tier X tint ≥ 0.05 (meadow ≈ 0.25).
- `tests/unit/stageArt/meadowUnchanged.spec.ts` (new): the SHA-256 of the meadow's four committed
  files equal the values recorded at the start of the feature (FR-013).
