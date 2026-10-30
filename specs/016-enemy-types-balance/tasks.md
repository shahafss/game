---

description: "Task list for feature 016: first five enemy types and combat balance"
---

# Tasks: First Five Enemy Types and Combat Balance

**Input**: Design documents from `specs/016-enemy-types-balance/`

**Prerequisites**: plan.md, spec.md (with the Phase B clarifications), research.md (R0–R16), data-model.md, contracts/rules.md, contracts/bridge-ui.md, quickstart.md

**Tests**: required by the constitution (Principle III, test-first).
- Each task first writes or updates its tests and sees them fail for the right reason.
- A test that encodes superseded behaviour (the caster, the 014 hits-to-kill targets) is rewritten in the task that changes the behaviour. The reason goes in the test ("feature 016: …"), and the task report names the old test and its replacement.
- No test is deleted to make a change pass.

**Gates**:
- `npm run lint && npm run build && npm test` for every task.
- Tasks that touch `src/types` or `src/data` also run `npm run verify:server` (the server reads them through `sync-shared.mjs`).
- Tasks that change a type used by tests or Cypress also run `npm run typecheck:tests && npm run typecheck:cypress`.
- Tasks that change `cypress/` run their specs (`npm run test:e2e:ci`, server as in README.md#e2e-tests).
- Run the gates one after another, never in parallel.

**Randomness**: every gameplay draw uses the run's `spawn` stream (type picks, swarmer group sizes, edge points). No new stream. Offsets of swarmer groups and splitter copies are fixed patterns, not draws.

**Allocation**: nothing in an `update` path, overlap callback or per-enemy branch may allocate (Principle V). Buffers, pools and scratch objects are created once.

**Style**: no semicolons, English comments, `import type` for types, emotion object styles, `data-testid` for Cypress hooks. DEV code is under `import.meta.env.DEV`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**:
  - US1: enemy types that play differently
  - US2: stages mix types by rule
  - US3: fair rewards and server limits
  - US4: time-to-kill balance
  - US5: dev tools

---

## Phase 1: Setup

- [X] T001 Run the baseline gates before any change (`npm run lint && npm run build && npm test`, then `npm run verify:server`, then `npm run typecheck:tests && npm run typecheck:cypress`) and record the test counts in the task report. Nothing to edit.

---

## Phase 2: Foundational — the type framework (blocks every story)

- [X] T002 Enemy type table and caster removal (research R1, R10; contracts/rules.md `enemies.config.ts`; data-model "Enemy archetype", "Material weights"; FR-001, FR-002, FR-010, FR-011).
  - **Tests first**: update `tests/unit/data/enemies.spec.ts`:
    - the new unions and lists: `SPECIAL_ARCHETYPES` is in start-stage order, and `ENEMY_ARCHETYPES` holds all 11 types and no `caster`;
    - `ENEMY_START_STAGE` is 1, 1, 1, 3, 6, 9, 13, 16;
    - stats per FR-010: XP and gold exactly swarmer 1/0, shaman and bomber 3/4, shieldbearer and splitter 5/6; damage swarmer 3, shaman 10, bomber 30, shieldbearer 12, splitter 10, copy 5; speeds 160 / 65 / 110 / 50 / 60 / 100;
    - HP through `withBaseHp`: shaman `withBaseHp(20)`, bomber `withBaseHp(16)`, shieldbearer `withBaseHp(50)`, splitter `withBaseHp(40)`;
    - the swarmer is `withBaseHp(3)` (22), a quarter of the grunt, and faster than the runner;
    - the splitterCopy table XP and gold are `splitShare(·, 3, 0)` (1 XP, 2 gold), used only by DEV spawns; real copies take their share;
    - the splitterCopy table HP is `round(0.3 × splitter HP)`, so `scaleEnemyStats("splitterCopy", t, s).hp === round(0.3 × scaleEnemyStats("splitter", t, s).hp)` within rounding;
    - `ENEMY_TRAITS`: `melee` false only for shaman and bomber, `behaviour` per research R1, `look` per research R14.
    - Update `crowdSeparation.spec.ts` for the masses (swarmer 1, shaman 1, bomber 1, shieldbearer 3, splitter 2, splitterCopy 1).
    - Update `materialDrops.spec.ts` and `stoneDrops.spec.ts` for the weights (swarmer 0.25; shaman, bomber, shieldbearer, splitter 3; splitterCopy 1) and the removal of `caster`.
    - Update `spawnSchedule.spec.ts`: the 06:00 band is grunt 40 / runner 30 / brute 20, with no caster on any stage.
    - Update `xpGems.spec.ts` and `tests/unit/systems/GearDropSystem.spec.ts` where they name `caster`. The reason line is "feature 016: the caster is replaced by the Shaman".
  - **Implement**:
    - `src/data/enemies.config.ts`: the unions, the lists, `ENEMY_START_STAGE`, `ENEMY_TRAITS` and the stats. Keep the HP rule unchanged here (T022 changes it).
    - `src/data/crowd.config.ts`: `ARCHETYPE_MASS`.
    - `src/data/materialDrops.config.ts`: `MATERIAL_ARCHETYPE_WEIGHT`.
    - `src/data/materialDrops.rules.ts`: the `eventWeight` parameter type becomes `RegularArchetype | "elite" | "mix"`.
    - `src/data/spawnSchedule.rules.ts`: drop the caster from the 06:00 band. No featured types yet: special types are in no mix until T013.
    - `src/data/combatBalance.rules.ts`: drop `caster` from `BALANCE_ARCHETYPES` (the model is rewritten in T022).
    - Fix every other `caster` reference (`grep -rn caster src tests cypress`).
  - The gates pass with no special type in play yet.
- [X] T003 [P] Behaviour and placement constants (research R1; contracts/rules.md `enemyTypes.config.ts`). Create `src/data/enemyTypes.config.ts` with every constant listed in the contract and the exact defaults given there. Add `tests/unit/data/enemyTypes.spec.ts`, which pins:
  - the values;
  - `SHAMAN_RETREAT_PX < SHAMAN_KEEP_DISTANCE_PX < SHAMAN_FIRE_RANGE_PX`;
  - `BOMBER_PRIME_DISTANCE_PX < BOMBER_BLAST_RADIUS_PX`;
  - `SWARMER_GROUP_MIN ≤ MEAN_SWARMER_GROUP ≤ SWARMER_GROUP_MAX`;
  - `ENEMY_BOLT_POOL_SIZE === 200`;
  - `ENEMY_BOLT_LIFE_MS === 3_000`;
  - the bolt reach covers the fire range: `ENEMY_BOLT_SPEED_PX_S × ENEMY_BOLT_LIFE_MS / 1000 ≥ SHAMAN_FIRE_RANGE_PX + HERO_BODY_RADIUS + ENEMY_BOLT_RADIUS_PX` (plan review C1).
- [X] T004 Snapshot shape and validation (research R12; data-model "Snapshot"; FR-031).
  - **Tests first**: in `tests/unit/persistence/activeRunRecord.spec.ts`:
    - a run record whose enemies hold an unknown `archetypeId` (for example `"caster"`) fails validation and is discarded;
    - a record with each type in `ENEMY_ARCHETYPES` passes;
    - a `splitterCopy` with `xpValue` and `goldValue` round-trips;
    - `forcedEntryCount` is required (a non-negative integer); a record without it is discarded.
  - **Implement**:
    - `src/types/save.ts`: `EnemySnapshot` with the optional `xpValue?: number; goldValue?: number` ("splitterCopy only"), and `MidRunSnapshot.forcedEntryCount: number` (research R4, R12). Builders that need a value until T015 write 0.
    - `src/composables/usePersistence.ts`: validate every enemy's `archetypeId` against `ENEMY_ARCHETYPES` and that the optional fields are finite numbers when present.

**Checkpoint**: shared types are ready; the game plays as before without the caster.

---

## Phase 3: User Story 1 — New enemy types that play differently (P1) 🎯 MVP

**Goal**: each type behaves as US1 AS1–10 describes.

**Independent Test**: the unit tests of this phase. In play, check with the dev panel (T026–T028) or by temporarily forcing a type.

- [X] T005 [P] [US1] Pure behaviour rules (research R6–R9; contracts/rules.md `enemyBehaviour.rules.ts`).
  - **Tests first**: new `tests/unit/data/enemyBehaviour.spec.ts`.
    - **`composeRangedVelocity`**:
      - beyond 260 px it moves toward the hero at `speed` plus the separation push (user decision 2026-10-30);
      - below 200 px it moves directly away at `speed`, never faster;
      - in between, the velocity equals the separation push;
      - it never reports an attack state.
    - **`bomberStep`**:
      - `approach` stays while beyond 60 px;
      - at ≤ 60 px it becomes `priming` with 800 ms;
      - `"blast"` is returned exactly on the frame the time runs out;
      - frozen frames do not count down;
      - priming continues after the hero walks away (it does not cancel).
    - **`blastHits`** at 79/80/81 px.
    - **`shamanFireStep(state, distSq, deltaMs, frozen)`**: it accumulates while not frozen and returns `"fire"` once the timer is ≥ 2,500 ms with the distance ≤ 320 px, resetting the timer. Out of range it holds at the full timer, so it fires as soon as the shaman is in range.
    - **`turnToward`**:
      - it turns at most 90°/s × dt;
      - it takes the short way across ±π;
      - it reaches the target without overshoot.
    - **`shieldBlocks`**: for a facing of 0, a projectile moving along (−1, 0) (coming at the front) is blocked; ±59° is blocked, ±61° is not; from behind it is not.
    - **`splitShare`**: (5, 3) → 1, 1, 3; (6, 3) → 2, 2, 2; the sum always equals the total for totals 0..20.
    - **`SPLITTER_COPY_OFFSETS`**: 3 points at 24 px.
    - **`swarmerOffsets`**: writes `count` points, all within `SWARMER_GROUP_RADIUS_PX`, and the same output on every call.
    - **`gearChanceShare`**: splitter 0, splitterCopy 1/3, the rest 1.
  - **Implement** `src/data/enemyBehaviour.rules.ts`, with no allocation in any function (they write into caller objects or arrays).
- [X] T006 [P] [US1] Pure bolt rules (research R6; contracts/rules.md `enemyBolts.rules.ts`; data-model "Enemy bolt"; FR-005, FR-020).
  - **Tests first**: new `tests/unit/data/enemyBolts.spec.ts`:
    - `fireBolt` aims at the target point at 160 px/s and returns −1 when all 200 slots are alive;
    - a bolt fired from 260 px and from 320 px hits a hero who stands still (plan review C1);
    - `stepBolts` moves bolts, kills them after 3,000 ms, and returns the first slot within the hit radius of the hero (and kills that bolt, so it hits once);
    - a bolt fired at a point the hero has left misses a hero moving sideways at 220 px/s from 260 px (SC-003 model check: 10 of 10 shots miss with the hero strafing);
    - `aliveBolts` counts.
  - **Implement** `src/data/enemyBolts.rules.ts`.
- [X] T007 [US1] Per-type enemy state, looks and the ability listener (research R1, R6–R9, R14, R15; data-model "Enemy behaviour state"; FR-003, FR-005–FR-009). Depends on T002, T003 and T005.
  - **Tests first**: extend `tests/unit/pools/EnemyPool.spec.ts` and `tests/unit/entities/Enemy.spec.ts` (their existing Phaser mocks). They check:
    - a shaman never reaches the attack state and calls the ability listener with `"shot"` every 2,500 ms in range, not while frozen;
    - a bomber calls `"blast"` 800 ms after priming, with frozen time paused;
    - a shieldbearer's facing turns at 90°/s and not while frozen;
    - `vanish(enemy)` releases one enemy with no callback;
    - `spawn` applies each type's tint and scale, and `crowdRadius`/`bodyRadius` scale with `look.scale`;
    - `firstHitStageMs` is −1 after spawn;
    - the type's tint (and the elite's orange) comes back after a hit flash, after a freeze and after the bomber flash (`baseTint`, plan review W2);
    - a shieldbearer keeps turning while knocked back;
    - a shieldbearer takes an arc from the pool and returns it on death and vanish, and with the pool empty it spawns without one;
    - an elite's scale and radius are unchanged from today (×1.5 once).
    - `vanish(enemy)` tests go next to `tests/unit/systems/EnemyPoolVanish.spec.ts`. Update `tests/unit/game/enemyFreeze.spec.ts` (it asserts `clearTint`) for `baseTint`, with the reason line.
  - **Implement**:
    - `src/game/entities/Enemy.ts`:
      - the fields of the data model;
      - `spawn` sets `traits`, the look and the per-type state;
      - `trackTarget` switches on `traits.behaviour`: `ranged` → `composeRangedVelocity`; `bomber` → stop while priming; `shield` → `turnToward` plus chase; others as today;
      - the bomber flash is a tint toggled every 100 ms of priming;
      - the shield arc comes from a fixed pool of `SHIELD_ARC_POOL_SIZE` (300, in `enemyTypes.config.ts`) images created once with the enemy pool (Principle V). It is taken on a shieldbearer spawn, rotated to the facing each frame, and returned on death, vanish and reset. With the pool empty, a shieldbearer has no arc (visual only; the block rule still applies);
      - the elite's look stays on today's path: `ENEMY_TRAITS.elite.look = { tint: ELITE_TINT, scale: 1 }`, and the existing ×1.5 in `StageDirector.spawnMiniBoss`, `RunScene.hydrateEnemies` and the `isElite` radius factor stay as they are, so the elite is not scaled twice (plan review round 2);
      - `freeze` pauses the timers;
      - `baseTint` from `look` (or the elite tint), restored instead of `clearTint()` at the ends of hit flash, freeze and bomber flash; `StageDirector.spawnMiniBoss` sets it;
      - the shield turn runs before the knockback early return;
      - `reset` clears all per-type state.
    - `src/game/pools/EnemyPool.ts`:
      - `setAbilityListener((enemy, ability: "shot" | "blast") => void)`, set once;
      - the pool advances the shaman (`shamanFireStep`) and bomber (`bomberStep`) steps in its existing loop;
      - `vanish(enemy)`.
    - Masses come from `ARCHETYPE_MASS[archetypeId]` as today.
