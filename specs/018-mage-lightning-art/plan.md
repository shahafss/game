# Implementation Plan: Lightning Art for the Staff's Basic Attack

**Branch**: `018-mage-lightning-art` | **Date**: 2026-11-01 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/018-mage-lightning-art/spec.md`

## Summary

Replace the staff bolt's drawn purple line with the CraftPix lightning column
(`Explosion_7/3`, 6 frames), stretched and turned along each bolt (first bolt and every chain
hop), played once at 30 fps (200 ms) in the art's own cyan. Today's impact halo keeps its shape,
size and 180 ms fade but turns cyan. The first beam starts at the staff's crystal, placed through
the held staff's drawn transform (a pure helper plus a `HeroRig` read of the weapon sprite);
targeting still uses the hero's position. A new `LightningEffectSystem` owns fixed pools of beam
sprites and halo images, steps frames itself on the game's effective delta and creates nothing
after the scene is set up; `HitscanLightning` stops allocating per attack. A small hand-run
`scripts/effect-art` build (reusing the hero build's packer and WebP settings) writes a committed
`src/assets/effects/effects-atlas.webp|json` with a 256 KB budget test. No gameplay, Vue, bridge,
server or player-state change. Details: [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), Node 22 (type stripping for the build script)

**Primary Dependencies**: Phaser 4.0.0 (WebGL), Vite 8; `sharp` (existing dev dependency, build
only). No new dependency.

**Storage**: Generated files committed under `src/assets/effects/`; no save or server change

**Testing**: Vitest + happy-dom (`tests/helpers/phaserStub` for scene stubs; `@vitest-environment
node` where files are read), existing Cypress suite unchanged

**Target Platform**: Mobile web and Capacitor (iPhone 11 floor), desktop web

**Project Type**: Web game client (Vue + Phaser); the NestJS server is untouched

**Performance Goals**: No frame-rate drop on iPhone 11 with 3,000 enemies; zero objects, tweens
or textures created by the staff attack after `create()`; zero per-attack and per-frame
allocation in `HitscanLightning` and `LightningEffectSystem`

**Constraints**: Effects assets ≤ 256 KB (WebP + gzipped JSON); one atlas page ≤ 2048 px; raw
pack never in the repo; damage, targeting, crit order, range, cooldown, chain rules and the staff
pulse unchanged

**Scale/Scope**: 1 effect (6 frames) + 1 generated halo texture; pools of 16 beams and 16 halos;
about 8 new and 8 changed source/test files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| Principle | Check | Status |
|-----------|-------|--------|
| I. Bridge-Only Boundary | Phaser-only change; no bridge event added; `src/game/effects/effectAssets.ts` (URLs, Phaser-only under `src/game/`) and `src/data/effectArt.config.ts` (tuning) are imported only by `src/game/`; `src/data/` stays pure (numbers only). Build scripts import `src/types` by relative path, as the hero build does. | PASS |
| II. Server-Owned Player State | No player state touched. | PASS |
| III. Test-First | Every change starts with a failing Vitest spec (R10); `npm run lint && npm run build && npm test` gates each task; the existing HitscanLightning test stays and is extended. | PASS |
| IV. Strict TS & Style | No `any`; descriptive names; no semicolons. | PASS |
| V. Mobile-First Performance | Fixed pools built in `create()`, frame stepping without tweens or allocation, swap-remove active lists; `HitscanLightning` reuses member collections (R7). Fixes today's per-bolt Graphics + tween. | PASS |
| VI. Simplicity & Small Systems | One focused system (`LightningEffectSystem`), tuning in `src/data/effectArt.config.ts`, a narrow `LightningEffects` interface with a stated need (test seam, R8); the effects build reuses the hero packer instead of a new library. No generic "effect framework" until a second effect needs it. | PASS |
| VII. Security | No secrets; the pack stays outside the repo. | PASS |
| VIII. Fair Economy | Not affected. | PASS |
| IX. Portable Run Logic | No rule changes (deviation recorded in Complexity Tracking: the untouched rules stay in `HitscanLightning`); the only new maths (weapon image point → world) is a pure helper in `src/heroArt/frames.ts`. Damage and targeting stay where they are (not moved: the feature does not change them). | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/018-mage-lightning-art/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── effects-build.md       # the effect-art build command, inputs, outputs, failures
│   └── lightning-effects.md   # LightningEffects interface, LightningEffectSystem API, staff tip
├── checklists/requirements.md
└── tasks.md                   # /speckit-tasks
```

