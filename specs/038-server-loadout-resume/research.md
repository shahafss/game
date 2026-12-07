# Research: Server loadout and true resume (feature 038)

All decisions below come from reading the code on `038-server-loadout-resume` (dev after 037) against the approved spec.
No NEEDS CLARIFICATION is left.

## R1. How the run gets its loadout

- **Today**: `startRun` (`src/composables/useRunSync.ts` ~1017) ignores `result.data.loadout` and `xpFactor`. It awaits a
  `nextTick` so the lobby's `cmd:sync-loadout` (from `installGameplaySync`, `src/composables/useGameplaySync.ts`) lands
  in `PhaserBridge.latestLoadout` before `cmd:start-run`. `RunScene.create()` (~477) and `beginRun()` (~815) read that
  cache through `readLoadout()` (~2269). The basic attack comes from `equippedWeapon`, resolved by Vue from the lobby's
  inventory.
- **Decision**: `cmd:start-run` gets a required `loadout: HeroLoadout` field. Vue fills it:
  - new run (and the DEV dev-start, which goes through the same `startRun`): `result.data.loadout` from the server;
  - resume: the loadout saved in the run record (R2);
  - resume of a record saved before 038 (no loadout): the lobby's current loadout, built from `useGameState().snapshot()`
    as `installGameplaySync` builds it today (spec Edge Cases).
  `PhaserBridge.startRun` passes it to the scene data; `RunScene.init` stores it as `currentLoadout`. A boot with stage
  data but no loadout stays idle with a `console.error`, like the missing-seed guard (`RunScene.ts:526-530`): a run never
  falls back to the bridge cache (plan review, round 2). `create()` builds the
  player, the appearance and the run effects from `currentLoadout` when the boot carries run data; `readLoadout()` (the
  bridge cache) stays only for the idle cold boot. The second read in `beginRun()` (~815–818) is removed: the effects
  are applied once in `create()` (~652), before any resume hydration.
- `equippedWeapon` is resolved from the same loadout: new run → `resolveEquippedWeapon(loadout.inventory,
  loadout.equipped)`; resume → `snapshot.equippedWeapon ?? resolveEquippedWeapon(loadout…)` (the saved weapon was
  resolved from the same loadout). Server inventory holds only the hero's equipped items; that is all
  `resolveEquippedWeapon` and `Player.updateAppearance` need.
- **Rejected**: making Phaser fetch the loadout itself (breaks Principle I); keeping the bridge cache as the run's source
  and only overwriting it with the server's copy (the 3 s re-push would overwrite it again).

## R2. Where the loadout and the hero XP share are kept

- **Decision**: in the active-run record, as in the Unity plan (architecture 4.8): `ActiveRunRecordV1` gets
  `loadout?: HeroLoadout` and `xpFactor?: number`. `startRun` writes them with the first `setRecord` (before `persist()`
  and before `cmd:start-run`), and every later `setRecord({...current, …})` keeps them by spreading. Optional only for
  records written before 038 (data may be wiped; no migration).
- `normalizeActiveRunRecord` (`src/composables/usePersistence.ts` ~349) validates them: `loadout` with a new exported
  shape check `isHeroLoadout` (heroId non-empty string, every `STAT_KEYS` stat a finite number, `inventory` array of
  objects with a string `id`, `equipped` object of strings, all four `RunEffects` keys finite numbers); `xpFactor` a finite number in
  (0, 1]. A malformed field is dropped (the record keeps its claims and end report); the resume then takes the pre-038
  path. A malformed field must never delete the record, because pending claims live there.
- `xpFactor` is only stored (spec Assumptions); nothing reads it during play (recorded in plan.md Complexity Tracking).
- The new **snapshot** fields (R6–R8) are not checked by the snapshot guards (`isMidRunSnapshot`, `isEnemySnapshot`):
  a failed guard deletes the whole record with its pending claims, and JSON stores a non-finite number as `null`. They
  are sanitised where they are read (`SkillCooldown.restore`, `ActiveCooldown.restore`, `restoreCooldowns`,
  `restoredEnemyStats`).
- **Rejected**: storing the loadout in `MidRunSnapshot` (written every 3 s; the loadout never changes during a run).

## R3. A start answer without a usable loadout

- **Decision**: `startRun` checks `isHeroLoadout(result.data.loadout)` right after the answer. When it fails, it returns
  `startFailure("refused", GENERIC_MESSAGE)` before writing a record or emitting `cmd:start-run`. The server run stays
  active; the next Start meets today's `RUN_ACTIVE` same-device path. This cannot happen with today's server; it only
  guarantees the game never plays a new run with the lobby's copy (spec Edge Cases).

## R4. Stopping the lobby's re-push (FR-004, FR-005)

