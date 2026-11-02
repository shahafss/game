# Research: Stage Art, Slice A (feature 020)

All Technical Context unknowns are resolved below. Facts were checked against the code on
2026-11-01 (`src/game/scenes/RunScene.ts`, `src/data/stages.config.ts`, `scripts/effect-art`,
`scripts/hero-art`, Phaser 4.0.0 in `node_modules/phaser`) and the Summer pack in
`~/Downloads/craftpix-901235-2d-rpg-summer-tileset/PNG`.

## R1. Where the look data lives

- **Decision**: a look id type and the look shapes in `src/types/stageLooks.ts`; the five looks,
  their tier endpoints and the meadow's art data in `src/data/stageLooks.config.ts`; the stage
  gets `lookId` in place of `background` (`src/types/stages.ts`, `src/data/stages.config.ts`).
  The server's copy (`server/src/shared/data/stages.config.ts`) is not edited: it is a gitignored
  copy that `server/scripts/sync-shared.mjs` recreates from `src/` on every server build and test,
  so it stays in step by construction (FR-002). `npm run verify:server` proves it still compiles.
- **Rationale**: `src/data` and `src/types` are the shared pure layer (Principle I); the stage
  already lives there; a look id on the stage (not the theme index) is what lets a later feature
  give each stage its own look by editing stage data only (FR-001).
- **Alternatives**: a look per theme index only (rejected: FR-001); a separate stage→look table
  (rejected: two places to edit).

## R2. Tier index and tier tables

- **Decision**: `stages.config.ts` exports `stageTierIndex(stageNumber)` (0..9, the same formula
  `buildStage` already uses for the numeral) and `buildStage` uses it. Each look defines only its
  tier I and tier X values (`tierEnds: { first, last }`); `buildTierTable(first, last)` in
  `src/data/stageLayout.rules.ts` interpolates the ten entries linearly (colours per RGB channel).
  All five looks get endpoints (FR-015); the four looks without art keep them for slice C.
- **Rationale**: two endpoints make "gentle and monotonic" true by construction and are the
  smallest data that satisfies FR-015; the tier X endpoint is where the user tunes "still clearly
  the meadow".
- **Alternatives**: ten hand-written rows per look (rejected: fifty rows of tuning, easy to make
  non-monotonic).

## R3. Seeded layout (FR-012 to FR-014)

