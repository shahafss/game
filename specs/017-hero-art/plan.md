# Implementation Plan: Hero Art for the Warrior, Archer and Mage

**Branch**: `017-hero-art` | **Date**: 2026-10-31 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/017-hero-art/spec.md`

## Summary

Replace the code-drawn hero (`Player.ts` + `PlayerLayers.ts` + `PlayerAnimator.ts`) and the
lobby's SVG paper doll (`HeroComposite`, `PaperDollPart`) with part-based art. **Since the art
source change in Phase C (2026-10-31, research R19)** the art comes from three CraftPix chibi
packs in one 3/4 view facing right (Armored Knight → Warrior, Archer → Archer, Shaman → Mage;
three characters each); the CraftPix 4-Direction packs and the unapproved Front-only plan (R18)
are dropped. A hand-run Node build script (TypeScript run directly by Node 22, `sharp` for
images) samples each hero's base character rig at 15 fps into a per-hero table of **bone frames**
and writes each character's per-image placement (`parts.json`), so any character's part can be
worn by any hero (`composePart`, shared by the bake and the client). It packs a run atlas and a
lobby atlas (2×) of the nine characters' parts. A pure shared module `src/heroArt/` maps gear to
looks (theme → pack, rarity → character), composes parts and looks up frames; Phaser places
9 part sprites (only on frame changes), mirrors them to face the movement, holds the game's own
weapon PNG from the hand bone (R17, always topmost), plays the per-weapon swing (T040) and
today's hit flash, and plays Died (Dying, 500 ms) before the result screen
(`run:ended.deathAnimMs`). The feature 010 glow moves to the weapon sprite and a knockout glow
copy of the armor parts. The lobby draws the same tables in Canvas 2D (`HeroRigCanvas`,
`HeroPortrait`). The hero's hitbox stays centred at both facings (fixes a T015 regression). No
stats, server or player-state change.

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), Node 22.23 (type stripping for the build script)

**Primary Dependencies**: Vue 3 (TSX), Phaser 4.0.0 (WebGL, Glow filter with `knockout`), Vite 8,
`@emotion/css`; new dev dependency `sharp` (build script and local comparison only)

**Storage**: Generated files committed under `src/assets/heroes/`; no database or save change

**Testing**: Vitest + happy-dom (units; `@vitest-environment node` for file-system tests),
Cypress (E2E, 390×844); a local-only Vitest comparison gated on `HERO_PACKS_DIR`

**Target Platform**: Mobile web and Capacitor (iPhone 11 as the performance floor), desktop web

**Project Type**: Web game client (Vue + Phaser) with a separate NestJS server (untouched)

**Performance Goals**: No frame-rate drop on iPhone 11 at a late stage with a full crowd
(3,000 enemies) and a +15 weapon and armor; hero sprite writes ≤ 15 per second per sprite; zero
per-frame allocation in the hero update

**Constraints**: Hero assets < 1 MB (images by size, JSON gzipped), WebP q90 atlases (clarification 2026-10-31; expected below the 0.57 MB measured for the old set, R19.5); each atlas
one page ≤ 2048 px; raw packs never in the repo; run canvas resolution unchanged; hitbox 13 px
and every balance number unchanged

**Scale/Scope**: 3 heroes, 9 characters (looks), 15 class gear items × 5 rarities, one 3/4 view mirrored (R19), 4 clips
(+ lobby Idle Blinking), 9 part slots + the weapon; ~25 new or rewritten source files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| Principle | Check | Status |
|-----------|-------|--------|
| I. Bridge-Only Boundary | Phaser and Vue share only `src/heroArt/` (pure, new ESLint block + `boundaryGuard.spec.ts` case, R8) and `src/types/heroArt.ts`. Vue never imports `src/game/`. Both bridge changes are declared in `BridgeEventMap` (`run:ended.deathAnimMs`, DEV `cmd:debug-kill-hero`). `src/data` stays untouched by asset imports (it is synced to the server). | PASS |
| II. Server-Owned Player State | No player state, action or server change. The death result is still reported at the moment of death (R13). | PASS |
| III. Test-First | Each task starts with a failing test: mapping, frame lookup, direction, sampler fixtures, bake, packer, size budget, boundary, glow targets, modal delay, canvas attributes, E2E death timing. Outdated tests (`PaperDollPart.spec.ts`, layer-based glow tests, the T020 scale constant) are updated or removed in the task that changes the behaviour, with the reason. | PASS |
| IV. Strict TS & House Style | No `any`; TSX `defineComponent`; Emotion object styles; the build script uses only erasable syntax. | PASS |
| V. Mobile-First Performance | One atlas texture per side; transforms written only on frame change into preallocated objects; glow filters stay at 2; the lobby loop draws at 15 fps and stops when hidden or unmounted; cleanup of bridge listeners, timers and rAF. iPhone 11 check in Polish. | PASS |
| VI. Simplicity | One new dev dependency (`sharp`, justified below); no XML or packer packages; dead code removed (R16); `cmd:debug-kill-hero` DEV-gated. | PASS (see Complexity Tracking) |
| VII. Security | No secrets; the packs' licence forbids sharing the sources: they stay outside the repo, only build output is committed, `SOURCES.md` records the terms. | PASS |
| VIII. Fair Economy | No economy change. | PASS |
| IX. Portable Run Logic | No gameplay rule changes. The new hero logic is visual; the facing rule and frame lookup are pure anyway. No randomness affects a result (the lobby blink uses a marked visual-only `Math.random`). | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/017-hero-art/
├── plan.md              # This file
├── research.md          # Phase 0: R1–R19 (R19 = art source change; R18 rejected)
├── data-model.md        # Phase 1: rig file, atlas, looks, runtime state
├── quickstart.md        # Phase 1: validation guide
├── contracts/
│   ├── bridge-ui.md         # run:ended.deathAnimMs, cmd:debug-kill-hero, lobby components, data attributes
│   ├── hero-art-module.md   # src/heroArt API, HeroRig / WeaponSwing
│   └── build-script.md      # scripts/hero-art input, output, modules
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
scripts/hero-art/                       # NEW, run by hand (node, type stripping)
├── config.ts  scml.ts  spriter.ts  bake.ts  atlas.ts  build.ts

src/
├── assets/heroes/                      # NEW, generated + committed
│   ├── run-atlas.webp|json  lobby-atlas.webp|json
│   ├── warrior.rig.json  archer.rig.json  mage.rig.json  parts.json (R19.2)
│   └── SOURCES.md                      # packs + licence (hand-written)
├── heroArt/                            # NEW, pure, shared by Phaser and Vue
│   ├── assets.ts  looks.ts  frames.ts  compose.ts (R19.2; also imported by the bake)
├── types/heroArt.ts                    # NEW types; events.ts: run:ended.deathAnimMs, cmd:debug-kill-hero
├── data/heroArt.config.ts              # NEW tuning values (locomotion clip, WEAPON_HAND, WEAPON_ART (R17, R19.6), blink, draw scale)
├── game/
│   ├── entities/Player.ts              # rewritten body: HeroRig + WeaponSwing; stats/aim/aura kept
│   ├── entities/player/HeroRig.ts      # NEW
│   ├── entities/player/WeaponSwing.ts  # NEW (from PlayerAnimator's attack tweens)
│   ├── entities/player/HeroItemGlow.ts # new targets, knockout glow copy
│   ├── entities/player/PlayerLayers.ts   # DELETED
│   ├── entities/player/PlayerAnimator.ts # DELETED
│   ├── entities/playerAppearance.ts    # resolveAppearanceItems extended (gloves) or replaced by heroLooks
│   └── scenes/RunScene.ts              # preload atlas + rigs; dying phase; debug kill
├── composables/useHeroArt.ts           # NEW; useRunSync.ts: revealDelayMs
├── components/meta/
│   ├── HeroRigCanvas.tsx  HeroPortrait.tsx  heroCanvasDraw.ts   # NEW
│   ├── PaperDollView.tsx               # HeroComposite hosts HeroRigCanvas + CSS aura
│   ├── PaperDollPart.tsx               # DELETED
│   └── HeroSelectCarousel.tsx          # portraits
├── components/game/RunResultModal.tsx  # reveal delay
├── components/game/DevControls.tsx     # Kill hero button
└── styles/tokens.ts                    # getHeroItemGlowStyle removed if unused

tests/unit/heroArt/                     # NEW: looks, frames, scml, spriterSampler, bake,
                                        # atlasPacker, heroAssetsBudget, packComparison (local)
tests/unit/game/                        # playerGlow, playerAppearance, playerAim updated; heroRig NEW
tests/unit/components/                  # HeroRigCanvas, HeroPortrait NEW; PaperDollView, carousel,
                                        # RunResultModal updated; PaperDollPart.spec DELETED
tests/unit/ci/boundaryGuard.spec.ts     # src/heroArt case
cypress/e2e/hero-art.cy.ts              # NEW; upgrades.cy.ts T020 updated
docs/vision.md                          # §3, §8 step 9, §11 row
eslint.config.js                        # src/heroArt purity block; lint also covers scripts/
tsconfig.node.json                      # include scripts/**/*.ts, strict: true
package.json                            # sharp (dev), hero-art:build, lint path
```