- [X] T008 [US1] `EnemyBoltSystem` (research R6; FR-005, FR-020; Edge Cases "Bolt pool full", "Hero invulnerable").
  - **Tests first**: `tests/unit/systems/EnemyBoltSystem.spec.ts`:
    - 200 images are created at construction and none later;
    - `fire` returns false when full;
    - `update` moves the images and calls `onHeroHit(damage)` once per hit;
    - `clearAll` hides all;
    - `aliveCount`.
  - **Implement** `src/game/systems/EnemyBoltSystem.ts` on `enemyBolts.rules.ts`, with one bolt texture generated once.
- [X] T009 [US1] `EnemyAbilitySystem`: blasts, the split queue and copies (research R7, R9; FR-006, FR-008, FR-017, FR-019; Edge Cases "Splitter at the cap", "Splitter killed by area damage").
  - **Tests first**: `tests/unit/systems/EnemyAbilitySystem.spec.ts`:
    - `onBlast(enemy)` calls `onHeroBlast(damage)` only when the hero is within 80 px, vanishes the bomber, plays a ring from a pool of 16, and records no kill;
    - `queueSplit(x, y, maxHp, xp, gold)` spawns nothing until the next `update`, then spawns up to 3 `splitterCopy` enemies at `SPLITTER_COPY_OFFSETS` with HP `round(0.3 × maxHp)`, damage and speed from `scaleEnemyStats("splitterCopy", t, s)`, and copy i's `xpValue`/`goldValue` = `splitShare(·, 3, i)`;
    - with 2 free slots only copies 0 and 1 spawn (the third share is lost);
    - `clear()` empties the queue;
    - the queue holds 256 entries and drops further ones.
  - **Implement** `src/game/systems/EnemyAbilitySystem.ts`. The queue is typed arrays, and the blast ring pool is created once.