- **Decision**: `buildPropLayout(stageNumber, lookId, art)` in
  `src/data/stageLayout.rules.ts`, pure. Seed: `deriveSeed(LAYOUT_BASE_SEED,
  \`layout:${lookId}:${stageNumber}\`)` from the existing `src/data/rng.ts` (sfc32 + FNV/splitmix),
  with `LAYOUT_BASE_SEED` a fixed 32-hex constant in `stageLooks.config.ts`. Placement is a
  jittered grid: the field minus a margin is cut into `cols × rows` cells (the smallest square grid
  with at least `count` cells, `count = art.propCount`; the tier's `propDensity` was removed at the Phase D feedback 2026-11-02); a seeded shuffle
  picks `count` cells; each prop sits at its cell centre plus a seeded offset of at most
  `PROP_JITTER_SHARE` (0.3) of the cell; the piece is a weighted seeded pick; `flipX` is a seeded
  coin. Not the run seed: the layout must not depend on the run (FR-012, US2 scenario 3).
- **Rationale**: a jittered grid cannot form clumps (two props are at least `(1 − 2 × 0.3)` of a
  cell apart, FR-014) and stays inside the field by construction; the same derivation on any
  device gives the same numbers (integer sfc32, IEEE doubles), so resume and every device match.
  Decoration only, so Principle IX's "randomness that affects a run's result" rule does not apply,
  but the layout is still pure and portable (it can run on the server for later server-run play).
- **Alternatives**: Poisson-disc sampling (rejected: more code for the same no-clump property);
  `Math.random` with the visual-only marker (rejected: FR-012).

## R4. How the props are drawn (FR-009, FR-020)

- **Decision**: one Phaser 4 `SpriteGPULayer` per run (`scene.add.spriteGPULayer(atlasKey,
  count)`), filled once in `create()` with one member per placement (frame, x, y, scaleX ±1,
  tint) by reusing a single member object, at depth `PROP_DEPTH` (−90), never changed afterwards.
- **Rationale**: the layer keeps its members in a GPU buffer and draws them all in one draw call
  with no per-frame CPU work; its doc rates it for "complex backgrounds" and up to a million small
  quads. Off-screen props cost no CPU and no draw call; the GPU discards them before any pixel
  work. This is the cheapest option for FR-019/FR-020 next to 3,000 enemies. Phaser 4 is already
  WebGL-only here (`type: Phaser.WEBGL` in `PhaserBridge`).
- **Alternatives**: one `Image` per prop (rejected: ~500 extra objects transformed and batched
  every frame); images grouped in grid cells and shown/hidden by camera cell (kept as the fallback
  if the GPU layer misbehaves on the iPhone 11 check; same data, only the drawing changes); baking
  props into render textures (rejected: a 3000×3000 RGBA texture is 36 MB).
- **Risk**: `SpriteGPULayer` is new in Phaser 4 and new to this project; the unit stub
  (`tests/helpers/phaserStub.ts`) gains `add.spriteGPULayer`, and the quickstart checks it on a
  real device.

## R5. Ground and edge drawing (FR-005, FR-006)

- **Decision**: two standalone tileable WebP images per look besides the props atlas:
  `ground.webp` (the pack's `bg.png` at the build's ground scale, 0.5 → 128 px) drawn by one
  `TileSprite` covering the field (as today's ground), and `edge.webp`, a band image the build
  composes from the pack's land tiles (a cobble fill from `land_17`, cropped to its top `fillRows`
  fully opaque rows (237 of 256; the rows below fade into a transparent shadow), with the grass-and-dirt lip cut
  from the bottom of `land_18` along its field side), tileable along its length (both sources repeat
  along x: left/right edge difference 1.6 and 0.6 per channel; `land_12` and `land_14` are corner
  pieces with a transparent side and cannot repeat). The edge is four
  `TileSprite`s just outside the field: top and bottom span the field width plus both corners,
  left and right span the field height; each is rotated so the lip faces the field. The band is
  drawn `edgeWidthPx` (64) wide whatever the image height: one uniform tile scale
  `edgeWidthPx / bandImageHeight` on both axes, so the cobbles keep their proportions. Exact source
  tiles, crop and band width are by-eye values in `scripts/stage-art/config.ts` and
  `stageLooks.config.ts`.
- **Rationale**: Phaser 4 `TileSprite` wraps in the shader, supports rotation and has no
  power-of-two rule (`TileSprite.js` doc), so a world-sized quad costs only the visible pixels.
  Repeating a frame from inside a shared atlas risks colour bleeding at the frame border (visible
  seams, FR-005), so the two repeating textures are their own images.
- **Alternatives**: edge pieces as atlas members placed side by side (rejected: seams at every
  joint); four distinct directional cliff tiles (rejected: the pack has no matching set for all
  four sides).

## R6. Camera limits and spawn geometry (FR-006, SC-005)

- **Decision**: a look with an edge grows the camera bounds by `EDGE_WIDTH_PX` on every side
  (`cam.setBounds(WORLD_MIN − m, WORLD_MIN − m, WORLD_SIZE + 2m, WORLD_SIZE + 2m)`); the fallback
  look keeps today's bounds (m = 0, SC-001). The hero's limits, `StageDirector`'s `worldMin`/
  `worldMax`, the arena and the ring positions keep the field. `StageDirector` reads the camera's
  `worldView` in two places (`pickEdgeSpawnPoint`, and once before the branch in `fireEvent`, used
  by rushes and swarms); both now use a "spawn view": the camera view moved back inside the field
  (`fitViewInsideWorld(view, worldMin, worldMax, out)`, pure, `src/data/spawnView.rules.ts`, reusing
  the existing `ViewRect` of `src/data/eventShapes.rules.ts`), which is the view today's camera
  limits would give.
- **Rationale**: with larger bounds the camera keeps following the hero into the edge strip, so the
  raw view slides by up to 64 px near an edge and would move spawn lines, rush starts and swarm positions. Fitting
  the view back reproduces today's geometry (the same spawn lines for the same random draws),
  keeping FR-006's "enemy spawn points stay as today". The camera's lerp means the shift is the
  same as today's view except for a few frames while the camera eases away from an edge; this
  does not touch any server-checked value.
- **Alternatives**: leave `worldView` as is (rejected: spawn lines move near edges); keep today's
  bounds and draw the edge inside the field (rejected: Clarification Q1).
- **Other `worldView` readers**: `EnemyPool` (animation culling, visual) and Blink's auto target
  (`SpecialSkillSystem`, picks visible enemies, which are always inside the field) are unaffected.

## R7. Ambient pollen (FR-010, FR-020)

- **Decision**: `AmbientParticles` (`src/game/systems/AmbientParticles.ts`), a fixed pool of
  `Image`s created once in `create()` (`art.particleCount`, capped by
  `PARTICLE_POOL_MAX`), on a small soft dot texture drawn in code once (`stage_pollen`), in world
  space (`scrollFactor 1`, Phase D feedback 2026-11-02), so the specks stay in place while the
  camera moves past them. The constructor stores only seeded offsets (0..1 per axis), drift
  velocities and alphas: the camera's `worldView` is still empty then (Phaser fills it in
  `preRender`, and the camera is centred on the hero only after the look is set up). The first
  `update` whose `worldView` has a non-zero size places the specks over that view; while it is
  empty nothing is placed or wrapped. After that, `update(delta, cam)` moves the specks by their
  drift and wraps each coordinate with a modulo into the camera's world view grown by
  `POLLEN_VIEW_MARGIN_PX` on each side, so even a large camera jump (the resume `centerOn`) keeps the
  same small pool filling the view; it allocates nothing. It is stepped from `RunScene.update` with `effectiveDelta` (debug speed and
  slow motion apply) and not at all while the scene is paused or idle (they freeze). The view size
  is read each step, so a resize or rotation keeps them filling the view. Depth `POLLEN_DEPTH`
  (20): above the actors ("in the air"), below damage numbers (22); faint and tiny so enemies stay
  readable (FR-011, by eye).
