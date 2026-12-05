# Contract: server API changes (feature 042)

Only these server behaviours change. Every other route, field and code is unchanged.

## C1. `PlayerStateDto.normalWonStages`

- Added to `PlayerStateDto` in `src/types/api.ts` (synced to `server/src/shared` by `sync-shared.mjs`; never edit the
  copy).
- `StageId[]`, the player's Normal-won stages, in the order they were won; `[]` for a new account.
- Returned by every route that returns the player state (`GET /player/state`, action responses, run responses that
  carry state).

## C2. `POST /runs` (start) — Hard lock (FR-004)

- After the existing `STAGE_LOCKED` check and before the active-run check: if `body.difficulty === "hard"` and
  `!isHardUnlocked(state.normalWonStages, stage.id)` → `409 HARD_LOCKED` ("Win this stage on Normal first."). No
  run row is written, no seed is drawn.
- Applies to dev runs too (the dev grant can add Normal wins).

## C3. `POST /runs/:id/end` — record Normal wins

- Accepted `outcome === "victory"` and `run.difficulty === "normal"` → `normalWonStages` gains `run.stageId` (no
  duplicate) in the same update as `unlockedStages`.
- If the victory auto-selects a newly unlocked stage (existing rule) and the stored `selectedDifficulty` is
  `"hard"`, the same update sets `selectedDifficulty = "normal"`.
- `RunResultDto` is unchanged.

## C4. Player actions

- `selectStage { stageId }`: unchanged checks; additionally, when the stage is not in `normalWonStages` and the stored
  difficulty is `"hard"`, the same update stores `"normal"`.
- `selectDifficulty { difficulty: "hard" }`: when the selected stage is not in `normalWonStages` →
  `409 HARD_LOCKED`, nothing changes. `"normal"` is always accepted.

## C5. New error code `HARD_LOCKED`

- Added to `ApiErrorCode` (`src/types/api.ts`), the client's known-code table (`src/api/http.ts`), the server's
  filter table (`server/src/common/api-error.filter.ts`) and `src/data/playerMessages.ts`
  (`HARD_LOCKED: "Win this stage on Normal first."`).

## C6. Dev grant (dev builds only)

- `DevGrantRequest.winStagesOnNormal?: StageId[]` (max 50, known stage ids; unknown ids refused like
  `unlockStages`): adds each stage to `normalWonStages` and to `unlockedStages` if missing. Gated by `DEV_TOOLS` like
  the rest of `/dev`.

## C7. Migration

- New Drizzle migration: `normal_won_stages jsonb NOT NULL DEFAULT '[]'::jsonb` on `player_states`, plus
  `UPDATE "player_states" SET "selected_difficulty" = 'normal', "version" = "version" + 1 WHERE "selected_difficulty" = 'hard';`.
- `startingValues()` sets `normalWonStages: []`, so `/dev/reset` empties the list.