**Structure Decision**: the existing single client project. Build-time code goes in a new
top-level `scripts/` folder (type-checked through `tsconfig.node.json`, linted with `src` and
`tests`); shared runtime code in a new pure `src/heroArt/` folder guarded like `src/data`.

## Implementation phases (input for /speckit-tasks)

1. **Setup**: `sharp` dev dependency, npm script, `tsconfig.node.json` include, ESLint (scripts
   path, `src/heroArt` purity block), boundary guard case, `src/types/heroArt.ts`.
2. **Foundational (blocks every story)**: scml reader, Spriter sampler, bake, atlas packer (each
   test-first with fixtures); `build.ts`; run the build against the packs and commit-ready
   outputs; `SOURCES.md`; size budget test; `src/heroArt` frames + assets; local pack comparison.
3. **US1 run hero (P1)**: `HeroRig`, `WeaponSwing`, `Player` rewrite, RunScene preload, direction
   rule, hit flash; delete `PlayerLayers`/`PlayerAnimator`. **Checkpoint**: user picks Walk/Run,
   height, faces, grip (R15); rebuild if the height changes. (Held after T026; the user's
   answers led to research R17 and Phase 6b, T034–T039, with a weapon checkpoint T039.)
4. **US2 gear looks (P1)**: `looks.ts` (75 cases test-first), `Player.updateAppearance` → looks;
   rarity tint removed.
