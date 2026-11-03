# Implementation Plan: Stage Art, Slice C — The Other Four Stage Looks

**Branch**: none of its own; works on the current branch `020-021-stage-art` (all stage-art slices
in one PR, the user renames it) | **Date**: 2026-11-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/022-stage-looks/spec.md`

## Summary

Autumn Forest, Emerald Jungle, Frostpeak Pass and Dark Crypt get the meadow's full look through
the slice A/B pipeline: one more `scripts/stage-art` build entry, one more `STAGE_ART_URLS` entry
and one more `LookArt` each. The three RPG tilesets reuse the meadow's ground and cliff-edge recipe
with their own grass, leaf, snow pieces; the crypt uses the dungeon floor, a stone wall band cut
from `wall_1`, crates, barrels, blocks and broken columns as obstacles, and Skull and Bone icons as
floor scatter (a second pack via a per-piece `sourceDir`). Obstacles, collision, steering, arena
fade and drops run unchanged on every look. Three new pieces: per-look particle kinds (`leaves`
fall and sway, `fireflies` pulse, `snow` falls, `dust` hangs; the meadow's `pollen` unchanged) in
the existing `AmbientParticles`; animated torches on the crypt wall (a pure torch layout and a small
`EdgeTorches` system that steps the pack's seven fire frames); and readability levers on the look
only (ground tint, build-time brightness/saturation, per-look obstacle shadow and vignette colour)
with an automated ground-luminance band. The meadow's art files are never rebuilt (a look filter
on the build) and its layouts, pollen and values stay identical. No gameplay rule, bridge event,
server endpoint or player state changes. Details: [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), Node 22 (type stripping for the build script)

**Primary Dependencies**: Phaser 4.0.0 (TileSprite, SpriteGPULayer, Image `setFrame`), Vite 8;
`sharp` (existing dev dependency, build and asset tests only). No new dependency.

**Storage**: Generated files committed under `src/assets/stages/<lookId>/` for the four looks; no
save, server or schema change

**Testing**: Vitest + happy-dom (`tests/helpers/phaserStub`, RunScene prototype probes; extended
only if a call is missing, for example `fillEllipse`); Cypress unchanged (plays stage 1 only)

**Target Platform**: Mobile web and Capacitor (iPhone 11 floor), desktop web

**Project Type**: Web game client (Vue + Phaser); `src/data`/`src/types` reach the NestJS server
through `sync-shared.mjs`, so `npm run verify:server` runs for those tasks

**Performance Goals**: with 3,000 enemies on stages 2–5 on an iPhone 11, within 3 fps of stage 1
in the same build (FR-019, SC-005); no object created per frame after setup (FR-020): particles and
torches step typed arrays and existing images

**Constraints**: ≤ 524,288 bytes per look, page ≤ 2048 px, four files per look (FR-014); props ≤
24 px, obstacles ≤ 32 px, slice B shape rules (FR-003, FR-008); only the pieces of research R2;
meadow files, layouts and pollen identical (FR-013); only the particles and the crypt torches move
(FR-007)

**Scale/Scope**: 4 looks; per look ~10–16 props, 9–12 obstacles; crypt + 1 torch handle, 7 fire
frames, 32 torches; 5 particle kinds; about 3 new and 15 changed source/test files plus 16 built
asset files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| Principle | Check | Status |
|-----------|-------|--------|
| I. Bridge-Only Boundary | Phaser-only drawing; no bridge event. New pure code (`buildEdgeTorchLayout`, `PARTICLE_TUNING`, new types) imports only `src/types`/`src/data`; no Phaser, Vue, DOM or npm deps, so the server's synced copy stays pure. Asset URLs stay in `src/game/stageArt/`. | PASS |
| II. Server-Owned Player State | No player state; layouts, particles and torches are never saved. | PASS |
| III. Test-First | Every task starts with a failing Vitest spec (research R13); the tests that encoded "only the meadow has art" are updated in the task that changes it, with the reason (research R11); meadow goldens and file hashes pin FR-013. Gates per task; `verify:server` for `src/data`/`src/types` tasks. | PASS |
| IV. Strict TS & Style | No `any`; `import type`; descriptive names; no semicolons. | PASS |
| V. Mobile-First Performance | Everything built in the constructor; particles and torches step allocation-free (torch `setFrame` only on a frame boundary); 64 torch images and ≤ 48 specks per look; iPhone 11 check (quickstart 7). | PASS |
| VI. Simplicity & Small Systems | One new small system (`EdgeTorches`) owned by `StageLookSystem`; the four looks are data plus build entries; `AmbientParticles` gains a tuning table instead of new classes. New build options (`sourceDir`, `fillTop`/optional lip, `groundModulate`, `torch`, look filter) each have a stated need (research R3, R4, R7, R5, R9). Dead code removed: `lookWithoutArt`, `OBSTACLE_SHADOW_COLOR`. | PASS |
| VII. Security | No secrets; packs stay outside the repo (only built output + SOURCES.md). | PASS |
| VIII. Fair Economy | Not affected; loot-like pack pieces are left out so props never read as drops. | PASS |
| IX. Portable Run Logic | Layouts (props, obstacles, torches) are pure in `src/data`, seeded from the stage; collision rules unchanged. Particles and torch frames are visual only and use seeded or index-derived values. | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/022-stage-looks/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── stage-art-build.md     # build entries, look filter, sourceDir, crypt band, torch frames, asset tests
│   └── stage-looks-in-run.md  # torch layout, particle kinds, EdgeTorches, StageLookSystem, tests per look
├── checklists/requirements.md
└── tasks.md                   # /speckit-tasks
```