- [X] T010 [US1] Wire the behaviours into `RunScene` (research R6–R9, R12; FR-005–FR-009, FR-019, FR-031; Edge Cases). Depends on T004 and T007–T009.
  - **Tests first**: extend `tests/unit/game/RunSceneEnemyContact.spec.ts` (contact, shield block, splitter rules, bolt/blast damage) and `tests/unit/persistence/heartbeatSnapshot.spec.ts` (snapshot writes).
    - `onEnemyContact` ignores enemies with `traits.melee === false`.
    - A blocked projectile (shieldbearer, front arc) deals no damage, is released even when piercing, and kills nothing.
    - A splitter kill adds a kill but no gold, no XP gem and no drop roll, and queues a split.
    - A copy kill adds its own `goldValue` and `xpValue`.
    - Bolt and blast damage respect `debugInvulnerable` and the victory collector.
    - `handleBossStart` calls `bolts.clearAll()` and `abilities.clear()`.
  - **Implement** in `src/game/scenes/RunScene.ts`:
    - construct both systems, sized from the config, and call their `update` after `enemies.update`;
    - the shield check in the Projectile → Enemy overlap uses the projectile's travel direction (`Projectile` fire dir or body velocity) with `shieldBlocks(enemy.shieldFacingRad, …)`. A block plays a spark from a pool of 16 created once (in `EnemyAbilitySystem`);
    - the splitter rules in `onEnemyKilled`;
    - the ability listener routes shots to `EnemyBoltSystem.fire` (a skipped shot still resets the timer) and blasts to `EnemyAbilitySystem.onBlast`;
    - hero damage from bolts and blasts is the raw damage passed to `player.takeDamage` (like touch and swing; plan review W4), without the touch window or hurt cooldown;
    - `shutdown` cleans up both systems;
    - **snapshot**: in `src/game/util/buildHeartbeatSnapshot.ts` (input type and enemy write), write `archetypeId` and, for copies, `xpValue`/`goldValue`. In `RunScene.hydrateEnemies`, restore each enemy as its type with its saved HP, clamped to `scaleEnemyStats(archetype, t, s).hp` (a copy's table HP is 30% of a splitter's, T002), copies with their share. Bombers restart in `approach`, the shaman timer is 0, and no bolts or queue are restored.

