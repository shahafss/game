# Research: Phaser → Vue Boundary Cleanup

**Feature**: 004-bridge-cleanup | **Date**: 2026-10-12

Code state verified on 2026-10-12 (branch `004-bridge-cleanup`, from `dev` after 003).

## R1. Inventory of crossings (verified)

| File | Import | Use |
| --- | --- | --- |
| `src/game/scenes/RunScene.ts:5` | `useGameState` | `snapshot()` in `create()` (stats, heroId) and `readEquippedSnapshot()` (~l.1103, used in `create()` and `beginRun()`); `subscribe` in `create()` (stats while `waitingForStart && !currentResumeSnapshot`, appearance always); `grantLoot` on `meta:loot-granted`; `setActiveRun` in `saveHeartbeatSnapshot()`; `clearActiveRun`, `recordHighestWave`, `addCurrency({ gold: runGold })`, `addHeroXp` in `endRun()` |
| `src/game/systems/LootSystem.ts:1` | `createItem` from `useGameState` | chest item rolls |
| `src/game/systems/GearDropSystem.ts:4` | `createItem` from `useGameState` | ground drop rolls |
| `src/game/systems/SkillTreeSystem.ts:1` | `computePassiveBonus` from `useCharacterStats` | **the class is not imported anywhere** (dead code) |

Reverse direction (`src/components/`, `src/composables/`, `src/App.tsx` → `src/game/` other than
`PhaserBridge`): none today.

A second finding: `RunResultModal` (Vue) **also** writes on `run:ended`: `recordHighestWave`,
`grantPassivePoints`, `markStageCompleted`, `evaluateUnlocks`. So run-end writes are split
between RunScene and a display component today.

## R2. Pure helpers

- **Decision**: move `createItem` (+ `rollRarityStats`, `CreateItemOptions`) to a new
  `src/data/itemFactory.ts`; move `computePassiveBonus` into `src/data/passiveSkills.config.ts`
  next to `PASSIVE_SKILL_NODES`. Callers import the new locations directly; `useGameState`
  imports `createItem` from `itemFactory` for `addNewItem` and drops it from its returned API
  object (no caller uses it there; plan review round 2). No re-export shims from the composable modules (VI: no
  dead indirection).
- **Rationale**: both helpers depend only on `src/data/` and `src/types/` (plus `nanoid`, already a
  dependency). `src/data/` is the constitution's named shared pure location.
- **Alternatives**: a new `src/shared/` folder — rejected, adds a layer the constitution does not
  name.

## R3. SkillTreeSystem

- **Decision**: delete `src/game/systems/SkillTreeSystem.ts`. It is never imported (grep of
  `src/` and `tests/`). Passive-tree stats already reach Phaser through the Vue-computed
  `stats` (via `computeCharacterStats` → `skillTree`).
- **Rationale**: Principle VI: dead code is removed. Moving its import would keep dead code alive.

## R4. Hero data into Phaser (reads)

