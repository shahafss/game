# Contract: Bridge events and the Vue-side gameplay sync

**Feature**: 004-bridge-cleanup. Types live in `src/types/events.ts` (`BridgeEventMap`).

## Bridge event changes

| Event | Direction | Change | Payload |
| --- | --- | --- | --- |
| `cmd:sync-loadout` | Vue → Phaser | **new** | `HeroLoadout` (see data-model.md) |
| `run:ended` | Phaser → Vue | **field added** | existing fields + `killGold: number` |
| `run:heartbeat` | Phaser → Vue | unchanged payload; **now the only way** the mid-run snapshot is saved | `{ snapshot: MidRunSnapshot }` |
| `meta:loot-granted` | Phaser → Vue | unchanged payload; **now handled in Vue** instead of RunScene | `{ items, gold, diamonds }` |

No other event changes. `cmd:start-run` keeps its payload.

### `run:ended` semantics

- `survivedWaves`, `victory`, `stageId`: as today.
- `rewards.xp` = `heroXpForRun(survivedWaves, victory)`: the hero XP to award. Phaser no
  longer awards it.
- `rewards.currency.gold`: the display total (chest + drops + kill gold); **not** applied as a
  whole, because chest/drop gold was granted mid-run.
- `rewards.currency.diamonds`, `rewards.items`: display only (granted mid-run).
- `killGold`: gold from enemy kills this run, including the gold restored from a resumed
  snapshot (`collectedGold`); **applied** at run end. `0` when none.
- Emitted at most once per scene instance (`runEnded` guard), after the heartbeat timer is
  destroyed.

## PhaserBridge additions

```ts
getLoadout(): HeroLoadout | null
```

- Returns the payload of the most recent `cmd:sync-loadout`, or `null` if none was emitted yet.
- The cache reflects `useGameState` after Vue's watcher flush (one microtask after a change):
  never change hero/gear/XP and emit `cmd:start-run` in the same tick.
- `emit()` records the payload when the event is `cmd:sync-loadout`, before dispatching to
  handlers. The cache is a field, not a handler, so it survives scene restarts and
  `clear(event)`; `clear()` with no argument (used by `tests/setup.ts` between tests) also resets
  it to `null` for test isolation.

## RunScene obligations

- MUST NOT import from `src/composables/`, `src/components/`, or `vue`.
- `create()`: player stats, hero id and appearance from `phaserBridge.getLoadout()` (fallback in
  research R4).
- Subscribes to `cmd:sync-loadout` (cleaned up in `shutdown()` via `unsubs`):
  - `applyStats(loadout.stats)` only when `waitingForStart && !currentResumeSnapshot` (during a run
    the loadout is still re-sent after every mid-run save and loot grant, since any state change
    notifies; applying stats then would wipe run bonuses. Gear itself only changes in the lobby);
  - `updateAppearance({ inventory, equipped })` always.
- `beginRun()`: appearance re-sync from `getLoadout()` (replaces `readEquippedSnapshot()`).
- `saveHeartbeatSnapshot()`: emits `run:heartbeat` only (no direct save).
- `endRun()`: no persistent writes; emits `run:ended` with `killGold = runGold` and
  `rewards.xp = heroXpForRun(wave, victory)`.

## `src/composables/useGameplaySync.ts` (new)

```ts
export interface RunResult {
  /** Increments per applied outcome so equal consecutive results still notify watchers. */
  seq: number
  survivedWaves: number
  victory: boolean
  items: Item[]
  gold: number          // display total from rewards.currency.gold
  diamonds: number      // display total from rewards.currency.diamonds
  passivePointsEarned: number
  levelUpTo: number | null
  newlyUnlockedStageNames: string[]
}

export const installGameplaySync: () => () => void
export const useRunResult: () => { lastRunResult: ComputedRef<RunResult | null> }
```

- Bridge access uses `phaserBridge` directly (not `useBridge()`, which ties cleanup to a component).
- `lastRunResult` is module state; the disposer does not reset it (tests compare `seq` relatively).
- `installGameplaySync()` registers, once per app lifetime (a second call returns the existing
  disposer and registers nothing):
  1. `gameState.subscribe(snapshot => bridge.emit("cmd:sync-loadout", toLoadout(snapshot)))`
     (fires immediately on subscribe);
  2. `meta:loot-granted` → `grantLoot(items, gold, diamonds)`;
  3. `run:heartbeat` → `setActiveRun(snapshot)`;
  4. `run:ended` → apply, in this order: `clearActiveRun()`; `recordHighestWave(survivedWaves)`;
     `addCurrency({ gold: killGold })` if `killGold > 0`; read level before;
     `addHeroXp(selectedHeroId, rewards.xp)`; read level after; `grantPassivePoints(points)` with
     today's `computePassivePointsReward(survivedWaves, selectedDifficulty)`; stage completion on
     victory + `evaluateUnlocks()`; then set `lastRunResult` (with `seq + 1`).
- The disposer removes all four registrations and allows a later re-install.
- `App.tsx` calls `installGameplaySync()` in `setup()` and the disposer in `onUnmounted`.

## `RunResultModal` obligations

- MUST NOT write persistent state and MUST NOT subscribe to `run:ended`.
- Shows itself when `lastRunResult` changes to a non-null value with a new `seq`; renders
  every field from it. `data-testid`s unchanged.
- "Return to camp" flow unchanged.

## Surrender from the resume dialog

`useGameplaySync.ts` also exports:

```ts
export const applySurrender: (snapshot: MidRunSnapshot) => void
```

- Applies, in order: `addCurrency({ gold: snapshot.collectedGold })`;
  `addHeroXp(selectedHeroId, heroXpForRun(snapshot.currentWave, false))` (same value as today:
  `wave × 50`); `clearActiveRun()`. No highest-wave update, no passive points, no
  `lastRunResult` change (the dialog shows no result screen) — today's behaviour.
- Works whether or not `installGameplaySync()` ran (a plain function, no bridge involvement).
- `ResumeRunModal.handleSurrender` calls `applySurrender(snapshot)` and writes nothing itself.

## Boundary guard (lint)

| File glob | Forbidden imports | Allowed |
| --- | --- | --- |
| `src/game/**/*.ts` | `@/composables`, `@/components` (and sub-paths), `@/App`, `vue`, `@vue/*`, relative paths climbing into `composables/`, `components/` or `App` | `@/game/*`, `@/data/*`, `@/types/*`, `@/styles/tokens`, `phaser`, npm packages |
| `src/components/*/*`, `src/components/*/*/*`, `src/composables/*.ts`, `src/App.tsx`, `src/main.ts` | `@/game/*`, and relative paths that resolve into `src/game/` (regex anchored to each folder's depth; component folders exist at depth 1 and 2) | `@/game/PhaserBridge`; `@/components/game/*` and other Vue code |
| `src/data/**/*.ts`, `src/types/**/*.ts` | `vue`, `@vue/*`, `phaser`, `@/composables`, `@/components`, `@/game` (and sub-paths), `@/App`, relative paths into those folders or `App` | `@/data/*`, `@/types/*`, pure npm packages (e.g. `nanoid`) |

Globs like `**/game/*` are not allowed in the rule: they match the Vue folder `src/components/game/`.

Known limits (documented in `eslint.config.js`): dynamic `import()` is not checked; a file placed directly in `src/components/` or in a `src/composables/` subfolder would need its own block (none exist). Final rule set as hardened after the T021–T023 review (coordinator follow-up, 2026-10-12).

The error message names the rule ("Constitution I: …"). `tests/unit/ci/boundaryGuard.spec.ts`
asserts both directions with the ESLint Node API.
