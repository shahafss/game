---

description: "Tasks for feature 038: server loadout and true resume"
---

# Tasks: Server loadout and true resume

**Input**: Design documents from `specs/038-server-loadout-resume/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/run-loadout.md, quickstart.md

**Tests**: Required (constitution III, test-first). Each task writes its failing tests first. A test that encodes the
old behaviour (research R11) is updated in the task that changes the behaviour, with the reason in a comment.

**Organization**: Phase 2 = the new types and their validation (every story reads them). Phase 3 = US1 (P1, the run
plays with the server's loadout), Phase 4 = US2 (P1, resume with the same gear), Phase 5 = US3 (P2, skill cooldowns),
Phase 6 = US4 (P2, enemy strength and drop positions), Phase 7 = Cypress, docs, verification. Shared files run in
order: `src/game/scenes/RunScene.ts` and `tests/unit/game/runSceneLoadout.spec.ts` are edited by T003, T005, T008,
T009; `src/game/util/buildHeartbeatSnapshot.ts` and `tests/unit/persistence/heartbeatSnapshot.spec.ts` by T008 then
T009; `src/composables/useRunSync.ts` and its spec by T002 then T005; `src/composables/useGameplaySync.ts` by T002 then
T004; `src/types/save.ts` and `src/composables/usePersistence.ts` by T001 only.

**Scene tests**: `RunScene.create()` cannot run in a unit test (`tests/unit/game/runSceneObstacles.spec.ts:240-245`).
Scene behaviour is tested on probes through single prototype methods (as `runSceneObstacles.spec.ts:757` tests
`init`), and an order inside `create()`/`beginRun()` is pinned on the source text, like the existing order test at
`runSceneObstacles.spec.ts:240`. The tasks below name the small methods to extract for that.

**Every task**: run commands with a timeout and never start watch-mode or dev-server commands. A task is done when
`npm run lint && npm run build && npm test` passes. No task touches `server/` (FR-014); tasks that change `src/types/`
or `src/data/` (T001, T002, T009), which the server compiles through `server/scripts/sync-shared.mjs`, also run
`npm run verify:server`.

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

None: no new dependency or configuration.

---

## Phase 2: Foundational

**Purpose**: the record and save shapes of data-model.md, validated on load.

- [X] T001 Types and validation (data-model.md §1–3; research R2, R8). Tests first in
  `tests/unit/persistence/activeRunRecord.spec.ts` (the record specs that cover `normalizeActiveRunRecord`).
  In `src/types/save.ts`: `ActiveRunRecordV1` gets `loadout?: HeroLoadout` (doc: "the server's start answer loadout
  (feature 038); the only gear the run plays with; absent only in a record written before 038") and `xpFactor?: number`
  (doc: "the start answer's hero XP share, 1 down to 0.1; stored only"); `MidRunSnapshot` gets `specialCooldownMs?:
  number` (doc: "remaining special skill cooldown in ms; the full cooldown while the Mage's Void Blink target is held;
  missing: ready") and `activeCooldowns?: Partial<Record<ActiveSkillId, number>>` (doc: "per active skill with a cast
  cooldown, the play time in ms gathered toward its next cast; Golden Ward has none"); `EnemySnapshot` gets `maxHp?`,
  `damage?`, `moveSpeed?` (doc: "spawn-time strength (feature 038); absent on bosses and in saves written before 038").
  In `src/composables/usePersistence.ts`: export `isHeroLoadout(value: unknown): value is HeroLoadout` — `heroId` a
  non-empty string; `stats` an object where **every key of `STAT_KEYS`** (`src/types/character.ts:35`) is a finite
  number; `inventory` an array of objects each with a string `id`; `equipped` an object whose values are strings;
  `effects` an object where **all four `RunEffects` keys** (`lifesteal`, `freezeChance`, `goldBonus`,
  `skillCooldownReduction`) are finite numbers (tests: `stats: {}` and `effects: {}` fail; a missing stat key fails; a
  full loadout passes). `normalizeActiveRunRecord` copies `loadout` only when `isHeroLoadout` passes and `xpFactor` only
  when it is "a finite number in (0, 1]"; a malformed field is dropped, never the record (tests: a valid record
  round-trips both fields; a malformed `loadout` or `xpFactor` yields the record without that field and with its
  claims intact; a record without them stays valid). **The snapshot guards (`isMidRunSnapshot`, `isEnemySnapshot`)
  are not changed**: the new snapshot fields are never checked there (a strict check would delete the whole record and
  its pending claims, and JSON turns a non-finite number into `null`). They are sanitised where they are read: T006
  (`SkillCooldown.restore`), T007 (`ActiveCooldown.restore`, `restoreCooldowns`) and T009 (`restoredEnemyStats`). Add a
  test that a record whose snapshot has `specialCooldownMs: null`, `activeCooldowns: "x"` or an enemy with `maxHp:
  null` still loads. Import `HeroLoadout` and `ActiveSkillId` as types only.

**Checkpoint**: records and saves can carry the new fields; nothing writes or reads them yet.

---

## Phase 3: User Story 1 - The run plays with the gear the server recorded (Priority: P1) 🎯 MVP

**Goal**: the run's stats, effects, weapon, look and gold bonus come from the start answer; the lobby's later changes
never reach the running hero.

**Independent Test**: quickstart scenarios 1–3.

- [X] T002 [US1] Start and resume payloads (contracts/run-loadout.md "cmd:start-run"; research R1, R3). Tests first in
  `tests/unit/composables/useRunSync.spec.ts`: (a) `cmd:start-run` carries `loadout` equal to the server answer's
  `loadout` even when the lobby's `useGameState` copy differs (other stats, other weapon), and `equippedWeapon` equals
  `resolveEquippedWeapon(answer.loadout.inventory, answer.loadout.equipped)`; (b) the record written by `startRun`
  holds `loadout` and `xpFactor` from the answer, and a later claim/heartbeat `setRecord` keeps them; (c) an answer whose
  `loadout` fails `isHeroLoadout` returns a start failure of kind `refused`, writes no record and emits no
  `cmd:start-run`; (d) `resumeRun` sends `loadout = record.loadout` (not the lobby's, also when an item of it is no
  longer in the account's inventory, FR-007) and `equippedWeapon = snapshot.equippedWeapon ?? resolveEquippedWeapon
  (record.loadout…)`; (e) `resumeRun` of a record without `loadout` sends the lobby loadout built from
  `useGameState().snapshot()` (`heroId: selectedHeroId, stats, inventory, equipped, effects`). Replace the test at
  `useRunSync.spec.ts:425` ("emits cmd:sync-loadout before cmd:start-run") with (a) (reason: feature 038 FR-001, the
  loadout rides cmd:start-run). The shared `startResponse` fixture (`useRunSync.spec.ts:197-204`, today `loadout: {}
  as never` and no `xpFactor`) gets a full valid loadout and `xpFactor: 1`, so the existing `startRun` tests keep
  passing the new check. In `tests/unit/game/PhaserBridge.spec.ts`, next to "passes the seed on to the scene data"
  (~69-93), add "passes the loadout on to the scene data" (the `startRun` call at ~82 and the `runData` fixture at
  ~98-103 get a loadout, or `npm run typecheck:tests` fails). Then: `src/types/events.ts` `cmd:start-run` gets required `loadout: HeroLoadout` (doc:
  "feature 038: the loadout the run plays with: the server's start answer, or the one saved with the run");
  `src/game/PhaserBridge.ts` `startRun` takes it and puts it in the scene data; `src/composables/useRunSync.ts`
  `startRun`/`resumeRun` per the tests; remove the `nextTick` before `cmd:start-run` and its comment (and the
  `nextTick` import if unused); update the comment in `src/components/meta/HomeView.tsx:53` if it names that ordering.
  Extract the lobby-loadout builder used by (e) and by `installGameplaySync` into one exported helper in
  `src/composables/useGameplaySync.ts` (`lobbyLoadout(snapshot)`), so both build it the same way. Every other emitter of
  `cmd:start-run` (grep `src/`, `tests/` and `cypress/`, e.g. test helpers and the `stage-lock.cy.ts` capture type)
  passes or accepts a loadout. Update the now-wrong comments on `PhaserBridge.getLoadout()`
  (`src/game/PhaserBridge.ts:84-89`: read only by the idle cold boot) and on `HeroLoadout` (`src/types/events.ts:35`:
  a run's loadout rides `cmd:start-run`).
- [X] T003 [US1] RunScene plays with the run loadout (research R1, R4 layer 2, R5). First extract two methods in
  `src/game/scenes/RunScene.ts` so the behaviour is testable on probes: `runLoadout(): HeroLoadout | null` returns
  `this.currentLoadout` for a run boot and `this.readLoadout()` (the bridge cache) only on the idle cold boot
  (`shouldAutoStart` false); a run boot without a loadout returns null, and `create()` then logs a `console.error` and
  stays idle like the missing-seed guard (`RunScene.ts:526-530`), never playing the bridge cache (spec Edge Cases), and
  `onLoadoutSync(loadout: HeroLoadout): void` holds the `cmd:sync-loadout` listener body (~679-689) and returns at once
  unless `waitingForStart`. Tests first in a new `tests/unit/game/runSceneLoadout.spec.ts`, on probes through
  `RunScene.prototype`: `init` with run data stores `currentLoadout` from `data.loadout`, and the cold boot stores
  null; `runLoadout()` returns the run's loadout R even when the bridge cache holds a different L, null for a run boot
  without a loadout, and the cache only on the cold boot; `applyRunEffects(R.effects)` sets `goldBonus` and calls
  `bossDir.setGoldBonus` with R's bonus (FR-003, the 037 gold-pile gap); `onLoadoutSync` during a run (`waitingForStart` false) calls neither `applyStats`,
  `applyRunEffects` nor `updateAppearance`; while idle it applies the loadout as today. On the source text (like
  `runSceneObstacles.spec.ts:240`): `create()` builds the player and its appearance from `this.runLoadout()`, there is
  exactly one `applyRunEffects(` call outside `onLoadoutSync`, it is in `create()` before `this.beginRun()` and it passes
  the effects of the loadout returned by `this.runLoadout()`, and
  `beginRun()` no longer calls `readLoadout`. Then: `RunSceneData.loadout?: HeroLoadout`; `init` stores
  `currentLoadout`; `create()` uses `runLoadout()` for the player, appearance and `applyRunEffects`; remove the second
  `readLoadout()` + `applyRunEffects` + `updateAppearance` block in `beginRun()` (~815-818) and its comment; the listener
  calls `onLoadoutSync`. Kill gold, kill coins, chest gold piles and restored gold piles keep reading `this.goldBonus`
  (now the run's). Update `tests/unit/game/runSceneBasicAttackWiring.spec.ts:21-27`, which stops `beginRun()` by
  throwing from `readLoadout` (that read is gone): stop it at another call that still follows the basic attack set-up
  (reason: feature 038 R1, `beginRun` no longer reads the bridge cache).
- [X] T004 [P] [US1] No lobby re-push during a run (research R4 layer 1; FR-005). Tests first in
  `tests/unit/composables/useGameplaySync.spec.ts`: while `useRunSession().inRun` is true, state changes (an equip, a
  refresh, a loot grant) emit no `cmd:sync-loadout`; after the run ends (`inRun` false) the next state change emits
  again; a Restart (`useRunSession().startRun()` while already in a run) emits nothing. Update
  `tests/unit/components/AppRunSync.spec.ts:102` if it expects re-sends during a run (reason: feature 038 FR-005). Then
  in `src/composables/useGameplaySync.ts`: the `subscribe` callback returns early while `inRun.value` is true. No
  watcher on `inRun` (no reader needs an emit at the run end: after the first run every scene start carries its
  loadout). The lobby's own screens are untouched. Update the comments that become wrong:
  `src/composables/useGameplaySync.ts:10-19` ("Phaser always holds the current hero data") and
  `src/game/scenes/RunScene.ts:676-678`.

**Checkpoint**: a new run plays with the server's loadout; scenarios 1–3 pass by hand.

---

## Phase 4: User Story 2 - A resume uses the same gear (Priority: P1)

**Goal**: Continue rebuilds the hero from the saved loadout with the saved HP.

**Independent Test**: quickstart scenario 4.

- [X] T005 [US2] Resume with the saved loadout and HP (FR-006, FR-007). Regression pins: these tests are expected to
  pass once T002/T003 are in (the behaviour comes from them); they guard US2 against later changes. In
  `tests/unit/game/runSceneLoadout.spec.ts`: `init` with a resume snapshot and a payload loadout stores that loadout
  (so `runLoadout()` builds the hero from it, not from the bridge cache); `beginRun()` on a probe whose player has
  `maxHp` 500 restores a saved `currentHp` of 430 unchanged and keeps `resume.equippedWeapon` as the weapon info; on the
  source text, `this.createSkillProgression(` comes before `this.beginRun()` in `create()` (run passives that raise the
  max are replayed before the HP is set). (The deleted-item resume is covered by T002 (d).) Then update the HP comment in `src/game/scenes/RunScene.ts` (~739: the clamp is now only a guard,
  the max comes from the saved loadout).

**Checkpoint**: US1 + US2 = decision #3 complete.

---

## Phase 5: User Story 3 - A reload does not refresh skills (Priority: P2)

**Goal**: the special skill and the active skills keep their cooldowns across a resume.

**Independent Test**: quickstart scenario 5.

- [X] T006 [P] [US3] Special skill cooldown save/restore (research R6). Tests first in
  `tests/unit/systems/SkillCooldown.spec.ts` and `tests/unit/systems/SpecialSkillSystem.spec.ts`:
  `SkillCooldown.restore(ms)` sets `remainingMs = clamp(round(ms), 0, cooldownMs)`, clears `held`, and non-finite → 0;
  `SpecialSkillSystem.savedCooldownMs` is `remainingMs`, or `cooldownMs` while held (Mage Void Blink targeting);
  `restoreCooldown(ms)` restores and the next `emitCooldownNow()` reports it; restore after `setCooldownReduction`
  keeps the restored value. Then implement in `src/game/systems/SkillCooldown.ts` and
  `src/game/systems/SpecialSkillSystem.ts` (reset the emit accumulator on restore).
- [X] T007 [P] [US3] Active skill cooldown progress (research R7). Tests first in a new
  `tests/unit/systems/activeCooldown.spec.ts` (and the existing active skill specs where they exist):
  `ActiveCooldown.progressMs` reads the accumulator; `restore(ms)` sets it (non-finite or negative → 0); for Fireball,
  Shuriken, Toxic Pool, Twin Fang and Wind Boomerang `cooldownProgressMs` / `restoreCooldownProgress` round-trip, and a
  skill restored with progress `period − 1200` casts after 1,200 ms of `update` and not before (US3 scenario 3);
  `setLevel` after a restore keeps the progress; Golden Ward has neither member; `ActiveSkillSystem.forEachCooldown`
  visits exactly the skills that have the members, without allocating, and `restoreCooldowns(saved)` ignores ids the
  run does not hold. Then: `src/game/systems/actives/activeHelpers.ts` (`progressMs`, `restore`), the optional members
  on `ActiveSkill` in `src/game/systems/ActiveSkillSystem.ts` (`readonly cooldownProgressMs?: number`,
  `restoreCooldownProgress?(progressMs: number): void`), the five classes in `src/game/systems/actives/`, and
  `forEachCooldown(callback: (skillId: ActiveSkillId, progressMs: number) => void)` + `restoreCooldowns(saved:
  unknown)` on `ActiveSkillSystem` (not a plain object → ignored; a value that is not a finite number ≥ 0 → 0; test
  both).
- [X] T008 [US3] Save and restore wiring (after T006, T007). Tests first in
  `tests/unit/persistence/heartbeatSnapshot.spec.ts`: the snapshot carries `specialCooldownMs` (held → full cooldown)
  and `activeCooldowns` (one entry per skill with a cast cooldown, none for Golden Ward). Extract
  `restoreSkillCooldowns(resume: MidRunSnapshot): void` in `RunScene` (calls `specialSkills.restoreCooldown(resume.
  specialCooldownMs ?? 0)` and `activeSkills.restoreCooldowns(resume.activeCooldowns ?? {})`) and test it on a probe in
  `tests/unit/game/runSceneLoadout.spec.ts`: with `specialCooldownMs: 10000` the special skill system gets 10,000; with
  it missing, 0 (ready); `activeCooldowns` reach the active skill system. On the source text: in `beginRun()` the call
  comes after the resume block's loot hydration, before the first `this.specialSkills.emitCooldownNow()` and before
  `this.saveHeartbeatSnapshot()` (so the first ring event and the first save carry the restored values), and
  `createSkillProgression` (skills rebuilt from `activeUpgrades`) runs in `create()` before it. Update
  `tests/unit/game/runSceneObstacles.spec.ts:499-560`, whose resume probe has only `emitCooldownNow` on
  `specialSkills` and no `activeSkills`: give the probe stubs for `restoreCooldown` and `restoreCooldowns` (reason:
  feature 038 FR-008/FR-009, a resume now restores cooldowns). Then: `HeartbeatSnapshotContext` in `src/game/util/buildHeartbeatSnapshot.ts`
  gains the special skill system and the active skill system (read through their new getters/iterator);
  `RunScene.buildSnapshot` passes them; `RunScene.beginRun` restores both on a resume before the first
  `emitCooldownNow()` (~837) and before `saveHeartbeatSnapshot()`; replace the comment "A new, restarted or resumed
  run always starts with the special skill ready (FR-013)" with the 038 rule. Update `cypress/e2e/special-cooldown.cy.ts`
  test "starts a resumed run ready (FR-013)" (~276) to expect the saved remaining time (within 1 s) and an unusable
  skill after Continue (reason: feature 038 FR-008), and its file header comment.

**Checkpoint**: a reload no longer refreshes skills.

---

## Phase 6: User Story 4 - Enemies and drops come back as they were (Priority: P2)

**Goal**: saved enemies keep their spawn strength; saved drops land exactly where they lay.

**Independent Test**: quickstart scenario 6.

- [X] T009 [US4] Enemy spawn strength (research R8; after T008, same snapshot files). Tests first in
  `tests/unit/data/enemies.spec.ts`: pure `restoredEnemyStats(saved: EnemySnapshot, stageTimeMs: number, stageNumber:
  number): EnemyArchetypeStats` in `src/data/enemies.config.ts` returns the saved `maxHp` (as `hp`), `damage` and
  `moveSpeed` when all three are finite and > 0, else `scaleEnemyStats(saved.archetypeId, stageTimeMs, stageNumber)`
  for all three; `xpValue`/`goldValue` from `scaleEnemyStats` unless the entry carries them (splitter copy). In
  `heartbeatSnapshot.spec.ts`: every non-boss entry (regular, elite, splitter copy) carries the enemy's `maxHp`,
  `damage`, `moveSpeed`; boss entries do not. In `tests/unit/game/runSceneLoadout.spec.ts`, on a probe through `RunScene.prototype.hydrateEnemies`: a grunt saved at 5:00 with `maxHp 40, hp 20` and its
  1:00 damage/speed comes back with exactly those values (US4 scenario 1); an elite keeps its saved strength and look;
  in `tests/unit/systems/BossDirector.spec.ts`: a boss from `restoreBoss` has the `maxHp`, `damage` and `moveSpeed`
  of the one `spawnBoss` made at the same index (US4 scenario 3, nothing new saved);
  an entry without the new fields re-scales as today. Then: the enemy entry in
  `src/game/util/buildHeartbeatSnapshot.ts` `pushEnemy`; `RunScene.hydrateEnemies` uses `restoredEnemyStats` then
  `hp = min(saved hp, maxHp)`; update its doc comment (no more re-scaling).
- [X] T010 [P] [US4] Exact drop positions (research R9). Tests first in `tests/unit/systems/GearDropSystem.rules.spec.ts`
  (or a new `GearDropSystem.restore.spec.ts` on `helpers/gearDropSystemHarness.ts`): each of `spawnDropFromSave`,
  `spawnStoneDropFromSave`, `spawnScrollDropFromSave`, `spawnSpilledMaterialFromSave`, `spawnChestPieceFromSave` places
  the drop at exactly (x, y) when the point is outside every rock, five calls in a row give the same point, and
  `Math.random` is not called (spy); a kill's drop still scatters. Then in `src/game/systems/GearDropSystem.ts`:
  `spawnDrop` gets a `scatter` flag (default true); the `*FromSave` methods pass false. The obstacle push-out
  (`resolvePoint`) stays for every drop: it leaves an already pushed point where it is (`PUSH_EPSILON_PX`,
  `src/data/obstacleCollision.rules.ts:199-200`), as for restored gems and chests. Seeded draws are untouched (FR-012):
  the existing seeded drop and chest specs pass unchanged.

**Checkpoint**: all four stories done.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T011 Cypress (after T002–T010). In `cypress/e2e/run-loot.cy.ts` (or `hero-leveling.cy.ts` where the loadout
  path is already exercised): (1) during a run with pickups and at least one heartbeat, no `cmd:sync-loadout` is
  emitted (spy registered before Start), and after returning to the lobby a gear change (an equip) emits one (SC-006); (2) a resume after a
  reload keeps an early enemy's max HP and every saved drop's position: spawn enemies, then `cmd:debug-jump-to-time` forward (e.g.
  +5 min) so spawn-time and save-time strength differ, wait for a heartbeat, `cy.reload()`, read the record with
  `readActiveRunRecord` while the resume modal is open (as `special-cooldown.cy.ts:283-285`; no race with a later
  save), assert at least one saved enemy's `maxHp` differs from `scaleEnemyStats(archetype, snapshot.stageTimeMs,
  stage).hp` (so the test fails without T009), Continue, and compare the heartbeat `beginRun()` saves at once on
  Continue, before any play, so no enemy has moved, died or spawned (SC-005). Enemies have no id: compare the multiset of `(archetypeId, maxHp, damage, moveSpeed)` of the
  saved entries with that of the new heartbeat. Drops: spawn them with `cmd:debug-spawn-loot` outside the pickup radius
  and compare each drop's `(x, y)` by its identity (`dropKind`, `dropIndex`, or `chestIndex` + `piece`). Check
  `cypress/e2e/hero-leveling.cy.ts:195` and `boss-resume.cy.ts`. `seedResumableRun` (`cypress/support/server.ts:331-340`)
  must pass `run.loadout` and `run.xpFactor` (already in its `StartRunResponse`) into `cy.seedActiveRunRecord`, so the
  existing resume tests (`boss-resume.cy.ts`, `restart-weapon.cy.ts` case 2, the seeded `run-loot.cy.ts` resumes) take
  the 038 path, not the pre-038 fallback. Update them only if they rely on a mid-run re-send
  or on re-scaled strength (reason in a comment). Run `npm run typecheck:cypress` and the touched specs headless.
- [X] T012 [P] Documentation (FR-015; research R12). Finalise the 038 entry in
  `docs/unity-rewrite/inventory/12-changes-since-inventory.md` (drop "draft"; add: Golden Ward has no cast cooldown so
  nothing is saved for it; bosses save nothing new because their strength depends only on the boss index; restored
  drops lose only the scatter (the push out of rocks stays and does not move an already pushed point); "Rules pack: none"; "Server: unchanged"). Add inline "Changed by 038" notes
  on 01 O5, O6, O7, O13 (`01-run-loop.md`), 03 #10 (`03-enemies.md`), 04 #4 (`04-loot-items.md`), 08 #5
  (`08-server-contract.md`), 09 #1, #5 (`09-state-persistence.md`).
- [X] T013 Verification: `npm run lint && npm run build && npm test`, `npm run typecheck:tests`,
  `npm run typecheck:cypress`, and `npm run verify:server` once as a guard (no server change expected). Walk
  quickstart.md scenarios 1–6 and record which were checked by hand and which only by tests.

---

## Dependencies & Execution Order

- T001 → everything.
- US1: T002 → T003 (scene data needs the payload field); T004 [P] with T003 (different files; needs T002's
  `lobbyLoadout`).
- US2: T005 after T002, T003.
- US3: T006 [P] and T007 [P] after T001 (different files); T008 after T006, T007 and T005 (RunScene order).
- US4: T009 after T008 (same snapshot files and RunScene); T010 [P] after T001 (GearDropSystem only).
- Polish: T011 after T002–T010; T012 [P] any time after T001; T013 last.

## Parallel Example

```text
After T001: T006 (SkillCooldown/SpecialSkillSystem), T007 (actives), T010 (GearDropSystem), T012 (docs)
After T002: T003 and T004
```

## Implementation Strategy

- MVP: Phase 2 + US1 (T001–T004): the gold pile matches the counter and the lobby stops reaching the run.
- Then US2 (T005), US3 (T006–T008), US4 (T009–T010), then Phase 7.