- **Decision**: a new command event `cmd:sync-loadout` with payload `HeroLoadout`
  `{ heroId, stats, inventory, equipped }`. `PhaserBridge` keeps the **latest** loadout in a
  private field that `emit()` updates when the key is `cmd:sync-loadout` (a field, not a handler,
  so it works even if Vue emits before the engine boots and is not dropped by
  `tests/setup.ts`'s `phaserBridge.clear()`; the no-argument `clear()` resets it to `null`),
  exposed by `getLoadout(): HeroLoadout | null`. `RunScene.create()` reads `getLoadout()` (replaces
  `snapshot()` and `readEquippedSnapshot()`), and subscribes to `cmd:sync-loadout` for live updates
  with the exact rules of today's `gameState.subscribe` callback.
- **Rationale**: `create()` runs synchronously on scene start and on every `cmd:start-run`; it
  needs the current loadout immediately, and a pure event cannot be received "in the past". The
  cache lives in the bridge, which already owns the engine and persistent listeners
  (`cmd:start-run`), so no new module is needed.
- **Timing rule**: the cache holds the **latest notified** loadout, not a synchronous read.
  `useGameState` notifies subscribers from a deep `watch` (after `isReady`), one microtask after
  a change. So code must never change hero, gear or XP and emit `cmd:start-run` in the same tick;
  no current path does (HomeView, ResumeRunModal and Cypress separate them by user actions).
  Stated in the `getLoadout()` doc comment.
- **Fallback**: if `getLoadout()` is `null` (only possible in tests that boot without the Vue
  sync), `create()` uses `BASE_CHARACTER_STATS`, `DEFAULT_HERO_ID` (`src/data/heroes.config.ts`) and
  empty gear, with a `console.warn`. Not reachable in the app because the sync is installed in
  `App` setup, before `GameCanvas` mounts and boots the engine.
- **Alternatives**: (a) add the loadout to `cmd:start-run` — rejected: `create()` also runs at cold
  boot (engine boot in the lobby) and on `cmd:restart-run`, which carry no Vue payload, and the
  idle player still has to follow lobby gear changes until the run starts; (b) a generic "sticky event" feature in the bridge —
  rejected, one consumer does not justify a general mechanism (VI).

## R5. One write path (writes)

- **Decision**: a new long-lived composable module `src/composables/useGameplaySync.ts` with
  `installGameplaySync(): () => void` (idempotent: second install is a no-op returning the same
  disposer) and `useRunResult()` exposing a readonly `lastRunResult` ref. Installed once in
  `App.tsx` `setup()` with cleanup in `onUnmounted`. It owns **every** persistent write that a
  run causes:
  - `gameState.subscribe` → emit `cmd:sync-loadout` (also on install, since `subscribe` calls the
    listener immediately).
  - `meta:loot-granted` → `grantLoot(items, gold, diamonds)` (same moment as today).
  - `run:heartbeat` → `setActiveRun(snapshot)` (same moment as today).
  - `run:ended` → `applyRunOutcome(event)`: `clearActiveRun`; `recordHighestWave`;
    `addCurrency({ gold: killGold })` when > 0; level before → `addHeroXp(selectedHeroId,
    rewards.xp)` → level after; passive points; stage completion and unlocks; then sets
    `lastRunResult`.
  - `RunResultModal` stops writing and stops listening to `run:ended`; it watches
    `lastRunResult` and renders from it.
- **Rationale**: one subscriber means exactly-once (FR-007) by construction; "Level up!" is
  computed by the same code that writes the XP, so there is no ordering dependence on
  handler registration or on Phaser (FR-006). Consolidating the modal's writes is the same
  "one path" goal (SC-002) and removes writes from a display component.
- **Alternatives**: (a) keep the modal listening to `run:ended` and register the applier first —
  rejected, still order-dependent (the spec forbids it); (b) a new `meta:run-outcome-applied`
  bridge event from Vue to Vue — rejected, misuses the `meta:*` (Phaser-emitted) direction.

## R6. Run-end payload

- **Decision**: add `killGold: number` to `run:ended`. `rewards.xp` keeps carrying the hero XP;
  `rewards.currency.gold` keeps the display total (chest + drops + kill gold). The applier adds
  only `killGold`, because chest and drop gold were already granted mid-run via
  `meta:loot-granted`.
- **Rationale**: without the split the applier would have to recompute kill gold, or would
  double-count chest gold.

## R7. Heartbeat after run end / ordering

- **Decision**: no gating flag. `RunScene.endRun()` already destroys the heartbeat timer before
  emitting `run:ended`, and `shutdown()` destroys it again; the bridge is synchronous, so
  `run:heartbeat` → `setActiveRun` cannot follow `run:ended` → `clearActiveRun` for the same run.
  The first heartbeat of a run is emitted **before** `run:started` (Cypress asserts this), so
  gating on `run:started` would break it.
- Restart from the pause menu (`cmd:restart-run`) and return-to-lobby mid-run do not emit
  `run:ended` today, so they apply no outcome and leave `activeRun` to be overwritten / resumed —
  unchanged.

## R8. Hero XP formula

- **Decision**: `heroXpForRun(wavesSurvived: number, victory: boolean): number` in
  `src/data/heroes.config.ts` next to the other hero-level helpers, with the constants
  `HERO_XP_PER_WAVE = 50` and `HERO_XP_VICTORY_BONUS = 500`. `RunScene.endRun()` uses it for
  `rewards.xp`; surrender uses `heroXpForRun(snapshot.currentWave, false)` inside `applySurrender` in `useGameplaySync` (user decision 2026-10-12: all run-outcome writes in one module; the dialog only calls it).

## R9. Boundary guard

- **Decision**: ESLint `no-restricted-imports` in `eslint.config.js`, two file-scoped blocks:
  - `src/game/**`: forbid `@/composables/*`, `@/components/*`, `@/App`, `vue`, and relative
    paths climbing into `composables/` or `components/`.
  - `src/components/*/*`, `src/components/*/*/*`, `src/composables/*.ts` (narrowed: the depth-anchored
    regex is only correct at depth 1), `src/App.tsx`, `src/main.ts`: forbid `@/game/*`
    except `@/game/PhaserBridge` (negated group), plus relative paths into `src/game/` via a
    `regex` anchored to each folder's depth. No `**/game/*` globs: they would match the Vue
    folder `src/components/game/` (plan review round 1, C1).
  - `src/data/**`, `src/types/**` (user decision 2026-10-12): forbid `vue`, `phaser` and all of
    `@/composables/*`, `@/components/*`, `@/game/*`, `@/App`, so the shared modules stay pure.
  Plus `tests/unit/ci/boundaryGuard.spec.ts` that runs the ESLint Node API (`new ESLint()` +
  `lintText(code, { filePath })`) on small snippets with virtual file paths, asserting the
  forbidden cases error and the allowed ones (`@/game/PhaserBridge`, `@/data/*`, `@/types/*`)
  pass. This tests the guard itself (III) and runs in `npm test` and CI.
- **Accepted limit**: `no-restricted-imports` does not check dynamic `import()`. No code uses
  dynamic imports today; not worth a `no-restricted-syntax` rule now.
- **Rationale**: `npm run lint` already runs locally and in the CI merge gate; no new job.
  `vue` is forbidden in `src/game/` because the shared rule is "no Vue in Phaser" (no current use;
  verified by grep during implementation).
- **Alternatives**: a Vitest grep test only — rejected, regex import scanning is weaker than the
  linter and duplicates it.

## R10. Constitution amendment

- **Decision**: run `/speckit-constitution` (coordinator) at the end: remove the "Legacy debt"
  bullet in Principle I, add "enforced by lint (`no-restricted-imports`)". The Vue-side bullet is reworded to the enforced rule (nothing under `src/game/` except `PhaserBridge`). Version 1.0.0 → 1.1.0
  (MINOR: materially changed guidance — no exemptions, automated enforcement), with a Sync Impact
  Report. `ARCHITECTURE.md` §3 step 4 ("Persists rewards … to gameState") and the `useGameState`
  section are updated; `CLAUDE.md` needs no change (its rules already match).