### Source Code (repository root)

```text
scripts/
├── effect-art/
│   ├── build.ts               # NEW: sharp IO; reads the pack, trims, scales, packs, writes
│   └── config.ts              # NEW: EFFECTS list, paths, checkEffectInputs (pure)
└── hero-art/
    ├── raw.ts                 # NEW: RawImage + alphaBox moved unchanged from build.ts
    └── build.ts               # CHANGED: imports raw.ts (no output change)

src/
├── assets/effects/            # NEW (generated + SOURCES.md): effects-atlas.webp|json
├── data/
│   ├── effectArt.config.ts    # NEW: beam width/fps/min length, halo colours/radius/duration, pool sizes, depths
│   └── heroArt.config.ts      # CHANGED: WEAPON_ART.staff.beamStart
├── heroArt/frames.ts          # CHANGED: weaponImagePointToParts (pure)
├── types/heroArt.ts           # CHANGED: WeaponArt.beamStart?
├── game/
│   ├── effects/effectAssets.ts # NEW: Vite URLs + EFFECTS_ATLAS_KEY + lightning frame names
│   ├── entities/Player.ts     # CHANGED: writeBeamStart(out)
│   ├── entities/player/HeroRig.ts      # CHANGED: writeWeaponPoint(u, v, out)
│   ├── systems/LightningEffectSystem.ts # NEW: pools, playBeam/playHalo, update, clear
│   ├── systems/attacks/AttackStrategy.ts # CHANGED: LightningEffects interface, ctx.lightning
│   ├── systems/attacks/HitscanLightning.ts # CHANGED: no Graphics/tweens, no per-attack allocation
│   ├── systems/BasicAttackSystem.ts    # CHANGED: forwards ctx.lightning
│   └── scenes/RunScene.ts     # CHANGED: preload atlas, create/tick/clear the system
package.json                   # CHANGED: "effect-art:build"

tests/unit/
├── effectArt/effectAssetsBudget.spec.ts   # NEW
├── effectArt/buildConfig.spec.ts          # NEW
├── heroArt/weaponPoint.spec.ts            # NEW
├── systems/LightningEffectSystem.spec.ts  # NEW
└── systems/attacks/HitscanLightning.spec.ts # EXTENDED
```

**Structure Decision**: the existing single client layout. Effects art gets its own folders
(`scripts/effect-art`, `src/assets/effects`, `src/game/effects`) beside the hero art ones so the
hero build, its 1 MB budget test (which rejects extra files in `src/assets/heroes`) and its
outputs stay untouched; later attack and skill art add entries to `EFFECTS` and their own
playback.

## Phases

- **Phase 0 (research.md)**: R1–R10, no open unknowns.
- **Phase 1 (design)**: [data-model.md](./data-model.md), [contracts/](./contracts/),
  [quickstart.md](./quickstart.md).
- **Implementation order** (for tasks): (1) effects build + committed atlas + budget test;
  (2) staff tip helper + `HeroRig`/`Player` read; (3) `LightningEffectSystem`; (4) the attack
  uses it and stops allocating; (5) RunScene wiring (preload, create, tick incl. dying/victory
  branches, clear); (6) tuning check with the user (beam width, blending, halo cyan, beam start point).

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|-----------|------------|--------------------------------------|
| Principle IX: targeting, chain reach and the damage roll stay inside the Phaser-bound `HitscanLightning`, although T010 rewrites `execute` | This feature changes only the attack's visuals and allocation; its rules stay identical (FR-011). Moving them out belongs to a feature that changes combat rules or ports them to the server. User decision, Phase B gate 2026-11-01. | Moving `pickNextChainTarget` and the damage roll into a pure helper now widens a visual feature into a combat refactor with its own regression risk; feature 017 used the same reading. |