**Checkpoint**: every type works when spawned; nothing places them yet.

---

## Phase 4: User Story 2 — Stages mix types by rule (P1)

**Goal**: featured types appear by stage and minute (US2 AS1–7, SC-001).

**Independent Test**: `featuredTypes.spec.ts`, `spawnSchedule.spec.ts`, `StageDirector` spec; play stage 3 and stage 9 with speed ×4.

- [X] T011 [P] [US2] Featured set (research R4; contracts/rules.md `featuredTypes.rules.ts`; FR-011–FR-013, FR-015).
  - **Tests first**: new `tests/unit/data/featuredTypes.spec.ts`:
    - the research R4 table rows (stages 1, 2, 3, 6, 9, 13, 14, 16) exactly, with archetypes and entry minutes;
    - on every stage 1–50: at most 3 featured, only unlocked types, and the debut type (if any) present with `entryMs = 360_000`;
    - `entryMs = 60_000 × max(2, 6 − (s − start))`;
    - neighbouring stages from 14 on differ in at least one type;
    - every unlocked type is featured at least once in every 5 consecutive stages from 16 to 50;
    - the same array on repeated calls;
    - `isTypeActive` false before the entry minute and true from it, always true for grunt, runner and brute;
    - `featuredEntries(s)` sorted by `entryMs`, ties in start-stage order (for example stage 20);
    - `forcedTypeAt(s, t, n)` returns entry n's type once `t ≥` its `entryMs`, else null, and null once n equals the entry count.
  - **Implement** `src/data/featuredTypes.rules.ts`.
- [X] T012 [P] [US2] Group size and slot share helpers (research R5; contracts/rules.md `spawnSchedule.rules.ts`).
  - **Tests first** in `tests/unit/data/spawnSchedule.spec.ts`:
    - `swarmerGroupSize` returns 8..12 with exactly one draw, and covers every value over a seeded run;
    - `slotsPerDraw` gives swarmer 10 and 1 otherwise.
  - **Implement** both in `src/data/spawnSchedule.rules.ts`.