### Source Code (repository root)

```text
scripts/stage-art/
├── config.ts                  # CHANGED: 4 new entries, sourceDir, fillTop/optional lip, groundModulate, torch, selectLookBuilds
└── build.ts                   # CHANGED: look filter, modulate, lip-less band, fire-frame alignment

src/
├── assets/stages/
│   ├── SOURCES.md             # CHANGED: five more packs
│   ├── autumnForest/, emeraldJungle/, frostpeakPass/, darkCrypt/   # NEW (generated, 4 files each)
│   └── sunlitMeadow/          # UNCHANGED (not rebuilt)
├── types/stageLooks.ts        # CHANGED: ParticleKind, ParticleTuning, EdgeTorchArt; LookArt fields
├── data/
│   ├── stageLooks.config.ts   # CHANGED: four looks' art + tiers, PARTICLE_TUNING, TORCH_DEPTH; removals
│   └── stageLayout.rules.ts   # CHANGED: buildEdgeTorchLayout
└── game/
    ├── stageArt/stageArtAssets.ts   # CHANGED: four URL entries
    ├── systems/AmbientParticles.ts  # CHANGED: tuning (kinds, sway, tilt, pulse, leaf texture)
    ├── systems/EdgeTorches.ts       # NEW
    ├── systems/StageLookSystem.ts   # CHANGED: torches, particle kind/colour
    └── systems/StageObstacles.ts    # CHANGED: per-look shadow colour

tests/unit/
├── stageArt/buildConfig.spec.ts, stageArt/stageAssetsBudget.spec.ts  # CHANGED (per look)
├── stageArt/meadowUnchanged.spec.ts       # NEW: meadow file hashes
├── data/stageLooks.spec.ts, data/stageLayout.spec.ts                 # CHANGED
├── data/obstacleLayout.spec.ts, data/obstacleCollision.spec.ts       # EXTENDED (every look)
├── game/stageArtAssets.spec.ts, game/runSceneStageLook.spec.ts       # CHANGED
├── systems/AmbientParticles.spec.ts, systems/StageLookSystem.spec.ts, systems/StageObstacles.spec.ts  # CHANGED
├── systems/EdgeTorches.spec.ts            # NEW
└── (helpers) tests/helpers/phaserStub.ts  # EXTENDED if needed
```

**Structure Decision**: the existing client layout and the slice A/B pattern: pure look data and
rules in `src/data` (shared with the server), one Phaser system per concern under
`src/game/systems`, the hand-run build in `scripts/stage-art`. `EdgeTorches` sits under
`StageLookSystem` (like `StageObstacles`) because the torches are part of the look's edge.

## Phases

- **Phase 0 (research.md)**: R1–R13, no open unknowns.
- **Phase 1 (design)**: [data-model.md](./data-model.md), [contracts/](./contracts/),
  [quickstart.md](./quickstart.md).
- **Implementation order** (for tasks): (1) meadow pins (file hashes, pollen golden) before any
  change (FR-013); (2) build config and script: look filter, `sourceDir`, lip-less band,
  `groundModulate`, torch frames, the four build entries (FR-002, FR-006, FR-015); (3) run the build
  for the four looks, SOURCES.md (FR-014, FR-015); (4) types and look data: the four `LookArt`s with
  shapes from the built frame sizes, tiers, particle tuning, shadow colour, removals; asset tests
  per look incl. luminance band (FR-001, FR-003–FR-005, FR-008, FR-010, FR-011, FR-017);
  `STAGE_ART_URLS` (FR-014); (5) obstacle and layout tests on every look (FR-009, FR-012, SC-002,
  SC-003); (6) particle kinds in `AmbientParticles` (FR-005); (7) torch layout, `EdgeTorches` and
  `StageLookSystem` wiring, the R11 test updates (FR-006, FR-007, FR-016, SC-001); (8) allocation
  check, by-eye tuning with the user (readability, particles, torches), iPhone 11 frame-rate check,
  final gates (US3, US4, SC-005–SC-008).

## Complexity Tracking

No constitution violations. Choices worth recording:

| Choice | Why needed | Simpler alternative rejected because |
|--------|------------|-------------------------------------|
| Build-time `groundModulate` besides the run-time tint | A multiply tint can only darken: the crypt floor (luminance 0.07) must be lightened and the jungle desaturated for readability (FR-017) | Tint only cannot lighten; editing the pack PNGs by hand is not reproducible |
| Manual frame stepping in `EdgeTorches` instead of Phaser `anims` | One 350 ms loop on 32 images; allocation-free, testable with the existing stub | `anims` needs a global animation per game and stub support for no gain |
| A look filter on the build script | The meadow's committed files must stay byte-identical (FR-013); the WebP encoder is not guaranteed stable across sharp versions | Rebuilding all looks risks a meadow diff that then needs reverting by hand |