5. **US4 glow (P2)**: `HeroItemGlow` new targets, knockout glow copy sized from bounds; unit tests
   and Cypress T020 updated.
6. **US3 lobby (P2)**: `useHeroArt`, `heroCanvasDraw`, `HeroRigCanvas` (glow, blink, data
   attributes), `HeroPortrait`; `PaperDollView`/carousel wiring; delete `PaperDollPart`.
7. **US5 death (P3)**: `deathAnimMs`, dying phase, modal delay, `cmd:debug-kill-hero` + dev button,
   E2E `hero-art.cy.ts`.
8. **Art source change (Phase 6c, R19)**, after phases 1–6 and 6b were built on the 4-Direction
   packs: one batch (B7d) moves the bake, the generated assets, the shared module, the run hero
   and the lobby to the chibi packs (types first; bone frames + `parts.json`; looks by
   pack/rank; facing mirror; weapon from the hand bone, topmost; hitbox fix), then a by-eye
   checkpoint with the user (T052: height, locomotion clip, holding hand, weapon values, swapped
   parts, glow at both facings, lobby framing). US5 and Polish follow with Died at 500 ms.
9. **Polish**: dead code sweep (R16, R19), docs (`vision.md`), full verification, local comparison run,
   iPhone 11 check (user), goblin follow-up ticket noted.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| New dev dependency `sharp` (Principle VI) | Decode, trim, resize and encode the packs' PNGs (~300 MB of 900 px renders and parts since R19); render frames for the local comparison | Node has no image codec; `jimp` is far slower with weaker resampling; external tools must be installed by hand |
| New shared folder `src/heroArt/` with its own lint block (Principle I lists `src/data`, `src/types` and pure helpers) | Phaser and Vue must use one mapping and frame lookup (FR-023), and it imports Vite asset URLs | `src/data` is copied to the server and must not import assets; duplicating the logic per side would let the run and lobby drift |
| New top-level `scripts/` folder | The bake is build-time code that must not ship | Putting it under `src/` would add `sharp` imports to the client tree and its lint/type rules |
| `scripts/` imports one value module from `src/` (`src/heroArt/compose.ts`, R19.2) | The bake's self-check and the client must use the identical part composition | Two copies of the formula could drift and misplace swapped parts; the module has only type imports, so Node runs it directly |
