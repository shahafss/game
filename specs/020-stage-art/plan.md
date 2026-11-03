# Implementation Plan: Stage Art, Slice A — Stage Looks and the Sunlit Meadow

**Branch**: `020-stage-art` (created by the user) | **Date**: 2026-11-01 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/020-stage-art/spec.md`

## Summary

Every stage names a look by id (`lookId` replaces the unused `background`), the five themes are
renamed to the bright-to-dark arc, and each look has an I–X tier table (clearly duskier at X, still the same look) built from two
endpoints. The Sunlit Meadow gets its full look: a muted tileable grass ground, a cobble-and-lip
edge band drawn in a 64 px strip outside the field (the camera limits grow by that strip, the
playable area does not), about 210 low walk-over props from the Summer pack placed by a pure
seeded jittered-grid layout per stage and drawn in one Phaser 4 `SpriteGPULayer`, a small pool of
world-anchored pollen specks and a one-quad tinted vignette. The other four looks use a fallback that
is today's ground and border, unchanged. Art is built by a new hand-run script
(`scripts/stage-art`, same patterns as `scripts/effect-art`) into `src/assets/stages/<lookId>/`
under a 512 KB per-look budget, and `RunScene.preload` downloads only the starting stage's look.
`StageDirector` keeps today's spawn geometry by fitting the camera view back inside the field.
No gameplay rule, bridge event, server endpoint or player state changes. Details:
[research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), Node 22 (type stripping for the build script)

**Primary Dependencies**: Phaser 4.0.0 (WebGL: `TileSprite`, `SpriteGPULayer`, canvas texture),
Vite 8; `sharp` (existing dev dependency, build only). No new dependency.

**Storage**: Generated files committed under `src/assets/stages/`; no save, server or schema change

**Testing**: Vitest + happy-dom (`tests/helpers/phaserStub`, RunScene prototype probes as in
`tests/unit/game/runSceneHeroArt.spec.ts`); Cypress `stage-lock.cy.ts` updated for the new names

**Target Platform**: Mobile web and Capacitor (iPhone 11 floor), desktop web

**Project Type**: Web game client (Vue + Phaser); the NestJS server receives `src/data` and
`src/types` through `sync-shared.mjs`, so `npm run verify:server` runs for those changes

**Performance Goals**: with 3,000 enemies on stage 1 on an iPhone 11, within 3 fps of the build
before this feature (FR-019, SC-003); no object created by the stage art after `create()` (FR-020)

**Constraints**: ≤ 524,288 bytes per look (WebP + gzipped JSON), atlas page ≤ 2048 px (FR-017);
only the starting stage's look is downloaded (FR-018); no full-screen filters; playable area, hero
limits, spawning, arena and rewards unchanged (FR-006, FR-008, SC-005); props ≤ about half the
hero's 48 px height (FR-007)

**Scale/Scope**: 1 look with art (4 files, ~22 prop pieces), 5 look ids, 50 stages renamed;
about 12 new and 12 changed source/test files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| Principle | Check | Status |
|-----------|-------|--------|
| I. Bridge-Only Boundary | Phaser-only rendering; no bridge event. New pure modules in `src/types` (`stageLooks.ts`) and `src/data` (`stageLooks.config.ts`, `stageLayout.rules.ts`, `spawnView.rules.ts`, `world.config.ts`) import only `src/types`/`src/data` (incl. `rng.ts`); no Phaser, Vue, DOM or npm deps, so the server's synced copy stays pure. Asset URLs live in `src/game/stageArt/`. | PASS |
| II. Server-Owned Player State | No player state; stage ids, unlocks, rewards unchanged (FR-003). Layout is never saved. | PASS |
| III. Test-First | Each task starts with a failing Vitest spec (R14). Tests encoding the old names/`background` are updated in the renaming task with the reason. Gates per task; `verify:server` for `src/data`/`src/types` tasks. | PASS |
| IV. Strict TS & Style | No `any`; `import type`; descriptive names; no semicolons. | PASS |
| V. Mobile-First Performance | All objects built in `create()`; props in one GPU layer (no per-frame CPU, one draw call); pollen a fixed pool with allocation-free `update`; vignette one quad, no filter; `fitViewInsideWorld` writes into a scratch rect. iPhone 11 check in the quickstart. | PASS |
| VI. Simplicity & Small Systems | Two small systems (`StageLookSystem`, `AmbientParticles`); `RunScene` only wires them and loses its three background builders. One build script folder like `effect-art`. Dead `background` field removed. New config only where the spec asks (look data, tiers). One small Vite config change with a stated need (R10). | PASS |
| VII. Security | No secrets; packs stay outside the repo (only built output + SOURCES.md). | PASS |
| VIII. Fair Economy | Not affected. | PASS |
| IX. Portable Run Logic | The layout and spawn-view rules are pure in `src/data`; the layout's randomness comes from a seed derived from the stage (it never affects a run's result). | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/020-stage-art/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── stage-art-build.md     # scripts/stage-art: config, build, budget
│   └── stage-look-system.md   # assets map, RunScene wiring, StageLookSystem, AmbientParticles, StageDirector
├── checklists/requirements.md
└── tasks.md                   # /speckit-tasks
```

### Source Code (repository root)

