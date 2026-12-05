# Implementation Plan: Healing Pickups and Screen-Fair Combat

**Branch**: `claude/043-healing-pickups-af7ee5` (worktree from `dev` 0b96cf6) | **Date**: 2026-12-04 | **Spec**: [spec.md](spec.md) (Revision 2, approved by the user 2026-12-04) | Plan APPROVED by the user 2026-12-04 after 2 review rounds, with ON_SCREEN_SPAWN_SHARE = 0.25 and rush rows as recommended

**Input**: Feature specification from `specs/043-healing-pickups/spec.md`

## Summary

Two parts that share the "visible view" idea:

1. **Healing pickups.** Every stage gets a heal schedule in its stage data (default: meat at 2:00, 4:00, 7:00, 9:00,
   12:00, 14:00). A pure rule decides when an entry drops (skipped while 3 meats wait) and where a meat lands: anywhere
   on the field, seeded per entry from the run seed, never on an obstacle, prop or other ground object and never under
   the hero. The bosses at 5:00 and 10:00 drop an elixir beside their chest. A new `HealPickupSystem` (fixed 8 sprites,
   modelled on `SkillChestSystem`) shows them, consumes them on touch only (also at full HP), heals 30% or full, shows a
   green `+N`, saves them in the mid-run snapshot and hides them on victory. Two loot-atlas pictures are added.
2. **Screen-fair combat.** Every attack that chooses a target chooses only inside the camera's visible view (a pure
   `isInView` at the 13 choice points). Every enemy spawn lands inside the view or up to 100 px beyond it and at least
   220 px from the hero; the ring becomes an oval following the view; the boss starts inside the view.

No server source, bridge event or player-state change.

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX), Phaser 4.0.0, Vite, Vitest + happy-dom, Cypress; item-art build with `sharp`
(by hand, never in CI)

**Storage**: device-local mid-run snapshot only (a new `"heal"` loot entry); no server data, no migration

**Testing**: Vitest for every pure rule and the new system; existing system specs updated with stated reasons; the
spawn fixture regenerated; `npm run verify:server`; full E2E at the end

**Target Platform**: web, mobile-first (phones in portrait), desktop and later Steam

**Project Type**: game client (Vue + Phaser) with a NestJS server sharing `src/types` and `src/data`

**Performance Goals**: no frame-rate change. Per frame: one cursor check and up to 8 touch tests; the in-view test is 4
comparisons per candidate inside loops that exist today; spawn tries at most 8 x 2 draws, only when spawning. Meat
placement (up to 64 tries) runs at most 6 times per run.

**Constraints**: constitution V (no allocation in hot paths, fixed small sprite array), IX (pure seeded rules); enemy
counts, times and strength unchanged (feature 041 checks stay green)

**Scale/Scope**: about 6 new files in `src/`, about 15 edited, about 20 test files, the item-art build config, docs

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Bridge-only boundary | No new bridge events; HP keeps using `run:hp-changed`. New modules in `src/data`/`src/types` import only `@/data`/`@/types`. | Pass |
| II. Server-owned state | HP, pickups, spawn spots and targets are ephemeral run state; the snapshot stays device-local; no player state or server change. | Pass |
| III. Test-first | Every task starts with failing tests; changed expectations (spawn points, ring, swarm golden values, spawn fixture, boss point) carry the reason "feature 043, research R8". | Pass |
| IV. Strict TS & style | Typed tables, no `any`, house style. | Pass |
| V. Mobile performance | Fixed 8-sprite array created at run start; no allocation per frame (touch test, cursor, in-view test); `pickHealSpot` writes into `out` and runs at most 6 times per run (its per-entry rng is created then, not per frame). Prop boxes built once per run. | Pass |
| VI. Simplicity | One new system, three small rule modules; `RING_RADIUS_PX` and `SPAWN_VIEW_MARGIN_PX` removed; no new dependency. | Pass |
| VII. Security | No server, auth or secret change. | Pass |
| VIII. Fair economy | No currency or item change; healing is not loot and is never rewarded. | Pass |
| IX. Portable run logic | Schedule, drop/skip, heal amount, touch, placement, in-view, spawn shapes and boss point are pure `src/data` rules; placement randomness comes from the run seed (per-entry derivation). `nearestTarget`/`nearestUnhitTarget` stay in `src/game/util/math.ts` (already pure) with a `view` parameter (research R7). The two target-choice loops inside Phaser systems that T009 touches move out: Toxic Pool's nearest-not-chosen scan becomes the pure `nearestUnchosenInto` in `basicAttackTargeting.rules.ts`, and the meteor's in-view filter goes into the pure `densestCells` (`activeSkills.rules.ts`) as a `view` parameter. | Pass |

