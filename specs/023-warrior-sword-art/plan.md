# Implementation Plan: Fire Slash Art for the Sword's Basic Attack

**Branch**: `023-warrior-sword-art` | **Date**: 2026-11-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/023-warrior-sword-art/spec.md`

## Summary

The sword's basic attack stops drawing a `Graphics` wedge with a tween per attack and plays the
CraftPix Fire Slash (pack 837255, `Fire Slash/PNG/Fire Slash_Frame_01.png` … `_12.png`) from a
new fixed-pool `SwordSlashSystem`: 4 sprites built in `RunScene.create`, frames stepped on the
game delta like 019's `HitSparkSystem`, hidden for `SWORD_SLASH_TIMING.windUpMs`, then 12 frames
at `SLASH_FPS` (40 → 300 ms), following the hero's position. A pure rule
(`src/data/swordSlash.rules.ts`) turns the art to the aim, mirrors it with the hero's facing
(negative `scaleY` when facing right, because the art sweeps counter-clockwise and the sword
clockwise) and scales it so the art's measured reach maps to the attack's range (and its measured
90° body to the attack's arc). The measured start fit: apex (0.6625, 0.558) of the frame, art
forward 3.37 rad, reach 0.4525 of the frame width (research R1). Every enemy and boss the sword
damages plays 019's blood splash (`HitSparkSystem`, unchanged) along the hero → target direction.
`MeleeCleave` gets both systems through narrow seams in the attack context, as 018's lightning.
The fist keeps its drawn arc. The effects build gets one `EFFECTS` entry (`slash`, scale 0.5);
atlas, budget test and SOURCES.md are updated. No damage, targeting, timing, swing,
Vue/bridge/server/player-state change. Details: [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), Node 22 (type stripping for the build script)

**Primary Dependencies**: Phaser 4.0.0 (WebGL), Vite 8; `sharp` (existing dev dependency, build
only). No new dependency.

**Storage**: Generated files committed under `src/assets/effects/`; no save or server change

**Testing**: Vitest + happy-dom (`tests/helpers/phaserStub`, RunScene prototype probes as in
`tests/unit/game/runSceneDeath.spec.ts`); existing Cypress suite unchanged

**Target Platform**: Mobile web and Capacitor (iPhone 11 floor), desktop web

**Project Type**: Web game client (Vue + Phaser); the NestJS server is untouched (it receives
`src/data` through `sync-shared.mjs`, so `src/data` changes run `npm run verify:server`)

**Performance Goals**: frame time with 3,000 enemies and the sword attacking within 2% of the
build before this feature (SC-006); zero game objects, tweens or textures created by 1,000 sword
attacks and their hits after `create()` (SC-005)

**Constraints**: Effects assets ≤ 256 KB (WebP + gzipped JSON); one atlas page ≤ 2048 px; raw
packs never in the repo; targeting, damage, crits, knockback, boss rules, cooldown, damage numbers
and the swing unchanged (FR-007, FR-010)

**Scale/Scope**: 1 new effect (12 frames); a slash pool of 4; about 3 new and 12 changed
source/test files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| Principle | Check | Status |
|-----------|-------|--------|
| I. Bridge-Only Boundary | Phaser-only change; no bridge event. `src/data/swordSlash.rules.ts` and the tuning in `src/data/effectArt.config.ts` are pure (numbers and maths, no Phaser/Vue). Frame names live in `src/game/effects/effectAssets.ts`. | PASS |
| II. Server-Owned Player State | No player state touched. | PASS |
| III. Test-First | Every task starts with a failing Vitest spec (research R12). The one test that encodes the sword's drawn arc tween (MeleeCleave T054, sword case) is replaced in the task that removes it, with the reason; the fist's case stays. Gates per task. | PASS |
| IV. Strict TS & Style | No `any`; descriptive names; no semicolons; `import type`. | PASS |
| V. Mobile-First Performance | Slashes from a fixed pool built in `create()`; splashes reuse 019's pool; `play`/`update`/`clear` and the placement rule allocate nothing (member scratch); stepping without tweens. The sword's per-attack `Graphics` + tween is removed. MeleeCleave's existing per-attack plain values (aim/origin objects, kill lists) are not game objects and stay (research R9). | PASS |
| VI. Simplicity & Small Systems | One small system (`SwordSlashSystem`) beside `HitSparkSystem`; one pure rule; two optional seams on the attack context; one getter (`getFacing`) on `HeroRig`/`Player`. No generic effect pool (research R3). The sword-only branch of `playSweepVfx` and `SWORD_TINT` are deleted. | PASS |
| VII. Security | No secrets; the pack stays outside the repo. | PASS |
| VIII. Fair Economy | Not affected. | PASS |
| IX. Portable Run Logic | The one new rule (where and how the slash is drawn) is pure in `src/data/swordSlash.rules.ts`; hit resolution in `MeleeCleave` is unchanged. | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/023-warrior-sword-art/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── effects-build.md      # one new entry (slash), 27 frames in the atlas
│   └── sword-slash.md        # SwordSlashSystem, placement rule, MeleeCleave flow, wiring
├── checklists/requirements.md
└── tasks.md                  # /speckit-tasks
```

