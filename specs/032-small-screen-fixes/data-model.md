# Data model: Small screen fixes (feature 032)

No player state, saved data, server data or rules-pack data changes. The feature adds or changes only short-lived UI
state, listed here so the implementer and reviewer can check each value's owner, lifetime and reset points.

## Shown stage (`useStageManager`, new) — R8

| Field | Type | Owner | Lifetime |
|---|---|---|---|
| `viewedStageId` | `Readonly<Ref<StageId \| null>>` (module-level, one per page) | `src/composables/useStageManager.ts` | In memory only |

- **Written by:** `HomeView`'s existing viewed-stage handler (every change the carousel reports, including the
  selected stage it reports on mount), through a setter `setViewedStage(stageId: StageId)`.
- **Cleared by:** `onStateCleared` (account change) → `null`.
- **Read by:** `MaterialTooltip` (scroll odds): `viewedStageId ?? state.selectedStage`.
- **Rules:** a locked stage is a valid value (odds do not depend on unlock, spec edge case). Never saved, never sent.

## Chest Megas held until the chest screen closes (`LevelUpDirector`, new) — R4

| Field | Type | Owner | Lifetime |
|---|---|---|---|
| `pendingChestMegas` | `string[]` (skill ids, order reached) | `src/game/systems/LevelUpDirector.ts` | From `openSkillChest()` to the next `cmd:close-skill-chest`, or `destroy()` |
| `collectingChestMegas` | `boolean` | same | `true` only while `openSkillChest()` applies its upgrades |

- **Transitions:** `openSkillChest()` sets collecting → each Mega reached is pushed instead of emitted → collecting
  cleared at the end of the loop. `cmd:close-skill-chest` emits `run:skill-mega` for each held id in order, then
  empties the list. `destroy()` empties it without emitting. A Mega from a level-up card (`onCardSelected`) is
  emitted at once, as today.
- Not part of the mid-run snapshot (the chest's open state is not saved either).

## Mega flash queue (`HudLayer`, changed) — R4

| Field | Type | Meaning |
|---|---|---|
| `megaFlash` | `Ref<boolean>` (existing) | A flash is playing |
| `megaFlashKey` | `Ref<number>` (new) | Bumped on each play, so the flash element restarts its animation |
| `queuedMegas` | `number` (new, plain) | Megas waiting for the current flash to end |

- `run:skill-mega`: if no flash is playing, start one (1,800 ms, unchanged); otherwise `queuedMegas += 1`.
- Flash timer ends: if `queuedMegas > 0`, decrement and start the next; otherwise stop.
- `run:started` (existing reset) and `run:ended` (new reset): stop the flash, clear the timer, `queuedMegas = 0`.

## Busy states (changed) — R5

| Component | Field | Values |
|---|---|---|
| `PauseOverlay` | `restarting` (existing) | `true` while `restartRun()` runs; now also drives `disabled`, `aria-busy`, the spinner and "Restarting…" |
| `ResumeRunModal` | `busyAction` (replaces `busy: boolean`) | `"resume" \| "surrender" \| null`; while not null both buttons are disabled; the named one shows the spinner and its "-ing…" label |

## Surrender confirmation (`PauseOverlay`, new) — R6

| Field | Type | Transitions |
|---|---|---|
| `confirmingSurrender` | `Ref<boolean>` | `false` → `true` on Surrender; → `false` on Cancel, on Escape, on accept (after today's surrender runs), and whenever the overlay hides (`run:resumed`, `run:started`, `run:ended`) |

## Notices (existing store, new render sites) — R11

No new state. `usePlayerActions` already keeps `notices.upgrade` and `notices.enhancement`. New: `UpgradeAnvil`
renders `<PlayerActionNotice scope="upgrade" />` and `EnhanceAnvil` renders `<PlayerActionNotice scope="enhancement"
/>`. Cleared: `BlacksmithView.setMode` and `BlacksmithView`'s `onUnmounted` call `clearNotice("upgrade")` and
`clearNotice("enhancement")`; each anvil clears its own scope when its item changes and before showing its own error
for a check that writes no notice.