```text
scripts/stage-art/
├── config.ts                  # NEW: STAGE_LOOK_BUILDS, budget, checkStageInputs
├── inlineLimit.ts             # NEW: stageArtInlineLimit (used by vite.config.ts)
└── build.ts                   # NEW: ground, edge band, props atlas, budget, write

src/
├── assets/stages/
│   ├── SOURCES.md             # NEW (hand-written)
│   └── sunlitMeadow/          # NEW (generated): ground.webp, edge.webp, props-atlas.webp|json
├── types/
│   ├── stageLooks.ts          # NEW: LookId, StageLook, LookTier, LookArt, PropPiece
│   └── stages.ts              # CHANGED: background → lookId
├── data/
│   ├── world.config.ts        # NEW: WORLD_HALF_PX etc. (moved from RunScene)
│   ├── stageLooks.config.ts   # NEW: LOOKS, LOOK_IDS, layout/depth/pollen constants
│   ├── stageLayout.rules.ts   # NEW: buildTierTable, resolveStageLook, FALLBACK_LOOK, buildPropLayout, mulColor
│   ├── spawnView.rules.ts     # NEW: fitViewInsideWorld
│   └── stages.config.ts       # CHANGED: new theme names/descriptions, lookId, stageTierIndex
├── game/
│   ├── stageArt/stageArtAssets.ts   # NEW: URLs and texture keys per look
│   ├── systems/StageLookSystem.ts   # NEW: art path + fallback (today's ground/border moved here)
│   ├── systems/AmbientParticles.ts  # NEW: pollen pool
│   ├── systems/StageDirector.ts     # CHANGED: spawn view fitted inside the field
│   └── scenes/RunScene.ts           # CHANGED: preload look, StageLookSystem wiring, camera margin
vite.config.ts                 # CHANGED: never inline src/assets/stages/**
package.json                   # CHANGED: stage-art:build script
docs/vision.md                 # CHANGED: theme names (lines 23, 114)

tests/unit/
├── data/stagesRules.spec.ts          # CHANGED: new names, lookId, stageTierIndex
├── data/world.spec.ts                # NEW
├── stageArt/inlineLimit.spec.ts      # NEW
├── data/stageLooks.spec.ts           # NEW: looks, tier tables
├── data/stageLayout.spec.ts          # NEW: layout determinism, bounds, spacing
├── data/spawnView.spec.ts            # NEW
├── stageArt/buildConfig.spec.ts      # NEW
├── stageArt/stageAssetsBudget.spec.ts # NEW
├── game/stageArtAssets.spec.ts       # NEW
├── systems/StageLookSystem.spec.ts   # NEW
├── systems/AmbientParticles.spec.ts  # NEW
├── systems/StageDirector.spec.ts     # EXTENDED: spawn view near an edge
├── game/runSceneStageLook.spec.ts    # NEW: preload/create/update/shutdown wiring
├── components/StageCard.spec.ts, components/MaterialTooltip.spec.ts # CHANGED: names
└── (helpers) tests/helpers/phaserStub.ts # EXTENDED: tileSprite, spriteGPULayer, createCanvas stubs
cypress/e2e/stage-lock.cy.ts          # CHANGED: "Cursed Crypt IX" → "Sunlit Meadow IX"
```

**Structure Decision**: the existing single client layout, following the art-pipeline pattern of
features 017–019 (`scripts/<area>-art`, `src/assets/<area>/` with `SOURCES.md`, a Phaser-side
assets map under `src/game/`). Look data is pure shared data so slice B (obstacles) and later
server-run play can reuse the layout.

## Phases

- **Phase 0 (research.md)**: R1–R14, no open unknowns.
- **Phase 1 (design)**: [data-model.md](./data-model.md), [contracts/](./contracts/),
  [quickstart.md](./quickstart.md).
- **Implementation order** (for tasks): (1) stage data: look id type, renamed themes,
  `stageTierIndex`, tests, docs and Cypress names (US4); (2) world constants moved; look data,
  tier tables, layout and colour rules (US2, US3); (3) spawn view rule and `StageDirector` (FR-006);
  (4) build script, built meadow art, SOURCES.md, budget tests (FR-016, FR-017); (5) assets map,
  Vite inline rule, `RunScene.preload` (FR-018); (6) `StageLookSystem` (fallback moved, then
  ground, edge, props, vignette) and `AmbientParticles`; (7) RunScene wiring (create, camera
  bounds, update, shutdown) (US1); (8) allocation check, by-eye tuning and the iPhone 11 frame-rate
  check with the user (US5).

## Complexity Tracking

No constitution violations. Two choices worth recording:

| Choice | Why needed | Simpler alternative rejected because |
|--------|------------|-------------------------------------|
| `SpriteGPULayer` for the props (new Phaser 4 object to this project) | ~500 static props next to 3,000 enemies on an iPhone 11 (FR-019/FR-020): one draw call, no per-frame CPU | One `Image` per prop adds ~500 transformed objects per frame; kept as the fallback drawing if the device check fails |
| `StageDirector` fits the camera view inside the field before spawning | The camera may now show the edge strip, which would move spawn lines near edges (FR-006 "spawn points stay as today") | Passing the raw view changes spawn geometry; keeping the old camera bounds contradicts Clarification Q1 |
