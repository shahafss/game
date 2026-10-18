# Research: Server-Owned Player State (feature 007)

All decisions below were made during planning on 2026-10-15. Each one names the spec requirements it serves. Items marked **(needs user approval)** are flagged at the Phase B gate.

## R1. Sharing game rules and data with the server

**Decision**: The server imports **run-time values** from `@/types/*` and `@/data/*` (not only types). These two folders become the shared rules layer for both sides. To make that buildable without changing Railway's or CI's layout more than needed:

- `server/scripts/sync-shared.mjs` copies `../src/types/**` and `../src/data/**` into `server/src/shared/{types,data}/` (gitignored, never edited by hand). It runs before `build`, `start:dev`, `test`, `test:pg`, `typecheck` and `lint` (npm `pre*` scripts), so a stale copy can't be used.
- The server's `@/*` alias points to `./src/shared/*` in `tsconfig.json`, `.swcrc` (`jsc.baseUrl` + `jsc.paths`, so SWC rewrites the requires to relative paths inside `dist/`), and both Vitest configs (`resolve.alias`).
- `src/data/` and `src/types/` must stay pure: no `vue`, `phaser`, DOM or browser globals, no `@/api`, no `@/game`, no `@/composables`, and **no npm dependencies**. The only current dependency, `nanoid` in `itemFactory.ts`, is removed: `createItem` takes the item id as a parameter (the client passes `nanoid(10)`, the server passes `randomUUID()`). Purity is enforced three ways:
  1. The client ESLint rules for `src/data` and `src/types` (extended with `nanoid`, `@/api`, `@/composables`, `@/game`).
  2. The server's `tsconfig.json` gets `"lib": ["es2023"]` and `"types": ["node"]`. Today no `lib` is set, so the DOM types are included (plan review). After this change, DOM globals (`window`, `document`) in the copy fail the server typecheck. `@types/node` still declares `localStorage`, `sessionStorage` and `navigator`, so those are blocked by a `no-restricted-globals` ESLint rule on `src/data` and `src/types` instead (T062, batch 1 review).
  3. `server/test/boundary.spec.ts` is updated: value imports allowed only from `@/types/*` and `@/data/*`.