### Source Code (repository root)

```text
scripts/effect-art/config.ts             # CHANGED: EFFECTS + slash entry

src/
├── assets/effects/                      # REGENERATED: effects-atlas.webp|json; SOURCES.md CHANGED
├── data/
│   ├── swordSlash.rules.ts              # NEW: writeSlashPlacement (pure)
│   └── effectArt.config.ts              # CHANGED: slash tuning values
├── game/
│   ├── effects/effectAssets.ts          # CHANGED: SLASH_FRAMES
│   ├── entities/Player.ts               # CHANGED: getFacing()
│   ├── entities/player/HeroRig.ts       # CHANGED: getFacing()
│   ├── systems/SwordSlashSystem.ts      # NEW: slash pool, play/update/clear
│   ├── systems/attacks/AttackStrategy.ts # CHANGED: SwordSlashEffects, HitSplashEffects seams
│   ├── systems/attacks/MeleeCleave.ts   # CHANGED: sword → pooled slash + splashes; fist unchanged
│   ├── systems/BasicAttackSystem.ts     # CHANGED: forwards slashes, hitSparks
│   └── scenes/RunScene.ts               # CHANGED: build, tick, clear, pass to BasicAttackSystem

tests/
├── helpers/phaserStub.ts                # CHANGED (additive): player stub getFacing
└── unit/
    ├── data/swordSlash.rules.spec.ts    # NEW
    ├── systems/SwordSlashSystem.spec.ts # NEW
    ├── systems/attacks/MeleeCleave.spec.ts # EXTENDED (T054 sword case replaced)
    ├── systems/BasicAttackSystem.spec.ts   # EXTENDED
    ├── game/heroRig.spec.ts, game/playerHero.spec.ts # EXTENDED (getFacing)
    ├── game/RunSceneCapture.spec.ts, game/runSceneDeath.spec.ts # EXTENDED (slash clock, clear)
    ├── game/effectAssets.spec.ts        # EXTENDED
    ├── data/effectArtConfig.spec.ts     # EXTENDED
    └── effectArt/buildConfig.spec.ts, effectArt/effectAssetsBudget.spec.ts # CHANGED
```

**Structure Decision**: the existing single client layout, reusing 018/019's effects folders
(`scripts/effect-art`, `src/assets/effects`, `src/game/effects`) and 019's pooled-effect pattern.
`tests/helpers/phaserStub.ts` is shared with feature 022 (built in parallel on another branch):
the change there is one added line in `createPlayerStub` to keep any merge trivial.

## Phases

- **Phase 0 (research.md)**: R1–R12, no open unknowns.
- **Phase 1 (design)**: [data-model.md](./data-model.md), [contracts/](./contracts/),
  [quickstart.md](./quickstart.md).
- **Implementation order** (for tasks): (1) effects build: slash entry, regenerated atlas,
  budget/config tests, SOURCES.md; (2) tuning values, frame names, pure placement rule;
  (3) `getFacing` on `HeroRig`/`Player`; (4) `SwordSlashSystem`; (5) attack-context seams,
  `MeleeCleave` sword path (slash + splashes), `BasicAttackSystem` forwarding (US1, US3);
  (6) RunScene wiring (create, ticks incl. dying/victory, clear) (US2); (7) allocation and
  performance check and the by-eye tuning with the user (origin, forward angle, reach, fps, depth).

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|-----------|------------|--------------------------------------|
| Reading of spec FR-011 "nor allocate per attack": applied to the slash and splash path (pool, placement, play/update/clear, the new calls in `MeleeCleave`), not to `MeleeCleave`'s existing per-attack plain values (`getWorldPosition()` / `getAimDirection()` results, the two kill lists), which are kept unchanged (research R9) | FR-011's subject is the slash ("Slashes MUST come from a fixed pool…", with the per-attack `Graphics` + tween named as what goes away) and SC-005 measures game objects, tweens and textures; the same reading as 019 R6 (Arrow Storm's per-cast timers) | Rewriting `Player.getWorldPosition` / `getAimDirection` (used by other attacks and systems) into out-parameter versions widens a visual feature into an API change with its own regression risk for no measurable gain (a few small objects per 700 ms) |
