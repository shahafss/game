# Data model: Lobby UI (feature 042)

## Normal wins (new, server-owned)

| Where | Name | Type | Rules |
|---|---|---|---|
| DB `player_states` | `normal_won_stages` | `jsonb` `StageId[]`, NOT NULL, default `'[]'` | Only ever added to; no duplicates; only stage ids from `STAGES` |
| Drizzle `playerStates` | `normalWonStages` | `StageId[]` | — |
| `PlayerStateDto` (`src/types/api.ts`) | `normalWonStages` | `StageId[]` | Sent with every state, `[]` for a new account |
| Client `GameState` (`useGameState`) | `normalWonStages` | `StageId[]` | Filled by `applyServerState` with `replaceArrayIfChanged`; `[]` in the default state and after `clearState` |

**Written by**: `RunsService.finish` (the run-end path) only (plus the dev grant, dev builds only):

- `outcome === "victory"` (as accepted after capping) **and** `run.difficulty === "normal"` → add `run.stageId`
  if missing, in the same `update(playerStates)` as `unlockedStages`.
- A death, a surrender, an abandon, an expiry or a Hard victory adds nothing (FR-001).

**Read by**: `isHardUnlocked` (below) on the server (run start, `selectStage`, `selectDifficulty`, run end) and on
the client (lobby card, START).

**Migration**: one generated Drizzle migration (`npm --prefix server run db:generate`) adding the column, plus a
hand-appended `UPDATE "player_states" SET "selected_difficulty" = 'normal', "version" = "version" + 1 WHERE
"selected_difficulty" = 'hard';` (research R3; the version bump makes an open client accept the corrected state).
No backfill.

**Starting values**: `PlayerStateService.startingValues()` (used for new accounts and by `/dev/reset`) MUST set
`normalWonStages: []` explicitly, so a dev reset empties the list (the column default alone does not cover the reset).

## Hard lock rule (new, pure, `src/data/hardLock.rules.ts`)

```text
isHardUnlocked(normalWonStages: readonly StageId[], stageId: StageId): boolean
  = normalWonStages.includes(stageId)

shownDifficulty(selected: Difficulty, stageId: StageId, normalWonStages: readonly StageId[]): Difficulty
  = selected === "hard" && isHardUnlocked(normalWonStages, stageId) ? "hard" : "normal"
```

## Selected stage and difficulty (unchanged fields, new invariant)

`player_states.selected_stage_id`, `selected_difficulty`: unchanged columns. New server invariant after every
write: `selected_difficulty = 'hard'` only if `selected_stage_id ∈ normal_won_stages`.

| Transition | Before | After |
|---|---|---|
| `selectStage(S)`, S unlocked, S not won, stored Hard | (X, hard) | (S, normal) |
| `selectStage(S)`, S won | (X, d) | (S, d) |
| `selectDifficulty(hard)`, selected stage not won | (X, normal) | refused `HARD_LOCKED`, unchanged |
| `selectDifficulty(hard)`, selected stage won | (X, normal) | (X, hard) |
| `selectDifficulty(normal)` | (X, d) | (X, normal) |
| Run end, victory unlocks and auto-selects N+1, stored Hard | (X, hard) | (N+1, normal) (guard: unreachable in normal play, research R3) |
| Run start `POST /runs` (existing write of the run's stage and difficulty as the selection) | (X, d) | Hard on an unwon stage is refused with `HARD_LOCKED` before the write, so the selection is unchanged; any accepted start stores (stage, difficulty) and keeps the invariant |

## Hero card layout constants (new, `src/components/meta/heroCardLayout.ts`)

| Name | Starting value | Meaning |
|---|---|---|
| `HERO_SLOT_FRACTION` | `0.5` (tuning range 0.5–0.55) | Width of one carousel slot as a share of the container (centre card + half of each neighbour) |
| `HERO_PORTRAIT_REM` | `12` (tuning range 11–12.5) | Portrait (hero picture) height in rem |
| `LEGACY_PORTRAIT_BOX_390` | `{ width: 111, height: 72 }` | Today's hero canvas at a 390 px wide screen, in px, kept only for the size test |

## UI state (client, ephemeral)

| Owner | Name | Meaning |
|---|---|---|
| `HomeView` | `pickerOpen: Ref<boolean>` | The stage picker is open |
| `StagePickerModal` | `viewedStageId: Ref<StageId>` | The stage centred in the picker; starts at the selected stage; never sent |

Removed: `useStageManager`'s `viewedStage` / `viewedStageId` / `setViewedStage` and `HomeView`'s `viewedStageId`
(the lobby shows the selected stage, and `MaterialTooltip` reads `state.selectedStage`).

`useRunSession.activeTab`: `"home"` → `"battle"` (type `"battle" | "character" | "shop" | "blacksmith" | "skills"`).
