# Implementation Plan: Stage Art, Slice B — Blocking Obstacles on the Sunlit Meadow

**Branch**: `021-meadow-obstacles` (created by the user) | **Date**: 2026-11-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/021-meadow-obstacles/spec.md`

## Summary

Every Sunlit Meadow stage gets short blocking obstacles (rock pile, boulders, barrel, stumps from
the Summer pack, ≤ 32 px tall). Each piece has one rounded-rectangle blocking shape in data. A pure
seeded jittered-grid rule places a fixed count per stage with a guaranteed gap (no pockets) and a
clear start area; the props now avoid them and lose the stones and stumps. A pure collision module
(typed arrays + a static 128 px grid) pushes circles out of obstacles (the push along the normal is
the slide) and finds the first obstacle on a segment. The hero is resolved in `Player.move`;
enemies and projectiles in one `POST_UPDATE` pass after the Arcade write-back (so every movement
source and every spawn is covered before the draw); enemy bolts in `stepBolts`; the staff's
lightning per beam. Drops resolve their spawn point. The arena deactivates and fades the obstacles
it overlaps and brings them back on open. Obstacles are drawn as images with a stronger code-drawn
shadow between the props and the actors. Art is built into the existing props atlas within the
512 KB budget. Looks without art get no field and play as today. Details:
[research.md](./research.md).

## Revision 2026-11-02 (T020 play-test; light path approved by the user, no Phase B rerun)

The user reversed Clarification Q4 and asked enemies not to get stuck (spec FR-006, FR-008,
SC-008, SC-009). Changes to this plan:

- **No projectile or attack blocking.** Everything built for the old FR-008 is removed (T024):
  `ProjectilePool.resolveObstacles`, the `Projectile` fields `lastX`/`lastY`/`obstacleHitRadius`
  and the `obstacleFromX/Y` fire options (and the hero-shot radius cap), the RunScene
  `stopAtObstacle`/`playObstacleImpact`/`onObstacleImpact` path, the enemy-bolt `impact` buffers
  and `obstacles` parameter, `EnemyBoltSystem.setObstacles`/`onImpact`, the lightning check and the
  `AttackContext`/`BasicAttackSystem` obstacle fields, the `HitSparkSystem` tint option and
  `OBSTACLE_IMPACT_TINT`. Every touched file returns to its pre-021 behaviour for shots; the tests
  that pinned blocking are removed, and SC-008 is proven by "same result with and without a field".
  `firstObstacleHit` stays in `obstacleCollision.rules.ts` (the SC-002 path check uses it).
  Harmless refactors may stay (`RunScene.buildEnemyBolts()`).
- **Enemy steering (research R14).** A new pure rule `steerAroundObstacles` in
  `src/data/obstacleCollision.rules.ts` (T025) and its use in `EnemyPool.resolveObstacles(field,
  heroX, heroY)` with a per-enemy `steerSide` (T026). Only enemies that `resolveMove` moved (in
  contact) run it, so far-from-obstacle enemies cost the same as before (FR-022).
- The hero, drops, arena, layout, drawing and performance parts of the plan are unchanged.

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), Node 22 (build script)

**Primary Dependencies**: Phaser 4.0.0 (Arcade physics event order, `Image`, canvas texture),
Vite 8; `sharp` (build only). No new dependency.

**Storage**: Rebuilt `src/assets/stages/sunlitMeadow/props-atlas.*`; no save, server or schema
change (the layout is never saved)

**Testing**: Vitest + happy-dom (`tests/helpers/phaserStub`, RunScene prototype probes); no new
Cypress test; the stage-1 E2E resume point (400, 300) and its loot offsets are kept clear by a unit test on the stage-1 layout (T004), and T023 runs the E2E suite

**Target Platform**: Mobile web and Capacitor (iPhone 11 floor), desktop web

**Project Type**: Web game client (Vue + Phaser); `src/data`/`src/types` reach the NestJS server
through `sync-shared.mjs`, so `npm run verify:server` runs for those tasks

**Performance Goals**: with 3,000 enemies on stage 1 on an iPhone 11, within 3 fps of the slice A
build (FR-021, SC-005); no object created per frame after setup; an actor far from obstacles costs
one cell read whatever the obstacle count (FR-022)

**Constraints**: obstacles ≤ 32 px tall and always under every actor (FR-002, FR-009); pure rules
(FR-007, Principle IX); ≤ 524,288 bytes per look, page ≤ 2048 px (FR-019); themes 2–5 unchanged
(FR-020); auto-aim, damage, rewards, bosses unchanged

**Scale/Scope**: 10 obstacle pieces, 32 obstacles per meadow stage (start), 10 meadow stages; about
5 new and 20 changed source/test files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| Principle | Check | Status |
|-----------|-------|--------|
| I. Bridge-Only Boundary | Collision and drawing stay in Phaser; one DEV-only bridge command (`cmd:debug-obstacle-outlines`, typed in `src/types/events.ts`, sent by `DevControls`). New pure modules import only `src/types`/`src/data`. | PASS |
| II. Server-Owned Player State | No player state; nothing about obstacles is saved (FR-015). | PASS |
| III. Test-First | Every task starts with a failing Vitest spec (R13); pinned prop-layout tests are updated with the reason (FR-018). Gates per task; `verify:server` for `src/data`/`src/types`. | PASS |
| IV. Strict TS & Style | No `any`; `import type`; descriptive names; no semicolons. | PASS |
| V. Mobile-First Performance | Field, grid, images and shadow texture built once; queries write into scratch objects/typed arrays; fades stepped without tweens; one extra cell read per enemy per frame; iPhone 11 check (quickstart 10). | PASS |
| VI. Simplicity & Small Systems | One new system (`StageObstacles`), owned by `StageLookSystem`; two pure modules; RunScene only wires (one listener, `setObstacles` calls). No physics bodies, no pathfinding, no groups. The DEV outline toggle has a stated need (tuning shapes by eye) and is DEV-gated. | PASS |
| VII. Security | No secrets; the pack stays outside the repo. | PASS |
| VIII. Fair Economy | Drops are only moved, never removed or duplicated; rewards unchanged. | PASS |
| IX. Portable Run Logic | Layout, shapes, push-out, segment blocking, arena state and drop placement are pure in `src/data`; the layout's randomness comes from a seed derived from the stage (the same on server and client). Phaser only renders and feeds positions. | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/021-meadow-obstacles/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── obstacle-rules.md      # pure layout + collision rules, prop layout, bolts
│   └── obstacles-in-run.md    # build, StageObstacles, StageLookSystem, arena, movement, hits, drops
├── checklists/requirements.md
└── tasks.md                   # /speckit-tasks
```