- **Railway**: the service's root directory changes from `server` to the repository root. Install: `npm --prefix server ci`. Build: `npm --prefix server run build`. Start: `npm --prefix server run start:prod`. Watch paths: `server/**`, `src/types/**` and `src/data/**`. This is a manual settings change by the user (quickstart.md).
- **Railway install**: with the root directory at the repository root, Railway's builder may detect the root `package.json` and run a root `npm ci`, which downloads Cypress and Phaser. Fix: set the service's install command to `npm --prefix server ci` (the build command then skips its own `ci`), and set `CYPRESS_INSTALL_BINARY=0` as a safety net (quickstart.md).
- **Build check**: `server/scripts/check-build.mjs` runs as `postbuild`. It fails the build if `dist/shared/data/heroes.config.js` is missing, or if any file in `dist/` still contains `require("@/` (an alias that wasn't rewritten). It therefore runs everywhere the server is built, CI's `server-build` included.
- **CI**: `server-checks` already checks out the whole repository, so the `pre*` scripts work unchanged.

**Constitution impact**: Principle I was amended to **2.1.0** on 2026-10-15 (user approved, MINOR): the server may import values and types from `@/types/*` and `@/data/*`, which must stay pure.

**Rationale**: The server must apply exactly today's rules (FR-006, FR-011, SC-006): item creation, chest and drop rolls, upgrade brackets and odds, dismantle refunds, skill-tree costs and prerequisites, stage unlocks, and the XP, gold and passive-point formulas. Duplicating them on the server would drift. Copying keeps the client tree unchanged and keeps `server/` an independent npm project.

**Alternatives considered**:
- An npm workspace with a `packages/shared` package: needs `src/types` and `src/data` to move and every client import to be rewritten. Too much churn for no gain at this size.
- SWC compiling `../src` directly: SWC's output layout puts files outside `dist/src`, and Nest's builder only compiles `sourceRoot`. Fragile.
- Bundling the server with esbuild: esbuild doesn't emit decorator metadata, which Nest's dependency injection needs.
- A Docker build with the repository root as context: works, but replaces Railway's simple Node build for no extra benefit over changing the root directory.

## R2. Moving the run rules out of Phaser (Principle IX)

**Decision**: Rules the server must apply move into `src/data/` as pure functions. Phaser and Vue call them, and the server calls the same copies:

| Rule | From | To |
|---|---|---|
| `rollChestLoot`, `goldForKill` | `src/game/systems/LootSystem.ts` | `src/data/loot.rules.ts` |
| Gear drop chance and item roll (regular and elite) | `src/game/systems/GearDropSystem.ts` | `src/data/loot.rules.ts` |
| `computePassivePointsReward` | `src/composables/useGameplaySync.ts` | `src/data/rewards.rules.ts` (next to `heroXpForRun`, which is re-exported from `heroes.config.ts`) |
| Stage unlocks: `markStageCompleted` and `evaluateUnlocks` | `src/composables/useStageManager.ts` | `src/data/stages.rules.ts` (pure: takes the state, returns the new unlocks) |
| Skill-node unlock check | `src/composables/usePassiveSkillTree.ts` | `src/data/passiveSkills.rules.ts` |
| Upgrade and dismantle outcome | `src/composables/useEnhancement.ts` | `src/data/upgrade.rules.ts` (takes the item, the brackets and a roll; returns the new item and cost) |
| Equip with transfer | `src/composables/useGameState.ts` (`equipItem`) | `src/data/equipment.rules.ts` |
| Spawn rules: `MAX_BATCH`, `BREAK_DURATION_MS`, hard multipliers, `effectiveWaveDefinition` | `src/game/systems/SpawnDirector.ts` | `src/data/waves.config.ts` (R5) |
| `RunRandom` (new) | — | `src/data/runRandom.ts` (R3) |
| `computeCharacterStats`, `scaleItemStats`, `LEVEL_SCALE_PER_LEVEL`, `StatsContext` (for `HeroLoadout.stats` at run start) | `src/composables/useCharacterStats.ts` (which re-exports them) | `src/data/characterStats.rules.ts` |
| Run limits (new) | — | `src/data/runLimits.ts` (R5) |
| Seeded random numbers (new) | — | `src/data/rng.ts` (R3) |

All of these keep their current behaviour and are covered by their existing unit tests, which move with them.

**Rationale**: Constitution IX requires new and touched rules to be pure, and the server needs them to grant rewards. Moving functions without changing them keeps SC-006 (unchanged balance) checkable by the existing tests.

**Alternatives considered**: Re-implementing the rules on the server (drift). Moving all of `RunScene`'s logic now (far out of scope; IX says logic moves only when touched).

## R3. Seeded randomness for server-started runs (FR-008, FR-009, Principle IX)

**Decision**:
- `src/data/rng.ts` provides a small, fast seeded generator (sfc32, 128-bit state) with `createRng(seed)`, `rng.next(): number` (in [0, 1)), and `getState()` / `fromState()` for resume. Every rule function takes a plain **`Rng = () => number`** (so `Math.random` fits during the move). Callers holding a seeded generator pass `rng.next` (bound). Below, `rollGearDrop(createRng(x), …)` is shorthand for passing `createRng(x).next`. It also provides `deriveSeed(runSeed, label)`, which hashes the run seed with a label string (FNV-1a over the bytes, then a splitmix mix) to give independent streams.
- The server creates every run's seed: 128 random bits as a hex string, which the game never chooses.
- `src/data/runRandom.ts` provides `RunRandom` (in `src/data` so the server can use it for replay later), with named streams: `spawn`, `combat`, `levelup`, `skills` and `dropChance`. `RunScene` builds it from the seed and passes the streams to `SpawnDirector`, `CombatSystem`, `LevelUpDirector`, `SpecialSkillSystem`, the attack classes and `GearDropSystem`'s drop-chance roll, replacing `Math.random`.
- Visual-only randomness (spill offsets, damage-number jitter, particles) and dev-only code may keep `Math.random`, but only with an end-of-line marker `// visual-only random` or `// dev-only random`. `tests/unit/ci/mathRandomAllowlist.spec.ts` fails on any `Math.random` under `src/game/` without one of the markers.
- **Drop identity: three independent counters, never one shared stream.**
  - The k-th **regular** gear drop of a run is `rollGearDrop(createRng(deriveSeed(seed, "gear:" + k)), false)`.
  - The k-th **elite** drop is `rollGearDrop(createRng(deriveSeed(seed, "elite:" + k)), true)`.
  - The k-th **boss chest** is `rollChestLoot(chestWave, true, createRng(deriveSeed(seed, "chest:" + k)))`, where `chestWave` is the wave in which the boss died. That wave is stored on the chest entity when it drops; today the wave at opening is used, and the drop wave replaces it (a negligible change, recorded here).

  So the server can compute any drop's contents from the run seed, the kind and the index alone, without replaying the run.
- **The snapshot carries the counters and the drops' identity**, so a resumed run continues the same streams and can still claim restored loot:
  - `MidRunSnapshot` gains `rngState` (each stream's state), `nextGearDropIndex`, `nextEliteDropIndex` and `nextChestIndex`.
  - `GearLootSnapshot` gains `dropKind: "gear" | "elite" | "chestSpill"`, `dropIndex` and `wave`.
  - `ChestLootSnapshot` gains `chestIndex` and `wave`.

**Rationale**: Deriving contents by kind and index lets the server decide what a drop contains (FR-005, FR-009) while the game decides only whether a kill drops something, which R5 bounds. Separate counters keep regular drops from pushing elite indices past the elite cap.

**Alternatives considered**:
- The server pre-generating a fixed drop list for the run: the number of drops depends on kills, which aren't known in advance.
- The game reporting every kill to the server: too many requests.
- A single sequential stream: contents would depend on how many kills came before, which the server can't know.
- One shared counter for regular and elite drops: elite indices would run past the elite cap in long stages (plan review C2).

## R4. Server data model and concurrency (FR-001 to FR-004, FR-024)

**Decision**:
- **Modules:** `PlayerStateService` and `LedgerService` live in a `PlayerCoreModule` with no dependency on auth, so `AuthModule` (which creates the starting state) and the player/run controllers (which use `AccessTokenGuard`) can both import it without a `forwardRef` cycle.
- **Tables:** `player_states` (one row per account; scalar balances and selections plus small `jsonb` maps), `items` (one row per item; equipment is a column on the item), `runs`, `run_claims`, `ledger_entries`, `action_requests` and `review_flags`. Full definitions are in data-model.md.
- **Serializing:** every state-changing request runs in one transaction that first locks the account's `player_states` row (`SELECT … FOR UPDATE`). Requests for one account are therefore applied one at a time. That's correct and simple at about 100 players. Balance checks against the locked row make negative balances impossible, and CHECK constraints (`>= 0`) back them up.
- **Change record:** every currency or item change inserts `ledger_entries` rows in the same transaction. A test helper `assertLedgerBalanced(accountId)` checks that balances equal the sum of the ledger's currency deltas, and that the set of live items equals the items created minus the items removed. It's used throughout the server tests and in SC-002's randomized test.
- **Idempotency:** every action and run request carries a `requestId` (a UUID generated by the game per user-initiated attempt and reused on retry). `action_requests (account_id, request_id)` is the primary key. The first execution stores the action's result in the same transaction. A repeat returns the stored result with the current state and doesn't run the action again. Rows older than 7 days are deleted by a daily cleanup at startup and every 24 hours. Loot claims use their natural key instead (R6).
- **Row locking in tests:** PGlite runs on a single connection, so the existing Testcontainers suite (`test:pg`, Postgres 17) gets new concurrency tests: two parallel spends of the last gold, parallel equips, and a claim racing an end report. They're written **before** the code they test (Principle III), in the same test tasks as the HTTP tests.

**Rationale**: One locked row per account is the simplest way to rule out lost updates and double spends, at no cost at this scale. A real ledger is required by Principle VIII.

**Alternatives considered**:
- Optimistic concurrency with a version number and retry: more code, same result at this scale.
- Storing the whole player state as one `jsonb` document: equipment integrity (an item equipped by at most one hero, owned by the account) is much easier with real rows and constraints.

## R5. Run plausibility limits (FR-012)

**Decision**:
- **The spawn rules move into `src/data/waves.config.ts`** (Principle IX; plan review C1). That's `MAX_BATCH = 5`, `BREAK_DURATION_MS = 3000`, `HARD_QUANTITY_MULTIPLIER = 5`, `HARD_INTERVAL_MULTIPLIER = 0.4` and `HARD_INTERVAL_MIN_MS = 60`, plus a pure `effectiveWaveDefinition(wave, difficulty)` that `SpawnDirector` and the limits both use.
- **Wave numbers:** the `wave` on a claim, and `survivedWaves` on an end report, are the wave the player is **on**: `SpawnDirector.currentWave`, which is what `run:ended` reports today. Victory reports `waveCount`.
- `src/data/runLimits.ts` computes, for a stage and difficulty:
  - `spawnTimeMs(wave, difficulty)` = `ceil(quantity / MAX_BATCH) × spawnIntervalMs`, from the effective definition.
  - `minMsToReachWave(stageId, difficulty, W)` = 0.8 × Σ over w from 1 to W−1 of (`spawnTimeMs(w)` + `BREAK_DURATION_MS`). That's the earliest the player can be on wave W; 0.8 allows for frame timing.
  - `minMsForVictory(stageId, difficulty)` = `minMsToReachWave(waveCount)` + 0.8 × `spawnTimeMs(waveCount)`.
  - `maxKillGold(stageId, difficulty, W)` = Σ over w ≤ W of `effectiveQuantity(w) × maxGoldValue(composition of w) × 1.08^(w−1)`, times 1.25.
  - `maxGearDrops(stageId, difficulty, W)` and `maxEliteDrops(stageId, difficulty, W)`: n × p + 4 × √(n·p·(1−p)) + 3. Here n is the most kills possible up to wave W. For regular drops that's all non-boss enemies; for elite drops, the effective quantity of elite waves only (an upper bound, since every enemy could be an elite). p is the drop chance.
  - `bossesInWave(wave, difficulty)`: the effective quantity of a boss wave (1 on normal, 5 on hard). The chest cap per boss wave equals it.
- **The server checks claims and end reports against these limits, using server time since the run started.** Paused time only makes the checks more lenient.
  - **Over a soft limit** (`killGold`, total drops): cut back to the limit, never more, and write a `review_flags` row.
  - **Breaking a hard rule:** a wave beyond the stage; a wave not reachable in the elapsed time; an elite claim at a wave whose composition has no elite; a chest at a non-boss wave, or more chests in a wave than it has bosses; a duplicate claim. The claim is refused entirely.
- **Property test (SC-003):** `tests/unit/data/runLimits.spec.ts` simulates 1,000 normal runs on every stage and both difficulties. Durations come from the real spawn rules (each wave lasts at least its spawn time plus a random extra kill time, plus the break). Kills come from the effective quantities and random compositions. Drops come from the `dropChance` stream. No simulated run may exceed any limit.
- **Dev runs** (`runs.dev = true`, R13) skip every plausibility limit, including the victory-wave and duration rules, but not ownership, status or idempotency. They still can't report more waves than the stage's `waveCount`, and they write no review flags (spec Clarifications).

**Rationale**: The spec asks for plausibility limits, not replay. All these numbers come from the same shared data and spawn rules the game uses, so normal play can't hit them.

**Alternatives considered**: Fixed per-stage caps (go stale when waves are tuned). Replay on the server (needs the whole run logic separated from Phaser; a later step).

## R6. Run lifecycle and loot claims (FR-008 to FR-015, Story 5)

**Decision**:
- **Start:** `POST /runs` with `{ requestId, stageId, difficulty, dev? }`. The device key comes from the `X-Device-Key` header, not the body. The hero and loadout are the account's current selection on the server. The server checks that the stage is unlocked, that the account has no active run, and the rate limit. It inserts a `runs` row (status `active`, `seed`, `loadout` snapshot, `device_key`, `dev`, `started_at`, `last_activity_at`) and returns `{ runId, seed, loadout }`. A partial unique index allows one `active` run per account.
  - `dev: true` is accepted only when the dev module is active (R13). Otherwise it's `400 VALIDATION_FAILED`. The client sends it only when `import.meta.env.DEV`.
- **An active run already exists:** `POST /runs` returns `409 RUN_ACTIVE` with `{ runId, sameDevice }`.
  - *(Superseded by R17 on 2026-10-18: `sameDevice: false` refreshes the state and the view-only `RunElsewhereNotice` offers Abandon; the text below describes the earlier dialog.)* `sameDevice: false` shows the "run in progress on another device" dialog. **Abandon** calls `POST /runs/:id/abandon`: the run becomes `abandoned`, collected loot is kept, and no end rewards are granted. Then the game starts the new run.
  - `sameDevice: true` but no usable local record (for example, cleared or invalid): the same dialog with the text "A run you started earlier on this device can't be resumed." and Abandon. So nobody is stuck until the 24-hour expiry.
- **Device key (install key):** a random UUID made once per install and stored in a non-secret local record (R10). It's generated with a `crypto.getRandomValues`-based helper (`src/api/uuid.ts`), because `crypto.randomUUID` needs a secure context and a phone testing over the LAN wouldn't have one. The same helper makes `requestId`s. It identifies the install that started a run and is **checked on every run call** (claims, ping, resume, end; user decision 2026-10-15). A mismatch is `409 RUN_OTHER_DEVICE`. Abandon is allowed from any device. The key is never used for identity, sign-in or tracking. It survives a session expiring and the player signing back in (spec edge case). The server rejects a non-UUID `X-Device-Key` with 400. Two tabs on one device share the key: if both resume the same run, claims are still de-duplicated by `(kind, index)`, and the second end report gets `RUN_NOT_ACTIVE` and is shown as "ended elsewhere". That's accepted. *(Superseded by R17 on 2026-10-18: a `RUN_NOT_ACTIVE` with `reason` victory, death or surrender shows "Your last run's results were saved.")*
- **Loot claims:** `POST /runs/:id/claims` with one of:
  - `{ kind: "gear", index, wave }`
  - `{ kind: "elite", index, wave }`
  - `{ kind: "chest", index, wave }`

  How a claim is handled:
  - The natural key `(run_id, kind, index)` is the primary key of `run_claims`, so claims are idempotent.
  - The server checks the run, the device key, and the hard rules and limits from R5.
    - **Run status:** the run must be active, or `ended` less than 24 hours ago, so loot collected offline and sent later still counts (FR-015a). An **abandoned** run refuses every claim (FR-014, user decision 2026-10-15).
    - **Time base:** for an ended run, the elapsed time is `ended_at − started_at`, and the claim's wave must be ≤ the run's `survivedWaves`, so the limits never loosen after the end.
    - **At end time:** earlier claims above the reported wave are flagged for review. It computes the contents from the seed (R3), then creates the items, the gold and diamond ledger entries, and the claim row in one transaction. It returns the granted items with their server ids, plus `repeat: true` when the claim was already granted.
  - **A chest claim grants the whole chest when it opens** (user decision 2026-10-15): all items, gold and diamonds. The spilled items are visual only. They spill onto the ground as today, then are pulled to the hero automatically, without waiting for the pickup radius. They are not claimable on their own (snapshot `dropKind: "chestSpill"`).
- **Claim sending (nothing in memory only; FR-015a):**
  - Each claim is first appended to `ActiveRunRecordV1.pendingClaims` and persisted, then sent, up to 6 at a time; claims are idempotent, so order doesn't matter.
  - A confirmed claim moves to `confirmedClaimKeys`. Responses are merged into the client copy only for keys not yet confirmed and when `repeat` is false, so a resumed run that re-sends a claim never doubles items or gold.
  - `409 CLAIM_REFUSED` drops the claim, with no retry and no connection pause. `429` waits for `Retry-After`.
- **End report (user decision 2026-10-15):** at `run:ended`, the record is set to `status: "ending"` with `pendingEnd` (a fixed `requestId`) **before** any request, so the run is never offered for resume again (no "death undo"). The game waits up to 3 seconds for pending claims (the 005 FR-010b victory budget), then sends the end report.
  - If it can't be sent, the results screen shows "Saving your results…" and retries.
  - After **15 seconds** it falls back to the lobby with "Your last run will be saved when the connection is back.", and keeps retrying in the background with the same `requestId`: on reconnect, on visibility return, and at every launch.
  - On success: the state is applied, with "Your last run's results were saved.". `RUN_NOT_ACTIVE` (the run expired meanwhile) drops it, with "Your last run expired before its results could be saved."
  - The record is deleted only when no claim and no end report is pending.
- **Account switch mid-run** (signing in to another account, or a new guest): best effort, with the old session before it's replaced, send the record's pending claims, then `POST /runs/:id/abandon`. Then the record is deleted. If that fails, the run simply expires after 24 hours.
- **Nothing pending is dropped silently:** before any record is deleted (refused resume, account switch, resume-dialog Surrender), its pending claims are sent first. At launch, a `running` record's pending claims are sent even if the player doesn't resume.
- **Starting a run:** `startRun()` first waits for pending select intents (R7), so the server's selected hero is the one shown. It then sends any pending end report and claims of an earlier record; if they can't be sent, the start is refused with the connection message. Only then does it call `POST /runs`.
- **Ping:** `POST /runs/:id/ping` every 15 seconds while a run is active and not paused by the player. It updates `last_activity_at`, and a failure starts the reconnect pause (R9).
- **End:** `POST /runs/:id/end` with `{ requestId, outcome: "victory" | "death" | "surrender", survivedWaves, killGold }`.
  - The server checks it against R5, then applies today's `applyRunOutcome` rules from the shared code: highest wave, kill gold, hero XP, passive points, next-stage unlock on victory, condition-based unlocks.
  - It sets the run's status to `ended` and returns a `RunResultDto`, including the run's total claimed `loot` (items, gold, diamonds). The results screen shows the server's numbers.
  - The **resume dialog's Surrender** sends `outcome: "surrender"` with the snapshot's wave and kill gold. That grants kill gold and wave XP only, as today's `applySurrender`.
  - The **pause menu's Surrender** (`cmd:end-run` → `run:ended` with `victory: false`) sends `death`, as today.
  - The **pause menu's Restart** abandons the current run and starts a new one with a new seed (`useRunSync.restartRun()`).
- **Resume:** before resuming locally, `POST /runs/:id/resume` with the device key. The server confirms the run is active and that the device key matches, and updates `last_activity_at`. Otherwise it returns `409 RUN_NOT_RESUMABLE` (`ended`, `abandoned`, `expired` or `other_device`), and the game drops the local record and shows why.
- **Expiry:** a run whose `last_activity_at` is more than 24 hours old is set to `abandoned` (end reason `expired`). This happens lazily on the next request that touches the account's runs, and in a sweep every hour.
- **Ended elsewhere:** a claim, ping or end answered `RUN_NOT_ACTIVE` for a run the device still runs (it was abandoned from another device) tears the run down with `cmd:return-to-lobby`, which grants nothing. The game deletes the local record and shows "This run was ended on another device."

**Rationale**: This keeps today's player experience (immediate loot, resume, both surrender paths, restart) while every grant goes through the server once.

## R7. Player actions API (FR-002, FR-006, FR-007)

**Decision**:
- **One endpoint:** `POST /player/actions` with `{ requestId, action }`. `action` is a discriminated union declared in `src/types/api.ts`: `equip`, `unequip`, `selectHero`, `selectStage`, `selectDifficulty`, `unlockSkillNode`, `upgradeItem` and `dismantleItem`.
- **Response:** `{ state: PlayerStateDto, result: ActionResultDto }` on success, or `ApiError` with a code such as `NOT_ENOUGH_DIAMONDS`, `ITEM_NOT_FOUND`, `NODE_LOCKED`, `STAGE_LOCKED` or `MAX_LEVEL`.
- **Reading state:** `GET /player/state` returns `PlayerStateDto`, including `activeRunRef: { runId, sameDevice } | null`. It's named `activeRunRef` so it doesn't clash with the client's `state.activeRun` snapshot (R8). The device key is sent as an `X-Device-Key` header so `sameDevice` can be computed.
- **Payload size:** each action returns the whole state, which keeps the game always showing the server's state (FR-007). At current inventory sizes that's about 5–40 KB, which is fine at this scale.
- **Optimistic choices:** `equip`, `unequip` and the three `select*` actions are applied to the local copy at once, and replaced by the server's state, or reverted on refusal. Select actions are **last-intent-wins** per field: only one request per field is in flight, newer intents replace the queued one, and a response never overwrites a newer pending selection. Swiping through heroes therefore sends at most two requests and ends on the hero shown. The other actions wait for the server and show a pending state; the button is disabled while waiting (FR-028). Hydration watchers (`HeroSelectCarousel`) only read state and never send actions.
- **Dismantle:** kept, as a server action, because it exists today (`meta:item-dismantled`) even though the spec's action list didn't name it. It's covered by FR-006's "lobby actions available today".

**Alternatives considered**: One endpoint per action (more boilerplate, and idempotency and the ledger handled eight times). Returning only diffs (smaller, but needs client merge logic and risks drift).

## R8. Client state: `useGameState` as a server-backed copy (Principle II)

**Decision**:
- `useGameState` keeps its reactive `state` shape, its `isReady` ref (the existing name, read by `HeroEnvironment.tsx`) and its `subscribe`/snapshot API, so components and Phaser's `cmd:sync-loadout` keep working. Its writes change:
  - `applyServerState(dto)` replaces the state from a server response.
  - Today's mutation functions (`addCurrency`, `grantLoot`, `equipItem`, `addHeroXp`, `unlockStage` and the rest) are **removed**.
  - Composables (`usePassiveSkillTree`, `useEnhancement`, `useStageManager`, `useEquipWithTransfer`, `useGameplaySync`) call a new `usePlayerActions` / `useRunSync` layer, which calls `src/api/player.ts` and `src/api/runs.ts` and applies the responses.
- **DTO to state mapping:** DTO field names are the API's. `applyServerState` maps them onto the client's existing `state` names (for example `selectedStageId` → `state.selectedStage`) and adds `state.activeRunRef`. Components keep reading the names they use today.
- **`state.activeRun`** (a `MidRunSnapshot` or null) stays. It's the in-memory copy of the current account's `ActiveRunRecordV1.snapshot` (R10), read by `HomeView`, `ResumeRunModal` and `PauseOverlay` as today. `MidRunSnapshot.collectedLoot` (feature 005) **stays**: Phaser keeps recording the loot it rolled for display, which is identical in content to the server's grant because both use the same seeded rolls. The pause, resume and result lists (005 FR-007, FR-011, FR-013) keep working.
- **Selected hero key:** the `gem-survivor.hero` localStorage key (`useGameState.ts`) is removed. The selected hero is server state now. The fresh-start cleanup deletes the key (R10).
- **No persisted copy of the player state:** state is fetched at launch and kept only in memory. That satisfies FR-023 trivially (nothing on disk to leak between accounts), and the game needs a connection anyway.
- **On account change** (`useAuth` session generation bump): the state is cleared at once and fetched for the new account.
- **Removed:** `SaveFileV1` persistence (`loadSave`, `persistSave`, `createDebouncedSaver`, `installSaveOnHide`), `resetProgress`, `normalizeSave` and the `SaveFileV1` type. That's allowed by the constitution's transition rule, since the beta starts fresh. `MidRunSnapshot` stays (R10).

**Rationale**: Keeping the reactive shape limits UI churn. Removing local saves removes a whole class of leak and conflict bugs.

## R9. Connection handling (FR-016 to FR-018, Story 3)

**Decision**:
- **`useConnection` composable:** `status: "online" | "offline" | "server-unreachable"`. It's computed from `navigator.onLine` and the browser `online`/`offline` events, plus the result of the last API call: network errors and 502/503/504 mean `server-unreachable`, which `src/api` already reports as `unreachable`.
- **Launch gate:** `App.tsx` shows `ConnectionRequiredScreen` (with a Retry button, and wording for offline vs. server unavailable) until auth is ready and the player state has loaded. It shows a loading state while fetching.
- **During a run:** when `useConnection` leaves `online`, or a claim or ping fails with a network error, `useRunSync` emits a new bridge command `cmd:connection-lost`, and Vue shows a `ReconnectingOverlay` with no unpause button.
  - **Pause reasons:** `RunScene` keeps three independent ones: `player`, `levelUp` and `connection`. The scene runs only when none is set. `LevelUpDirector` sets and clears `levelUp` through the scene's pause controller instead of calling `scene.pause()`/`resume()` itself. So picking a card while disconnected doesn't resume the run, and a restored connection doesn't skip an open level-up offer.
  - **While connection-paused,** `cmd:resume` (from Esc or the pause menu's Resume) is ignored.
  - **Recovery:** the game probes `GET /health` with backoff (2, 4, 8 seconds, then every 15). On success it sends the pending claims, then emits `cmd:connection-restored`. Pings stay at one every 15 seconds and are never used for probing.
- **No server configured** (006 `disabled`, no `VITE_API_BASE_URL`): the connection screen shows "This version can't connect to the game server." with no Retry.
- **New bridge commands:** `cmd:connection-lost` and `cmd:connection-restored`, declared in `BridgeEventMap`.
- **In the lobby:** actions, Start run included, are refused locally with "Connection required" while not online (spec Clarifications). After reconnecting, the game refetches `GET /player/state`.

**Rationale**: Pausing on the first signal keeps the run fair and loses nothing. Queued claims carry their natural keys, so resending is safe.

## R10. Local storage after this feature (Principle II, FR-027)

**Decision**: `usePersistence` keeps:
- **Auth:** `AuthRecordV1` and `TokenSetV1`. `TokenSetV1` gains `accountId: string | null` (FR-023): the HTTP layer compares the account ids of the sent and the stored set, so no separate account lookup is needed. `AuthRecordV1` gains `guestReminderSeen: boolean`; the default when missing is `false`. `welcomeSeen` is removed from the type and ignored if present.
- **New `DeviceRecordV1`** under `gem-survivor.device.v1`: `{ version: 1, deviceKey }`, made once.
- **New `ActiveRunRecordV1`** under `gem-survivor.active-run.v1`: `{ version: 1, accountId, runId, seed, status: "running" | "ending", snapshot, pendingClaims, confirmedClaimKeys, pendingEnd }`. It's written by the heartbeat (as today), on every claim and at `run:ended`. It's deleted when nothing is pending after the end, on abandon, or on a refused resume. It's ignored, and deleted, if `accountId` isn't the signed-in account (FR-023). A record with `status: "ending"` is never resumed (R6).

**Fresh start:** at launch, if `gem-survivor.save.v1` exists, the game shows `FreshStartNotice` once. Dismissing it deletes the key, and also the old `gem-survivor.hero` key if present. No other flag is needed: if the app is closed before dismissal, the notice shows again. The `gem-survivor.hero` key is also deleted at launch whether or not the notice shows, since nothing reads it anymore.

## R11. Automatic guest creation (FR-019, FR-019a, FR-019b)

**Decision**:
- `installAuth` creates a guest by itself when the device has no session and is online. It uses the existing single-flight `continueAsGuest` and the storage re-check after creation.
- An ended email session (any `endedReason`, user decision 2026-10-17), or one of unknown kind (no cached account), shows the `SessionEndedScreen` ("Sign in again" or "Continue as a new guest") instead of creating a guest automatically.
- **An ended guest session** (any code, in or out of a run; user decision 2026-10-17) sets `endedReason: "guest"` and shows the guest variant of the screen: "This guest account can't be restored. Its progress is lost." with only "Continue as a new guest". Guest recovery is out of scope. During a run the button takes the account-switch path after an ended session (drop the record, send nothing, lobby). `AuthRecordV1.endedReason` is `"expired" | "invalid" | "guest" | null`.
- **Access-token path** (user decision 2026-10-17): a `401` ended-session code on an `auth: true` request first refreshes once (single flight, `config.retried`) and retries; the session ends only if the refresh fails with an ended-session code, or the retried request is rejected again. Refresh-token reuse detection on the server is unchanged.
- `WelcomeScreen` and its record field are deleted.
- `AccountDto` (the `account` inside `AccountResponse` and `TokenPairResponse`) **and `PlayerStateDto`** gain `hasProgress: boolean`: true once the account has any ledger entry other than its creation entry, i.e. it earned or spent anything (user decision 2026-10-15; starting a run alone doesn't count). `LedgerService` sets `progressed_at` with that first entry. Every state response therefore keeps the client's copy current (a guest that just played is never mistaken for an unused one). FR-019a decides from the newest value `useGameState` holds; when it's unknown (state not loaded), the value is treated as `true` and the warning shows. `normalizeAccount` in `usePersistence.ts` keeps the field (it copies only the 006 fields today). Signing in from a guest with `hasProgress: false` skips the warning, and the guest is still deleted in the background (existing 006 flow).
- **Automatic creation after sign-out and deletion:** after signing out of an email account, or deleting any account, the device has no account, and a new guest is created the same way (FR-019).
- **Session ended during a run:** the run pauses as for a lost connection (`cmd:connection-lost`) and the session-ended screen shows. Signing back in to the same account emits `cmd:connection-restored` and the run continues. A different account, or a new guest, deletes `ActiveRunRecordV1` and returns to the lobby.
- **Guest reminder:** `GuestReminder` is shown once after the first victory while `account.kind === "guest" && hasProgress`. It sets `guestReminderSeen`. The account screen always shows the reminder text for guests with progress.
- **Server:** guest creation stays at 10 per hour per IP in production (user decision 2026-10-15). A `429` on automatic creation shows "Couldn't create your account right now. Try again in a few minutes." with Retry (R12). The player state row and its ledger creation entry are created inside the same transactions as `createGuest` and `register`. The server test helper `createSession` creates the starting state too.

## R12. Rate limits (FR-025, plan review C5, user decision Q4)

**Decision**:
- **Per account:** `AccountThrottlerGuard`, built on the existing `window-limiter.ts` and keyed by account id.

  | Route | Limit |
  |---|---|
  | `POST /player/actions` | 120 per minute |
  | `GET /player/state` | 60 per minute |
  | `POST /runs` | 120 per hour (quick deaths and restarts) |
  | `POST /runs/:id/claims` | 300 per minute |
  | `POST /runs/:id/ping` | 10 per minute |
  | `POST /runs/:id/end`, `/abandon`, `/resume` | 60 per hour each |

- **Per IP:** the global per-IP `ThrottlerGuard` (120 per minute) would make the 300-per-minute claim limit unreachable. So `/player/*` and `/runs/*` set their own per-IP `@Throttle` of 1,200 per minute (a backstop against unauthenticated floods), and the per-account limits do the real work. Other routes keep 120 per minute.
- **Guest creation:** stays at **10 per hour per IP in production** (user decision 2026-10-15: one install creates one guest; shared IPs are rare at this scale). When automatic guest creation gets `429`, the game shows the connection screen variant "Couldn't create your account right now. Try again in a few minutes." with Retry.
- **Test profile:** `RATE_LIMIT_PROFILE=test` multiplies the per-IP limits of the auth routes (guest, register, login, upgrade, resend, password reset) by 100, for E2E and CI, where every test creates sessions from one IP. The config accepts `RATE_LIMIT_PROFILE=test` only when `NODE_ENV` is `development` or `test` (an allow-list: unset counts as production, as the existing config already treats it), like `DEV_TOOLS` (R13).

Going over any limit returns `429 RATE_LIMITED` with `Retry-After`, and the game shows "Too many requests, try again shortly." (except the guest case above).

**Rationale**: Normal play stays far below every limit. The longest run (stage 5 on hard, about 17,000 regular kills) makes about 170 drop claims spread over many minutes, well under 300 per minute. The per-IP backstop must not be stricter than the per-account limits it sits behind.

## R13. Development tools and dev runs (FR-026, plan review C6, user decision Q3)

**Decision**: A `DevModule` is registered only when `NODE_ENV` is `development` or `test` (an allow-list; unset counts as production) **and** `DEV_TOOLS=1`. `AppModule` becomes dynamic (`AppModule.forRoot(config)`), so `main.ts` and `createTestApp` each build the module graph from their config, and a test can create apps with and without the dev module. A `DevToolsFlag` provider (true only under those conditions) is added with the runs module (T029), so dev-run acceptance and limit skipping can be tested before the dev endpoints exist. It provides:
- `POST /dev/player/grant`: currencies, passive points, hero XP, items by base and rarity, stage unlocks. Every change is written to the ledger with reason `dev`.
- `POST /dev/player/reset`: back to the starting state. The ledger stays append-only (Principle VIII), so reset writes reversing `dev` entries (and `item_change 'removed'` per item) instead of deleting rows.

**Dev runs:** while the module is active, `POST /runs` accepts `dev: true` (R6). A dev run skips **every plausibility limit** (R5): durations, the victory wave, caps, and elite and boss-wave rules. It still enforces ownership, status, idempotency and the ledger. That way the debug commands work unchanged:
- `cmd:debug-trigger-victory` → victory at any wave.
- `cmd:debug-spawn-loot` → a chest spawned at any wave gets the next chest index. A gear drop with no explicit item gets the next regular index. A gear drop with an explicit `item` is reported in `run:loot-collected.debugItems` (DEV only), and `useRunSync` claims it through `useDevTools().claimDebugItem` → `POST /dev/runs/:id/claim-debug-item { baseId, rarity }`, which creates exactly that item.

**Client side:** the game sends `dev: true` only when `import.meta.env.DEV`. That covers `npm run dev` and the E2E suite, which runs against the Vite dev server. A production build never sends it, and a production server refuses it.

In production the module doesn't exist (404), and a startup check refuses `DEV_TOOLS=1` unless `NODE_ENV` is `development` or `test`. The client's dev buttons and the Cypress setup helpers call these endpoints, gated behind `import.meta.env.DEV`. The limits themselves are fully covered by the server tests, which use normal (non-dev) runs.

## R14. Testing strategy, E2E included (Principle III)

**Decision**:
- **Shared rules:** the existing unit tests move with the functions (R2). New tests cover `rng`, `deriveSeed` and `runLimits` (including the 1,000-run property test for SC-003).
- **Server:** HTTP tests on PGlite for every action, run endpoint, refusal, idempotent repeat and ledger balance (`assertLedgerBalanced` after every test), plus `test:pg` concurrency tests on Postgres. A randomized test (SC-002) runs 1,000 mixed, repeated and concurrent actions against Postgres.
- **Client unit tests:** the API layer is mocked at `src/api`. `useGameState`, `usePlayerActions`, `useRunSync`, `useConnection` and the new screens are tested with Vitest. Tests that encoded local-save behaviour are updated or removed in the task that removes that behaviour, with the reason stated (Principle III).
- **E2E (raised at the Phase B gate):** Cypress now needs a real server. The `e2e` CI job gets a Postgres 17 service container. It builds and starts the server with `DEV_TOOLS=1` and `RATE_LIMIT_PROFILE=test` (R12), waits for `/health`, and runs Cypress against it. Specs set up their state through the `/dev/*` endpoints with Cypress tasks/helpers, replacing localStorage seeding.
  - Locally, `npm run test:e2e` needs the dev server running (quickstart.md).
  - `accounts.cy.ts` keeps `cy.intercept` stubs for the email flows (no real email), with a real guest session otherwise.
  - This makes the E2E job slower (server build plus Postgres start, about 1–2 minutes more).

**Alternatives considered**: A fully stubbed API in Cypress (would need a fake server implementing every action: a second implementation of the rules that could drift and hide bugs).

## R15. Account deletion and the change record (FR-022)

**Decision**: `player_states`, `items`, `runs`, `run_claims`, `ledger_entries`, `action_requests` and `review_flags` all reference `accounts(id) ON DELETE CASCADE`, so the existing `deleteAccount` transaction removes everything. A deletion test checks that every table is empty for that account afterwards.

## R17. One active device while a run is active (FR-014b, FR-014c, Story 5; user decisions 2026-10-18)

**Decision**:
- **Rule:** while an account has an active run, only the run's device (`runs.device_key`) can change the account. `POST /player/actions` from any other device (or with no `X-Device-Key`) is refused with `409 RUN_ACTIVE { runId, sameDevice: false }`, checked first in the action's transaction. `POST /runs` already refuses with the same code (R6). Abandon stays allowed from any device. Account endpoints (`/auth/*`) and `GET /player/state` are unaffected, and so are the dev-only `/dev/*` endpoints (not extended). The run's own device keeps FR-010a's item lock.
- **Client, view-only lobby:** when `state.activeRunRef` is set and `sameDevice` is false, the lobby is view-only. `usePlayerActions` refuses every action locally (nothing sent) with the `RUN_ELSEWHERE` text, and `useRunSync.startRun()` refuses the same way. `RunElsewhereNotice` (a banner mounted once in `App.tsx` above every lobby view: Home, Character, Enhancement, skill tree and AccountView (sign-out and the account screen stay usable); not a blocking modal, so the lobby can still be browsed) says a run is in progress on another device and offers "Abandon run", which asks for confirmation with the unsaved-loot warning (`RUN_ACTIVE_TEXTS.warning`) and calls `abandonRun(runId)`; the returned state clears `activeRunRef`, and the lobby is usable again. A server `RUN_ACTIVE` refusal of an action (stale state) shows the same text and calls `refresh()`, so the notice appears.
- **`RunActiveElsewhereDialog` (T047/T048)** stays for `RUN_ACTIVE` on start with `sameDevice: true` and no usable local record. On start with `sameDevice: false` (stale state), the game refreshes, and the notice takes over; the dialog's "Abandon and start" is no longer offered for another device's run, and its "another device" variant and text (`RUN_ACTIVE_TEXTS.otherDevice`) are removed (Principle VI).
- **Carousels (user decisions 2026-10-18):** while view-only, `HeroSelectCarousel` and `StageCarousel` move freely and send no selection (the Character screen follows the browsed hero); when the lobby becomes usable they return to `state.selectedHeroId` / `state.selectedStage`. Outside view-only, a locally refused selection (offline, not ready) snaps the carousel back; today they only move back when that state changes. The server-refusal snap-back already works.
- **Displayed hero (user decision 2026-10-18):** `useGameState` gets a local `displayedHeroId: Ref<HeroId | null>` (never sent, not part of `PlayerStateDto`) and a computed `shownHeroId = runElsewhere ? (displayedHeroId ?? state.selectedHeroId) : state.selectedHeroId` (structural: no tick where the lobby is usable and a browsed hero still shows). While view-only, the hero carousel sets `displayedHeroId`. **Display readers switch to `shownHeroId`:** `useCharacterStats.ts` (the stats for the Character screen), `HeroSelectCarousel.tsx` (initial index and the hydration/return watch, so a remount on Home starts on the browsed hero, and resetting `displayedHeroId` moves the strip back by itself), `CharacterView.tsx` (~62), `PaperDollView.tsx` (~285, ~310–312), `CharacterStatsPanel.tsx` (~45–47), `InventoryGrid.tsx` (~172), `EnhancementView.tsx` (~158, ~239), `HeroEnvironment.tsx` (~204, ~344–351). **Action and run readers keep `state.selectedHeroId`:** the unequip and equip-toggle lines in `CharacterView.tsx` (~77), `PaperDollView.tsx` (~304), `EnhancementView.tsx` (~163–166, ~375); `useGameState.toSnapshot()` (~125, sent to `PhaserBridge.getLoadout()`); `useGameplaySync.ts` (~22, `snapshot.selectedHeroId`); `usePlayerActions` (`currentSelection("hero")`, `unlockSkillNode`); `useEquipWithTransfer`; `TransferConfirmModal`; `HudLayer`; run start. `currentHeroEquipped` (no consumers) is left alone. **Invariant:** `displayedHeroId` is non-null only while view-only, and every action entry point checks view-only first, before any shortcut, so action paths never act on a mismatch. `HudLayer` reads `useCharacterStats()` (which follows `shownHeroId`), which is safe because a view-only device has no run; only `HudLayer.tsx` ~227 reads `selectedHeroId` directly. It resets to `null` when view-only ends and on `clearState()`; it survives navigating between lobby views. The skill tree tab follows the browsed hero too: `usePassiveSkillTree.ts` (~20) reads `shownHeroId` for display, while `unlockSkillNode` keeps the server's hero (refused while view-only anyway). The stage carousel's browsed position is local and resets when Home remounts; that's accepted.
- **View-only flag:** one computed, `useGameState().runElsewhere` = `activeRunRef !== null && !activeRunRef.sameDevice`. Every consumer reads it: `usePlayerActions`, `useRunSync.startRun`, `RunElsewhereNotice`, both carousels, the `displayedHeroId` reset and the `StageCarousel` watch.
- **Order of local checks in every action entry point:** the view-only check comes first, before any shortcut (for example `unequip`'s empty-slot `{ ok: true }`, `equip`'s `findItem`) and before the ready, offline and FR-010a lock checks; then not ready → offline → item in run. So on the view-only device every action answers `RUN_ELSEWHERE` (user decision 2026-10-18). The entry points are `usePlayerActions`, `useEquipWithTransfer.requestEquip`, `useEnhancement.upgradeItem`/`dismantleItem`, `usePassiveSkillTree.unlockNode` and `useStageManager.selectStage`. The refusal sets the action's scope notice (as the offline refusal does), so callers that ignore the result still show it. The lock checks now at `usePlayerActions.ts` ~377 and ~416–423 move behind the view-only, ready and offline checks.
- **Run's items on the view-only device:** stay greyed out; tapping the greyed tile in `InventoryGrid` shows its FR-010a bubble (the tile checks `isItemLocked` itself). Any action, on any item, answers `RUN_ELSEWHERE`.
- **Resume after an abandon elsewhere:** `RUN_NOT_RESUMABLE { reason: "abandoned" }` shows `RUN_MESSAGES.endedElsewhere` ("This run was ended on another device.") instead of "That run was abandoned." (Story 5 AC 3).
- **Abandoned ending record:** `409 RUN_NOT_ACTIVE` on an end report carries `details: { reason? }` with the run's `end_reason` when the run row exists and is no longer active (`abandoned`, `expired`, `victory`, `death`, `surrender`); `reason` is absent only when no run row matches. Claims and ping are unchanged (the client already treats any `RUN_NOT_ACTIVE` there as ended elsewhere). An `ending` record answered with `reason: "abandoned"` shows "This run was ended on another device." (`RUN_MESSAGES.endedElsewhere`); `victory`, `death` or `surrender` (already reported, e.g. by a second tab) drops it with "Your last run's results were saved."; `expired` or no reason keeps "Your last run expired before its results could be saved." In every case the client calls `refresh()` after dropping the record, since that answer carries no state.
- **Sync (FR-014c):** `useLobbyRefresh` also refreshes about every 15 seconds while the lobby is visible (page visible, state loaded, online, not in a run), on top of mount, focus and visibility. The existing in-flight join and 2-second gap apply. `GET /player/state` allows 60 per minute, so 4 per minute is well under it. This is also how a view-only lobby notices that the run ended.
- **Restart (001 FR-009):** since no other device can change the loadout during a run, a restart's new run gets the same weapon; FR-009 holds as written.

**Rationale**: A player using two devices at once isn't a real case (players don't share accounts); this is a safety measure. The playing device is never interrupted, nothing is thrown away automatically, and the only way out is the player's explicit Abandon.

**Alternatives considered**: the last-opened device takes over (could end a run by accident); "Resume here" on the other device (the run's progress exists only on the playing device; would need snapshot upload); pausing the playing device when another opens (needs a push channel and a take-back rule). All rejected by the user 2026-10-18.

## R16. Documentation follow-ups (constitution v2.0.0 TODOs)

**Decision**: This feature updates:
- `CLAUDE.md` Core Rule 2 ("Vue owns persistent meta state" becomes "the server owns player state; Vue holds a copy"),
- `plan.md` section 16,
- `README.md` (server sharing, Railway root directory, E2E needs a server, dev tools),
- `docs/vision.md` section 9 (feature 007 is now server-owned state),
- `ARCHITECTURE.md` (its sections on `SaveFileV1`, local autosave, the hero `localStorage` mirror and "Vue owns meta state"; the constitution's Governance names it).