- [X] T013 [US2] Featured types in the mix (research R4; FR-012–FR-014; US2 AS1, AS4, AS5, AS7). Depends on T011.
  - **Tests first** in `spawnSchedule.spec.ts`:
    - stages 1 and 2 never hold a special type at any minute;
    - on stage 3 the swarmer is absent at 05:59 and present with weight 1.5 at 06:00;
    - on stage 9 the swarmer from 02:00, the shaman from 03:00 and the bomber from 06:00;
    - an unfeatured unlocked type (for example on stage 14, from T011's table) never appears;
    - every result is frozen and identical across calls in the same segment;
    - no allocation on a cached call (the same reference).
    - Replace the `startStage`-parameter tests ("feature 016: the start-stage table is real now; featured types replace the parameter").
  - **Implement** `compositionAt(s, t)` in `src/data/spawnSchedule.rules.ts`: the base band plus active featured types with `FEATURED_WEIGHT`, cached by `stage × SEGMENTS + segment` (research R4).
- [X] T014 [US2] Material budget with slot shares (research R5; contracts/rules.md `materialDrops.rules.ts`). Depends on T012 and T013.
  - **Tests first**:
    - in `materialDrops.spec.ts`, the full-run expected drops still equal the budget (SC-002 of 012/015) on stages 1, 3, 9, 16, 30 and 50;
    - a hand-built check that a stream with swarmers weighs each swarmer draw as 10 slots.
    - Update the helpers that count one kill per draw so they weigh stream entries the same way (plan review W5):
      - `tests/unit/data/helpers/frontierModel.ts` (`cumulativeKillDrops`);
      - `tests/unit/data/materialDrops.spec.ts`'s expected-drops helper;
      - in `tests/unit/data/runLimits.spec.ts`, `honestGold`, `honestMoments` and the seeded simulated run (slots per draw, and splitter families as 3 kills at the shares of R9/R10). The pacing specs (`materialPacing.spec.ts`, `gearScarcity.spec.ts`, `heroLevels.spec.ts`) stay green; report any value that moved.
  - **Implement** in `src/data/materialDrops.rules.ts` `meanKillWeight` (stream: `weight × slotsPerDraw`; events: factor 1).
- [X] T015 [US2] Stream groups and event mixes in `StageDirector` (research R4, R5; FR-004, FR-014; Edge Cases "Swarmer group and the cap", "Entry minute inside a boss quiet window"). Depends on T005, T012 and T013.
  - **Tests first**: `tests/unit/systems/StageDirector.spec.ts` (extend or create with the existing mocks):
    - a stream draw of `swarmer` draws one group size from `random` right after the type, spawns that many at one edge point with `swarmerOffsets`, and advances `spawnedRegular` by the size, even beyond `scheduledSpawnsBy(t)`; the stream then waits;
    - with fewer free slots, only those spawn and the slots stay consumed;
    - a group spawns whole despite `MAX_BATCH`;
    - ring and swarm events draw featured types after the entry minute, and a swarmer drawn in an event is one swarmer;
    - the same seed gives the same types and positions;
    - the existing schedule-count tests are unchanged;
    - an entry minute at a boss minute (stage s = start + 1, entry 05:00): the first stream spawn after the boss fight is the forced type;
    - **guaranteed first spawn** (FR-013, SC-001): on stage 3 the first stream draw at or after 06:00 is a swarmer group. On stage 9, the first draws at or after 02:00, 03:00 and 06:00 are swarmer, shaman and bomber. The forced draw still consumes one `pickArchetype` number. A draw skipped by a full pool leaves the entry pending. `forcedEntryCount` round-trips through the director's initial state and `jumpTo(t)` sets it to the entries before `t`.
  - **Implement** in `src/game/systems/StageDirector.ts` (`spawnOne`, `fireEvent`, `forcedEntryCount`, `jumpTo`), with a preallocated offset buffer of `SWARMER_GROUP_MAX`. Save and restore `forcedEntryCount` in `src/game/util/buildHeartbeatSnapshot.ts` and through `RunScene`'s director initial state.

**Checkpoint**: normal runs show the types by the rule.

---

## Phase 5: User Story 3 — Fair rewards and unchanged server limits (P1)

**Goal**: rewards per FR-016/FR-017; every honest run stays inside the limits (US3 AS1–6, SC-005).

**Independent Test**: `GearDropSystem.spec.ts`, `runLimits.spec.ts` worst case, `npm run verify:server`.

- [X] T016 [US3] Splitter drop shares in `GearDropSystem` (research R10; FR-017).
  - **Tests first** in `tests/unit/systems/GearDropSystem.spec.ts`:
    - `splitter` returns early with no draw from any stream (like `elite`);
    - `splitterCopy` draws all four numbers in the usual order, compares gear against `chance × gearChanceShare("splitterCopy")`, and materials against `materialDropChance(…, "splitterCopy", …)`;
    - over a seeded run of 30,000 families the copies' mean drops per family equal one splitter-weighted kill within 3σ.
  - **Implement** in `src/game/systems/GearDropSystem.ts`.
- [X] T017 [US3] Reward values check (FR-016; US3 AS1, AS2). In `tests/unit/data/lootRules.spec.ts`:
  - `goldForKill` with each new type's gold value at 00:00 and 15:00;
  - the sum of the three copies' gold equals one splitter's gold before rounding;
  - their XP sums to 5.
  - No source change expected; if one is needed, report it.
- [X] T018 [US3] Worst-case limit test (research R11; FR-018; US3 AS5, AS6; SC-005).
  - **Tests first** (this is the test): in `tests/unit/data/runLimits.spec.ts`, normal and hard, at every whole minute 1..15:
    - **Highest-gold run** on stages 1, 9, 16, 17, 18, 19, 30 and 50: two scenarios: (a) every scheduled stream slot and event enemy is the highest-gold type of `compositionAt(s, slotTime)` with per-copy rounding (a splitter counts as a family; ties go to the family); (b) every slot is a splitter family (3 copies, all killed, gold by `splitShare`) whenever `splitter` is in `compositionAt(s, slotTime)` (US3 AS5). On 17–18 a shieldbearer can out-earn a family, so (a) and (b) differ (Phase C note 2026-10-30). The splitter is featured on stage 16 from 06:00 and on 17–19 from earlier minutes; it is not featured on 30 or 50 (FR-012 rotation, plan review round 2).
    - Include swarmer run-ahead (+11 slots).
    - Gold uses `goldForKill` per kill (per-copy rounding) and must be ≤ `maxKillGold(s, d, t)`.
    - The expected drops plus 4σ of each kind must be ≤ the limit functions.
    - **US3 AS6**: recompute `maxKillGold` in the test from the exported parts (`maxRegularKillsBy × best gold value of compositionAt(s, t) × goldTimeScale + miniBossesBy × elite gold × goldTimeScale + bossesReachedBy × boss gold × goldTimeScale(L)`, times 1.25) and assert equality. That shows the only input this feature changes is the mix's best gold value.
    - Also assert that the full-run expected material drops equal the budget on stages 1, 9, 16, 30 and 50 (the material limits move only by normalization, research R11).
  - No source change expected. Run `npm run verify:server`, and confirm the server's end-cap and claim tests pass unchanged.

**Checkpoint**: P1 stories done; the game is shippable apart from tuning.

---

## Phase 6: User Story 4 — Time-to-kill balance (P2)

**Goal**: the TTK model, the HP retune and the checks (US4 AS1–5, SC-004; research R0, R2, R3).

**Independent Test**: `combatBalance.spec.ts` passes and prints the report.

- [X] T019 [P] [US4] Band-geared level helper (research R3; spec clarification Phase B; FR-024).
  - **Tests first** in `tests/unit/data/heroLevels.spec.ts` (new describe):
    - `FIRST_WIN_RATE === 0.8`;
    - `bandGearedLevel(1) === 1`;
    - the level never falls with the stage;
    - it is capped at 50;
    - hours on stage k equal `(1/0.8 − 1) × mean lost wall time + won wall time` from `runEnds(k)`, using the frontier model's wall-time rule (boss fights at `BOSS_FIGHT_MODEL_SECONDS`, half for a death in a fight);
    - it reports the levels of stages 1, 8, 15, 30 and 50.
    - The frontier model's `WIN_RATE` stays 0.5.
  - **Implement** in `tests/unit/data/helpers/frontierModel.ts` (export the wall-time function it needs).
- [X] T020 [US4] TTK model (research R3; data-model "Balance model"; FR-022, FR-023, US4 AS4).
  - **Tests first**: rewrite `tests/unit/data/combatBalance.spec.ts` ("feature 016: hits to kill replaced by time to kill; the 3 / 6 hit targets are superseded by FR-024"). It checks:
    - `heroCombatStats` against hand-computed values for the base Warrior, Archer and Mage (atk, attack speed, crit from `computeCharacterStats`; cooldowns from `BASIC_ATTACK_CONFIG`);
    - `expectedHit` uses `min(1, critChance)`;
    - `timeToKillSeconds = hp / (expectedHit × attacksPerSecond)`;
    - `bandGearedPower` builds 7 items of `newestTier(s)` at +0 (spec clarification, plan review round 1) (class weapon and class-theme armor, helmet, gloves, boots; amulet; ring) and spends `level − 1` points along `DAMAGE_PASSIVE_ORDER`;
    - card builds apply bonuses then multipliers as `Player.addRunBonus`/`addRunMultiplier` do;
    - `hitsToKill = ceil(hp / nonCritHit)`;
    - `balanceReport` lists the base hero, band-geared and card-build rows for every regular type, elite and boss, plus the swarmer's hits.
    - No target assertions yet.
  - **Implement** `src/data/combatBalance.rules.ts` (remove the hits-to-kill exports).
- [X] T021 [US4] Reference card table (research R3; FR-025). In `src/data/combatBalance.rules.ts`, add `REFERENCE_CARD_BUILDS` exactly as research R3's table. Test in `combatBalance.spec.ts` that every key is a real `SKILL_CATALOG` card and no pick count exceeds its `maxLevel`.
- [X] T022 [US4] HP rule and fit (research R0, R2; FR-024, FR-026; plan gate decisions 1–3). Depends on T019–T021.
  - **Tests first** in `combatBalance.spec.ts`:
    - FR-024: the band-geared mean TTK of the stage's grunt at 00:00 is within 2.0–3.0 s on every stage 1–50;
    - the band-geared mean TTK of boss 1 is within 22.5–67.5 s (45 s ± 50%) on stages 1, 10, 20, 30, 40 and 50;
    - In `enemies.spec.ts`: `stageHpScale` never falls from one stage to the next, and replace the 014 "stage 20 has twice the HP of stage 1" pin ("feature 016: HP rule refit for time to kill").
  - **Implement** in `src/data/enemies.config.ts`:
    - `stageHpScale(s) = BAND_HP_STEP[tier] × BAND_HP_GROWTH[tier]^(s − entryStage(tier))` with `tier = newestTier(s)`; export `BandTier` from `src/data/gearRarity.rules.ts`;
    - fit `BAND_HP_GROWTH`, `BAND_HP_STEP` and `ENEMY_HP_MULTIPLIER` with a search in a scratch script or test helper (not shipped), then pin the values with 4 significant digits;
    - add `BOSS_HP_FACTOR` (applied for `boss` inside `scaleEnemyStats`, so `bossStats` follows).
    - Report the before/after table (the R0 rows) in the task report.
  - Run the pacing specs; they must stay green (HP does not enter them; report if anything moves).
  - Also run `cypress/e2e/happy-path.cy.ts` (it waits for real kills) with `npm run test:e2e:ci`, because HP rises ×3.6–5.7. If it fails only on time, raise its wait with the reason line; report it.
- [X] T023 [US4] Late-minute check (FR-025; US4 AS3). Depends on T021 and T022.
  - **Tests first** in `combatBalance.spec.ts`: on every stage 1–50, the mean grunt TTK of the card-build hero at 06:00, 09:00 and 12:00 is ≥ its mean at 03:00.
  - **Implement**: if it fails, keep `REFERENCE_CARD_BUILDS` as the reference and raise `TIME_HP_DAMAGE_RISE` in `src/data/enemies.config.ts` (FR-026) by the smallest step that passes.
  - Report the change and its effect on FR-024's numbers (which read t = 0, so they do not move).
- [X] T024 [US4] Play-test report (FR-023, FR-026, SC-004). Add a `combatBalance.spec.ts` case that prints `balanceReport` for stages 1, 10, 20, 30, 40 and 50 (base, band-geared, card builds; every regular type, elite, boss). Paste the printout and every changed constant (old → new) into the task report.

- [X] T034 [US4] Elite below the boss (spec Clarifications, Phase C session 2026-10-30; plan gate decision 3 keeps the elite at ×10 grunt HP otherwise).
  - **Tests first** in `enemies.spec.ts`: on every stage 1–50, both difficulties, at every whole minute 0..15, the elite's HP (as spawned: `scaleEnemyStats("elite", t, s)` with the existing ×1.5 / hard factors applied exactly as `StageDirector.spawnMiniBoss` and `RunScene.hydrateEnemies` apply them) is ≤ the boss HP at the same stage, minute and difficulty (`bossStats`/`scaleEnemyStats("boss", …)` with `HARD_BOSS_HP_MULTIPLIER` as the boss path applies it). Include stage 1 just after boss 1 (05:01), the case found in review.
  - **Implement**: clamp the elite's HP to the boss HP of the same stage, time and difficulty, in the pure rules (`src/data/enemies.config.ts`) so the client spawn and the hydrate clamp both follow it. Keep the elite at ×10 grunt HP wherever that is already lower. Re-run `combatBalance.spec.ts` and update the T024 printout if elite rows move; report the before/after elite HP on stage 1 at 05:01 and stages 10/20/30/40/50.
  - **Revised (user, Phase C 2026-10-30)**: the elite's HP is `ELITE_BOSS_HP_SHARE` (0.5, in `src/data/enemies.config.ts`) × the boss HP of the same stage and time (normal difficulty), replacing the ×10 grunt rule and the `min` clamp. Compute the boss HP once and use the same value for the boss and the elite (no second rounding path). Tests: elite HP equals `round(0.5 × boss HP)` at the same stage/minute on stages 1–50, minutes 0..15 (and therefore stays below the boss on both difficulties); rewrite the T034 pins with a reason line. Refresh the T024 printout and the notes-file report; update the elite row in research R2/plan gate decision 3 wording only via the coordinator.

---

## Phase 7: User Story 5 — Fast testing on the phone (P2)

**Goal**: dev spawn by type, feature override, DEV STATS combat numbers (US5 AS1–4, SC-008).

**Independent Test**: unit tests of this phase, `cypress/e2e/dev-enemy-types.cy.ts`, and a production build without the controls.

- [X] T025 [P] [US5] Bridge declarations (contracts/bridge-ui.md; FR-027–FR-029). In `src/types/events.ts` add `cmd:debug-spawn-type`, `cmd:debug-feature-override` and `run:dev-combat` exactly as in the contract, with DEV-only comments. Run `typecheck:tests` and `typecheck:cypress`.
- [X] T026 [US5] Director dev hooks (research R13; FR-027, FR-028). Depends on T015 and T025.
  - **Tests first** in `StageDirector.spec.ts` and `tests/unit/game/debugCommandWiring.spec.ts` (registration under DEV only, cleanup on shutdown):
    - `spawnDebugType(archetype, count)` spawns up to `count` at edge points with `scaleEnemyStats(archetype, t, s)`, stops at the cap, and leaves `spawnedRegular` unchanged (a `splitterCopy` gets 30% of a splitter's current HP and the share of index 0);
    - `setOverride(archetype)` makes every stream draw and every rush, ring and swarm slot that type while drawing the usual type number. For a non-swarmer override, `spawnedRegular` and the random positions are the same as without the override;
    - a swarmer override in the stream spawns groups that draw a size and consume slots (positions then differ, DEV only);
    - a pending guaranteed entry (`forcedEntryCount`) still advances on the draw it would have forced, but the spawned type is the override (DEV default);
    - mini-bosses stay elites;
    - `setOverride(null)` restores the mix.
    - `spawnDebugGrunts` becomes `spawnDebugType("grunt", …)`; update its callers and tests.
  - **Implement** in `src/game/systems/StageDirector.ts`, and register both commands in `RunScene.wireCommands` under `import.meta.env.DEV` (cleanup in `shutdown`). The override resets on a new run and is not saved.
- [X] T027 [US5] DEV combat stats (research R13; FR-029). Depends on T010 and T025.
  - **Tests first**: `tests/unit/systems/DevCombatStats.spec.ts`:
    - TTK by type is the mean of (death − first hit) over kills in the last 60 s of stage time;
    - kills per minute and damage taken per minute over the same window;
    - buffers are fixed size (oldest dropped);
    - `snapshot()` builds the `run:dev-combat` payload.
  - **Implement**:
    - `src/game/systems/DevCombatStats.ts`;
    - in `Enemy.applyDamage`, set `firstHitStageMs` (stage time passed in by the scene through a setter, no allocation);
    - in `RunScene` (DEV only), record kills and hero damage taken (a hook around `player.takeDamage` with the amount passed in, plan review W4) and emit `run:dev-combat` at most once a second with `boltsAlive` from `EnemyBoltSystem`.
- [X] T028 [US5] Dev panel and DEV STATS UI (contracts/bridge-ui.md; FR-027–FR-030). Depends on T025.
  - **Tests first**: component tests next to the existing ones for `DevControls` and `PerformanceOverlay` (find them with `grep -rln "DevControls\|PerformanceOverlay" tests/unit`). They check:
    - the type cycle order;
    - ×1/×10/×50 emit `cmd:debug-spawn-type` with the selected type;
    - Force/Clear emit the override; Force is disabled for `splitterCopy`; the label shows the forced type; it resets on `run:started`;
    - DevControls removes its `run:started` listener on unmount;
    - the new `DevCombatPanel` shows the four combat lines from `run:dev-combat` and unsubscribes on unmount.
  - **Implement** in `src/components/game/DevControls.tsx` and a new `src/components/game/DevCombatPanel.tsx`, mounted from `PerformanceOverlay.tsx` under a plain `import.meta.env.DEV && <DevCombatPanel />` (contracts/bridge-ui.md), with the `data-testid`s of the contract and emotion object styles.
- [X] T029 [US5] E2E for the dev tools (quickstart scenario 11; FR-027–FR-029). Depends on T026–T028. Add `cypress/e2e/dev-enemy-types.cy.ts`:
  - start a dev run;
  - open DEV; cycle to shaman; press ×10;
  - expect `dev-combat-bolts` to show a non-zero count within 15 s (shamans spawn off screen and walk in);
  - press Force type then Clear force without errors;
  - expect `dev-combat-kpm` present.
  - Follow the existing E2E helpers and run it with `npm run test:e2e:ci`.
- [X] T030 [US5] Production gate check (FR-030; US5 AS4; plan review W3). With `vi.stubEnv("DEV", false)`, following `tests/unit/game/debugCommandWiring.spec.ts`:
  - `RunScene.wireCommands` registers neither `cmd:debug-spawn-type` nor `cmd:debug-feature-override`;
  - no `run:dev-combat` is emitted over a simulated second;
  - the parent of `DevCombatPanel` renders no element with `data-testid="dev-combat-bolts"`.
  - With DEV true, all three are present.
  - There is no bundle scan: CI builds and tests in separate jobs.

---

## Phase 8: Polish & cross-cutting

- [X] T031 [P] Vision update (research R16; Governance). Update `docs/vision.md`:
  - **4.4**: replace the "Enemy toughness" bullet with the TTK target and the new HP rule (growth, band steps, boss factor; the final numbers from T022–T023), the five types with start stages, the featured rule and entry minutes;
  - **4.4a**: the shieldbearer's lean to Warrior/Mage;
  - **4.3 (line ~100)**: the material weights list without the caster and with the new types;
  - **§3 "Where we are today"**: feature 016;
  - **§11 decision log**: the HP rule and the TTK target (with the +0 reference and the 80% level model).
  - Keep 017's roster as "feature 017".
- [X] T032 Dead code and leftovers (Principle VI):
  - `grep -rn "caster\|meanHitsToKill\|MID_GAME_CASE\|BASE_CASE\|balanceRows\|midGameRows\|spawnDebugGrunts\|STAGE_HP_GROWTH" src server/src --exclude-dir=shared` returns nothing. Tests may still name `caster` in reason lines and as the unknown-type case (T002, T004).
  - No unused export from the new modules (`npm run lint`).
- [X] T033 Final gates and quickstart (quickstart.md). Run every gate (`npm run lint && npm run build && npm test`, `npm run verify:server`, both typechecks, `npm run test:e2e:ci`) and quickstart scenarios 1, 8, 9 and 10 by their tests. Report the results, the balance report from T024, and the Phase D items left to the user (frame rate with every type, feel, SC-002, SC-003 in play).

---

## Dependencies & execution order

- **Phase 1 → Phase 2** (T002–T004) block everything.
- **US1** (T005–T010) needs Phase 2.
- **US2** (T011–T015) needs T002, T003 and T005 (offsets). T015 needs T011–T013.
- **US3**: T016 needs T005; T018 needs T013 and T015's rule (the run-ahead bound).
- **US4**: needs T002. T022 needs T019–T021; T023 needs T022.
- **US5**: T026 needs T015; T027 needs T010; T029 needs T026–T028.
- **Polish** last.

Same-file chains (run in order, never in parallel):
- `Enemy.ts`: T007 → T027.
- `RunScene.ts`: T010 → T015 → T026 → T027.
- `buildHeartbeatSnapshot.ts`: T010 → T015.
- `StageDirector.ts`: T015 → T026.
- `spawnSchedule.rules.ts`: T002 → T012 → T013.
- `enemies.config.ts`: T002 → T022 → T023.
- `combatBalance.rules.ts`: T002 → T020 → T021 → T022.
- `combatBalance.spec.ts`: T020 → T024.
- `frontierModel.ts`: T014 → T019.
- `runLimits.spec.ts`: T014 → T018.

### Parallel opportunities

- T003 with T004.
- T005 with T006, then T011 and T012 alongside.
- T019 with T020.
- T025 any time after Phase 2.
- T031 at the end.

The coordinator runs batches one at a time (user workflow); [P] marks only what is independent.

## Implementation strategy

1. **MVP**: Phases 1–5 (US1–US3). The types play, are placed by rule and pay fairly within the limits. The game is playable, with today's HP.
2. **Balance**: Phase 6 retunes HP from the model (the biggest change to feel; review its report before Phase D).
3. **Dev tools**: Phase 7 before the Phase D phone session.
4. **Polish**: Phase 8, then converge.

## Phase 9: Convergence

- [X] T035 Initialise a shieldbearer's facing toward the hero on its first `trackTarget` after a spawn or a restore (an "uninitialised" flag set in `Enemy.resetTypeState`, so `RunScene.hydrateEnemies` is covered too), with an `Enemy.spec.ts` case for a spawn east of the hero, per FR-007 / US1 AS7–AS8 / research.md "on restore, the shieldbearer facing starts toward the hero" (partial)
