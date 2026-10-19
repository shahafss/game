# Contract: Player and Run HTTP API

**Feature**: [../spec.md](../spec.md) | **Types**: `src/types/api.ts` ([../data-model.md](../data-model.md)) | **Auth and error shape**: [006 auth-api.md](../../006-backend-auth/contracts/auth-api.md)

All endpoints need `Authorization: Bearer <accessToken>` (006 `AccessTokenGuard`) and send `X-Device-Key: <uuid>` (R6). `X-Device-Key` must be in the CORS allowed headers, and a value that isn't a UUID is `400 VALIDATION_FAILED`. The errors use 006's `ApiErrorBody`. Every endpoint is rate-limited per account (R12) as well as per IP, and returns `429 RATE_LIMITED` with `Retry-After`.

## Common errors

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_FAILED` | The body fails validation (unknown fields rejected; the `action` union is validated by `type`) |
| 400 | `INVALID_ACTION` | Well-formed, but it refers to something that doesn't exist in the game data (unknown hero, node, stage or slot) |
| 401 | 006 codes | As in 006; the client refreshes and retries |
| 429 | `RATE_LIMITED` | Per-account or per-IP limit (research R12) |
| 409 | the codes below | The state doesn't allow it; nothing changed |

## `GET /player/state`

`200 PlayerStateDto`. It includes `activeRunRef: { runId, sameDevice, lockedItemIds } | null`, with `sameDevice` meaning that the run's `device_key` equals `X-Device-Key`, and `lockedItemIds` the still-existing items the active run granted (FR-010a). Before answering, it lazily expires an active run that has had no activity for over 24 hours. Rate limit: 60 per minute.

## `POST /player/actions`

**Body:** `{ requestId: uuid, action: PlayerAction }`

**Response:** `200 { state: PlayerStateDto, result: ActionResultDto }`.

**Repeats:** sending the same `(account, requestId)` again returns `200` with the **stored** `result` and the **current** `state`, and does nothing else. An action sent again after it failed with 4xx runs again: refusals are not stored.

**Refusals:**

| Action | Refused with (409 unless noted) |
|---|---|
| `equip` | `ITEM_NOT_FOUND` (not owned); `ITEM_IN_RUN` 409 (granted by the account's active run, FR-010a); `INVALID_ACTION` 400 (unknown hero) |
| `unequip` | `INVALID_ACTION` 400 (unknown hero or slot). Unequipping an empty slot succeeds with no change |
| `selectHero` | `INVALID_ACTION` 400 |
| `selectStage` | `STAGE_LOCKED`; `INVALID_ACTION` 400 |
| `selectDifficulty` | `INVALID_ACTION` 400 |
| `unlockSkillNode` | `NODE_LOCKED` (already unlocked, or prerequisites missing); `NOT_ENOUGH_POINTS`; `INVALID_ACTION` 400 |
| `upgradeItem` | `ITEM_NOT_FOUND`; `ITEM_IN_RUN` 409; `MAX_LEVEL`; `NOT_ENOUGH_DIAMONDS` |
| `dismantleItem` | `ITEM_NOT_FOUND`; `ITEM_IN_RUN` 409. A dismantled equipped item is unequipped first, as today |

**One active device (FR-014b, R17):** every action above is refused with `409 RUN_ACTIVE { runId, sameDevice: false }` while the account has an active run whose `device_key` isn't this request's `X-Device-Key` (a missing key counts as another device). The check runs first, before the action's own checks, inside the action's transaction. Repeats of an already stored `requestId` still return the stored result. Actions from the run's own device are unaffected (FR-010a still applies).

**What each action changes:**
- **Equip:** exactly today's `equipItem` rules (`equipment.rules.ts`): the item moves off another hero if needed, and the hero's previous item in that slot is unequipped.
- **Upgrade:** today's brackets and odds. The server rolls with `crypto.randomInt`, and the roll is recorded in the ledger `details`. The diamonds are always spent, and a demotion follows the bracket's `demoteOnFailure`.
- **Dismantle:** `computeDismantleRefund`.

Every currency and item change writes the ledger in the same transaction; selections and equipment changes write no ledger row. Every change increases `player_states.version` by 1, and the returned `state.version` is the new value. Rate limit: 120 per minute.

## `POST /runs`: start a run

**Body:** `StartRunRequest { requestId: uuid, stageId, difficulty, dev?: boolean }`. The hero and loadout are taken from the server state. The device key comes from `X-Device-Key`. `dev: true` is accepted only while the dev module is active (R13); otherwise `400 VALIDATION_FAILED`.

**Response:** `201 StartRunResponse { runId, seed, loadout, state }`. `state.selectedStageId` and `state.selectedDifficulty` are set to the run's values.

**Refusals:**
- `409 STAGE_LOCKED`.
- `409 RUN_ACTIVE { runId, sameDevice }` when the account has an active run (FR-014).

Repeats with the same `requestId` return the same run. Rate limit: 120 per hour.

## `POST /runs/:runId/claims`: claim collected loot

**Body:** `RunClaim { kind: "gear" | "elite" | "chest", index: int ≥ 0, wave: int ≥ 1 }`. Each kind has its own index counter (research R3).

**Response:** `200 RunClaimResponse { items: Item[], gold, diamonds, repeat }`. `items` have server ids.

**Rules** (R5, R6). Dev runs skip every rule marked *limit* (R13):
- The run must belong to the account, and `X-Device-Key` must match the run's device key (`409 RUN_OTHER_DEVICE` otherwise; FR-014). The run must be `active`, or `ended` (victory, death or surrender) less than 24 hours ago, so loot collected offline and sent later still counts (FR-015a). An `abandoned` run (from another device, an account switch, or expiry) refuses every claim (FR-014). Otherwise `409 RUN_NOT_ACTIVE`.
- **Time base:** for an active run, the elapsed time is now − `started_at`. For an ended run it's `ended_at` − `started_at`, so the limits never loosen after the end. For an ended run, a claim's `wave` must also be ≤ `result.survivedWaves`; loot can only come from waves the player reached.
- *Limit:* `wave` must be ≤ the stage's `waveCount` and reachable in the server time since the run started (`elapsed ≥ minMsToReachWave(stage, difficulty, wave)`). Otherwise `409 CLAIM_REFUSED`, plus a review flag.
- **`gear`:** contents are `rollGearDrop(createRng(deriveSeed(seed, "gear:" + index)), false)`. *Limit:* `index` < `maxGearDrops(stage, difficulty, wave)`.
- **`elite`:** contents are `rollGearDrop(createRng(deriveSeed(seed, "elite:" + index)), true)`. *Limit:* `wave` must be an elite wave (its composition has an elite), and `index` < `maxEliteDrops(stage, difficulty, wave)`.
- **`chest`:** grants the whole chest at once: `rollChestLoot(wave, true, createRng(deriveSeed(seed, "chest:" + index)))` items, gold and diamonds. *Limit:* `wave` must be a boss wave, and the number of chests already claimed at that wave must be below `bossesInWave(wave, difficulty)`.
- Past any limit: `409 CLAIM_REFUSED`, plus a review flag. Nothing is granted for that claim.
- **Repeats:** the same `(runId, kind, index)` returns the stored grant (`200`, `repeat: true`) and grants nothing new, even if `wave` differs.

Rate limit: 300 per minute per account. The per-IP backstop on `/runs/*` is 1,200 per minute (R12).

## `POST /runs/:runId/ping`

No body. `204` when the run is active and `X-Device-Key` matches the run's device key, which also updates `last_activity_at`. `409 RUN_OTHER_DEVICE` for another device; `409 RUN_NOT_ACTIVE` otherwise. Rate limit: 10 per minute. (Reconnect probing uses `GET /health`, not ping.)

## `POST /runs/:runId/resume`

No body; `X-Device-Key` is required. `200 { runId, seed }` when the run is active and the device key matches; this updates `last_activity_at`. Otherwise `409 RUN_NOT_RESUMABLE { reason: "ended" | "abandoned" | "expired" | "other_device" }`. Rate limit: 60 per hour.

## `POST /runs/:runId/end`

**Body:** `EndRunRequest { requestId, outcome: "victory" | "death" | "surrender", survivedWaves: int ≥ 0, killGold: int ≥ 0 }`.

**Response:** `200 { result: RunResultDto, state: PlayerStateDto }`. `result.loot` totals everything the run's claims granted: `gold` and `diamonds` in full, and `items` as the granted items, which still exist at the end because they can't be removed while the run is active (FR-010a). A repeat returns this stored result unchanged, even if one of those items was dismantled after the end. `X-Device-Key` must match the run's device key (`409 RUN_OTHER_DEVICE`).

**Rules:**
- `survivedWaves` is the wave the player was on (R5). It must be ≤ the stage's `waveCount`, and `elapsed ≥ minMsToReachWave(survivedWaves)`. `victory` requires `survivedWaves === waveCount` and `elapsed ≥ minMsForVictory`. Breaking any of these: `survivedWaves` is cut to the most waves the elapsed time allows (and to `waveCount`), the outcome becomes `death` (so no victory unlock and no victory XP bonus), rewards are computed on those capped values, `RunResultDto.capped = true`, and a review flag is written.
- `killGold` is capped at `maxKillGold`, plus a review flag if it was over.
- **Earlier claims above the reported wave:** if any claim already granted for this run used a `wave` above the (capped) `survivedWaves`, a `review_flags` row is written (`end_rule`); grants aren't taken back.
- **Death and victory:** today's `applyRunOutcome` rules: highest wave, kill gold, hero XP (`heroXpForRun`), passive points (`computePassivePointsReward`), next-stage unlock on victory, then `evaluateUnlocks`. If the run unlocked any stage, `selected_stage_id` becomes the newly unlocked stage that comes last in stage order.
- **Surrender:** today's `applySurrender`: kill gold and `heroXpForRun(wave, false)` only, with no passive points, highest-wave update or unlocks. Only the resume dialog's Surrender sends `surrender`. The pause menu's Surrender (`cmd:end-run` → `run:ended` with `victory: false`) sends `death`, exactly as today's `applyRunOutcome`.
- **Dev runs** skip the duration, victory-wave and `killGold` limits (R13), but `survivedWaves` is still capped at the stage's `waveCount`. They write no review flags.
- **Restart from the pause menu:** the game abandons the current run (`/abandon`; claims kept, no end rewards, as today) and starts a new one (`POST /runs`) with a new seed.

Repeats with the same `requestId` return the stored result. Ending a run that isn't active returns `409 RUN_NOT_ACTIVE` with `details: { reason? }` (the run's `end_reason`, absent when no run row matches; R17), or the stored result if the `requestId` matches. Rate limit: 60 per hour.

## `POST /runs/:runId/abandon`

**Body:** `{ requestId }`. Abandons an active run of this account from **any** device (this is how another device, or an account switch, releases it). Collected loot stays, and no end rewards are granted.

**Response:** `200 { state }`. `409 RUN_NOT_ACTIVE` if it's already ended. Rate limit: 60 per hour.

## Changes to 006 endpoints

- **`GET /auth/me` and every `TokenPairResponse.account`:** add `hasProgress: boolean` (R11).
- **`POST /auth/guest` and `POST /auth/register`:** create the `player_states` row and its `account_created` ledger entry in the same transaction.
- **`POST /auth/account/delete`:** no change; the cascades remove all 007 data (R15).

## Development only: `/dev/*` (R13)

The module exists only when `NODE_ENV` is `development` or `test` (an allow-list; unset counts as production) and `DEV_TOOLS=1`, and it needs the normal access token (it acts on the caller's own account).

- `POST /dev/player/grant` `{ gold?, diamonds?, passivePoints?, heroXp?: Record<heroId, number>, items?: { baseId, rarity, level? }[], unlockStages?: StageId[] }` → `200 PlayerStateDto`. Ledger reason `dev`.
- `POST /dev/player/reset` → `200 PlayerStateDto` (back to the starting state). The ledger stays append-only (Principle VIII): reset writes reversing entries with reason `dev` (negative currency deltas down to 0, and `item_change 'removed'` for each item), then deletes the items and resets the other fields. Runs and claims of the account are deleted.
- `POST /dev/runs/:runId/claim-debug-item` `{ baseId, rarity }` → `200 RunClaimResponse` (for `cmd:debug-spawn-loot` with an explicit item). Debug chests and debug gear drops without an item use the normal claim endpoint with the next index of their kind; the run is a dev run, so the limits don't apply.
