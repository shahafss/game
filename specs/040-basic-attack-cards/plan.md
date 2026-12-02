# Implementation Plan: Basic-attack upgrade cards

**Branch**: `040-basic-attack-cards` | **Date**: 2026-11-22 | **Spec**: [spec.md](spec.md) | Revision 1 (2026-11-23, user play test): APPROVED 2026-11-23, see "Revision 1" below

**Input**: Feature specification from `specs/040-basic-attack-cards/spec.md`

## Summary

Add one in-run skill card per hero ("Cleave", "Multishot", "Chain Lightning") that upgrades the hero's basic attack
over levels 2–5, with a Haste-gated Mega, using a new `"basic"` card kind that shares the 6 active slots. Make the
Archer's bow 1.6× slower with 1.9× damage. The card's level is read by the existing basic-attack strategies through
frozen per-level shape tables in `src/data/` (each strategy reads `ctx.cardLevel()` and indexes its table); targeting and hit tests move to a pure rules module (Principle IX).
Visual changes reuse today's lightning, arrow and fire slash with tints and more pool entries; six new card icons go
on a fourth row of the card icon sheet. No server code changes (research R13).

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css`, Phaser 4 (Arcade), Vite, Vitest + happy-dom; `sharp` in the
card-art build script (existing)

**Storage**: none new; run resume uses the existing flat `activeUpgrades` list (feature 038)

**Testing**: Vitest (pure rules, strategies with stubs, director, card face, icon sheet); no new Cypress spec (the
level-up seam is unchanged; existing E2E keep passing)

**Target Platform**: web (mobile-first, Capacitor iOS/Android later)

**Project Type**: game client (Vue + Phaser) with a NestJS server sharing `src/types` and `src/data`

**Performance Goals**: 60 fps on the reference phone with a full crowd and any Mega (SC-005); no per-attack allocation

**Constraints**: effects atlas at about 96.5% (no new effect art); card icon sheet ≤ 128 KB; constitution IX (pure rules)

**Scale/Scope**: 3 cards, ~10 source files changed, 2 new data modules, 6 icons

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Bridge-only boundary | No new bridge event; `RunBuild` (already in `run:levelup-offer` / `run:skill-chest-opened`) gains `basicCardKey`. New modules in `src/data/` import only `@/types` and `@/data`. | Pass |
| II. Server-owned state | Run skills are ephemeral run state (Phaser); nothing changes player state. Server accepts runs as today (R13). | Pass |
| III. Test-first | Each task starts with failing tests: rules, shapes, offers, director, strategies, card face, icon sheet. Updated tests (combat balance Archer numbers, offer-rule signatures, icon budget) say why. | Pass |
| IV. Strict TS & style | Typed unions (`BasicCardId`), no `any`, house style. | Pass |
| V. Mobile performance | Member working arrays/sets, frozen shape rows, pooled beams/halos/slashes (pools enlarged, fixed caps), `MeleeCleave` kill lists moved to members. | Pass |
| VI. Simplicity | Two small data modules (shapes, targeting). No new system class: the existing strategies read the shape. No new dependency. `BasicAttackStats.count`/`piercing` (no reader left) are removed; sword row 1 reads the sword config (no duplicate numbers). | Pass |
| VII. Security | No server, auth or secrets change. | Pass |
| VIII. Fair economy | Run-only power; no currency or item change. Fallback-gold ceiling still bounds (R13). | Pass |
| IX. Portable run logic | New targeting/hit-test rules and the moved chain-target picker are pure in `src/data/`; offers stay pure; randomness from the run's seeded streams. | Pass |

Post-design re-check (after Phase 1): unchanged, all pass. No Complexity Tracking entries.

## Project Structure

### Documentation (this feature)

```text
specs/040-basic-attack-cards/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/basic-attack-rules.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code (repository root)