### Source Code (repository root)

```text
scripts/stage-art/
├── config.ts                  # CHANGED: obstacles list; props lose stones/stumps
└── build.ts                   # CHANGED: packs props + obstacles into props-atlas

src/
├── assets/stages/
│   ├── SOURCES.md             # CHANGED: obstacle rows
│   └── sunlitMeadow/props-atlas.webp|json   # REBUILT
├── types/
│   ├── stageLooks.ts          # CHANGED: BlockShape, ObstaclePiece, LookArt fields
│   └── events.ts              # CHANGED: cmd:debug-obstacle-outlines (DEV)
├── data/
│   ├── stageLooks.config.ts   # CHANGED: meadow obstacles + constants; props set reduced
│   ├── obstacleLayout.rules.ts    # NEW
│   ├── obstacleCollision.rules.ts # NEW
│   ├── stageLayout.rules.ts   # CHANGED: buildPropLayout avoids obstacles
│   └── enemyBolts.rules.ts    # CHANGED: stepBolts blocked by obstacles
├── components/game/DevControls.tsx  # CHANGED: DEV outline toggle
└── game/
    ├── systems/StageObstacles.ts    # NEW
    ├── systems/StageLookSystem.ts   # CHANGED: builds obstacles, exposes field + arena link
    ├── systems/ArenaSystem.ts       # CHANGED: obstacle link
    ├── systems/EnemyBoltSystem.ts   # CHANGED: impacts
    ├── systems/HitSparkSystem.ts    # CHANGED: optional tint
    ├── systems/SpecialSkillSystem.ts # CHANGED: blink lands outside
    ├── systems/XpSystem.ts, BossDirector.ts, GearDropSystem.ts  # CHANGED: drop points
    ├── systems/attacks/AttackStrategy.ts, HitscanLightning.ts   # CHANGED: blocked beams
    ├── pools/EnemyPool.ts, ProjectilePool.ts                    # CHANGED: resolve passes
    ├── entities/Player.ts, Projectile.ts                        # CHANGED: hero resolve; lastX/lastY
    └── scenes/RunScene.ts           # CHANGED: wiring, POST_UPDATE pass, hit checks, loot on return

tests/unit/
├── data/obstacleLayout.spec.ts, data/obstacleCollision.spec.ts   # NEW
├── data/stageLayout.spec.ts, data/stageLooks.spec.ts, data/enemyBolts.spec.ts  # CHANGED
├── stageArt/buildConfig.spec.ts, stageArt/stageAssetsBudget.spec.ts            # CHANGED
├── systems/StageObstacles.spec.ts                                # NEW
├── systems/{StageLookSystem,ArenaSystem,EnemyBoltSystem,HitSparkSystem,SpecialSkillSystem,
│   XpSystem,BossDirector,GearDropSystem}.spec.ts                 # EXTENDED
├── systems/attacks/HitscanLightning.spec.ts                      # EXTENDED
├── pools/EnemyPool.spec.ts (EXTENDED), pools/ProjectilePool.spec.ts (NEW)
├── game/playerObstacles.spec.ts, game/runSceneObstacles.spec.ts  # NEW
├── game/debugCommandWiring.spec.ts                               # EXTENDED
└── (helpers) tests/helpers/phaserStub.ts                         # EXTENDED if needed (canvas ellipse, Image alpha)
```