- **Decision, two layers**:
  1. `installGameplaySync` emits `cmd:sync-loadout` only while `useRunSession().inRun` is false: the `subscribe`
     callback returns early while `inRun.value` is true. No emit at the run end: the bridge cache is read only by the
     idle cold boot, and every later scene start carries its loadout (plan review, round 1).
  2. `RunScene`'s `cmd:sync-loadout` listener (~679) acts only while `waitingForStart` (the idle lobby scene) and never
     touches the player once a run started (today it calls `updateAppearance` on every re-send, which redraws the hero).
- `useRunSession().startRun()` runs before `cmd:start-run` in both `startRun` and `resumeRun`, so the gate is closed
  before the scene starts. The `nextTick` that kept `cmd:sync-loadout` ahead of `cmd:start-run` is no longer needed for
  the run (the loadout rides `cmd:start-run`); it is removed together with its comment.
- **Rejected**: a new "run active" bridge event (one more seam for no gain; `inRun` already exists).

## R5. Gold bonus (FR-003)

- `applyRunEffects` (~2100) sets `goldBonus`, `bossDir.setGoldBonus` and the hit effects; kill gold
  (`goldForKill`, ~1739, ~1795), kill coin piles, chest gold piles (`BossDirector` → `chestPieceContent`) and restored
  gold piles (`hydrateRunLoot` with `this.goldBonus`) all read it. With R1 the only call is in `create()` with the run
  loadout's effects, so all of them use the run loadout's bonus. No rule changes; no server change (the server already
  grants with its run copy).

## R6. Special skill cooldown (FR-008)

- `SkillCooldown` (`src/game/systems/SkillCooldown.ts`) holds `remaining` and `held`. `SpecialSkillSystem` rebuilds it in
  `setCooldownReduction` (called by `applyRunEffects`), which resets it to ready.
- **Decision**: `MidRunSnapshot.specialCooldownMs?: number`, written by `buildHeartbeatSnapshot` from a new
  `SpecialSkillSystem.savedCooldownMs` getter: `cooldownMs` when held (the Mage's Void Blink target is not restored;
  it resumes as a full cooldown counting down, FR-008), else `remainingMs`. `SkillCooldown.restore(remainingMs)` sets
  `remaining = clamp(round(remainingMs), 0, cooldownMs)` and `held = false`; non-finite → 0.
  `SpecialSkillSystem.restoreCooldown(ms)` calls it and resets the emit accumulator. `RunScene.beginRun` calls it after
  `applyRunEffects` (create) and before the existing `emitCooldownNow()` (~843), so the HUD ring shows the restored value
  from the first event. Missing (pre-038) → ready, as today.
- The Warrior's weapon-out state, the Archer's arrow storm and other effects in progress stay out of scope (FR-013).

## R7. Active skill cooldowns (FR-009)