```text
src/types/skills.ts                         # BasicCardId, BasicCardDefinition, BasicAttackEffect, RunBuild.basicCardKey
src/data/basicAttackCards.config.ts         # NEW: shape tables, tints, basicCardFor()
src/data/basicAttackTargeting.rules.ts      # NEW: nearestTargetsInto, nextChainTarget, arrowSideOffset, cleaveHits
src/data/basicAttack.config.ts              # bow 1600 ms / x1.9; count + piercing removed
src/data/skills.catalog.ts                  # 3 basic definitions, helpers
src/data/skillOffers.rules.ts               # cardLevelOf, basicCardKey input, slot + Mega rules for "basic"
src/data/effectArt.config.ts                # beam/halo pools 32, slash pool 12
src/game/systems/LevelUpDirector.ts         # basicCardKey option, basicCardLevel, picks/replay/snapshot/build
src/game/systems/BasicAttackSystem.ts       # cardLevel input -> AttackContext.cardLevel()
src/game/systems/attacks/AttackStrategy.ts  # cardLevel on the context; tint on lightning seams
src/game/systems/attacks/HitscanLightning.ts# multi-bolt chains, tint
src/game/systems/attacks/ProjectileAttack.ts# multi-target arrows, side offsets, pierce, tint
src/game/systems/attacks/MeleeCleave.ts     # arc/reach/back/360 from shape, member kill lists, slashes
src/game/systems/LightningEffectSystem.ts   # tint per play
src/game/entities/Projectile.ts             # "arrow" look honours tint
src/game/scenes/RunScene.ts                 # basicCardFor(), wiring to director and basic attack
src/components/game/levelUp/cardFace.ts     # pairs[], basic Mega look
src/components/game/LevelUpModal.tsx (+ card component) # render 1–2 pair icons
src/components/game/levelUp/BuildStrip.tsx  # basic card in the active row (via build.actives)
src/components/game/acquiredSkills/acquiredSkills.ts    # basic card level = 1 + picks
src/assets/cardIcons/{layout.ts,card-icons.webp,SOURCES.md}
scripts/card-art/config.ts                  # 6 new sources
docs/vision.md                              # in-run skills + Archer record
tests/unit/...                              # see quickstart.md
```

**Structure Decision**: existing single-repo layout; no new folders. `server/` gets the shared copy only.

## Implementation phases (for /speckit-tasks)

1. **Data foundation** — types, catalog entries, shape tables, `basicCardFor`, Archer config, pure targeting rules,
   offer rules (with tests). Server verification runs here (shared files change).
2. **Director** — `basicCardKey` option, level handling, picks, chest, replay, snapshot, `RunBuild`, Mega event.
3. **Attacks** — context `cardLevel`; Mage, Archer, Warrior strategies; lightning tint; arrow tint; pool sizes;
   `RunScene` wiring.
4. **UI** — card face pairs and basic Mega look, modal pair icons, build strip and acquired-skills levels.
5. **Icons** — six icons, fourth sheet row, budget, `SOURCES.md`.
6. **Docs & checks** — `docs/vision.md`, balance test, full verification, phone check (user).

Hard parts for the Opus implementer (CLAUDE.local.md): phase 3 (allocation-free multi-target logic and pools) and
the director's level/replay rules in phase 2.

## Complexity Tracking

None.

## Revision 1 (2026-11-23): play-test fixes

From the user's T017 play test (spec "Revision 1", research R15–R18):

1. **Mage**: every bolt's first beam follows the staff (R15).
2. **Void Storm "Dark void"** (R16): lightning frames recoloured once at boot into a canvas texture (pure gradient map
   in `src/data/effectRecolour.rules.ts`), a void halo texture, and pooled black-purple shadows under void beams and
   halos. The effects atlas does not grow (it is at 505,942 of 524,288 bytes).
3. **Hunter's Volley "Gold comet + sparkles"** (R17): gold-filled 1.3× arrows with an unchanged hit size, and a new
   pooled `VolleyTrailSystem` (glow, trail, sparkles from generated textures) that follows each volley arrow.