Post-design re-check (after Phase 1): unchanged, all pass. No Complexity Tracking entries.

## Design

Reasons in [research.md](research.md), shapes in [data-model.md](data-model.md), function contracts in
[contracts/rules.md](contracts/rules.md), validation in [quickstart.md](quickstart.md).

**Part A: healing**

1. **Types and data** (R1): `src/types/healing.ts`; `StageConfig.healSchedule`; `src/data/healing.config.ts`;
   `buildStage` fills the default list.
2. **Pure rules** (R1, R3, R4): `src/data/healing.rules.ts` (validity, amount, due entry, cursor at resume and jump,
   drop or skip, touch). A test checks every stage's schedule is valid (FR-006, SC-002).
3. **Placement** (R2): `src/data/healPlacement.rules.ts` (`pickHealSpot`, `healEntryRng`); `buildPropBoxes` in `stageLayout.rules.ts`, used by `StageLookSystem` and the tests (R9).
4. **Art** (R10): `meat` (inline SVG) and `elixir` (CraftPix 606038 #62) in `scripts/item-art/config.ts` and the
   build; `ItemArtKey`; rebuild the loot atlas by hand (`HERO_PACKS_DIR=~/Downloads npm run item-art:build`);
   `SOURCES.md`.
5. **System** (R4, R5, R6): `src/game/systems/HealPickupSystem.ts`; `DamageNumberSystem.spawnHeal`; RunScene wiring:
   create at run start with the stage's schedule, run seed, obstacle field, prop boxes and a callback listing objects on
   the ground; the schedule step runs while the stage clock plays, the touch step on every unpaused frame including boss fights; `onBossKilled` drops the elixir for bosses 1 and 2;
   victory and teardown `clear()`; `wireObstacles` and `pushLootOutOfObstacles` include it; dev jump resets the cursor.
6. **Snapshot** (R3): `HealLootSnapshot` in the loot union; `buildHeartbeatSnapshot` adds the pickups;
   `hydrateRunLoot` restores them; the cursor is rebuilt from stage time.

**Part B: screen-fair combat**

7. **In-view rule and targeting** (R7): `src/data/visibleView.rules.ts` (`ViewRect` moved here, `isInView`); the
   `view` parameter at every choice point in the table of R7; callers pass `scene.cameras.main.worldView`.
8. **Spawn area** (R8): `areaSpawnPoint` replaces `edgeSpawnPoint` (a quarter of spawns on screen, the rest just off it); ring oval; rush rows when a line does not fit; swarm slid clear of the hero; StageDirector
   call sites; regenerate the spawn fixture.
9. **Boss in view** (R8): `bossSpawnPoint` with the view; `RunScene.handleBossStart` passes `cameras.main.worldView`.

**Part C: edge arrows (Revision 3, 2026-12-05)**

12. **Edge arrow rule** (FR-032): a pure `healArrowPlacement` in the new `src/data/healArrow.rules.ts` (contract in
    contracts/rules.md); constants in `src/data/healing.config.ts`.
13. **Arrows on screen**: `HealPickupSystem` creates one arrow sprite and one icon sprite per slot at construction
    (screen-fixed, above the vignette), and gains `updateArrows(view, heroX, heroY, screenWidth, screenHeight)`, called
    by RunScene every unpaused frame after the touch step (boss fights included); `hide` and `clear` hide the slot's
    arrow too. The arrow texture is a small triangle drawn once into a generated texture. No per-frame allocation.

**Close**

10. **Docs** (FR-030): `docs/vision.md` healing rules and view rules, with a changelog row.
11. **Verification**: full gate, server gate, type checks, E2E; then the user's phone play-test (quickstart, SC-008).

Revision 3 adds steps 12 → 13 → 10 → 11 after the rest (T017, T018).

Order: 1 → 2 → 3 → 5 → 6 → 4 (art can land after the system, which falls back to the `fallback` frame until then) →
7 → 8 → 9 → 10 → 11. Part B is independent of part A in code but shares `RunScene.ts` and `phaserStub.ts`, so batches
run one at a time.

Model choice for the implementer (project rule, research R11): Opus at xhigh for steps 7 to 9 (targeting, spawn shapes,
boss point); Sonnet for the rest.

## Project Structure

### Documentation (this feature)

```text
specs/043-healing-pickups/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/rules.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code (repository root)

```text
src/types/
├── healing.ts                    # new: HealKind, HealEntry
├── stages.ts                     # StageConfig.healSchedule
├── save.ts                       # HealLootSnapshot in LootSnapshot
└── itemArt.ts                    # "meat" | "elixir"

src/data/
├── healing.config.ts             # new: tuning and default schedule
├── healing.rules.ts              # new: schedule, amount, cursor, drop/skip, touch
├── healPlacement.rules.ts        # new: pickHealSpot, healEntryRng
├── visibleView.rules.ts          # new: ViewRect, isInView
├── stages.config.ts              # default schedule on every stage
├── stageLayout.rules.ts          # buildPropBoxes (pure prop boxes, research R9)
├── basicAttackTargeting.rules.ts # view parameter
├── spawnPoints.rules.ts          # areaSpawnPoint (replaces edgeSpawnPoint)
├── eventShapes.rules.ts          # ring oval, rush rows, swarm slid clear of the hero
└── arena.rules.ts                # bossSpawnPoint with the view

src/game/
├── systems/HealPickupSystem.ts   # new
├── systems/DamageNumberSystem.ts # spawnHeal
├── systems/StageDirector.ts      # area spawns, ring view
├── systems/StageLookSystem.ts    # exposes propBoxes (built by buildPropBoxes)
├── systems/BossDirector.ts, SkillChestSystem.ts, GearDropSystem.ts, KillCoinSystem.ts  # read-only ground-object accessors
├── systems/attacks/ProjectileAttack.ts, HitscanLightning.ts
├── systems/actives/activeHelpers.ts, Fireball.ts, Shuriken.ts, ToxicPool.ts
├── util/math.ts                  # view parameter
├── util/buildHeartbeatSnapshot.ts, util/hydrateRunLoot.ts
└── scenes/RunScene.ts            # wiring, elixir drop, boss view, victory clear, dev jump

scripts/item-art/config.ts, build.ts   # meat (SVG) and elixir (606038 #62)
src/assets/items/loot-atlas.webp|json, icons/, SOURCES.md

tests/unit/data/        # healing.rules, healPlacement.rules, visibleView.rules, basicAttackTargeting,
                        # spawnPoints, eventShapes, arenaRules, stages
tests/unit/systems/     # HealPickupSystem (new), StageDirector (+ fixture), attacks/*, actives/*
tests/unit/util/        # math.spec.ts, hydrateRunLoot.spec.ts
tests/unit/persistence/ # heartbeatSnapshot.spec.ts
tests/unit/game/        # runSceneObstacles.spec.ts (boss probe gains a camera)
tests/helpers/          # phaserStub.ts (wider view where range is under test)
docs/vision.md
```

**Structure Decision**: the existing single-project layout; new pure rules in `src/data/`, one new Phaser system.

## Complexity Tracking

No violations.
