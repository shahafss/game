# Data Model: Run end and run screens

**Feature**: 033-run-end-screens | **Date**: 2026-11-14

No saved data shape change and no schema change; the server's surrender rule changes (§4). Below are the in-memory shapes that change.

## 1. `run:ended` (bridge event, `src/types/events.ts`)

| Field | Before | After |
|---|---|---|
| `victory` | `boolean` | removed |
| `outcome` | — | `RunEndOutcome` (`"victory" \| "death" \| "surrender"`, `import type` from `@/types/api`) |
| others | `stageTimeMs`, `bossesKilled`, `kills`, `rewards`, `stageId`, `killGold`, `deathAnimMs` | unchanged |

Rules:
- `outcome === "death"` exactly when the hero's HP reached 0. Then `deathAnimMs = DEATH_SCREEN_DELAY_MS`; otherwise 0.
- `outcome === "surrender"` exactly when `cmd:end-run` ended the run.
- `outcome === "victory"` when the victory collection finished, or through the DEV victory command.
- `rewards.xp = heroXpForRun(stageTimeMs, outcome === "victory")`, the same numbers as today.

## 2. `run:joystick-enabled` (new bridge event, Phaser → Vue)

`{ enabled: boolean }`. It is `true` while the scene has a live run (`!waitingForStart && !runEnded`) and no pause
reason is set. It is emitted only when one of these happens:

| When | `enabled` |
|---|---|
| right after `run:started`, if no pause reason is set | `true` |
| a pause transition (the reason set goes from empty to not empty, or back) during a live run | `!paused` |
| `endRun` (before `run:ended`) | `false` |
| scene `shutdown` | `false` |

The same value may be sent twice; receivers treat it as a level, not a toggle.

## 3. `RunSyncResult` (`lastRunResult`, `src/composables/useRunSync.ts`)

| Field | Change |
|---|---|
| `victory: boolean` | removed. The `saving` phase shows the neutral badge; the `saved` phase reads `result.outcome`. `GuestReminder` arms on `phase === "saved" && result.outcome === "victory"`. |
| `seq`, `phase`, `kills`, `revealDelayMs`, `result` | unchanged |

Publishing rule: a delivered end report turns a shown `saving` result into `saved` whatever the outcome, unless the
Resume dialog's Surrender is waiting (`surrenderWaiting`), which never shows a result.

## 4. End report (`EndRunRequest`, unchanged shape)

`outcome` is now taken from `run:ended.outcome` (pause-menu Surrender → `"surrender"`). The Resume dialog's report
still says `"surrender"`. The run record (`pendingEnd`) stores the same shape as before.

On the server (revised 2026-11-15), `surrender` gets exactly the `death` rules: best time, XP, kill gold, a `run_end`
ledger row under the death condition, no unlock. `runs.endReason`, the ledger row's `details.outcome` and
`RunResultDto.outcome` keep `"surrender"`. No schema change; `run_surrender` is no longer written.

## 5. Result heading (new pure helper, `src/components/game/resultHeading.ts`)

`resultHeadingOf(outcome: RunEndOutcome): ResultHeading`, where
`ResultHeading = { badge: string; title: string; tone: "victory" | "defeat" | "surrender" }`:

| outcome | badge | title | tone |
|---|---|---|---|
| `victory` | `★ VICTORY!` | `Stage Cleared` | victory |
| `death` | `☠ RUN ENDED` | `Battle Report` | defeat |
| `surrender` | `🏳 SURRENDERED` | `Battle Report` | surrender |

The saving phase uses the constant badge `⏳ SAVING` (tone "saving", no title).

## 6. Joystick overlay state (`JoystickOverlay.tsx`)

| State | Meaning |
|---|---|
| `enabled` (new, `ref(false)`) | the last `run:joystick-enabled` value; `false` at mount |
| `activePointerId`, `isVisible`, origin | as today |

`pointerdown` starts a joystick only if `enabled && inRun`. When `enabled` becomes `false`, the overlay runs `resetAll`
(hide, drop the pointer, send one zero vector).

## 7. Run-over signal (`src/composables/useRunOver.ts`)

`onRunOver(callback: () => void): void`, called in a component's `setup`. It fires the callback on:
- `run:ended` (through `useBridge`, removed on unmount);
- `useRunSession().inRun` changing from `true` to `false` (a `watch`, stopped on unmount).

Both can fire for one run (the normal end, then Continue). Callbacks are idempotent ("hide and clear").

| Screen | What the callback clears |
|---|---|
| `PauseOverlay` | `visible`, `confirmingSurrender`, `restartError` |
| `LevelUpModal` | `visible`, `chestMode`, `chestClosing`, `pickedCardId`, the entrance, pick and chest-exit timers (their commands are not sent) |