4. **Warrior** (R18): reach at most ×1.15 at every level, push distance always 24 px, push by chance 30% → 50% per enemy
   hit (Lv.1 included); slash art unchanged; Cleave Lv.4 text.

**Constitution re-check (Revision 1)**: V (performance): all new visuals are fixed pools created once, and the boot
recolour is one pass at load, nothing per frame or per attack. VI: `VOID_STORM_TINT`, `HUNTERS_VOLLEY_TINT`,
`EFFECT_TINT_MODE`, `EFFECT_DEFAULT_TINT_MODE` and `SwordShape.knockbackPx` are removed with their last readers.
IX: the recolour ramp and the shape tables are pure `src/data` code. I (the bridge): no new events. IX also covers the push roll (table in `src/data`, roll on the seeded combat stream). Server: untouched.
No new download size (generated textures and a boot-time recolour).

**Source code (Revision 1)**

```text
src/data/basicAttackCards.config.ts      # looks per row, sword rows with pushChance, MAX_PUSH_CHANCE
src/data/effectRecolour.rules.ts         # NEW: voidRampColor (pure)
src/data/effectArt.config.ts             # all look values: void ramp stops + shadows, volley colours/sizes/pools
src/data/skills.catalog.ts               # Cleave Lv.4 text
src/game/effects/voidLightningTextures.ts # NEW: ensureVoidLightningTextures (lightning_void 6×77×429 cells, void halo, shadow)
src/game/systems/LightningEffectSystem.ts   # look instead of tint; void frames; shadow pools
src/game/systems/attacks/HitscanLightning.ts  # anchor on every bolt; look per row
src/game/systems/VolleyTrailSystem.ts    # NEW: pooled glow + trail + sparkles following volley arrows (builds its textures)
src/game/systems/skills/VoidBlink.ts     # shadow pool sizes 0
src/game/entities/Projectile.ts          # fireCount; volley arrow look (gold fill, 1.3x, hit size unchanged)
src/game/systems/attacks/ProjectileAttack.ts  # look per row; attach volley trails
src/game/systems/attacks/AttackStrategy.ts    # look params; volleyTrails seam
src/game/systems/BasicAttackSystem.ts    # passes volleyTrails
src/game/systems/attacks/MeleeCleave.ts  # push by chance
src/game/scenes/RunScene.ts              # create/update/teardown VolleyTrailSystem; wire it
docs/vision.md                           # Revision 1 numbers
specs/040-basic-attack-cards/quickstart.md  # Revision 1 play-check steps
```

Tasks: Phase 8 in tasks.md (T018–T023).


## Revision 2 (2026-11-26): play-test fixes

From the user's T023 play test (spec "Revision 2", research R19–R22):

1. **Warrior Mega renamed "Trinity Slash"** (R19): player text and code names.
2. **Trinity Slash "Inferno + ember sparks"** (R20): slash frames recoloured once into a canvas texture (shared recolour
   helper with R16, pure ramp in `effectRecolour.rules.ts`), pooled ember sparks and a ground shadow owned by the slash
   entries of `SwordSlashSystem`; only on `cleave` runs. The effects atlas does not grow.
3. **Volley lanes** (R21): multi-arrow shots leave in 24 px lanes; side step 16°.
4. **Megas offered 80%** (R22): `rollOffer` places an available Mega first 80% of the time and leaves Megas out
   otherwise (every Mega).

**Constitution re-check (Revision 2)**: V: embers and shadows are fixed pools made with the scene (0 outside `cleave`
runs); the recolour runs once per game; lanes use scalars only. VI: `WHIRLWIND_*` names are replaced, not kept
beside the new ones. IX: the ramp, the lane rule (`writeArrowLane`) and the offer rule are pure `src/data` code with their values in
`src/data`; ember randomness is visual-only
`Math.random()` with the allowlist marker; the offer roll stays on the director's seeded stream. I (the bridge): no new
events. Server: untouched (it does not roll offers). No new download size.