**Structure Decision**: the existing client layout and the 020 stage-look pattern: pure data and
rules in `src/data` (shared with the server), one Phaser system per concern under
`src/game/systems`, the build in `scripts/stage-art`. `StageObstacles` sits under
`StageLookSystem` because the obstacles are part of the stage look and share its life cycle.

## Phases

- **Phase 0 (research.md)**: R1–R13, no open unknowns.
- **Phase 1 (design)**: [data-model.md](./data-model.md), [contracts/](./contracts/),
  [quickstart.md](./quickstart.md).
- **Implementation order** (for tasks): (1) types and constants, build config, rebuilt atlas,
  SOURCES.md, asset tests (FR-001–FR-003, FR-010 prop set, FR-019); (2) pure layout rule and the
  prop layout change (US3, FR-004, FR-013 start area, FR-016–FR-018); (3) pure collision rules
  (FR-005–FR-008 rules, FR-022, SC-002, SC-008); (4) `StageObstacles` drawing and fades, wired into
  `StageLookSystem` (FR-009, FR-010 shadow, FR-020); (5) hero and blink, enemy and projectile
  passes, RunScene wiring (US1); (6) bolts, lightning, impact effect (FR-008); (7) drops, arena
  link, loot on return, resume (US2, FR-012–FR-014); (8) DEV outline toggle, by-eye tuning with
  the user, iPhone 11 check (US4, US5).

## Complexity Tracking

No constitution violations. Choices worth recording:

| Choice | Why needed | Simpler alternative rejected because |
|--------|------------|-------------------------------------|
| A `POST_UPDATE` listener for enemies and projectiles | It is the one point after the Arcade write-back and before the draw, so every movement source (chase, crowd push, knockback, charge, spawn, restore) is resolved once | Resolving in `EnemyPool.update` runs before that frame's physics write-back and would draw enemies up to one step inside a rock; patching each movement source is many places |
| A static grid in the collision field | FR-022: an actor far from obstacles must not pay per obstacle; 3,000 enemies per frame | Looping all obstacles per enemy is 3,000 × 32 tests per frame and grows with the count |
| Obstacles as `Image`s, not a `SpriteGPULayer` | The arena must fade a few of them; there are only ~32 | GPU-layer members need an `editMember` upload per fade step; the image count is negligible next to 3,000 enemy sprites |
| A DEV-only outline toggle (one bridge command) | The blocking shapes are tuned by eye with the user (FR-003) | Tuning without seeing the shapes means many rebuild/try rounds |
