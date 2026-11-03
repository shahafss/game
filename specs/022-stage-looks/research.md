# Research: Stage Art, Slice C — The Other Four Stage Looks (feature 022)

All Technical Context unknowns are resolved below. Facts were checked on 2026-11-02 against the
code (`scripts/stage-art/{config,build}.ts`, `src/types/stageLooks.ts`,
`src/data/{stageLooks.config,stageLayout.rules,obstacleLayout.rules,obstacleCollision.rules}.ts`,
`src/game/systems/{StageLookSystem,AmbientParticles,StageObstacles}.ts`,
`src/game/stageArt/stageArtAssets.ts`, `RunScene.preload`) and against the packs in `~/Downloads`
(contact sheets and pixel measurements made with `sharp`). Slices A and B (`specs/020-stage-art/`,
`specs/021-meadow-obstacles/`) are reused unchanged wherever this file does not say otherwise.

## R1. One look = one more entry in the existing pipeline (no new system for the four looks)

- **Decision**: each of the four looks is one more `STAGE_LOOK_BUILDS` entry (built into
  `src/assets/stages/<lookId>/`, the same four files), one more `STAGE_ART_URLS` entry and its own
  `LookArt` and tier endpoints in `LOOKS`. The ground, edge, props, obstacles, collision, steering,
  arena fade, drop placement, DEV outlines and vignette code paths are already per look
  (`lookId` in every key, seed and texture); they run for the new looks without change.
  `RunScene` does not change: `preload` already loads `STAGE_ART_URLS[look.lookId]` when the look
  has art, and `StageLookSystem` already falls back when a texture is missing (FR-016).
- **Rationale**: slices A and B were built for this (020 research "future: 20 looks"). Only three
  things are new: per-look particle kinds (Q1, R6), the crypt's torch edge (Q2, R4, R5) and a
  second pack for the crypt's bone scatter (R3).
- **Alternatives**: a per-look subclass of `StageLookSystem` (rejected: data differs, code does not).

## R2. Pieces per look (FR-002, FR-003, FR-008)

Pack check (contact sheets, 2026-11-02). Autumn, Tropical and Winter use the Summer pack's file
layout (`bg.png`, `land_1`–`land_18`, `greenery_*`, `stones_*`, `decor_*`, `tree_*`); the numbers
mean different pieces in each pack, so every list is per pack.