**Source code (Revision 2)**

```text
src/data/skills.catalog.ts               # megaName "Trinity Slash", Lv.5 text, MEGA_OFFER_CHANCE
src/data/skillOffers.rules.ts            # rollOffer: Mega first 80% of the time
src/data/basicAttackCards.config.ts      # SwordShape.look, TRINITY_SLASHES, lanes, side step, swordSlashPoolSizes
src/data/effectRecolour.rules.ts         # infernoRampColor (shared ramp with voidRampColor)
src/data/effectArt.config.ts             # inferno ramp, ember, shadow, depth and pool values
src/game/effects/recolourCanvas.ts       # NEW: shared cut → recolour → canvas helper (void + inferno), safe fallback
src/game/effects/voidLightningTextures.ts # uses the shared helper
src/game/effects/infernoSlashTextures.ts # NEW: slash_inferno (12 trimmed cuts, frames trimmed to 400×300), ember + shadow textures
src/game/systems/SwordSlashSystem.ts     # look per play, ember + shadow pools owned by slash entries
src/game/systems/attacks/AttackStrategy.ts    # SwordSlashEffects.play look param
src/game/systems/attacks/MeleeCleave.ts  # TRINITY_* names; passes the row's look
src/data/basicAttackTargeting.rules.ts   # writeArrowLane (pure lane rule)
src/game/systems/attacks/ProjectileAttack.ts  # calls writeArrowLane
src/game/scenes/RunScene.ts              # SwordSlashSystem pool sizes from swordSlashPoolSizes(run card)
docs/vision.md                           # Revision 2 record
specs/040-basic-attack-cards/quickstart.md  # Revision 2 play-check steps
```

Tasks: Phase 9 in tasks.md (T024–T030).

## Revision 3 (2026-11-29): locked volley arrows

From the user's T030 play check (spec "Revision 3", research R23): Multishot / Hunter's Volley arrows still leave in
the Revision 2 fan, then curve onto the enemy they are locked on; with one enemy (a boss) every arrow reaches it.

**Constitution re-check (Revision 3)**: V: the lock is two fields on the pooled projectile and fixed-size arrays on the
pending shot; steering is scalar math in `update`, no allocation. VI: one small pure rule pair, no new system. IX:
`lockedTargetIndex` and `steerArrow` are pure and in `src/data`. III: tests first, including the reach simulation. No
server change; seeded randomness not involved (no randomness).

**Source code (Revision 3)**

```text
src/data/basicAttackCards.config.ts      # ARROW_HOMING_* start values
src/data/basicAttackTargeting.rules.ts   # lockedTargetIndex, steerArrow
src/game/util/math.ts                    # LockableTarget (Targetable + spawnCount)
src/game/systems/attacks/AttackStrategy.ts    # bosses list typed LockableTarget
src/game/systems/BasicAttackSystem.ts    # BasicAttackContext.bosses typed LockableTarget (passed into AttackContext)
src/game/systems/VolleyTrailSystem.ts    # trail laid along the recent path (ring sampled by distance flown)
src/data/effectArt.config.ts             # VOLLEY_TRAIL_PATH_SAMPLES
src/game/entities/Enemy.ts, Boss.ts      # spawnCount +1 per spawn()
src/game/entities/Projectile.ts          # lock fields; fire / reset / update steering
src/game/systems/attacks/ProjectileAttack.ts  # pending shot keeps target objects + spawn counts; passes the lock
src/game/scenes/RunScene.ts              # arrow hit on the locked target calls clearLock() (enemy and boss paths)
docs/vision.md                           # Revision 3 record
specs/040-basic-attack-cards/quickstart.md  # Revision 3 play-check step
```

Batches: [T031] (implementer, Opus xhigh: pooled entities and hit paths), [T032] docs and checks (Sonnet). T033 is the
user's play check.
