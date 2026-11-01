# Implementation Plan: Arrow Art for the Bow's Attack and Arrow Storm

**Branch**: `019-archer-arrow-art` | **Date**: 2026-11-01 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/019-archer-arrow-art/spec.md`

## Summary

The bow's basic attack and Arrow Storm stop drawing the golden/green dot and draw the CraftPix
arrow (`Archer_3/PNG/Vector Parts/Arrow.png`) instead: the same pooled `Projectile` gets a second
look, `"arrow"`, chosen per shot (`ProjectileFireOptions.look`), drawn from the effects atlas,
turned along its flight, untinted, all at one size (crit too). Skill-card shots keep the
dot. Arcade bodies cannot rotate, so an arrow's physics body becomes a broad-phase circle that
encloses the drawn arrow at every angle, and the projectile overlap handlers in `RunScene` run an
exact narrow-phase test (oriented rectangle vs. the enemy's circle, a pure helper in
`src/data/arrowHitbox.rules.ts`) before a hit counts. The bow's arrows start at a new per-image
point `WeaponArt.arrowStart` (read through feature 018's `HeroRig.writeWeaponPoint`), aimed at
the target point fixed at the attack; Arrow Storm still fires from the hero. Each arrow hit on an
enemy or boss plays the 8-frame blood splash (`538115/PNG/9`) from a new fixed-pool
`HitSparkSystem`, turned to spray along the flight, stepped on the game delta like 018's
lightning. The effects build gets two `EFFECTS` entries (per-effect build scales) and the atlas,
budget test and SOURCES.md are updated. No damage, targeting, rate, speed, range, pierce or
Vue/bridge/server/player-state change. Details: [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), Node 22 (type stripping for the build script)

**Primary Dependencies**: Phaser 4.0.0 (WebGL, Arcade Physics), Vite 8; `sharp` (existing dev
dependency, build only). No new dependency.

**Storage**: Generated files committed under `src/assets/effects/`; no save or server change

**Testing**: Vitest + happy-dom (`tests/helpers/phaserStub`, RunScene prototype probes as in
`tests/unit/game/RunSceneEnemyContact.spec.ts`); existing Cypress suite unchanged

**Target Platform**: Mobile web and Capacitor (iPhone 11 floor), desktop web

**Project Type**: Web game client (Vue + Phaser); the NestJS server is untouched (it receives
`src/data` through `sync-shared.mjs`, so `src/data` changes run `npm run verify:server`)

**Performance Goals**: frame time with 3,000 enemies, bow attacking and Arrow Storm firing within
2% of the build before this feature (SC-005); zero objects, tweens or textures created by
firing, flying, hitting or sparking after `create()` (SC-004)

**Constraints**: Effects assets ≤ 256 KB (WebP + gzipped JSON); one atlas page ≤ 2048 px; raw
packs never in the repo; targeting, damage, crit rolls, speed, range, pierce, spread, release
moment and cooldowns unchanged (FR-010); hit counts change only through the arrow-sized hitbox
(FR-010a)

**Scale/Scope**: 2 new effects (1 arrow frame, 8 splash frames); a spark pool of 32; about 6 new
and 14 changed source/test files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| Principle | Check | Status |
|-----------|-------|--------|
| I. Bridge-Only Boundary | Phaser-only change; no bridge event. `src/data/arrowHitbox.rules.ts` and the tuning in `src/data/effectArt.config.ts` / `heroArt.config.ts` are pure (numbers and maths, no Phaser/Vue). Frame-name constants live in `src/game/effects/effectAssets.ts`. | PASS |
| II. Server-Owned Player State | No player state touched. | PASS |
| III. Test-First | Every task starts with a failing Vitest spec (research R12); tests that encode the dot for the bow/storm (tint, scale) are updated in the task that changes them, with the reason. Gates per task. | PASS |
| IV. Strict TS & Style | No `any`; descriptive names; no semicolons; `import type`. | PASS |
| V. Mobile-First Performance | Arrows stay in the existing pool (look switched in place, no new objects); sparks from a fixed pool built in `create()`; narrow phase and spark play allocate nothing (scratch point members); stepping without tweens. The larger broad-phase circle adds overlap checks, measured against SC-005 (R6). | PASS |
| VI. Simplicity & Small Systems | One small system (`HitSparkSystem`) beside 018's `LightningEffectSystem`; one pure helper; one optional field on `WeaponArt`; the effects build drops its shared-scale rule instead of adding a second atlas. No generic effect-pool abstraction (R8). Dead constants (`PROJECTILE_TINT`, `PROJECTILE_SCALE`, `STORM_TINT`) are removed. | PASS |
| VII. Security | No secrets; the packs stay outside the repo. | PASS |
| VIII. Fair Economy | Not affected. | PASS |
| IX. Portable Run Logic | The one new rule (when an arrow touches an enemy) is pure in `src/data/arrowHitbox.rules.ts`. The rest of the overlap handling (damage, pierce, release) stays in `RunScene`, unchanged in substance (Complexity Tracking). | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/019-archer-arrow-art/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── effects-build.md      # changes to 018's build: two entries, per-effect scale
│   ├── arrow-projectile.md   # Projectile look, arrow hitbox, arrow start point
│   └── hit-sparks.md         # HitSparkSystem API and the RunScene hit flow
├── checklists/requirements.md
└── tasks.md                  # /speckit-tasks
```