- Five actives cast on an `ActiveCooldown` accumulator (`activeHelpers.ts`): Fireball (also Meteor Strike), Shuriken,
  Toxic Pool, Twin Fang, Wind Boomerang (also Typhoon). The accumulator holds the play time gathered toward the next cast
  (`accMs`); the period is read per frame from the level and the Focus factor. **Golden Ward has no cast cooldown**: it
  is a permanent ring whose spin and re-hit windows are effect state; nothing is saved for it (FR-013 "effects in
  progress"). Toxic Pool's `lastBloomMs` (minimum gap between blooms) is effect state too and is not saved.
- **Decision**: save the accumulator, not "time left". The period at the resume is the same (same level from
  `activeUpgrades`, same Focus factor, same loadout), so `period − accMs` equals the saved time left (SC-004) and no
  period has to be recomputed at save or restore. `ActiveCooldown` gets `progressMs` (getter) and
  `restore(progressMs)` (non-finite or negative → 0). `ActiveSkill` gets two optional members:
  `readonly cooldownProgressMs?: number` and `restoreCooldownProgress?(progressMs: number): void`; the five classes
  implement them by delegating to their `cooldown`. `ActiveSkillSystem` gets `forEachCooldown(cb(skillId, progressMs))`
  (allocation-free) and `restoreCooldowns(saved: Partial<Record<ActiveSkillId, number>>)` (ids it does not hold are
  ignored).
- `MidRunSnapshot.activeCooldowns?: Partial<Record<ActiveSkillId, number>>`. `RunScene.beginRun` restores them after
  the LevelUpDirector rebuilt the skills from `activeUpgrades` (constructor, in `create()`). Missing → today's start
  (accumulator 0).
- `setLevel` must not reset the accumulator (restore order: skills rebuilt, then restored). Verified for the five
  classes: `setLevel` only changes the level/config; `clear()` resets.

## R8. Enemy spawn strength (FR-010)

- Stage-time values set at spawn: `maxHp` (as `hp`), `damage`, `moveSpeed` (`scaleEnemyStats`, or
  `splitterCopyStats` for copies). `xpValue`/`goldValue` are base values (kill gold scales with the stage time at the
  kill, not the spawn); splitter copies already save theirs. Bolts and abilities read `enemy.damage`.
- **Decision**: `EnemySnapshot` gets optional `maxHp`, `damage`, `moveSpeed`, written for every regular enemy, elite
  and splitter copy. `RunScene.hydrateEnemies` spawns with the saved three when all are finite and > 0 (else today's
  `scaleEnemyStats(archetype, stageTimeMs, stage)`), with `xpValue`/`goldValue` from `scaleEnemyStats` (or the saved
  copy values), then `hp = min(saved hp, maxHp)`. A new pure helper in `src/data/enemies.config.ts`,
  `restoredEnemyStats(saved, stageTimeMs, stageNumber)`, picks the values, so the rule
  is testable without Phaser.
- **Bosses**: `bossStats(bossIndex, stage, difficulty)` depends only on the boss index (its own boss minute), never on
  the save time; `restoreBoss` already rebuilds the exact strength. Nothing new is saved for bosses; a test pins that
  the restored boss's maxHp, damage and speed equal the ones it spawned with (spec US4 scenario 3).
- `isEnemySnapshot` in `usePersistence` is unchanged (R2): `restoredEnemyStats` ignores missing, `null` or non-positive
  values and falls back to re-scaling.

## R9. Exact drop positions (FR-011)

- All scatter is in `GearDropSystem.spawnDrop` (~809: `(Math.random() - 0.5) * 24` on each axis, visual-only), which
  every `*FromSave` method calls: `spawnDropFromSave`, `spawnStoneDropFromSave`, `spawnScrollDropFromSave`,
  `spawnSpilledMaterialFromSave`, `spawnChestPieceFromSave`. XP gems (`XpSystem.spawnGem`), chests
  (`BossDirector.spawnChest`) and skill chests have no scatter.
- **Decision**: `spawnDrop` gets a `scatter` flag (default true for kills). The `*FromSave` methods pass false. The
  obstacle push-out stays: it leaves an already pushed point where it is (`PUSH_EPSILON_PX`,
  `src/data/obstacleCollision.rules.ts:199-200`), as for restored gems and chests (plan review, round 1).
- FR-012: the scatter uses `Math.random()`, not a run stream, so removing it on restore changes no seeded draw. No
  `RunRandom` stream is touched by this feature.

## R10. Where the new rules live (Principle IX)

- `restoredEnemyStats` (R8) is pure in `src/data/`. The loadout check `isHeroLoadout` is a record/answer validator, so it
  lives with the record validation in `usePersistence.ts` and is reused by `useRunSync`. No shared server rule changes;
  no `server/` change (FR-014).

## R11. Tests that encode today's behaviour (updated in the task that changes it)

- `tests/unit/composables/useRunSync.spec.ts:425` ("emits cmd:sync-loadout before cmd:start-run"): replaced by "the
  start-run payload carries the server's loadout" (FR-001).
- `tests/unit/composables/useGameplaySync.spec.ts` and `tests/unit/components/AppRunSync.spec.ts`: re-sends during a
  run stop (FR-005).
- `cypress/e2e/special-cooldown.cy.ts:276` ("starts a resumed run ready (FR-013)"): now resumes with the saved
  cooldown (FR-008).
- `tests/unit/composables/useRunSync.spec.ts:197-204` (`startResponse` fixture with `loadout: {} as never`): a valid
  loadout and `xpFactor`, or every start test fails the new check.
- `tests/unit/game/runSceneBasicAttackWiring.spec.ts:21-27` stops `beginRun()` by throwing from `readLoadout`, a read
  this feature removes (T003).
- `tests/unit/game/runSceneObstacles.spec.ts:499-560` runs a resume on a probe without the new restore targets (T008).
- `cypress/e2e/hero-leveling.cy.ts:195` (the live `cmd:sync-loadout` path): checked; updated only if it relies on a
  mid-run re-send.
- `RunScene.ts` comment at ~840 ("A new, restarted or resumed run always starts with the special skill ready") and the
  HP clamp comment (~742) are updated.

## R12. Documentation (FR-015)

- `docs/unity-rewrite/inventory/12-changes-since-inventory.md`: the draft 038 entry is finalised (drop "draft"; record
  R7's Golden Ward default and R8's boss note; "Rules pack: none").
- Inline "Changed by 038" notes on 01 O5, O6, O7, O13; 03 #10; 04 #4; 08 #5; 09 #1, #5.
