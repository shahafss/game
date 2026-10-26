# Contract: Shared Run Rules and Server Checks

The game and the server must compute the same drops from a run's seed (FR-016). This contract fixes the shared functions' inputs and draw order, and the server's API behaviour. No HTTP request or response shape changes.

## Shared rules (pure, `src/data`)

| Function | Inputs | Draws | Used by |
|---|---|---|---|
| `effectiveWaveDefinition` | stageNumber, wave, difficulty | none | SpawnDirector, run limits, material scales |
| `scaleEnemyStats` | archetype, wave, stageNumber | none | SpawnDirector, BossDirector, RunScene restore |
| `hardGearChanceFactor` | stageNumber | none | `gearDropChance` (hard) |
| `gearDropChance` | isElite, difficulty, stageNumber | none | GearDropSystem threshold, run limits |
| `gearRarityOdds` | source, stageNumber | none | rarity rolls (bands, research R3; no UI in this feature) |
| `chestGearChance` | wave | none | `rollChestLoot`, `hardGearChanceFactor` |
| `rollGearDrop` | rng, source, stageNumber | elite: rarity, base. regular: base, rarity | GearDropSystem, claims service |
| `rollChestLoot` | wave, rng, scales, stageNumber, bossCount, forceGear (dev runs, waves without a boss; research R13) | gear chance; base; rarity (both always drawn, item only on a hit; the stage's newest tier or legendary); gold; diamonds; scroll hit, stone, purity; rank on a hit | BossDirector, claims service |
| `materialDropScales` | stageNumber, waves, difficulty, factor | none | wiring (once per run), claims service (cached) |
| `chestMaterialChance` | scales, kind, wave, bossCount | none | `rollChestLoot` |
| `bossesInWave` | stageId, wave, difficulty | none | claims service, BossDirector |
| `bossesUpToWave` | stageId, wave, difficulty | none | claims service (chest index limit) |
| `markStageCompleted` | unlocked, stageId | none | runs service (end of run) |

Seeds: unchanged labels `gear:<i>`, `elite:<i>`, `chest:<i>`, `scroll:<i>`; streams unchanged (`dropChance` draws once per non-boss kill whatever the difficulty).

## `POST /runs` (start)

Unchanged. `stageId` must name one of the 50 stages and be unlocked (`INVALID_ACTION` / `STAGE_LOCKED` as today).

## `POST /runs/:runId/claims`

Request and response unchanged. Rule changes:

| Kind | Check | Change |
|---|---|---|
| `gear` | `index < maxGearDrops(stage, difficulty, wave)` | counts boss waves' regular enemies; hard chance × `hardGearChanceFactor(stage)` (research R5) |
| `elite` | elite wave + `index < maxEliteDrops(...)` | hard chance × `hardGearChanceFactor(stage)` |
| `chest` | `bossesInWave(stage, wave, difficulty) > 0` (`no_boss_in_wave`); `index < bossesUpToWave(stage, wave, difficulty)` (NEW: `claim_over_limit` / `chest_index_over_bosses`, `limits { limit }`); chests already claimed in that wave `< bossesInWave(...)` (`chests_over_bosses`) | stage-aware boss count (2/3 on late stages, ≤ 5 on hard); index limit closes free choice of the chest roll (FR-017); dev runs skip the index and count limits |
| `scroll` / `stone` / `purity` | `index < max*Drops(...)` | counts boss waves' regular enemies; per-wave budget |

Grant: `rollGearDrop(rng, source, stageNumber)`; `rollChestLoot(wave, rng, scales, stageNumber, bossesInWave(stage, wave, difficulty))`. A chest grant holds 0 or 1 item (the response's `items` array, shape unchanged). In a dev run (never possible in production, research R13) a chest in a wave without a boss always holds one item.

## `POST /runs/:runId/end`

Request and response unchanged. The victory and duration limits use the stage's own waves. On an accepted victory the server unlocks the next stage only (no unlock by highest wave). `newlyUnlockedStageIds` has at most one id.

## Dev tools

`POST /dev/grant` `unlockStages`: up to 50 ids (was 20).