### Source Code (repository root)

```text
scripts/effect-art/
├── config.ts                  # CHANGED: EFFECTS + arrow, blood entries
└── build.ts                   # CHANGED: per-effect scale; atlas meta scale 1

src/
├── assets/effects/            # REGENERATED: effects-atlas.webp|json; SOURCES.md CHANGED
├── data/
│   ├── arrowHitbox.rules.ts   # NEW: arrowTouchesCircle (pure narrow phase)
│   ├── effectArt.config.ts    # CHANGED: arrow and spark tuning values
│   └── heroArt.config.ts      # CHANGED: WEAPON_ART.bow.arrowStart
├── types/heroArt.ts           # CHANGED: WeaponArt.arrowStart?
├── game/
│   ├── effects/effectAssets.ts          # CHANGED: ARROW_FRAME, BLOOD_FRAMES
│   ├── entities/Projectile.ts           # CHANGED: look "dot" | "arrow", arrow hit fields
│   ├── entities/Player.ts               # CHANGED: writeArrowStart(out)
│   ├── entities/player/HeroRig.ts       # CHANGED: writeArrowStart(out)
│   ├── pools/ProjectilePool.ts          # CHANGED: reads the arrow frame once, passes it on
│   ├── systems/HitSparkSystem.ts        # NEW: spark pool, play/update/clear
│   ├── systems/attacks/ProjectileAttack.ts # CHANGED: arrow look, start at the bow
│   ├── systems/SpecialSkillSystem.ts    # CHANGED: Arrow Storm arrow look, no tint
│   └── scenes/RunScene.ts     # CHANGED: hit handlers extracted, narrow phase, sparks wiring

tests/unit/
├── data/arrowHitbox.rules.spec.ts        # NEW
├── entities/Projectile.spec.ts           # NEW
├── systems/HitSparkSystem.spec.ts        # NEW
├── game/RunSceneProjectileHit.spec.ts    # NEW (prototype probes)
├── effectArt/effectAssetsBudget.spec.ts  # CHANGED
├── effectArt/buildConfig.spec.ts         # CHANGED
├── heroArt/weaponArtConfig.spec.ts       # CHANGED (arrowStart inside the bow's opaque box)
├── game/heroRig.spec.ts, game/playerHero.spec.ts # EXTENDED (writeArrowStart)
├── systems/attacks/ProjectileAttack.spec.ts # EXTENDED
├── systems/SpecialSkillSystem.spec.ts    # EXTENDED
├── systems/CombatSystem.spec.ts          # EXTENDED (skill cards keep the dot)
└── game/runSceneDeath.spec.ts, game/RunSceneCapture.spec.ts # EXTENDED (spark clock, clear)
```

**Structure Decision**: the existing single client layout, reusing 018's effects folders
(`scripts/effect-art`, `src/assets/effects`, `src/game/effects`). The arrow is a look of the
existing `Projectile` (not a new entity or pool) because every overlap, pierce and lifetime rule
must stay identical (FR-010).

## Phases

- **Phase 0 (research.md)**: R1–R12, no open unknowns.
- **Phase 1 (design)**: [data-model.md](./data-model.md), [contracts/](./contracts/),
  [quickstart.md](./quickstart.md).
- **Implementation order** (for tasks): (1) effects build: two entries, per-effect scale,
  regenerated atlas, budget/config tests, SOURCES.md; (2) pure narrow-phase helper;
  (3) `Projectile` arrow look + `ProjectilePool` frame read; (4) bow attack and Arrow Storm use
  it (US1, US3); (5) bow arrow start point (US2); (6) `HitSparkSystem`; (7) RunScene: extracted
  hit handlers with narrow phase and sparks, wiring (create, tick incl. dying/victory, clear)
  (US4, FR-010a); (8) allocation/performance check and the by-eye tuning with the user (arrow
  length, start point, spark size/origin, depths).

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|-----------|------------|--------------------------------------|
| Principle IX: damage, pierce and release on a projectile hit stay in `RunScene`'s overlap handlers (moved into two private methods, unchanged in substance); only the new contact rule is pure | The feature changes only how a hit is detected for arrows (FR-010a) and what is drawn; the hit's effects stay identical (FR-010). Same reading as features 017/018. | Moving the whole projectile-hit resolution into a pure module widens a visual feature into a combat refactor (shield block, boss routing, damage numbers) with its own regression risk. |