| Look | Walk-over props (never block) | Obstacles (block) | Not used |
|------|------|------|------|
| Autumn Forest (611011) | `greenery_1`–`greenery_9` (yellow grass, leafy plants, berry bush `greenery_9`), `decor_5`–`decor_7` (mud puddles, weight 0.5) | `stones_2`–`stones_6` (rocks; `stones_2` and `stones_4` rock piles, weight 0.6), `decor_1` (barrel, 0.6), `tree_13`–`tree_15` (stumps) | `stones_1` (tall upright rock), trees, buildings, scarecrow, gallows, signs, fences, haystack, basket |
| Emerald Jungle (781551) | `greenery_1` (low hedge strip), `greenery_2`–`greenery_5`, `greenery_7` (flower), `greenery_8`–`greenery_10`, `decor_5` (skull, weight 0.3) | `stones_4`–`stones_9` (mossy boulders), `stones_10` (small rock), `tree_11` (stump), `tree_13` (stump), `decor_1` (bowl, 0.6) | `stones_1`–`stones_3` (moai and statues, tall), `stones_11` (too small for the 10 px half-thickness), `greenery_6` (a small tree), palms, campfire (`decor_4`, smoke looks animated), signs, poles, buildings, lake |
| Frostpeak Pass (891123) | `greenery_1`–`greenery_9` (snowy grass and plants, berry bush) | `stones_2` (gravel pile, 0.6, like the meadow's rock pile), `stones_3`–`stones_7` (snowy rocks), `decor_9` (barrel, 0.6), `tree_13`–`tree_15` (snowy stumps) | `stones_1` (huge), snowman, trough, kennel, fences, signs, lamps, trees, buildings, river |
| Dark Crypt (891134 + 101210) | dungeon `greenery_1`, `greenery_3`, `greenery_4` (low dead roots), `greenery_6`, `greenery_7` (low dark shrubs), `decor_14`, `decor_15` (floor cracks), `decor_31` (floor hole); bone icons `bone_1`, `bone_3` (skulls), `bone_15`, `bone_17`, `bone_21` (bones), `bone_41` (rib cage) from Skull and Bone `PNG/without_shadow/<n>.png` | `decor_2` (barrel), `decor_17` (barrel on its side), `decor_20` (low crate), `decor_21` (crate), `bricks_3`, `bricks_5` (stone blocks), `bricks_7` (fallen column), `bricks_9`, `bricks_10` (broken column stumps), `stones_4`, `stones_6`, `stones_7` (dark boulders) | gold piles, gems, keys, trophies and chests (`decor_6`, `decor_18`, `decor_19`, `decor_22`–`decor_25`, `decor_34`–`decor_42`: they read as loot, FR-017), acid pools (`decor_26`–`decor_28`: bright green reads as a hazard or a green enemy) and the acid barrel `decor_16`, upright columns `bricks_6`, tall rocks `stones_1`/`stones_2`, walls, doors, houses, spikes and traps, torches (`decor_5`, `decor_29`, `decor_30`: edge only, R4) |

- **Scales** (build config, by eye, as on the meadow): a prop's start scale is
  `min(0.4, 24 / source height)`, an obstacle's `min(0.5, 31 / source height)`; the implementer
  lowers a scale where the build report shows a trimmed frame above `PROP_MAX_HEIGHT_PX` (24) or
  `OBSTACLE_MAX_HEIGHT_PX` (32), and checks that every obstacle frame is at least
  `2 × OBSTACLE_MIN_HALF_THICKNESS_PX` (20) px on both sides so its shape fits (021 data-model
  rule). Frame widths stay ≤ `2 × PROP_FIELD_MARGIN_PX` (the 020 budget test).
- **Shapes**: per piece, from the 021 data-model start rules applied to the built frame sizes
  (round rocks: about `w/2 − 2` by 10 px half thickness, full corner radius; barrels, crates,
  blocks and stumps: boxes with corner radius 4–5), tuned by eye with the DEV outlines.
- **Weights**: 1 by default; puddles 0.5, rock piles/barrels/bowls 0.6, the jungle skull 0.3.
- **Counts**: `propCount` 50, `obstacleCount` 32, `startClearRadiusPx` 240 on every look (the
  meadow's values; FR-011 allows them to differ, tuned by eye).
- **Rationale**: the user's rules from slices A and B (low pieces only, short solid obstacles, no
  tall 3/4 pieces, tell by kind what blocks) applied to each pack; FR-003 "no prop of an obstacle
  kind" holds because every stone, stump, barrel, crate and block is an obstacle and every prop is
  a plant, a puddle, a crack, a hole or a bone. Loot-like pieces are left out so props never read
  as drops.
- **Alternatives**: bones as obstacles (rejected: too flat to read as solid); acid pools as props
  (rejected: they look like a damaging hazard, which the spec rules out inside the field).

## R3. A second pack for the crypt's bones (FR-002)

- **Decision**: `StagePieceSource` gains an optional `sourceDir: string`, a folder relative to the
  packs dir (for example `craftpix-net-101210-skull-and-bone-rpg-icons/PNG/without_shadow`); when
  it is set the piece's file is read from there instead of `<packFolder>/<pngDir>`. The Skull and
  Bone files are named `1.png`–`48.png`, so their atlas keys are `bone_<n>` (keys stay unique
  within a look, the existing test). `checkStageInputs` checks those files too and reports a
  missing folder once by its first path segment (the pack folder).
- **Rationale**: one optional field covers both extra sources the crypt needs (the icon pack and
  the dungeon pack's `Animations_fire/SCML/PNG` folder, R5); the meadow entry does not change.
- **Alternatives**: copying the icons into the dungeon pack folder (rejected: the packs stay as
  downloaded); a list of packs per look (rejected: more structure than two folders need).

## R4. Themed edges (FR-001, FR-006)

- **Autumn, Jungle, Frost**: measured: `land_17` is 237 fully opaque rows on top in all three
  packs, `land_18` is fully opaque, both 256 px wide and seamless along x, exactly as the Summer
  pack. **Decision**: the meadow's edge recipe unchanged (`land_18` bottom 48 rows as the lip above
  `land_17` top 237 rows, scale 0.225 → 64 px band, `edgeWidthPx` 64). Each pack's lip shows its
  own ground (yellow grass, jungle grass, snow) above brown cobbles, the "cliff" of US1 #4.
- **Crypt**: the dungeon pack has no land edge tiles. Measured: `wall_1` (stone cap on top, cobble
  wall below) is fully opaque in rows 11–240 and seamless along x (left and right columns differ
  by about 2 levels on average). **Decision**: the band is `wall_1` rows 11–240 (230 rows) alone,
  scaled 64 / 230 ≈ 0.278, so the cap faces the field as the meadow's lip does. `EdgeBandSource`
  gets `fillTop` (first kept row, default 0) and an optional lip (`lipFile`/`lipRows` absent → the
  band is the fill rows only); the band stays fully opaque, as the 020 budget test requires.
- **Rationale**: one band image per look keeps the four-strip drawing of `StageLookSystem`
  unchanged; `wall_1` already pairs the cap and the wall, so no compositing is needed.
- **Alternatives**: `wall_4` cap above `wall_8` (rejected: `wall_4` has only 21 fully opaque rows
  and transparent padding that `removeAlpha` would turn black); a dark fade (the user chose the
  wall, Q2).

## R5. Crypt torches: build, layout and animation (FR-006, FR-007, FR-020, SC-008)

- **Pieces**: the torch handle `decor_29` (49×107) and the seven fire frames
  `Animations_fire/SCML/PNG/1.png`–`7.png` (44–68 × 87–104 px). The Spriter file plays them 50 ms
  each (350 ms loop) with the pivot at the bottom centre.
- **Build decision**: `StageLookBuild.torch` (optional) = `{ handle: StagePieceSource, fireFrames:
  StagePieceSource[] }`, packed into the same `props-atlas` page (keys `torch`, `fire_1`–`fire_7`;
  still four files per look). Fire frames are scaled by one shared scale, padded onto one common
  canvas (the largest scaled width × height, each frame bottom-centred), and then trimmed with that
  canvas as the frame's source size, so Phaser draws every frame at the same pivot and the flame
  does not jump. Start scales: handle 0.26 (≈ 28 px), fire 0.2 (≈ 21 px), so a lit torch is about
  44 px, inside the 64 px wall.
- **Layout decision**: a pure `buildEdgeTorchLayout(edgeWidthPx, spacingPx)` in
  `src/data/stageLayout.rules.ts` returns the torch positions: on each of the four strips, at the
  strip's centre line (`WORLD_MAX + edgeWidthPx / 2` from the centre), at `WORLD_MIN + spacing / 2 +
  i × spacing` along it, `i` from 0 while inside the field length. Start spacing 375 px → 8 per side,
  32 torches; none in the corners. Deterministic, no random draw, the same on every crypt stage.
- **Drawing and animation decision**: a new small system `EdgeTorches`
  (`src/game/systems/EdgeTorches.ts`), owned by `StageLookSystem` like `StageObstacles`. Per torch
  one handle image and one fire image (frame `fire_1`, origin bottom centre on top of the handle; the whole torch is centred on its placement so it stays inside the strip and outside the field on every side),
  never rotated (flames point up on every side), depth `TORCH_DEPTH` (−78: over the edge band −80,
  under obstacles and actors, outside the field anyway). `update(deltaMs)` adds to one clock; each
  torch's frame index is `(floor(clock / frameMs) + phase) mod 7` with `phase = (index × 3) mod 7`
  (so neighbours do not flicker in step), and `setFrame` is called only when a torch's index
  changed. Frame names are built once in the constructor: no allocation per frame. The torches
  freeze while the game is paused (Phaser does not call `update`), as the pollen does.
- **Rationale**: 64 static images that change frame every 50 ms cost less than Phaser's animation
  manager per sprite and are easy to test with the Phaser stub (`setFrame` exists there); the
  stub has no animation manager. The torches never light anything (FR-006): no glow, no light.
- **Alternatives**: Phaser `anims` + `Sprite.play` (rejected: needs a global animation created once
  per game and stub support, no gain for one loop); animated `SpriteGPULayer` members (rejected:
  Phaser 4.0.0 GPU-layer animation is new to this project and the 020 shim history shows its
  risks; 64 images are negligible next to 3,000 enemies).

## R6. Per-look particle motion (FR-005, Q1)

- **Decision**: `LookArt.particleKind: ParticleKind` with `ParticleKind = "pollen" | "leaves" |
  "fireflies" | "snow" | "dust"` (one kind per look), and a tuning table `PARTICLE_TUNING:
  Record<ParticleKind, ParticleTuning>` in `stageLooks.config.ts` (texture `dot` or `leaf`, size,
  speed range, heading and spread, alpha range, sway amplitude and period, leaf tilt, pulse
  period). `AmbientParticles` takes the tuning:
  - `pollen` (meadow): exactly today's values and code path (built from the `POLLEN_*` constants;
    heading `π ± π` = a full turn); the per-speck random draws stay the same five in the same order
    (offset x, offset y, speed, heading, alpha), so the meadow's specks are unchanged (FR-013).
  - `leaves` and `snow`: heading down (π/2) with a small spread, a horizontal sway
    `amplitude × sin(phase + 2π t / period)` added when drawing; leaves (`leaf` texture, a small
    code-drawn ellipse) also tilt with the sway. Leaves: 16–30 px/s, sway 10 px / 2.4 s, 5 px;
    snow: 20–40 px/s, sway 4 px / 3 s, 3 px dot, alpha 0.15–0.35.
  - `fireflies`: slow drift (4–10 px/s, any heading), alpha =
    `base × (0.3 + 0.7 × (0.5 + 0.5 sin(phase + 2π t / period)))`, period 2 s, 4 px, alpha
    0.15–0.5.
  - `dust`: very slow drift (1–4 px/s, any heading), faint (alpha 0.12–0.3), 3 px.
  Kinds with a sway or a pulse draw one extra seeded value per speck (its phase) after the five,
  so the pollen path is untouched. All kinds keep the existing wrap into the camera's world view
  plus the margin (falling particles reappear at the top, spec edge case), world anchoring and the
  fixed count per look (no tier scaling). `LookArt.pollenColor` is renamed `particleColor`.
- **Start values** (by eye): autumn `leaves`, 24, 0xd9822b; jungle `fireflies`, 20, 0xfff0c8
  (a pale warm white: away from the green, blue and gold gems, `src/data/xpGems.rules.ts`, on the
  look where green readability is the biggest risk); frost `snow`, 28, 0xffffff, small and faint
  (not read as pale drops or shots); crypt `dust`, 24, 0xb8b0a0. All ≤ `PARTICLE_POOL_MAX` (48).
  Particles stay faint (alpha ≤ 0.6) and small (`sizePx` ≤ 6, a radius: the dot texture is
  `2 × POLLEN_SIZE_PX` wide; the leaf ellipse is drawn `2 × sizePx` by `sizePx`) so they are never
  read as gems or shots (FR-005); T014 checks this by eye against gems, drops and bolts. The full start table is in data-model.md "ParticleTuning start values".
- **Rationale**: one pool class with a small table covers the five kinds; the per-speck work is
  one or two `sin` calls, allocation-free.
- **Alternatives**: Phaser particle emitters (rejected in 020 R7: per-frame allocation and no
  seeded control); one class per kind (rejected: near-copies).

## R7. Readability on each ground (FR-017, FR-018, US3)

Measured mean relative luminance of the source grounds: meadow (built, before its 0xe2e8d4 tint)
0.32, autumn 0.32, jungle 0.17 (saturation 0.73), winter snow 0.82, dungeon floor 0.07.

- **Decision**: two levers, both on the look only (FR-018):
  1. `LookArt.groundTint` (multiplies ground and edge, as on the meadow) to dim and cool or warm.
     (Luminance here: the mean sRGB colour, tinted per channel, linearised with the WCAG transfer,
     `Y = 0.2126 R + 0.7152 G + 0.0722 B`.)
  2. A build-time `StageLookBuild.groundModulate?: { brightness: number; saturation: number }`
     (sharp `modulate`) applied to the ground and the edge band, because a multiply tint can only
     darken: the crypt floor needs lightening and the jungle needs desaturating.
  Start values: autumn tint 0xe4dcc8; jungle modulate saturation 0.7 / brightness 1.1, tint
  0xdce0d0; frost tint 0xb4bccc (snow dimmed to a cool grey-blue so white numbers, pale gems and
  light effects stand out); crypt modulate brightness 1.35, tint 0xffffff.
- **Automated guard**: a unit test reads each built `ground.webp` and checks that its mean relative
  luminance × the look's `groundTint` × tier I tint lies in `[0.08, 0.45]` and × tier X tint stays
  ≥ 0.05 (the meadow, about 0.25, passes; raw snow and raw crypt fail). It catches a ground that is
  near white or near black; the real readability check is the user's by-eye phone test (SC-006).
- **Other levers**: each look's `obstacleShadowColor` (FR-010; slice B's `OBSTACLE_SHADOW_COLOR`
  becomes the meadow's value 0x1a2008): autumn 0x2a1a08, jungle 0x0a1a08, frost 0x283850 (blue
  shadow on snow), crypt 0x000000; vignette colours autumn 0x3a2008, jungle 0x0a2a10, frost
  0x1a2a40, crypt 0x000000.
- **Alternatives**: changing enemy or drop colours (ruled out by FR-018); outlines on enemies
  (same).

## R8. Tier endpoints per look (FR-004)

- **Decision**: each look gets its own `tierEnds`, under the 020 rules (each channel of tier X ≥
  0.65 × tier I; vignette tier X ≥ tier I, difference ≤ 0.25). Start values: autumn and jungle as
  the meadow (0xffffff/0.4 → 0xd8c4a8/0.55); frost 0xffffff/0.4 → 0xc4c8d8/0.55 (a cold dusk);
  crypt 0xffffff/0.5 → 0xc8c0c8/0.7. `lookWithoutArt` is removed (no look uses it any more,
  Principle VI). `StageLook.art` stays `LookArt | null` (the type still models a look without art,
  and every test's `if (art === null) throw` guard stays valid); `FALLBACK_LOOK` stays (FR-016).

## R9. The meadow must not change (FR-013, SC-003)

- **Decision**: (1) the build gets a look filter: `npm run stage-art:build -- <lookId> …` builds and
  writes only the named looks (no argument: all looks; an unknown id fails); slice C builds only the
  four new looks, so the meadow's committed files are never rewritten. (2) The meadow's `LookArt`
  values do not change (the renamed `particleColor` and the moved shadow colour keep their values).
  (3) The existing goldens stay as they are and must pass untouched: the stage-1 obstacle golden
  (`obstacleLayout.spec.ts`), the prop layout tests and the pollen tests. A new test pins that the
  meadow's built files are byte-identical to the ones at the start of the feature (their SHA-256,
  recorded in the test by T002 before anything else changes).
- **Rationale**: the WebP encoder is deterministic for one sharp version, but nothing guarantees
  it across versions; not rebuilding is the safe path.

## R10. Loading and budget (FR-014, SC-004)

- **Decision**: unchanged rules: four files per look, ≤ 524,288 bytes (WebP + gzipped JSON), page
  ≤ 2048 px; `STAGE_ART_URLS` has all five looks; Vite never inlines `src/assets/stages/**`, so a
  look's files are downloaded only by `RunScene.preload` for the starting stage's look. The budget
  test is parameterised over every look in `STAGE_LOOK_BUILDS`. Expected sizes: about 30–60 KB per
  look (the meadow is 31 KB; the crypt adds 8 torch frames and six icons).

## R11. Tests that encoded "only the meadow has art" (Principle III)

These tests encode behaviour this feature changes and are updated in the task that changes it,
with the reason stated (not weakened):
`tests/unit/data/stageLooks.spec.ts` ("gives art to the Sunlit Meadow only", "leaves the four
looks without art without art"), `tests/unit/data/stageLayout.spec.ts` ("resolves a stage of
another theme to a look without art"), `tests/unit/stageArt/buildConfig.spec.ts` ("has exactly
one entry, the meadow"), `tests/unit/stageArt/stageAssetsBudget.spec.ts` (meadow-only),
`tests/unit/game/runSceneStageLook.spec.ts` ("loads no stage art on stage 2", "field-sized camera
bounds for stage 2") and `tests/unit/systems/StageLookSystem.spec.ts` ("fallback path (stage 2, no
art)"): the fallback cases now use a look whose textures are missing (a load failure, FR-016) or
`FALLBACK_LOOK`; stage 2 now loads and draws autumn art.

## R12. Obstacle rules on every look (FR-009, SC-002, edge cases)

- **Decision**: the slice B tests are parameterised over all five looks: layout count, gaps and
  start clearance on every stage of each look (stages n, n+5, …, n+45; the layout throws if the
  grid runs out, so this also proves every layout exists); the SC-002 walker simulation and the
  SC-009 "lone enemy behind an obstacle reaches the hero" test on the first stage of each look;
  `OBSTACLE_MIN_HALF_THICKNESS_PX` and shape-inside-frame checks for every look's pieces.
- **E2E points**: the Cypress fixtures play only stage 1 (`cypress/support/storage.ts`
  `SEED_STAGE_ID = "stage_1"`; `materials.cy.ts` only unlocks stages 2–5 and never starts them).
  The existing stage-1 checks stay. For the spec's edge case "on every look", the resume point
  (400, 300) and loot offsets are also checked on the first stage of each new look (2–5); if one is
  not clear, the task stops and reports (as 021 T004), because moving it would need a layout rule
  change.

## R13. Test-first order (Principle III)

Every implementation task starts with its failing Vitest spec: build config and inputs (pure),
pure torch layout and particle tuning rules, `AmbientParticles` kinds (Phaser stub), `EdgeTorches`
(stub), `StageLookSystem` wiring, look data and built-asset tests (budget, frames, heights, shapes,
luminance band, meadow hashes). Built art is produced by the hand-run script between the config
task and the data task, as in slices A and B.