- **Rationale**: a handful of images with known cost; Phaser's particle emitter would also work but
  its time base is the scene clock, not the game's `effectiveDelta`.
- **Alternatives**: a field-wide GPU layer of pollen (rejected: about 800 members to fill
  3000×3000 and no debug-speed control); screen-fixed specks with parallax (the first design,
  rejected at the Phase D feedback: they seemed to follow the camera).

## R8. Vignette (FR-010, FR-020)

- **Decision** (Phase D feedback 2026-11-02: stays screen-fixed, made stronger by the tier's `vignetteAlpha`): one screen-fixed `Image` at depth `VIGNETTE_DEPTH` (21) on a 256×256 radial
  gradient texture drawn once on a canvas texture (`stage_vignette`, transparent centre, white
  edges), tinted with the look's vignette colour and drawn at the tier's vignette alpha, sized to
  the camera each step when the camera size changed (resize, rotation).
- **Rationale**: one alpha-blended quad, no filter (FR-020 forbids full-screen filters), no
  per-frame work besides a size comparison.
- **Alternatives**: a camera filter / post effect (rejected: FR-020); four edge strips (rejected:
  more objects, same fill cost at portrait sizes).

## R9. Colour mood and enemy readability (FR-005, FR-011, FR-015)

- **Decision**: the ground and the props are tinted (multiply) with `groundTint` / `propTint` of the
  look times the tier's `tint`; the vignette uses the look's `vignetteColor` and the tier's
  `vignetteAlpha`. Start values mute the pack's saturated green a little; FR-011/SC-006 are checked
  by eye with the user (every enemy type, elite tint, at every size) and tuned in data only.
- **Rationale**: tint is free in the shader; no filter.

## R10. Loading only the current look (FR-018, SC-004, FR-004)

- **Decision**: `src/game/stageArt/stageArtAssets.ts` maps each look with art to its Vite URLs and
  Phaser keys (`stage_<lookId>_ground`, `_edge`, `_props`). `RunScene.preload()` (which runs after
  `init()`, so the stage is known) loads the three files of the starting stage's look only when it
  has art and they are not cached; a stage of a look without art, and the idle cold boot, load
  nothing. `create()` uses the art only when all three textures exist; otherwise (including a
  failed download) it draws the fallback look, so the run still starts. `vite.config.ts` gets an
  `assetsInlineLimit` function that never inlines files under `src/assets/stages/` (Vite would
  otherwise inline a small file, such as the atlas JSON, into the main bundle that every player
  downloads).
- **Rationale**: Vite URL imports cost nothing until Phaser fetches them; the loader is per stage.
- **Alternatives**: dynamic `import()` of a per-look module (rejected: a URL map is enough and the
  ESLint boundary rules have a blind spot for dynamic import).

## R11. Build pipeline and budget (FR-016, FR-017)

- **Decision**: `scripts/stage-art/config.ts` (pure constants and an input check, as
  `scripts/effect-art/config.ts`) and `scripts/stage-art/build.ts` (sharp), run by hand:
  `STAGE_PACKS_DIR=~/Downloads npm run stage-art:build` (default `$HOME/Downloads`). Per look with
  art it writes `src/assets/stages/<lookId>/ground.webp`, `edge.webp`, `props-atlas.webp`,
  `props-atlas.json`, reusing `packAtlas`/`toPhaserJsonHash`/`alphaBox` and `ATLAS_MAX_SIZE` (2048)
  / `WEBP_OPTIONS` from `scripts/hero-art`. Each prop piece is resized by its own build scale and
  trimmed to its opaque box, so its atlas frame is its drawn size (the game draws at scale 1). The
  budget per look is 524,288 bytes (WebP bytes + gzipped JSON, as the effects budget counts it); the
  build prints the total and exits with code 2 and writes nothing when over budget; a Vitest budget
  test checks the committed files. `src/assets/stages/SOURCES.md` lists the pack, files, scales and
  the CraftPix licence terms, written by hand.
- **Estimate**: about 22 small props + a 128 px ground + a 128×64 band: well under 100 KB.

## R12. Prop pieces and their size (FR-007)

- **Decision**: the meadow uses only these Summer pack files: `greenery_1`–`greenery_10` (grass
  tufts, low bushes, a leafy plant, a berry bush, mushrooms), `stones_2`–`stones_7` (pebble pile and
  small stones), `tree_13`–`tree_15` (stumps), `decor_5`–`decor_7` (mud puddles). Not used:
  `stones_1` (large boulder), `tree_1`–`tree_12` (trees and dead trunks), all other `decor_*`
  (scarecrow, banner, notice board, lamp, signpost, barrel, kennel, boat, nest, hay stack, fence,
  gallows lamp), `building_*`, `road_*`, `river*`, `land_*` (except as edge sources). The pack has
  no separate flower piece; the berry bush is the flowering piece. Each piece has its own build
  scale (start 0.4); a piece whose trimmed height at 0.4 exceeds `PROP_MAX_HEIGHT_PX` gets a
  smaller scale. `PROP_MAX_HEIGHT_PX = 24` (half of `HERO_SCREEN_HEIGHT_PX` 48, FR-007); a unit
  test reads the shipped atlas JSON and checks every frame's height against it.
- **User decision (Phase B gate, 2026-11-01)**: the 24 px cap wins over the 0.4× start scale; 15 of
  the 22 pieces get a smaller per-piece scale (most about 0.2–0.3×). The berry bush counts as the
  flowering prop. FR-007 and FR-020 were reworded accordingly.

## R13. Shared world size

- **Decision**: `WORLD_HALF` (1500) moves from `RunScene.ts` into `src/data/world.config.ts`
  (`WORLD_HALF_PX`, `WORLD_MIN_PX`, `WORLD_MAX_PX`), imported by `RunScene` and the layout rule.
- **Rationale**: the layout rule (pure, `src/data`) must know the field; one source.

## R14. Tests (Principle III)

- **Decision**: Vitest first for every task: pure rules (`stageLayout.rules`, `spawnView.rules`,
  tier table, stage data), the build config check, the shipped-assets budget and frame list, and
  the Phaser systems with `tests/helpers/phaserStub` (`StageLookSystem`, `AmbientParticles`, the
  RunScene preload/create/shutdown wiring as in `runSceneHeroArt.spec.ts`). Tests that encode the
  old names or `background` (`stagesRules.spec.ts`, `StageCard.spec.ts`, `MaterialTooltip.spec.ts`,
  `cypress/e2e/stage-lock.cy.ts`) are updated in the task that renames, with the reason. Frame rate
  on the iPhone 11 (SC-003) and readability (SC-006) are manual checks with the user.
