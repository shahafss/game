---
description: "Task list for 007-server-owned-state"
---

# Tasks: Server-Owned Player State

**Input**: Design documents from `specs/007-server-owned-state/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/player-api.md](contracts/player-api.md), [contracts/client-state.md](contracts/client-state.md), [quickstart.md](quickstart.md)

**Tests**: Required. Constitution Principle III (test-first, NON-NEGOTIABLE): every behaviour change starts with a test that fails for the right reason. Each test task MUST be run and seen failing before its implementation task starts. A test that locks existing behaviour and passes immediately is marked "(lock)". A test that encodes behaviour this feature removes (local saves, the welcome screen, local grants) is updated or deleted in the task that removes the behaviour, and the task's report states which tests and why.

**Verification commands**:
- Every task: `npm run lint && npm run build && npm test`. Tasks that touch `tests/` also run `npm run typecheck:tests`; tasks that touch `cypress/` also run `npm run typecheck:cypress`.
- Tasks that touch `server/` **or** `src/types/` / `src/data/` (shared with the server from T003 on): also `npm run verify:server`. Tasks that touch `server/test-pg/`: also `npm --prefix server run test:pg` (needs Docker; if Docker is unavailable, say so in the report and continue).
- Test-first exception: a task that only writes failing tests may reference exports that don't exist yet; it only has to fail at run time for the right reason. Never weaken a test or add casts to get a type check green.
- Lint MUST be green at the end of every implementation task.

**Server test harness** (from 006, extended in T014):
- `createTestApp()` from `server/test/helpers/testApp.ts` boots the real `AppModule` against a fresh in-process PGlite database. `createSession(kind)` returns a signed-in caller. Services read time from the `CLOCK` provider; tests override it.
- New in T014: `assertLedgerBalanced(db, accountId)` in `server/test/helpers/ledger.ts`, called in `afterEach` of every 007 server spec, and `grantForTest(db, accountId, { gold?, diamonds?, passivePoints?, items? })`, which writes through `LedgerService` (never raw inserts), so balances always match the ledger.

**Intermediate states**: Between phases, the game may be only partly converted. For example, after US1 and before US2, run rewards are applied only to the in-memory copy. The unit-test gate must stay green at every task. The Cypress suite, including `npm run typecheck:cypress`, is expected to be red from T026 until Phase 9 (T051–T058) moves it onto a real server (the typecheck is green again from T055); don't run it before then except where a task says so.

**Secrets**: no task creates external accounts or uses real keys. `DEV_TOOLS=1` is used only in tests, local dev and CI.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: The user story the task belongs to (US1–US6 from spec.md)

---

## Phase 1: Setup

**Purpose**: The constitution change and the shared build pipeline that everything else depends on.

- [X] T001 **Coordinator task (not for the implementer).** Amend `.specify/memory/constitution.md` Principle I so the server may import values and types from `@/types/*` and `@/data/*`, which must stay pure. Done 2026-10-15 as **2.1.0** (user-approved, MINOR).
- [X] T002 Write failing server tests:
  - `server/test/sharedRuntime.spec.ts`: a value import works at run time under Vitest, importing `heroLevelFromXp` from `@/data/heroes.config` and checking `heroLevelFromXp(1000) === 2`.
  - `server/test/boundary.spec.ts` updated: value imports are allowed from `@/types/*` and `@/data/*`; any other `@/` import fails; a relative import into `../src` or `../../src` still fails.
  - `server/test/domFree.spec.ts`: a type-level fixture referencing `window` must fail the server typecheck. The test runs `tsc --noEmit` on a temporary file that includes the fixture and expects a non-zero exit, which proves the server's `lib` has no DOM.
- [X] T003 Implement the shared build pipeline (research R1):
  - `server/scripts/sync-shared.mjs` deletes and recopies `../src/types/**` and `../src/data/**` into `server/src/shared/{types,data}/`.
  - `server/.gitignore` gains `src/shared/`.
  - `server/package.json` gains `prebuild`, `prestart:dev`, `pretest`, `pretest:pg`, `pretypecheck` and `prelint`, each running `node scripts/sync-shared.mjs`, plus `postbuild` running `node scripts/check-build.mjs`. That script fails if `dist/shared/data/heroes.config.js` is missing or any file in `dist/` contains `require("@/`.
  - `server/tsconfig.json`: `paths` `@/*` → `./src/shared/*`, plus `"lib": ["es2023"]` and `"types": ["node"]` (no DOM).
  - The same alias in `server/.swcrc` (`jsc.baseUrl` + `jsc.paths`, so SWC rewrites to relative requires) and in `resolve.alias` of `server/vitest.config.mts` and `server/vitest.pg.config.mts`.
  - `server/eslint.config.mjs`: allow value imports from `@/types/*` and `@/data/*` only, ignore `src/shared/**`, and keep blocking relative `../src` imports.
  - `server/nest-cli.json` stays as is (`sourceRoot: src` now includes `shared`).
  - T002 passes, `npm --prefix server run build` passes its `postbuild` check, and `npm run verify:server` is green.
- [X] T004 Write failing cases in `tests/unit/ci/boundaryGuard.spec.ts`: `src/data/**` and `src/types/**` must not import `nanoid`, `@/api`, `@/composables`, `@/components` or `@/game`. Move the existing `src/data → nanoid` entry (around line 102) from the allowed list to the forbidden list. They fail now because of `itemFactory.ts` and the missing rules. Don't change `eslint.config.js` in this task, so lint stays green.
- [X] T005 Purity rules and `createItem` taking the id (R1), in one task so lint never goes red:
  - `eslint.config.js`: forbid `nanoid`, `@/api`, `@/composables`, `@/components` and `@/game` in `src/data/**` and `src/types/**`, and update `SHARED_MESSAGE` (it still says pure npm packages are allowed) to say no npm dependencies.
  - `src/data/itemFactory.ts`: `createItem({ id, baseId, rarity, level?, investedDiamonds? })`, with `nanoid` removed.
  - Callers pass `toItemId(nanoid(10))`: `src/composables/useGameState.ts` `addNewItem`, `src/game/systems/GearDropSystem.ts`, `src/game/systems/LootSystem.ts`, `src/game/systems/LevelUpDirector.ts` (if it creates items) and `src/game/scenes/RunScene.ts`.
  - Update `tests/unit/data/itemFactory.spec.ts` (an explicit id is kept as given) and the callers' tests.
  - T004 passes and lint is green.

- [X] T062 Fix (batch 1 review, warning 1): block browser globals in the shared folders. `@types/node` declares `localStorage`, `sessionStorage` and `navigator`, so the server's DOM-free typecheck alone doesn't catch them.
  - Test first: add cases to `tests/unit/ci/boundaryGuard.spec.ts` (and, if that spec only checks imports, a small lint-based case) showing that `window`, `document`, `localStorage`, `sessionStorage`, `navigator`, `location` and `self` used in `src/data/**/*.ts` or `src/types/**/*.ts` are reported.
  - Then add a `no-restricted-globals` rule with those names for `src/data/**/*.ts` and `src/types/**/*.ts` in `eslint.config.js`, with a message pointing to constitution Principle I.
  - Lint stays green (no current file uses them).
- [X] T063 Fix (batch 1 review, warning 2): lock in that callers still create item ids after T005.
  - Add tests that two `addNewItem` calls return two different, non-empty ids (`tests/unit/composables/useGameState.spec.ts`).
  - Add tests that all items from one `rollChestLoot` call have distinct, non-empty ids (`tests/unit/systems/` or the loot spec that exists at this point).
  - These are (lock) tests: they should pass now. If one fails, fix the caller in this task and say so.

**Checkpoint**: the server can run shared rules; `src/data` and `src/types` are dependency-free.

---

## Phase 2: Foundational (blocking for every story)

### Shared rules (research R2, R3, R5)

- [X] T006 [P] Write failing tests in `tests/unit/data/rng.spec.ts`:
  - `createRng(seed)` is deterministic for the same 32-hex seed and gives values in [0, 1).
  - `getState()`/`fromState()` continues the identical sequence.
  - `deriveSeed(seed, "gear:3")` differs per label and is stable across runs (fixed expected values).
  - 10,000 draws have a mean within 0.5 ± 0.02.
- [X] T007 Implement:
  - `src/data/rng.ts`: `export type Rng = () => number` (the only rng type the rule functions take); sfc32 with 128-bit state from a 32-hex seed, `createRng` returning `{ next: Rng (bound), getState }`, `fromState`, and `deriveSeed(seed, label)` (FNV-1a over the label's UTF-8 bytes mixed with the seed via splitmix32, returning a 32-hex seed).
  - `src/data/runRandom.ts`: `RunStreamName` (`"spawn" | "combat" | "levelup" | "skills" | "dropChance"`) and `createRunRandom(seed)`, which gives the 5 streams via `deriveSeed(seed, name)`, plus `snapshot()` → `Record<RunStreamName, RngState>` and `restore(state)`.

  No `Math.random`, no dependencies. Add `runRandom` cases to `tests/unit/data/rng.spec.ts` first (the round-trip and independent streams).
- [X] T008 Move the loot and spawn rules into `src/data` (R2, R3, R5). **Lock tests first, written new** (most of these rules have no unit tests today): call today's functions with `Math.random` stubbed to a fixed sequence, record the exact outputs, then run the same tests unchanged against the moved functions with that sequence passed as the `Rng`. That is what proves the balance is unchanged (SC-006).
  - **`src/data/loot.rules.ts`:**
    - `rollChestLoot(wave, isBoss, rng)` and `goldForKill(goldValue, wave)`, from `src/game/systems/LootSystem.ts`.
    - `GEAR_DROP_CHANCE_REGULAR = 0.01`, `GEAR_DROP_CHANCE_ELITE = 0.05`, `rollGearDrop(rng, elite): { baseId, rarity }` (regular → common; elite → 60% uncommon / 40% rare; random base from the catalog), from `src/game/systems/GearDropSystem.ts`.
    - Every random draw takes the `rng` parameter. Chest items are returned as `{ baseId, rarity }[]`, so callers create items with their own ids.
    - Tests: `tests/unit/data/lootRules.spec.ts`.
  - **`src/data/waves.config.ts`:** gains `MAX_BATCH = 5`, `BREAK_DURATION_MS = 3000`, `HARD_QUANTITY_MULTIPLIER = 5`, `HARD_INTERVAL_MULTIPLIER = 0.4`, `HARD_INTERVAL_MIN_MS = 60`, and `effectiveWaveDefinition(wave, difficulty)`, exactly as `SpawnDirector.beginWave` applies them today. `SpawnDirector.ts` uses them; its constants are deleted. Lock tests in `tests/unit/systems/SpawnDirector.spec.ts` and new `effectiveWaveDefinition` cases in `tests/unit/data/waves.spec.ts`.
  - Delete `LootSystem.ts` if nothing is left in it (Principle VI), updating its imports. `GearDropSystem.ts` and `BossDirector.ts` import from the new module. Until T036, they pass `Math.random` as the rng, marked `// replaced in T036`. T035's allowlist test doesn't accept that marker, so T036 must remove every one.
- [X] T009 [P] Move the remaining run and lobby rules into pure modules. Lock tests first, written new where none exist (`useEnhancement`, `usePassiveSkillTree`, `useStageManager`), against today's code (with a fixed roll sequence for upgrades), then run unchanged against the moved functions:
  - `src/data/rewards.rules.ts`: `computePassivePointsReward` (moved from `useGameplaySync.ts`, which re-imports it) and a re-export of `heroXpForRun`. Tests: `tests/unit/data/rewardsRules.spec.ts`.
  - `src/data/stages.rules.ts`: `markStageCompleted(unlocked, stageId) → StageId | null` and `evaluateUnlocks(unlocked, highestWave) → StageId[]`, pure, with exactly the rules in `useStageManager.ts`, which now calls them. Tests: `tests/unit/data/stagesRules.spec.ts`.
  - `src/data/passiveSkills.rules.ts`: `canUnlockNode(tree, passivePoints, nodeId) → { ok: true, cost } | { ok: false, reason: "unknown" | "unlocked" | "prerequisites" | "points" }`; `usePassiveSkillTree.ts` uses it.
  - `src/data/upgrade.rules.ts`: `applyUpgradeRoll(item, roll) → { item, success, leveledDown, diamondsSpent }` and `dismantle(item) → refund`, using `getUpgradeBracket`/`computeDismantleRefund`; `useEnhancement.ts` uses them.
  - `src/data/equipment.rules.ts`: `applyEquip(heroEquipment, itemId, heroId, slot) → newHeroEquipment` and `applyUnequip`, with exactly today's transfer behaviour from `useGameState.equipItem`/`unequipSlot`.
- [X] T010 [P] Write failing tests for `src/data/runLimits.ts` in `tests/unit/data/runLimits.spec.ts` (research R5):
  - `spawnTimeMs(wave, difficulty)` = `ceil(quantity / MAX_BATCH) × spawnIntervalMs` from `effectiveWaveDefinition`.
  - `minMsToReachWave(stageId, difficulty, W)` = 0.8 × Σ over w from 1 to W−1 of (`spawnTimeMs(w)` + `BREAK_DURATION_MS`).
  - `minMsForVictory(stageId, difficulty)` = `minMsToReachWave(waveCount)` + 0.8 × `spawnTimeMs(waveCount)`.
  - `maxKillGold(stageId, difficulty, W)` = Σ over w ≤ W of `effectiveQuantity × maxGoldValue(composition) × 1.08^(w−1)`, times 1.25.
  - `maxGearDrops` / `maxEliteDrops(stageId, difficulty, W)` = n·p + 4·√(n·p·(1−p)) + 3. n is all non-boss kills (regular), or the effective quantity of elite waves only (elite).
  - `isEliteClaimWave(wave)`: the composition has `elite`.
  - `bossesInWave(wave, difficulty)`.
  - Exact values for stage 1 and stage 3 on both difficulties.
  - **Property test (SC-003):** 1,000 simulated normal runs per stage × difficulty, with **fixed seeds** (run i uses a seed derived from i), so the test is deterministic. Each wave lasts its real spawn time plus a random extra kill time ≥ 0, plus the break. Archetypes are picked by the real composition weights (so elites and bosses come from the data). Drops come from the `dropChance` stream. No simulated run may exceed any limit: duration, kill gold, regular drops, elite drops, chests per boss wave.
- [X] T011 Implement `src/data/runLimits.ts` to pass T010, reading only `waves.config.ts` (including `effectiveWaveDefinition`), `stages.config.ts` and the archetype gold values.

- [X] T064 Fix (batch 2 review, warning 1): make `src/data/rng.ts` standard sfc32. Today it increments the counter before adding it, which equals standard sfc32 started at `d + 1`.
  - Test first: replace the fixed expected values in `tests/unit/data/rng.spec.ts` with values from a textbook sfc32 reference (`t = a + b + counter; counter++`, same warm-up), written independently in the test file or a scratch script. Fix the comment that claims independence, and see it fail.
  - Then fix the order in `rng.ts` (`t = (a + b + d) | 0; d = (d + 1) | 0`) and update any `deriveSeed`, `runRandom` or `runLimits` fixed values that change. No seed is stored anywhere yet, so nothing else is affected.
  - While there:
    - Reword the `rng.ts` comment that contains the text `Math.random` (T035 scans `src/data` for it).
    - Create the `TextEncoder` once at module level.
    - Make `fromState`/`restore` reject malformed state (not exactly four finite 32-bit unsigned numbers per stream) with a thrown error, tested.
- [X] T065 Fix (batch 2 review, warning 2): (lock) composable-level tests for the T009 rewiring, until T024 replaces these flows. In `tests/unit/composables/`:
  - `useEnhancement().upgradeItem`: success, and failure with demotion, using a fixed roll; diamonds are spent and the item level changes in `useGameState`.
  - `useEnhancement().dismantleItem`: the refund is added and the item is removed.
  - `usePassiveSkillTree().unlockNode`: points are spent and the node is unlocked; a refusal changes nothing.
  - `useStageManager().evaluateUnlocks`: unlocks are written to state.
  - They should pass now; a failure is a T009 bug to fix in this task.
- [X] T066 Fix (batch 2 review, warning 3): `equipItem`/`unequipSlot` in `src/composables/useGameState.ts` write only the changed hero slots back into reactive state (`state.heroEquipment[heroId][slot]`), not a whole new `heroEquipment` object, so `currentHeroEquipped` and the `CharacterView`/`useCharacterStats` computeds don't get a new object on every equip.
  - Test first: in `useGameState.spec.ts`, the selected hero's slot-map object identity is kept across an equip on another hero, and across a no-op.
  - The comments in `CharacterView.tsx` (around lines 68–71) and `InventoryGrid.tsx` (around lines 123–130) stay true; update them if anything changes.
- [X] T067 Fix (batch 3 review): four small contract fixes, run with batch 4 (T020–T022). Test first for each.
  - **Typed error details:** `ApiErrorBody` in `src/types/api.ts` gets an optional typed `details` field for the two codes that carry data per contracts/player-api.md: `RUN_ACTIVE { runId, sameDevice }` and `RUN_NOT_RESUMABLE { reason: "ended" | "abandoned" | "expired" | "other_device" }`. The server's error helper and `server/src/common/api-error.filter.ts` pass it through unchanged; the client's `ApiOutcome` error exposes it. Update `server/test/sharedTypes.spec.ts` and the `tests/unit/api/*` fixtures.
  - **`hasProgress` placeholder:** `AuthService.toAccountDto` in `server/src/auth/auth.service.ts` returns `hasProgress: true` (not `false`) until T043/T044 read it from `player_states.progressed_at`, so a client never treats an account with progress as empty. Keep the placeholder comment.
  - **`X-Device-Key` scope:** `src/api/http.ts` sends `X-Device-Key` only on requests to `/player`, `/runs` and `/dev` paths, not on `/auth/*` or other requests (server CORS allows the header only from T021 on). Test in `tests/unit/api/http.spec.ts`.
  - **Item order:** `PlayerStateService.toDto` returns `inventory` ordered by `created_at, id`, so the order is stable across calls. Test in `server/test/playerState.spec.ts`.
- [X] T068 Fix (batch 4 review): run with batch 5 (T023–T027). Test first for each.
  - **Equip id matching (warning 2):** `server/src/player/actions.service.ts` (around line 128) finds the equip target in JavaScript (`rows.find((row) => row.id === itemId)`), while upgrade and dismantle use `findItem` in SQL, so an upper-case UUID is refused only on equip. Lower-case item ids in `server/src/player/dto/player-action.dto.ts` (`@Transform`) so every action matches the same way. Test in `server/test/playerActions.spec.ts`: an upper-case id works for equip, upgrade and dismantle.
  - **Missing state row (note 1):** `PlayerStateService.toDto` (`server/src/player-core/player-state.service.ts` around line 75) throws a plain `Error` (500) when the state row is missing; throw `apiError(401, "SESSION_INVALID", …)` instead, so `GET /player/state` agrees with `POST /player/actions`.
  - **One snapshot (note 4):** `toDto` runs its reads (state, items, active run) in one read-only `REPEATABLE READ` transaction when called outside a transaction, so a `GET /player/state` can't show a dismantled item gone before its refund. Callers that already hold a transaction keep passing it.
  - **Dismantle ledger details (note 5):** in `server/test/playerActions.spec.ts` (around line 776), assert the dismantle ledger row's `details` (`{ baseId, rarity, level }`).
  - **Duplicate listener cap (note 6):** remove the `setMaxListeners(0)` call in `server/test-pg/playerRandomized.spec.ts` (around line 121); `pgApp.ts` already makes it.
  - **Typed details accessor (note 7):** add `errorDetails(body, code)` next to the API types (for example in `src/api/http.ts` or a small `src/api/errorDetails.ts`), returning `ApiErrorDetailsByCode[code]` when `body.code === code` and `undefined` otherwise, so T039/T047 don't narrow the union by hand. Test in `tests/unit/api/`.

- [X] T069 Fix (batch 5 review, warning 1; spec Clarifications "newest state wins"): a player-state version. Test first.
  - **Server:** add `player_states.version` (`bigint NOT NULL DEFAULT 0`) per data-model.md, update `server/src/db/schema.ts` and the schema spec, and run `npm --prefix server run db:generate` (these tables are new in 007 and uncommitted, so regenerating the 007 migration is fine). Every transaction that changes anything in `PlayerStateDto` increases it by 1: today `ActionsService` (all 8 actions, equip and select included) and `PlayerStateService.createInitial` starts at 0. T029, T031, T033 and T052 do the same for the run and dev writes. `PlayerStateDto.version` in `src/types/api.ts` and `toDto`. A repeated `requestId` doesn't increase it and returns the stored result with the current state (contracts/player-api.md "Repeats").
  - **Client:** `applyServerState` applies a state only when `version` is higher than the last applied one, from any source (action answers, `refresh()`); `clearState()` resets it. Replace the send-order `sentSequence`/`appliedSequence` guard in `usePlayerActions.ts` with it. The optimistic equip, its rollback and the selection-intent rule stay.
  - **Tests:** the server spec checks each action increases `version` by exactly 1 and a refusal or repeat doesn't; the client spec replaces `usePlayerActions.spec.ts:447-463` with the crossed-answer case (a retried equip answered after a later select: the equip's newer version is applied) and a `refresh()` crossing an action answer. Update `tests/helpers/playerStateFixture.ts`, `server/test/sharedTypes.spec.ts` and the `tests/unit/api/*` fixtures.
- [X] T070 Fix (batch 5 review, Critical 1 and warnings 2, 4, 5, notes 1–3). Test first where behaviour changes.
  - **Dead bridge events (Critical 1; spec Clarifications):** delete the two `phaserBridge.emit` calls and the `@/game/PhaserBridge` import in `src/composables/useEnhancement.ts`, the listener assertions in `useEnhancement.spec.ts`, and the `meta:item-upgraded`/`meta:item-dismantled` entries in `src/types/events.ts`.
  - **No mutation helpers on `useGameState()` (warning 2; client-state.md "All local mutation exports are removed"):** take `setSelectionIntent`, `finishSelectionIntent`, `writeOptimisticEquipment`, `restoreServerEquipment`, `onStateCleared` and `getStateEpoch` off the returned object; keep them as named exports commented "usePlayerActions only", and switch `useGameState.spec.ts` to named imports.
  - **Stage carousel reads only (warning 4; spec Clarifications):** `StageCarousel.tsx` shows `state.selectedStage` on mount and when the state becomes ready (a read-only watcher), and sends `selectStage` only on the player's scroll or tap. Test: mounting sends nothing, a state arriving after mount scrolls to the selected stage, a tap sends one `selectStage`.
  - **Busy is visible (warning 5; FR-028):** a `busy` refusal sets the scope's notice, and inventory tiles look disabled while `isPending("equipment")` (not only a `data-pending` attribute).
  - **Rollback after a network failure (note 2):** after rolling back an equip or select whose answer was lost, call `refresh()` once (the version from T069 makes a crossed answer harmless).
  - **Comments (notes 1, 3):** mark the `onStateCleared` registration in `usePlayerActions.ts` as app-lifetime and drop its unused disposer; fix the stale I1 comment in `src/types/events.ts` (around lines 108–110).
- [X] T071 Fix (batch 5 review, warning 3): wire the device key. `installAuth` in `src/composables/useAuth.ts` awaits `loadOrCreateDeviceRecord()` and passes a synchronous `deviceKeyProvider` returning the cached key to `configureApi`, so `X-Device-Key` goes out on `/player`, `/runs` and `/dev` requests (T067). Test first in `useAuth.spec.ts`: the provider returns the stored key, and the same key across reloads. Runs at the start of batch 6, before the run tasks.
- [X] T072 Fix (batch 5 re-review, warning 1): `StageCarousel` sends `selectStage` only when a scroll settles. Runs first in batch 6. Test first.
  - In `src/components/meta/StageCarousel.tsx`, `handleScroll` keeps updating `currentIndex` and `onViewedStageChange` on every scroll event, but calls `stageManager.selectStage` only once the scroll has settled: about 150 ms without scroll events, or `scrollend` where the browser supports it, for the card it settled on. `select()` already sends nothing when the value equals the current selection, so the carousel's own scroll to the selected stage sends nothing, and a swipe across several cards sends only the last one.
  - Remove `programmaticTargetIndex`, its 1 s expiry timer, and the pointer, touch and wheel listeners that cleared it. Clear the settle timer on unmount.
  - Arrow and dot taps still select their card (directly, or through the settled scroll; either way exactly one `selectStage`).
  - Tests in `tests/unit/components/StageCarousel.spec.ts`, with fake timers: the state arriving after mount, then scroll events at the start, a middle and the target card, then past the settle delay → no request; a player's scroll that settles on another card → exactly one; a swipe across several cards → one, for the last. Save `HTMLElement.prototype.scrollTo` in `beforeEach` and restore it in `afterEach` (today the mock at lines 89, 110, 132 and 163 leaks into later tests).

- [X] T073 Items granted by an active run are locked, server side (FR-010a, spec Clarifications). Runs with batch 6. Test first.
  - `PlayerStateService.toDto`: `activeRunRef.lockedItemIds` lists the still-existing items the active run's claims granted (from `run_claims.granted`), in the same read snapshot. Add the field and `ITEM_IN_RUN` to `src/types/api.ts`, and update `server/test/sharedTypes.spec.ts` and the `tests/unit/api/*` fixtures and `tests/helpers/playerStateFixture.ts` (default `[]`).
  - `ActionsService`: `equip`, `upgradeItem` and `dismantleItem` of such an item → `409 ITEM_IN_RUN`, checked after the lazy expiry (an expired run locks nothing) and inside the locked transaction (no race with a claim). A refusal changes nothing, writes no ledger row and doesn't increase the version.
  - Tests in `server/test/playerActions.spec.ts` and `server/test/runClaims.spec.ts`: an item granted by a claim is listed and refused for all three actions; after end, abandon and expiry it's unlocked and the actions work; an item from an earlier, ended run isn't locked; another account's run locks nothing; unequip and the select actions are unaffected. One `test-pg` case: a claim and a dismantle of the claimed item racing on one account never leave a dismantled item in `lockedItemIds` or a granted item dismantled while the run is active.
- [X] T074 Items granted by an active run are locked, client side (FR-010a, contracts/client-state.md "Items in a running run"). Runs first in batch 7. Test first.
  - `applyServerState` keeps `activeRunRef.lockedItemIds`; a computed set of locked ids is exposed for the inventory.
  - `usePlayerActions`: equip (including equip with transfer), upgrade and dismantle of a locked item are refused locally with the `ITEM_IN_RUN` text and send nothing. A server `ITEM_IN_RUN` refusal shows the same text and calls `refresh()` once.
  - `src/data/playerMessages.ts`: `ITEM_IN_RUN` → a short text such as "This item was found in a run that's still going. You can use it when the run ends."
  - `InventoryGrid.tsx`: locked tiles look greyed out (disabled) on both `CharacterView` and `EnhancementView`. Tapping one doesn't select or equip it and shows the message in a tooltip-style bubble next to the tile, closed by tapping elsewhere or after a few seconds. `EnhancementView`'s upgrade and dismantle buttons are disabled when the selected item is locked. Mobile first: tap, not hover (CLAUDE.md "Mobile First").
  - Tests: `useGameState.spec.ts`, `usePlayerActions.spec.ts`, `InventoryGrid.spec.ts`, `CharacterView.spec.ts`, `EnhancementView.spec.ts`.
- [X] T075 Fix (batch 7d review and user decisions 2026-10-16, spec Clarifications). Runs at the end of batch 7. Test first.
  - Account switch with an `ending` record: deliver the end report once with the old session; abandon only if that fails.
  - A claim or end report answered `INTERNAL` 3 times in a row is dropped with a "some results from your last run couldn't be saved" notice (`runMessages.ts`), so it no longer blocks new runs.
  - `abandonForAccountSwitch` clears the record only if it still belongs to the same run.
  - Remove the dead `pendingRunData` from `RunScene.ts`.
  - The start-ordering test proves `cmd:sync-loadout` comes before `cmd:start-run` (with `installGameplaySync()`). Deviation: it can't fail without the `nextTick`, because `await persist()` already lets the loadout watcher flush; the `nextTick` stays as a guard, with a comment saying why (T075 review).
  - A late-delivered resume-dialog Surrender shows the "saved" notice, like any late success.
  - The end retry loop stops on a session code (the sign-in flow takes over) and `onSessionEnded` keeps an existing `"expired"` reason.
  - Tests for `TOKEN_EXPIRED` retry (claim and end) and for a session code in the end window going to sign-in without dropping the record.
- [X] T076 Fix (batch 8 review and user decisions 2026-10-17, spec Clarifications). Runs at the end of batch 8. Test first.
  - `ConnectionRequiredScreen` loading variant: once a state load has failed (for example `INTERNAL` or 429 while online), show Retry with the server-unavailable wording instead of an endless "Loading".
  - `ReconnectingOverlay` shows only during a run; an account switch clears the connection-lost flag at once (no overlay over the lobby or sign-in).
  - Start run (`HomeView`, `useRunSync.startRun`) is refused locally with "Connection required" while not online and sends nothing, like other lobby actions.
  - Also done (batch 8 review notes): removed the unused `useGameState()` call in `ConnectionRequiredScreen`, and `RunScene`'s `onBeforeResume` no longer resets inputs (`PauseReasons.onTransition` does). `restartRun` uses an internal start without the offline guard (run-side action).
- [X] T077 Fix (batch 9 user testing, 2026-10-17, spec Clarifications). Test first.
  - `CurrencyBar` always shows the gold and diamond pills, including 0 (it hid both while gold was 0).
  - `ConnectionRequiredScreen` with no account: when the connection comes back after the automatic guest creation failed (offline or server unreachable), it runs the automatic guest creation again by itself (`continueAsGuest()`), as the existing-account case refetches. Single flight; not for the guest-limit (429) variant or an ended session.
- [X] T078 Fix (T077 review and user decisions 2026-10-17, spec Clarifications). Test first.
  - While `ConnectionRequiredScreen` shows the server-unreachable variant (device online), probe `GET /health` in the background with backoff (a few seconds, up to about 30 s; stop on unmount, when hidden or offline). When it answers, continue by itself: no account → automatic guest creation; existing account → reload the state. Guest creation reports its result to `useConnection`.
  - No automatic retry after a 429 on any path, including `useAuth`'s own `online` handler; the guest-limit screen waits for Retry.
  - An integration test with the real `installAuth`, `installConnection` and the screen, firing a real `online` event and a server that comes back, checks exactly one guest creation.
- [X] T079 Fix (T078 review and user decisions 2026-10-17, spec Clarifications). Test first.
  - The health probe runs only after a reachability failure (no answer, timeout, 502 to 504: the connection status is `server-unreachable`). A 500 or 429 on the state load, or a 500 on guest creation, waits for Retry and probes nothing.
  - The probe stops while the page is hidden and starts again when it is visible and the variant still calls for it; the `visibilitychange` listener is removed on unmount.
  - `createHealthProbeLoop` has an `inFlight` flag: after a quick stop and start a new attempt waits for the one in flight, so at most one probe is ever outstanding.
  - Integration tests (real `installAuth`, `installConnection`, the screen): existing account with the server down then back reloads the state; device comes online while the server is still down creates exactly one guest; Retry tap during a probe in flight creates exactly one guest; a 500 state load probes nothing.
  - `contracts/client-state.md` `ConnectionRequiredScreen` row mentions the probe (T077, T078, T079).
- [X] T080 Fix (user decision 2026-10-17, spec Clarifications). Test first. When the page becomes visible again while the probe should run, check `/health` at once (still at most one probe in flight), then continue the backoff schedule. Update the contract row.

### Shared contract

- [X] T012 Extend `src/types/api.ts` per data-model.md "Shared types":
  - `PlayerStateDto` (with `activeRunRef`, not `activeRun`), the `PlayerAction` union (8 types), `ActionResultDto`.
  - `StartRunRequest` (with `dev?: boolean`), `StartRunResponse`.
  - `RunClaim { kind: "gear" | "elite" | "chest", index, wave }`, `RunClaimResponse { items, gold, diamonds, repeat }`.
  - `EndRunRequest`, `RunResultDto` (with `loot: { items, gold, diamonds }`), `AbandonRunRequest`, `ResumeRunResponse`.
  - The new `ApiErrorCode`s (`RUN_ACTIVE`, `RUN_NOT_RESUMABLE`, `RUN_NOT_ACTIVE`, `RUN_OTHER_DEVICE`, `CLAIM_REFUSED`, `NOT_ENOUGH_DIAMONDS`, `NOT_ENOUGH_POINTS`, `ITEM_NOT_FOUND`, `NODE_LOCKED`, `STAGE_LOCKED`, `MAX_LEVEL`, `INVALID_ACTION`).
  - `AccountDto.hasProgress: boolean`.
  - Update `server/test/sharedTypes.spec.ts` (compile-time) and `tests/unit/api/*` type fixtures.

### Server foundation

- [X] T013 Write a failing `server/test/schema.spec.ts` extension, then add the 7 tables to `server/src/db/schema.ts` exactly as in data-model.md. Quoted constraints:
  - `CHECK (gold >= 0)`, `CHECK (diamonds >= 0)`, `CHECK (passive_points >= 0)`;
  - `items.level` `CHECK (level BETWEEN 0 AND 10)` (`MAX_ITEM_LEVEL`);
  - the partial unique index `(account_id, equipped_hero_id, slot) WHERE equipped_hero_id IS NOT NULL`;
  - `runs.status IN ('active','ended','abandoned')`, `runs.dev boolean NOT NULL`, and the partial unique index `runs (account_id) WHERE status = 'active'`;
  - `run_claims.kind IN ('gear','elite','chest')`, a `run_claims.wave integer NOT NULL`, and PK `(run_id, kind, claim_key)`;
  - `action_requests` PK `(account_id, request_id)`;
  - every FK to `accounts(id) ON DELETE CASCADE`, and `run_claims.run_id` → `runs(id) ON DELETE CASCADE`.

  `ledger_entries.run_id`, `ledger_entries.item_id` and `review_flags.run_id` have **no** foreign key. No timestamp defaults. Run `npm --prefix server run db:generate` and add the generated SQL and meta files in `server/drizzle/` (agents don't commit). The schema spec checks the constraints by inserting violating rows.
- [X] T014 Write failing tests, then implement:
  - `PlayerCoreModule` (`server/src/player-core/`), with no dependency on auth, holding `LedgerService` and (T015) `PlayerStateService`, so `AuthModule` and the player/run controllers can both import it without a cycle.
  - `LedgerService` (`server/src/player-core/ledger.service.ts`): `record(tx, entries)` and `applyCurrency(tx, accountId, delta, reason, refs)`, which updates `player_states` and inserts the ledger row in the caller's transaction, refusing a result below zero with the right `NOT_ENOUGH_*` error. The first entry other than `account_created` sets `player_states.progressed_at` (never cleared).
  - `IdempotencyService` (`server/src/player/idempotency.service.ts`): `run(tx, accountId, requestId, kind, fn)` returns the stored result on a repeat, and stores the result only when `fn` succeeds. Rows older than 7 days are deleted at startup and every 24 hours; the timer is stopped on shutdown (`onApplicationShutdown`).
  - The test helpers `assertLedgerBalanced` and `grantForTest` (see the header).

  Tests: `server/test/ledger.spec.ts`, `server/test/idempotency.spec.ts`.
- [X] T015 Write failing tests, then implement `PlayerStateService.createInitial(tx, accountId)`. The starting state is the values of today's `createEmptySave()`: 0 currencies, `DEFAULT_HERO_ID`, `[stage_1]`, `normal`, empty maps, plus one `account_created` ledger entry with zero deltas.
  - It's called inside the existing transactions of `AuthService.createGuest` and `AuthService.register` (`server/src/auth/auth.service.ts`).
  - Also `toDto(accountId, deviceKey?)` → `PlayerStateDto` (levels derived with `heroLevelFromXp`; `hasProgress` from `progressed_at`).
  - The test helper `createSession` in `server/test/helpers/testApp.ts` also creates the starting state (it inserts accounts directly today), so every 007 test caller has a state.
  - Tests: `server/test/playerState.spec.ts`; extend `guest.spec.ts` and `register.spec.ts` (a state row exists after creation; a guest upgrade keeps it unchanged).
- [X] T016 [P] Write failing tests, then implement the rate limits (research R12):
  - `AccountThrottlerGuard` (`server/src/common/account-throttler.guard.ts`) on `window-limiter.ts`, keyed by the access token's account id, with a per-route limit decorator. It returns `429 RATE_LIMITED` with `Retry-After`.
  - A per-IP `@Throttle` of 1,200 per minute for the `/player/*` and `/runs/*` controllers. The global 120 per minute stays for other routes. This guard is applied by T021/T029 when the controllers exist; this task provides the decorator constant and the test with a dummy controller.
  - `RATE_LIMIT_PROFILE=test` in `server/src/config/config.ts` multiplies the per-IP auth-route limits (guest, register, login, upgrade, verification resend, password reset) by 100. Startup refuses it unless `NODE_ENV` is `development` or `test` (an allow-list: unset counts as production).
  - Tests: `server/test/accountThrottler.spec.ts`, `server/test/config.spec.ts`.
- [X] T017 [P] Write a failing `server/test/deleteAccount.spec.ts` extension: after deleting an account that has state, items, runs, claims, ledger entries, action requests and review flags, every table has zero rows for it, and other accounts are untouched (FR-022, R15). It should pass once T013's cascades exist; if it already passes, mark it (lock).

### Client foundation

- [X] T018 [P] Write failing tests, then implement:
  - `src/api/player.ts` and `src/api/runs.ts` per contracts/client-state.md, through `http.ts`.
  - `src/api/uuid.ts`: a UUID v4 helper built on `crypto.getRandomValues`, because `crypto.randomUUID` needs a secure context and a phone testing over the LAN wouldn't have one. It's used for request ids and the device key.
  - `http.ts` sends `X-Device-Key` from a `deviceKeyProvider` set by `configureApi`.
  - `usePersistence` gets `loadOrCreateDeviceRecord()` (`gem-survivor.device.v1`, `{ version: 1, deviceKey }`, made once with the helper).
  - Tests: `tests/unit/api/player.spec.ts`, `tests/unit/api/runs.spec.ts`, `tests/unit/persistence/deviceRecord.spec.ts`.
- [X] T019 [P] Write failing tests, then implement `src/composables/useConnection.ts` (R9): `status` from `navigator.onLine`, the `online`/`offline` events and `reportResult(ApiOutcome)` (network error or 502/503/504 → `server-unreachable`; any success → `online`), plus `retry()`. Cleanup on dispose. Test: `tests/unit/composables/useConnection.spec.ts`.

**Checkpoint**: shared rules, tables, ledger, idempotency, throttling and API modules are ready.

---

## Phase 3: User Story 1 - A player's progress lives in their account (P1) 🎯 MVP

**Goal**: Every lobby action is a server action; the game shows the server's state.

**Independent Test**: spec.md Story 1 (quickstart scenarios 2 and 3, first half).

- [X] T020 [US1] Write failing tests:
  - **`server/test/playerActions.spec.ts`** for `GET /player/state` and `POST /player/actions`, covering every row of contracts/player-api.md:
    - All 8 actions succeed and change exactly what today's rules change. Upgrade uses a test-injected roll and checks success, failure and demotion. Equip with transfer. Dismantle of an equipped item.
    - Each refusal code.
    - A repeat with the same `requestId` returns the stored result and doesn't change state twice.
    - Ledger rows with the right `reason`, `request_id` and `details`.
    - `activeRunRef.sameDevice` from `X-Device-Key`; a non-UUID `X-Device-Key` → 400.
    - `hasProgress` in the returned state.
    - The per-account limits (120 per minute and 60 per minute), and that 121 requests in a minute from one IP aren't refused by the per-IP limit.
  - **Extend the real-Postgres harness** `server/test-pg/helpers/pgApp.ts`: call `configureApp` (validation pipe, CORS, `X-Device-Key` check), add a `createSession` helper that creates the starting state, and an `AccountLimits` override. T029 switches it to `AppModule.forRoot`.
  - **`server/test-pg/playerConcurrency.spec.ts`** (real Postgres): two parallel spends of the last diamonds (exactly one succeeds); parallel equips of the same item to two heroes (it ends up on one hero).
- [X] T021 [US1] Implement `server/src/player/` (`player.module.ts`, `player.controller.ts`, `actions.service.ts`) to pass T020:
  - One transaction per request: `SELECT … FOR UPDATE` on `player_states`, then the `IdempotencyService`, then the action using the shared rules from `@/data/*.rules`, then the ledger, then the response `{ state, result }`.
  - Upgrade rolls use `crypto.randomInt(0, 1_000_000) / 1_000_000`, behind an injectable `RollSource` for tests, and are recorded in ledger `details`.
  - DTO validation with class-validator, discriminated by `type`.
  - Register `PlayerModule` in `app.module.ts`, add `X-Device-Key` to CORS allowed headers in `configure-app.ts`, validate it as a UUID (a small shared pipe reused by T029), and apply the per-account limits and the 1,200-per-minute per-IP throttle from T016 to the controller.
- [X] T022 [US1] Write and run the randomized SC-002 test in `server/test-pg/playerRandomized.spec.ts`: 1,000 mixed actions with repeated `requestId`s, 8 at a time, then `assertLedgerBalanced`. The test overrides the per-account limiter with a high limit for this spec only (an injected `AccountLimits` provider); it never weakens the production limits. No negative balances, and no duplicated or lost items. It checks T021 as a whole; any failure is a T021 bug to fix in this task, and the report says which.
- [X] T023 [US1] Write failing client tests, plus the shared test fixture:
  - `tests/helpers/playerStateFixture.ts`: `buildPlayerStateDto(overrides)` and `seedPlayerState(overrides)`, which calls `applyServerState`. Every later client spec seeds state with these.
  - **`tests/unit/composables/useGameState.spec.ts`** (rewrite): `applyServerState` fills the same `state` shape and levels, plus `activeRunRef` and `hasProgress`; `clearState` empties it and sets `isReady=false`; `refresh` calls `getPlayerState`; `subscribe` still fires.
  - **`tests/unit/composables/usePlayerActions.spec.ts`:**
    - one `requestId` per attempt (from `src/api/uuid.ts`), reused on a single network retry;
    - equip and select are optimistic, with rollback on refusal;
    - upgrade, dismantle and unlock wait for the server;
    - `pending` blocks a repeat of non-select actions;
    - refusal codes map to `src/data/playerMessages.ts` texts;
    - the connection status is reported to `useConnection`.
  - **Component cases (fail first):** in `EnhancementView.spec.ts`, `StageCarousel.spec.ts`, `HeroSelectCarousel.spec.ts` and `CharacterStatsPanel.spec.ts` (or the component holding the equip UI), the action button shows a pending state while the request is in flight, and a refusal shows its `playerMessages` text.

  The old `useGameState.spec.ts` cases for local mutations are deleted, with the reason "lobby state is server-owned (FR-002)".
- [X] T024 [US1] Make the lobby server-owned in one task, so every gate stays green (plan review round 2):
  - **`useGameState` as the server-backed copy:**
    - `applyServerState` (maps DTO names onto today's `state` names, e.g. `selectedStageId` → `selectedStage`; sets `state.activeRunRef` and `state.hasProgress`), `clearState`, `refresh`. The existing `isReady` ref keeps its name.
    - Remove the lobby mutation exports: `addItem`, `addNewItem`, `removeItem`, `updateItem`, `spendCurrency`, `equipItem`, `unequipSlot`, `spendPassivePoints`, `setSkillNodeUnlocked`, `setSelectedHero`, `setSelectedStage`, `setSelectedDifficulty`.
    - Remove the `gem-survivor.hero` localStorage read and write (`useGameState.ts` around lines 27 and 205).
    - Keep the run-side functions (`addCurrency`, `grantLoot`, `addHeroXp`, `grantPassivePoints`, `recordHighestWave`, `unlockStage`, `setActiveRun`, `clearActiveRun`) as **internal, in-memory only**, still used by `useGameplaySync.ts` (kill gold and `applySurrender` use `addCurrency`). Mark them `// Removed in US2 (T040)`.
  - **New** `src/composables/usePlayerActions.ts` and `src/data/playerMessages.ts`.
  - **Rewire every caller to `usePlayerActions`:**
    - `useEnhancement`: `upgradeItem` and `dismantleItem` become async; `previewUpgrade` stays local. (The `meta:item-upgraded`/`meta:item-dismantled` events were never emitted before 007 and are removed by T070.)
    - `usePassiveSkillTree`, `useStageManager` (`selectStage`, `selectDifficulty`), `useEquipWithTransfer`.
    - Components, with a pending state and refusal texts: `HeroSelectCarousel.tsx`, `EnhancementView.tsx`, `CharacterUpgradesView.tsx`, `CharacterView.tsx` (`unequipSlot`, around line 73), `PaperDollView.tsx` (around line 300), `InventoryGrid.tsx`, `StageCarousel.tsx`, `TransferConfirmModal.tsx`.
  - **Delete** `EnhancementView`'s dev buttons (around lines 206–215). T053 re-adds them wired to the dev endpoints.
  - **Update every spec that seeded state through the removed functions**, using `tests/helpers/playerStateFixture.ts` (from T023): `HomeView`, `CharacterStatsPanel`, `HeroSelectCarousel`, `StageCarousel`, `EnhancementView`, `PauseOverlay`, `ResumeRunModal`, `RunResultModal` (component specs); `useCharacterStats.spec.ts`; `tests/unit/persistence/authStorage.spec.ts` where it uses game-state helpers. Each change is stated in the report (Principle III).
  - T023 passes, and the client gate is green.
- [X] T025 [US1] Last-intent-wins selections and read-only watchers (R7):
  - **Failing tests first**, in `usePlayerActions.spec.ts` and `HeroSelectCarousel.spec.ts`:
    - Swiping through 5 heroes while the first request is in flight sends at most 2 `selectHero` requests and ends on the last hero shown.
    - An older response never overwrites a newer pending selection.
    - The same holds for stage and difficulty.
    - Hydration (`isReady` turning true) sends **no** action from `HeroSelectCarousel` (around lines 126–135) or `HeroEnvironment.tsx` (around lines 228 and 339); they only read state.
  - **Then implement** them in `usePlayerActions.ts`, `HeroSelectCarousel.tsx` and `HeroEnvironment.tsx`.
- [X] T026 [US1] Remove local save persistence (R8, R10). Test first:
  - Update `tests/unit/persistence/persistence.spec.ts`.
  - Delete `saveSchema.spec.ts` and `tests/unit/composables/saveOnHide.spec.ts`, with the reason "SaveFileV1 retired (constitution II transition, fresh start)".
  - Update every remaining spec that uses `resetProgress`, `normalizeSave`, `createEmptySave` or `persistSave` (`grep -rl` over `tests/`) to the fixture from T023.
  - Remove `SaveFileV1` from `server/test/sharedTypes.spec.ts` (it imports the type today).

  Then:
  - Remove `loadSave`, `persistSave`, `wipeSave`, `createDebouncedSaver`, `installSaveOnHide` and `flushSave` from `usePersistence.ts`/`useGameState.ts`.
  - Remove `resetProgress`.
  - Remove `SaveFileV1`, `SAVE_VERSION`, `createEmptySave`, `isSaveFileV1` and `normalizeSave` from `src/types/save.ts`, keeping `MidRunSnapshot`, `DEFAULT_STAGE_ID` and `DEFAULT_DIFFICULTY`. The server's `createInitial` defines the starting values.
  - Remove `installSaveOnHide` from `App.tsx`.
  - The legacy key is read only by T050.
- [X] T027 [US1] `useAuth` and state on account change (FR-021, FR-023). Test first in `tests/unit/composables/useAuth.spec.ts`: a session-generation bump calls `useGameState().clearState()` and then `refresh()`; a late `refresh` result for an older generation is dropped. Implement in `src/composables/useAuth.ts` and `src/App.tsx` (the initial `refresh()` after auth is ready).

**Checkpoint**: lobby state is server-owned; the MVP works for lobby play (runs still local-only).

---

## Phase 4: User Story 2 - Runs are started and rewarded by the server (P1)

**Goal**: Server-started runs, seeded randomness, server-decided drops, claims and end rewards within limits.

**Independent Test**: spec.md Story 2 (quickstart scenarios 4 and 5).

- [X] T028 [US2] Write failing tests in `server/test/runs.spec.ts`:
  - **`POST /runs`:**
    - Creates an active run with a 32-hex seed and a loadout snapshot taken from the current equipment, sets the selections, and stores `device_key` from `X-Device-Key`.
    - A non-UUID `X-Device-Key` → 400.
    - A locked stage → `STAGE_LOCKED`.
    - A second start → `409 RUN_ACTIVE { runId, sameDevice }`.
    - A repeat with the same `requestId` → the same run.
    - 120 per hour.
    - `dev: true` → 400 when `DevToolsFlag` is off. With the flag overridden on in the test app, the run has `dev = true`.
  - **`ping`:** 204 and updates `last_activity_at`; another device key → `409 RUN_OTHER_DEVICE`; `RUN_NOT_ACTIVE` when ended.
  - **`resume`:** match → 200; another device key → `RUN_NOT_RESUMABLE other_device`; the ended, abandoned and expired reasons.
  - **`abandon`:** works from any device key; status `abandoned`, `end_reason 'abandoned'`, collected loot kept, no end grants.
  - **Expiry:** with `CLOCK` 24 h + 1 ms after the last activity, `GET /player/state` returns `activeRunRef: null` and the run is `abandoned`/`expired`; the hourly sweep does the same.
  - Starting a run does **not** set `progressed_at` (only earning or spending does).
- [X] T029 [US2] Implement `server/src/runs/` to pass T028:
  - Files: `runs.module.ts`, `runs.controller.ts`, `runs.service.ts`, and `run-expiry.service.ts` (lazy expiry plus a sweep every hour, stopped on shutdown).
  - Seeds come from `crypto.randomBytes(16).toString("hex")`.
  - `HeroLoadout.stats` uses `computeCharacterStats`, moved to `src/data/characterStats.rules.ts` (R2).
  - Start, abandon and lazy expiry increase `player_states.version` by 1 (T069).
  - The `X-Device-Key` check is a shared guard that validates it as a UUID and compares it with the run's key.
  - **Dev tools groundwork (R13):**
    - Make `AppModule` dynamic (`AppModule.forRoot(config)`, used by `main.ts` and `createTestApp`).
    - Add the `DevToolsFlag` provider: true only when `NODE_ENV` is `development` or `test` **and** `DEV_TOOLS=1`, overridable in tests.
    - Store `dev` on the run only when the flag is on.
    - Switch `server/test-pg/helpers/pgApp.ts` to `AppModule.forRoot`.
  - Apply the per-account limits and the per-IP throttle from T016. Register it in `app.module.ts`.
- [X] T030 [US2] Write failing tests in `server/test/runClaims.spec.ts` (contracts/player-api.md claims):
  - **`gear`** grants exactly `rollGearDrop(createRng(deriveSeed(seed, "gear:" + index)), false)`; **`elite`** grants `rollGearDrop(createRng(deriveSeed(seed, "elite:" + index)), true)`. Each is a new item with a server id, a ledger `created` row and `reason 'run_loot'`.
  - **`chest`** at a boss wave grants all of `rollChestLoot(wave, true, createRng(deriveSeed(seed, "chest:" + index)))` (items, gold and diamonds) in one claim.
  - **Repeats:** a repeat of the same `(kind, index)` → the stored grant with `repeat: true`, nothing new.
  - **Device key:** another device key → `409 RUN_OTHER_DEVICE`.
  - **Refused with `409 CLAIM_REFUSED` plus a `review_flags` row:**
    - a wave beyond the stage, or not reachable in the elapsed server time (`minMsToReachWave`);
    - an `elite` claim at a wave with no elite;
    - a chest at a non-boss wave, or more chests in a wave than `bossesInWave`;
    - an index at or above `maxGearDrops`/`maxEliteDrops`.
  - **Normal play passes:** the 3rd regular drop and the 1st elite drop in stage 3, wave 15, are accepted. Separate counters: regular drops never push elite indices.
  - **Hard mode:** 5 chests at a boss wave are accepted, a 6th is refused.
  - **Dev runs** (`DevToolsFlag` overridden on) skip every limit but not idempotency or the device key.
  - **Timing:**
    - A claim for a run that `ended` up to 24 hours ago succeeds; later → `RUN_NOT_ACTIVE`.
    - Any claim for an **abandoned** run (from another device or expiry) → `RUN_NOT_ACTIVE`, even a minute later.
    - For an ended run, the limits use `ended_at − started_at`: a run that ended at wave 3 can't claim a chest at wave 10 a day later. A claim with a wave above the run's `survivedWaves` → `CLAIM_REFUSED`.
    - Another account's run → `RUN_NOT_ACTIVE`.
  - 300 per minute per account.
- [X] T031 [US2] Implement `server/src/runs/claims.service.ts` and `review-flags.service.ts` to pass T030, using the shared `loot.rules`, `rng` and `runLimits` and creating items with `createItem({ id: randomUUID(), ... })`. Every transaction that changes the player state increases `player_states.version` by 1 (T069).
- [X] T032 [US2] Write failing tests:
  - **`server/test/runEnd.spec.ts`:**
    - **Death and victory:** grants exactly today's `applyRunOutcome`: `recordHighestWave`, kill gold, `heroXpForRun`, `computePassivePointsReward`, the next-stage unlock on victory, then `evaluateUnlocks`; when a stage was unlocked, `selectedStageId` becomes the newly unlocked stage that comes last in stage order (spec Clarifications). `RunResultDto` has the levels before and after, the newly unlocked ids, and `loot` totalling the run's claims.
    - **Surrender:** kill gold plus `heroXpForRun(wave, false)` only.
    - **Caps:** `killGold` above `maxKillGold` → capped plus a flag. Victory with `survivedWaves < waveCount`, or `elapsed < minMsForVictory`, or a death whose `survivedWaves` isn't reachable in the elapsed time → `capped: true`, `survivedWaves` cut to the most waves the time allows (and to `waveCount`), outcome treated as `death` (no victory unlock or bonus), rewards computed on the capped values, plus a flag.
    - **Dev runs** (flag overridden on): victory at wave 1 is granted as a victory.
    - Another device key → `409 RUN_OTHER_DEVICE`.
    - Claims already granted with a wave above the (capped) `survivedWaves` → a `review_flags` row (`end_rule`); nothing is taken back.
    - A repeat with the same `requestId` → the stored result; ending a non-active run → `RUN_NOT_ACTIVE`.
    - `assertLedgerBalanced` after every case.
  - **`server/test-pg/runConcurrency.spec.ts`:** a claim racing an end report for the same run (both counted exactly once); two parallel starts (exactly one active run).
- [X] T033 [US2] Implement the end flow in `runs.service.ts` to pass T032, using `@/data/rewards.rules` and `@/data/stages.rules`. Every transaction that changes the player state increases `player_states.version` by 1 (T069).
- [X] T034 [US2] (lock) Write lock tests for feature 005's loot lists before the run rework:
  - `tests/unit/components/PauseOverlay.spec.ts`, `ResumeRunModal.spec.ts` and `RunItemsList.spec.ts` still list the items from `state.activeRun.collectedLoot` (feature 005 FR-011/FR-013 list items only; the resume dialog also shows the wave and kill gold).
  - `RunResultModal.spec.ts` lists the run's loot.

  They pass now and must keep passing through T036–T040, except that `RunResultModal` switches to `RunResultDto.loot` in T040 (update that one case there, with the reason).
- [X] T035 [US2] Write failing client tests:
  - `tests/unit/game/runSeeding.spec.ts`: `RunScene` builds `createRunRandom(seed)` from `cmd:start-run.seed`, and resume restores `snapshot.rngState`.
  - `tests/unit/ci/mathRandomAllowlist.spec.ts`:
    - Scans `src/game/**` for `Math.random` and Phaser's random helpers (`Phaser.Math.Between`, `Phaser.Math.FloatBetween`, `Phaser.Math.RND`, `.RND.`). It fails on any such line that doesn't end with `// visual-only random` or `// dev-only random`. This covers mixed files like `GearDropSystem.ts` (spill offsets are visual) and `RunScene.ts` (dev-only debug positions around lines 1200–1207).
    - Fails on **any** `Math.random` in `src/data/**`.
- [X] T036 [US2] Seed the run (R3):
  - `RunScene` builds the `RunRandom` from `cmd:start-run.seed` and passes the streams into `SpawnDirector`, `CombatSystem`, `LevelUpDirector`, `SpecialSkillSystem`, the attack classes and `GearDropSystem` (drop chance), as constructor or `begin` parameters (allocation-free in hot paths). Replace every result-affecting `Math.random`; mark the visual and dev-only ones.
  - `MidRunSnapshot` gains `rngState`, `nextGearDropIndex`, `nextEliteDropIndex` and `nextChestIndex`; resume restores them.
  - Add `seed: string` to `cmd:start-run` in `src/types/events.ts`, carry it through `PhaserBridge.startRun` (`src/game/PhaserBridge.ts`, around lines 150–180, which builds the scene data from a fixed field list) and the `RunSceneData` type, and extend `tests/unit/game/PhaserBridge.spec.ts`.
  - Update the system specs in `tests/unit/systems/` to pass a fixed-seed rng instead of stubbing `Math.random`.
  - T035 passes.
- [X] T037 [US2] Write failing tests for drop identity and claims in Phaser (R3, R6):
  - **`GearDropSystem.spec.ts`:**
    - The k-th regular drop uses `rollGearDrop(createRng(deriveSeed(seed, "gear:" + k)), false)` and the k-th elite drop uses `"elite:" + k` with `true`. The counters are separate.
    - Each drop stores `dropKind`, `dropIndex` and `wave`, and the snapshot keeps them.
  - **`BossDirector.spec.ts`:**
    - The k-th boss chest stores the wave the boss died in, and `chestIndex = k`. On opening, it rolls with `"chest:" + k` and that wave (not the wave at opening), and emits one `chest` claim.
    - Its spilled items get `dropKind: "chestSpill"`, land, are then pulled to the hero automatically (no pickup radius needed), and emit **no** claim.
  - **`tests/unit/util/hydrateRunLoot.spec.ts`:**
    - Restoring a snapshot keeps every drop's and chest's identity: `spawnDropFromSave` and `spawnChest` get the kind, index and wave.
    - A restored regular or elite drop emits the same claim when picked up.
    - A restored `chestSpill` drop is pulled automatically and emits no claim.
    - A restored unopened chest emits its claim when opened.
  - **`RunLootLedger.spec.ts` / `VictoryCollector.spec.ts`:** `run:loot-collected` carries `{ claims, items, gold, diamonds, snapshot }`, including the victory force-credit. The `collectedLoot` record still accumulates the display copy (005 lists).
  - **Util specs** in `tests/unit/util/` for `src/game/util/createLootCollectedHandler.ts`, `buildRunRewards.ts` and `buildHeartbeatSnapshot.ts`: the new fields and the claim list.
- [X] T038 [US2] Implement T037:
  - Change `run:loot-collected` in `src/types/events.ts` to `{ claims: RunClaim[]; items: Item[]; gold: number; diamonds: number; snapshot: MidRunSnapshot; debugItems?: { baseId: string; rarity: Rarity }[] }` (`debugItems` only in DEV), and update its doc comment (I1–I3 still hold; chest spills are visual).
  - `GearLootSnapshot` gains `dropKind`, `dropIndex` and `wave`; `ChestLootSnapshot` gains `chestIndex` and `wave` (in `src/types/save.ts`).
  - Update:
    - `GearDropSystem`: `spawnDropFromSave` takes the identity.
    - `BossDirector`: chest wave stored at drop; `spawnChest` takes the identity; the whole-chest claim on opening; spills pulled automatically.
    - The entities `src/game/entities/GearDrop.ts` and `src/game/entities/Chest.ts` (the identity fields).
    - `LootSystem` (if it still exists), `VictoryCollector`, `RunLootLedger`.
    - `src/game/util/hydrateRunLoot.ts`, `createLootCollectedHandler.ts`, `buildRunRewards.ts`, `buildHeartbeatSnapshot.ts`.
  - `collectedLoot` stays.
- [X] T039 [US2] Write failing tests in `tests/unit/composables/useRunSync.spec.ts` (research R6, user decision on the end report):
  - **Start:**
    - `startRun()` first waits for pending select intents (swipe a hero, tap Start → the run is on the hero shown), then sends any pending end report or claims of an earlier record. If those can't be sent, the start is refused with the connection message and no `POST /runs`.
    - It calls `POST /runs` (`dev: true` only when `import.meta.env.DEV`) and applies `StartRunResponse.state`.
    - It emits `cmd:start-run` with the seed only **after one tick** (the `cmd:sync-loadout` from the state change comes first).
    - It writes `ActiveRunRecordV1 { version: 1, accountId, runId, seed, status: "running", snapshot, pendingClaims: [], confirmedClaimKeys: [], pendingEnd: null }` and sets `state.activeRun`.
  - **Claims:**
    - Each claim is appended to `pendingClaims` and persisted **before** its request, then sent (up to 6 in flight).
    - A success moves the key to `confirmedClaimKeys` and merges the response, but never when `repeat: true` or the key was already confirmed; items are de-duplicated by id.
    - `409 CLAIM_REFUSED` drops the claim with no retry and no `cmd:connection-lost`.
    - `RUN_NOT_ACTIVE` or `RUN_OTHER_DEVICE` while running → the "ended on another device" teardown.
    - `429` keeps it pending and retries after `Retry-After`, with no `cmd:connection-lost`.
    - A network failure keeps it pending and triggers the connection-lost flow.
  - **Heartbeat:** `run:heartbeat` writes the snapshot to the record.
  - **End:**
    - `run:ended` sets the record to `status: "ending"` with `pendingEnd` (a fixed `requestId`) synchronously.
    - It then waits for pending claims for at most 3 seconds and calls `endRun` with `{ requestId, outcome, survivedWaves, killGold }`. The pause menu's Surrender (`victory: false`) is reported as `death`.
    - On success it publishes `lastRunResult` from `RunResultDto` (including `loot`) and deletes the record once nothing is pending.
  - **End report not delivered:**
    - `lastRunResult` is in a "saving" state. After 15 seconds of failures, the game returns to the lobby with the fallback message, and keeps retrying with the **same** `requestId` on reconnect, on visibility return and at launch (`installRunSync` reads an `ending` record).
    - Success later applies the state with the "saved" message. `RUN_NOT_ACTIVE` drops it with the "expired" message.
    - An `ending` record is **never** offered for resume.
  - **Resume:** `resumeRun` first; `RUN_NOT_RESUMABLE` → delete the record and show the reason. The resume dialog's Surrender → `endRun({ outcome: "surrender" })`. Pending claims of a resumed record are re-sent, and confirmed ones are not merged again.
  - **Restart:** `restartRun()` (the pause menu's Restart) waits for claims, calls `abandonRun`, starts a new run with a new `requestId`, and emits `cmd:start-run` with the new seed.
  - **Ended elsewhere:** a claim, ping or end answered `RUN_NOT_ACTIVE` while the run is still running emits `cmd:return-to-lobby` (no `run:ended`, no grant), deletes the record, and shows "This run was ended on another device."
  - **Account switch mid-run:** best effort, with the old session, send the pending claims, then `abandonRun`; then the record is deleted.
  - **Nothing pending is dropped:** before a record is deleted on a refused resume, its pending claims are sent first. At launch, a `running` record's pending claims are sent even if the player doesn't resume. The resume dialog's Surrender waits for them before `endRun`.
  - **Debug loot:** `debugItems` go to `useDevTools().claimDebugItem` (DEV only).
  - **Another account:** a record with another `accountId` is ignored and deleted.
  - **Validator:** `tests/unit/persistence/activeRunRecord.spec.ts` checks that an invalid record is deleted, and that `status` and the pending fields round-trip.
- [X] T040 [US2] Implement `src/composables/useRunSync.ts` (with `installRunSync()` from `App.tsx`, cleaned up on unmount) and the `ActiveRunRecordV1` functions in `usePersistence.ts`, to pass T039:
  - Replace the write handlers in `useGameplaySync.ts`. It keeps only `cmd:sync-loadout` and `lastRunResult`, or merges into `useRunSync`; choose one, update the imports, and rewrite `tests/unit/composables/useGameplaySync.spec.ts` accordingly (reason: "run writes are server-owned").
  - Remove the internal run-side functions left in `useGameState` by T024 (including `addCurrency`). `state.activeRun` is loaded from the current account's running record at state load.
  - Update, test first:
    - `PauseOverlay.tsx`: Restart → `restartRun()`. Remove the `cmd:restart-run` event and `buildRestartRunData` if nothing else uses them, with their tests and the reason.
    - `ResumeRunModal.tsx`, `HomeView.tsx` (start flow; no resume offer for `ending` records).
    - `RunResultModal.tsx`: the "Saving your results…" state, then server numbers and `RunResultDto.loot`; `capped` → "This run couldn't be fully verified."
  - T034's lock tests keep passing (apart from the stated `RunResultModal` change).

**Checkpoint**: Stories 1 and 2 work end to end with a server.

---

## Phase 5: User Story 3 - Needs a connection and handles losing it (P1)

**Goal**: Connection gate, reconnect pause during runs, lobby actions blocked offline.

**Independent Test**: spec.md Story 3 (quickstart scenario 6).

- [X] T041 [US3] Write failing tests:
  - **`tests/unit/components/ConnectionRequiredScreen.spec.ts`:**
    - Offline vs. server-unavailable wording; Retry calls `useConnection.retry()` and `refresh()`; the loading variant.
    - The no-server-configured variant ("This version can't connect to the game server.", no Retry).
    - The guest-limit variant ("Couldn't create your account right now. Try again in a few minutes.", Retry).
  - **`tests/unit/components/AppAuthLayers.spec.ts`:** the gate shows until auth is ready and `useGameState.isReady`, then the lobby.
  - **`tests/unit/components/ReconnectingOverlay.spec.ts`:** no unpause control.
  - **`tests/unit/game/RunScenePauseReasons.spec.ts`:**
    - The scene runs only with no pause reason set (`player`, `levelUp`, `connection`).
    - `cmd:connection-lost` sets `connection`. `cmd:resume` from Esc or the pause menu is **ignored** while `connection` is set.
    - Picking a level-up card while `connection` is set clears `levelUp` but the scene stays paused.
    - `cmd:connection-restored` clears `connection`, but the scene stays paused while a level-up offer is open or the player paused.
    - `LevelUpDirector` no longer calls `scene.pause()`/`resume()` directly.
  - **In `useRunSync.spec.ts`:**
    - A 15-second ping while running and not paused by the player.
    - A failed ping or claim, or `useConnection` leaving `online`, emits `cmd:connection-lost` within 1 second.
    - Recovery probes `GET /health` with backoff (2, 4, 8 seconds, then 15), never `ping`. On success it resends pending claims, then emits `cmd:connection-restored`.
  - **In `usePlayerActions.spec.ts`:** actions are refused locally with the connection message while not online, and `refresh()` runs after reconnect.
- [X] T042 [US3] Implement T041:
  - `src/components/meta/ConnectionRequiredScreen.tsx`, `src/components/game/ReconnectingOverlay.tsx`, and the gate in `App.tsx`.
  - Add `cmd:connection-lost` / `cmd:connection-restored` to `BridgeEventMap`.
  - A small pause-reason controller in `RunScene` (set or clear a reason; the scene pauses or resumes on transitions). `LevelUpDirector` and the `cmd:pause`/`cmd:resume` handlers use it. Listeners are cleaned up in `shutdown`.
  - Ping, `/health` probing and recovery in `useRunSync.ts`; the offline guard in `usePlayerActions.ts`.
  - New texts in `src/data/playerMessages.ts`.

**Checkpoint**: Story 3's independent test passes (quickstart scenario 6).

---

## Phase 6: User Story 4 - Every player has an account (P2)

**Goal**: Automatic guest creation, no welcome screen, session-ended flow, `hasProgress`-based warning, guest reminder.

**Independent Test**: spec.md Story 4 (quickstart scenarios 1 and 8).

- [X] T043 [US4] Write failing server tests in `server/test/hasProgress.spec.ts`: `GET /auth/me` and `TokenPairResponse.account` include `hasProgress`, with the same value as `PlayerStateDto.hasProgress` (from T015/T021). It's false for a new guest, still false after only starting a run, and true after the first ledger change other than `account_created` (any action, claim or end).
- [X] T044 [US4] Implement T043: `hasProgress` in the 006 account mapping (`server/src/auth/auth.controller.ts`, `auth.service.ts`), read from `player_states.progressed_at`.
- [X] T045 [US4] Write failing client tests in `tests/unit/composables/useAuth.spec.ts`, `tests/unit/persistence/authStorage.spec.ts` and the component specs:
  - **Automatic guest:**
    - `installAuth` with no session and online creates a guest automatically (single flight, storage re-check); offline creates nothing.
    - After signing out of an email account, and after deleting any account, a new guest is created the same way.
    - A `429` on automatic creation shows the guest-limit variant of `ConnectionRequiredScreen`.
  - **`endedReason: "expired"`** for an email account shows `SessionEndedScreen` (Sign in again / Continue as a new guest) instead of an automatic guest.
  - **Session ended during a run:** the run pauses (`cmd:connection-lost`) and the sign-in screen shows. Signing back in to the same account emits `cmd:connection-restored`. Choosing another account or a new guest triggers the T039 account-switch path (best-effort abandon, record deleted) and returns to the lobby.
  - **FR-019a:**
    - The decision uses the newest `hasProgress` from `useGameState.state.hasProgress` (falling back to the account's value), and treats an unknown value as `true`.
    - The "guest will be lost" warning is skipped only for a known `false` (the guest is still deleted in the background), and shown with the progress text otherwise.
    - A guest that just finished a run (state `hasProgress: true`, account still `false`) gets the warning.
  - **`normalizeAccount`** keeps `hasProgress` (missing → `true`).
  - **`GuestReminder`** is shown once after the first victory for a guest with progress, sets `guestReminderSeen`, and never shows for email accounts.
  - **`AccountView` texts** per contracts/client-state.md (no no-account notice; the new guest notice).
  - **`HomeView.spec.ts`:** no `welcomeSeen` gating.
  - Delete `tests/unit/components/WelcomeScreen.spec.ts`, with the reason "welcome screen removed (FR-019)".
- [X] T046 [US4] Implement T045:
  - Session-ended handling during a run, in `useRunSync.ts` / `useAuth.ts`.
  - `useAuth.ts`: automatic guest, including after sign-out and deletion, and the 429 handling; the FR-019a decision from the newest `hasProgress`.
  - `usePersistence.ts`: `normalizeAccount` keeps `hasProgress`; `welcomeSeen` removed from `AuthRecordV1` and ignored when present; `guestReminderSeen` added, with default `false`.
  - New `SessionEndedScreen.tsx` and `GuestReminder.tsx`. Delete `WelcomeScreen.tsx`, and its z-index token if unused.
  - Remove the `welcomeSeen` check from `HomeView.tsx` (around line 53).
  - `AccountView.tsx` texts in `src/data/authMessages.ts`; `App.tsx` layers.

**Checkpoint**: Story 4's independent test passes (quickstart scenarios 1 and 8).

---

## Phase 7: User Story 5 - One account on more than one device (P2)

**Goal**: One active device while a run is going (view-only lobby elsewhere with Abandon run), a synced lobby, and a clean end on the original device.

**Independent Test**: spec.md Story 5 (quickstart scenario 3).

- [X] T047 [US5] Write failing tests:
  - **`tests/unit/components/RunActiveElsewhereDialog.spec.ts`:** Cancel / Abandon, both texts ("in progress on another device" vs. "A run you started earlier on this device can't be resumed."), and the warning that loot from that run which hasn't been saved yet will be lost.
  - **In `useRunSync.spec.ts`:**
    - `startRun` on `RUN_ACTIVE { sameDevice: false }`, or on `{ sameDevice: true }` with no usable local record, opens the dialog.
    - Abandon → `abandonRun`, then a retried start with a new `requestId`. Cancel → nothing.
  - **Lobby refresh (Story 1 AC 4):** the lobby refreshes state on `visibilitychange`/`focus` and when navigating back to the Home view, so changes from another device appear within 5 seconds of the lobby appearing.
- [X] T048 [US5] Implement T047: `src/components/meta/RunActiveElsewhereDialog.tsx`, the `useRunSync.ts` handling, and the lobby refresh. The refresh lives in one place (`HomeView.tsx` activation plus a `visibilitychange`/`focus` listener in `App.tsx`), cleaned up on unmount. The "ended on another device" teardown from T039 (`cmd:return-to-lobby`) is reused, not duplicated.

- [X] T081 [US5] Write failing server tests (user decisions 2026-10-18, FR-014b, R17) in `server/test/playerActions.spec.ts` (it already has `DEVICE_KEY` and `OTHER_DEVICE_KEY`): with an active run started under device key A, each of the 8 `POST /player/actions` (equip, unequip, selectHero, selectStage, selectDifficulty, unlockSkillNode, upgradeItem, dismantleItem) from device key B, and with no `X-Device-Key`, is refused `409 RUN_ACTIVE { runId, sameDevice: false }` and changes nothing (state, `version`, ledger); the same actions from A still work (and `ITEM_IN_RUN` still applies to the run's items); after the run ends, is abandoned or expires, B's actions work; a repeated stored `requestId` from B still returns the stored result; abandon from B still works. Also, in `server/test/runEnd.spec.ts` (next to the existing `RUN_NOT_ACTIVE` end tests): `POST /runs/:id/end` on an abandoned run answers `409 RUN_NOT_ACTIVE` with `details: { reason: "abandoned" }`, on an expired one `reason: "expired"`; an end report with a different `requestId` on a run that already ended `victory` answers `reason: "victory"` while the same `requestId` still returns the stored result; with no matching run row, no `reason` (the tests may reference the `RUN_NOT_ACTIVE` detail type before T082 adds it). Also: an action from B that would fail its own checks too (not enough diamonds, unknown item) gets `RUN_ACTIVE`, proving the device check runs first.
- [X] T082 [US5] Implement T081: move `RunEndReason` from `server/src/db/schema.ts` to `src/types/api.ts` as `RunEndOutcome | "abandoned" | "expired"` (the server imports it through `@/types`), add `RUN_NOT_ACTIVE: { reason?: RunEndReason }` to `ApiErrorDetailsByCode` and update its comment (~110); the `RUN_NOT_ACTIVE` `reason` details set only by `finish()`'s not-active branch, where the run row is already loaded (absent when no row matches); and the device check at the top of the `work` closure in `ActionsService.execute` (using the locked transaction `tx`; not a Nest guard, which can't run there), checked first inside the action's idempotency work closure (after the stored-repeat lookup, so a stored `requestId` still returns its result; refusals are not stored). Report any contract wording gap to the coordinator instead of editing `contracts/`.
- [X] T083 [US5] Write failing client tests (FR-014b, FR-014c, R17). Grep the tests for `sameDevice: false` and update every fixture whose intent changes (Principle III: state the reason in the test).
  - **Refusal kind:** add `{ ok: false, kind: "run-elsewhere", message }` to `ActionFailure` (`usePlayerActions.ts`) and `"run-elsewhere"` to `ActionErrorKind` (`playerMessages.ts`), with the accepted `RUN_ELSEWHERE` text; the server code `RUN_ACTIVE` on an action maps to the same text. `useRunSync`'s start gets a `"run-elsewhere"` `RunStartFailureKind` with the same text.
  - **`usePlayerActions.spec.ts`:** every action is refused locally (no request) while `sameDevice` is false; a locally refused equip or select applies no optimistic change and leaves no pending intent; a server `409 RUN_ACTIVE` on `runAction` and on the selection chain (`runSelectionChain`) shows the same text and calls `refresh()`. **Order of local checks** (R17): the view-only check comes first in every entry point, before any shortcut, then not ready → offline → item in run (FR-010a). The view-only check also comes first in `useEnhancement.upgradeItem`/`dismantleItem` (before their own not-found and max-level refusals), `usePassiveSkillTree.unlockNode` (before its check, which runs against the browsed hero's tree after c2) and `useStageManager.selectStage`. The view-only refusal sets the action's scope notice (`setNotice(scope, RUN_ELSEWHERE)`, like the offline refusal), so callers that ignore the result still show it: test that the equipment, stage and skills notices show it. Cases: `unequip` on an empty slot while view-only is refused with `RUN_ELSEWHERE` (not `{ ok: true }`); `equip`, `upgradeItem`, `dismantleItem` of a run item while view-only answer `RUN_ELSEWHERE`. Tests whose `sameDevice: false` fixtures expect `ITEM_IN_RUN` from an action switch to `sameDevice: true` (the action now answers `RUN_ELSEWHERE` first): `usePlayerActions.spec.ts`, `useEquipWithTransfer.spec.ts`, `useGameState.spec.ts`, `CharacterView.spec.ts` (~158–170, which goes through `requestEquip`). UI tests of the greyed-out tile and its bubble (`InventoryGrid.spec.ts`, `EnhancementView.spec.ts` disabled buttons) keep `sameDevice: false`. The view-only flag is `useGameState().runElsewhere` (R17); test it in `useGameState.spec.ts`.
  - **`useRunSync.spec.ts`:** `startRun()` is refused locally with `"run-elsewhere"` while `sameDevice` is false; `RUN_ACTIVE { sameDevice: false }` on start, and on the retried start inside `abandonActiveRunAndStart`, refreshes and opens no dialog; `sameDevice: true` without a usable record still opens `RunActiveElsewhereDialog`. The existing abandon-and-start tests that use `sameDevice: false` (~426–574) move to `sameDevice: true` or are replaced by these cases. `abandonOtherDeviceRun()`: success applies the returned state (notice gone); `RUN_NOT_ACTIVE` counts as already gone (refresh); offline is refused locally with the connection text; a connection or rate-limit failure shows its existing text; any other failure shows "Couldn't abandon the run. Try again."; an account change while in flight drops the answer.
  - **`RunActiveElsewhereDialog.spec.ts`:** only the same-device variant stays; the "another device" text cases are removed, with the reason in the spec (FR-014b replaced them with the notice).
  - **`RunElsewhereNotice.spec.ts`:** shows only while `activeRunRef.sameDevice` is false; "Abandon run" opens the confirmation with the accepted text; confirming calls `abandonOtherDeviceRun()`; Cancel does nothing; a failure shows the message and keeps the notice.
  - **`HomeView.spec.ts`:** a `"run-elsewhere"` start outcome shows its text as the start error. The test "does not show the run-active refusal as a start error" (~314–329, `sameDevice: false`) is replaced, because a run on another device now has its own text; the `run-active` (`sameDevice: true`) case keeps showing only the dialog.
  - **`HeroSelectCarousel.spec.ts`, `StageCarousel.spec.ts`:** while view-only, tapping or swiping moves the carousel and sends no selection; when `activeRunRef` clears (lobby usable), the carousel returns to the server's hero/stage. While view-only, browsing is silent: no request and no notice, the banner is the only notice (user decision 2026-10-18). Outside view-only, every **local** selection refusal (offline, not ready, stale) snaps back to the server's hero/stage: `goToIndex` awaits the outcome. A refusal answered on the spot (`offline`, `not-ready`) that leaves the hero strip on the index it started from also clears `isAnimating` itself, because no `transitionend` follows (test: refused tap, no `transitionend`, connection back, next tap is sent); server and stale refusals (that request reached the server) stay with the `transitionend` path. There is no superseded-intent guard: within one account all callers of a selection chain get the same outcome in the same tick, and a new chain can only start after the earlier one resolved, so a tap-order guard could not change behaviour (Principle VI). `busy` is not a selection refusal kind (only `runAction` returns it). `StageCarousel` gets a watch on the view-only flag for the return when usable (its current watch is only `[isReady, selectedStage]`). The server-refusal snap-back already works (`finishSelectionIntent({ restore: true })`): add it as a lock test, marked "(lock)". Settling on a locked stage (`useStageManager.selectStage` returns `null`) is not a refusal and doesn't snap back.
  - **Displayed hero (R17):** `useGameState.spec.ts`: `shownHeroId` falls back to `state.selectedHeroId`; `displayedHeroId` resets when `activeRunRef` clears and on `clearState()`; it is never sent. `HeroSelectCarousel.spec.ts`: while view-only, browsing sets `displayedHeroId` and sends nothing. `CharacterView.spec.ts`, `CharacterStatsPanel`/`useCharacterStats.spec.ts`, `EnhancementView.spec.ts`, `HeroEnvironment` (or its existing spec): they show the browsed hero, its gear and its stats while view-only; `HeroSelectCarousel.spec.ts`: a remount on Home starts on the browsed hero, and the strip returns to the server's hero when view-only ends. `useEquipWithTransfer.spec.ts`: while view-only, `requestEquip` refuses with `RUN_ELSEWHERE` for every item and opens no transfer prompt. New `PaperDollView.spec.ts`: the browsed hero's slots and theme while view-only. `InventoryGrid.spec.ts`: the "equipped by another hero" set follows `shownHeroId`. `usePassiveSkillTree.spec.ts` (or `CharacterUpgradesView.spec.ts`): the skill tree shows the browsed hero while view-only. `useRunSync.spec.ts`: run start and the loadout use `state.selectedHeroId`, never the displayed hero.
  - **Run's items on the view-only device:** the greyed-out tile and its FR-010a bubble on tap stay (`InventoryGrid.spec.ts`); every action shows `RUN_ELSEWHERE`.
  - **Resume after an abandon elsewhere (`useRunSync.spec.ts` or the `ResumeRunModal` spec):** `RUN_NOT_RESUMABLE { reason: "abandoned" }` shows "This run was ended on another device.".
  - **Ending record abandoned elsewhere (`useRunSync.spec.ts`):** an `ending` record whose end report gets `RUN_NOT_ACTIVE { reason: "abandoned" }` drops it with "This run was ended on another device."; `reason: "victory"`/`"death"`/`"surrender"` drops it with "Your last run's results were saved."; `reason: "expired"` (or no reason) keeps the expired text.
  - **New `tests/unit/components/AppRunElsewhere.spec.ts`:** the notice is mounted once in `App.tsx`, shows above every lobby view (Home, Character, Enhancement, skill tree, AccountView), not during a run or over the connection gate, and sign-out and the account screen stay usable.
  - **`useLobbyRefresh.spec.ts`:** a refresh every 15 s on a fixed interval while the lobby is visible; none while hidden, offline, not loaded or in a run; the interval stops on dispose.
- [X] T084 [US5] Implement T083, in five implementer runs (one batch, in order: a, b, c, c2, d). Each run makes its own T083 tests green and must not break any test that passed before it; the other runs' new T083 tests may stay red until their run (the full unit gate is green after run d). Test ownership: (a) `usePlayerActions`, `useEquipWithTransfer`, `useEnhancement`, `usePassiveSkillTree` unlock, `useStageManager`, `useRunSync` start/abandon, `HomeView`, `RunActiveElsewhereDialog`, `useGameState.runElsewhere`; (b) `RunElsewhereNotice`, `AppRunElsewhere`; (c) carousels, ending-record and resume messages; (c2) displayed hero (`useGameState` shown hero, `CharacterView`, `CharacterStatsPanel`/`useCharacterStats`, `PaperDollView`, `InventoryGrid`, `EnhancementView`, `HeroEnvironment`, skill tree display); (d) `useLobbyRefresh`.
  - (a) The view-only flag `runElsewhere` in `useGameState.ts`, and the refusals: `usePlayerActions.ts` (the view-only check first in every entry point, before `unequip`'s empty-slot shortcut and `equip`'s `findItem`; the lock checks at ~377 and ~416–423 move behind the ready and offline checks), `useEquipWithTransfer.ts` (refuse before opening the transfer prompt), `useEnhancement.ts`, `usePassiveSkillTree.ts` (`unlockNode`), `useStageManager.ts` (`selectStage`); the refusal sets the scope notice; `equip`'s `findItem` moves behind the ready and offline checks too, `useRunSync.ts` (`"run-elsewhere"`, `abandonOtherDeviceRun()` reusing the T048 abandon path; remove `RunActiveElsewhereDialog`'s now-unused "another device" variant: `RUN_ACTIVE_TEXTS.otherDevice`, the `sameDevice` prop, `RunActiveChoice.sameDevice`), `playerMessages.ts`, `HomeView.tsx`.
  - (b) `src/components/meta/RunElsewhereNotice.tsx` (a banner with Emotion object styles; texts in `playerMessages.ts`) and `App.tsx`: mounted when `!inRun && !gateShown`, above `AccountView` and below `SessionEndedScreen`; it pushes the content down rather than covering it, through one shared top offset: a CSS variable set on the root to the banner's measured height (`ResizeObserver`, since the text wraps on narrow phones) while the notice shows, applied to `shellLayerStyle` in `App.tsx` and to `AccountView`'s fixed root. The banner takes over `env(safe-area-inset-top)` (its own top padding), and the pushed-down layers drop their top safe-area padding while it shows, so there's no double gap. New z-index token `runElsewhere: 43` in `src/styles/tokens.ts` (between `account: 42` and `sessionEnded: 47`); the banner's confirmation dialog uses a token above it (`runElsewhereConfirm: 44`). Abandon is disabled while its request is in flight (FR-028). `AppRunElsewhere.spec.ts` asserts the offset is set only while the notice shows. `FreshStartNotice` and `GuestReminder` use a new token `startNotice: 45` above the banner, and `gate` moved to 46 (user decision 2026-10-18).
  - (c) `HeroSelectCarousel.tsx` and `StageCarousel.tsx`: free movement without selection while view-only, return to the server's choice when usable, snap-back after a local refusal; and the abandoned-ending-record message in `useRunSync.ts` (reuse `RUN_MESSAGES.endedElsewhere`, `RUN_MESSAGES.resultsSaved` and `RUN_MESSAGES.resultsExpired` from `src/data/runMessages.ts`; no new text; `refresh()` after dropping the record), and the resume `RUN_NOT_RESUMABLE { reason: "abandoned" }` mapped to `RUN_MESSAGES.endedElsewhere` by setting `NOT_RESUMABLE_MESSAGES.abandoned` to it in `runMessages.ts` (no special case; the dead "That run was abandoned." text goes). Accepted: a resume answered `abandoned` with no matching run row (for example after a dev reset) also shows it.
  - (c2) The displayed hero: `useGameState.ts` (`displayedHeroId`, `shownHeroId`, the resets), the hero carousel setting it while view-only, and exactly the display readers R17 lists switched to `shownHeroId` (incl. `useCharacterStats.ts`, `usePassiveSkillTree.ts` and the carousel's own initial index and watch); the action and run readers R17 lists keep `state.selectedHeroId`.
  - (d) The 15-second interval in `useLobbyRefresh.ts`; the comment in `cypress/support/server.ts` (~31–32) that says `/player` only uses the device key for `sameDevice`; and in `cypress/e2e/restart-weapon.cy.ts` the header (~6) and the "locked while the run is active" comment (~75–78), which must describe 007's restart (a new server run with the account's equipped weapon, which no other device can change during the run, so 001 FR-009 holds).
  - Use exactly the texts in contracts/client-state.md › "Run on another device"; report a missing text instead of inventing one.

**Checkpoint**: Story 5's independent test passes (quickstart scenario 3).

---

## Phase 8: User Story 6 - Existing players start fresh (P3)

**Goal**: A one-time notice and removal of the legacy local save.

**Independent Test**: spec.md Story 6 (quickstart scenario 7).

- [X] T049 [US6] Write failing tests: `tests/unit/components/FreshStartNotice.spec.ts` and `tests/unit/persistence/legacySave.spec.ts`. With `gem-survivor.save.v1` present, the notice shows; dismissing it deletes the key; with no key, no notice; the legacy data is never parsed into state or sent anywhere (assert no API call carries it).
- [X] T050 [US6] Implement T049:
  - `hasLegacySave()` / `deleteLegacySave()` in `usePersistence.ts`. `deleteLegacySave` also removes the old `gem-survivor.hero` key.
  - The `gem-survivor.hero` key is also deleted at every launch (nothing reads it after T024).
  - `src/components/meta/FreshStartNotice.tsx`, shown from `App.tsx` above the lobby, with texts in `src/data/playerMessages.ts`.

**Checkpoint**: Story 6's independent test passes (quickstart scenario 7).

---

## Phase 9: Development tools, E2E and CI

**Purpose**: FR-026 and moving the Cypress suite onto a real server (R13, R14).

- [X] T051 Write failing tests in `server/test/devTools.spec.ts`, using `AppModule.forRoot` configs with and without dev tools:
  - **With `DEV_TOOLS=1` and `NODE_ENV=test`:**
    - `/dev/player/grant` writes ledger rows with `reason 'dev'`.
    - `/dev/player/reset` returns the starting state by writing reversing `dev` ledger entries (`item_change 'removed'` per item) and deleting the items, runs and claims. It never deletes or updates ledger rows, and `assertLedgerBalanced` holds afterwards.
    - `/dev/runs/:id/claim-debug-item` grants the given item.
  - **Without `DEV_TOOLS`, or with `NODE_ENV` unset or `production`:** `/dev/*` → 404, and `dev: true` → 400.
  - `server/test/config.spec.ts`: `DEV_TOOLS=1` or `RATE_LIMIT_PROFILE=test` with `NODE_ENV` not in `{development, test}` (including unset) stops startup.
- [X] T052 Implement `server/src/dev/` (`dev.module.ts`, `dev.controller.ts`), added by `AppModule.forRoot` only when `DevToolsFlag` is true (T029), plus the config check in `server/src/config/config.ts` and `server/.env.example` (`DEV_TOOLS=`, with a comment). Grant and reset increase `player_states.version` by 1 (T069).
- [X] T053 [P] Client dev wiring (R13):
  - `devGrant`, `devReset` and `devClaimDebugItem` in `src/api/runs.ts`.
  - `src/composables/useDevTools.ts` (DEV only): `grant`, `reset`, `claimDebugItem`, applying the returned state. `EnhancementView`'s dev buttons are re-added and call `useDevTools().grant` (components never import `@/api`; gated by `import.meta.env.DEV`).
  - `src/game/scenes/RunScene.ts` `cmd:debug-spawn-loot` handler (around lines 681–692): debug drops with an explicit item go into `run:loot-collected.debugItems`.
  - `cmd:debug-spawn-loot`: a chest gets the next chest index at the current wave, and a gear drop without an item gets the next regular index. Both are claimed normally (the run is a dev run). A drop with an explicit `item` is claimed through `devClaimDebugItem`. Batch 7c review: today `GearDropSystem.spawnDropAt` (called from `RunScene`'s debug handler) makes every debug drop a `gear` drop and uses up the next regular index, even with an explicit `item`, so picking it up sends a `gear:k` claim. Fix it here: an explicit-item drop gets its own identity kind, sends no `gear` claim and doesn't advance the regular counter. Test it in `GearDropSystem.spec.ts`.
  - `cmd:debug-trigger-victory` keeps working, since dev runs skip the victory rules.
  - Tests: `tests/unit/api/runs.spec.ts`, `EnhancementView.spec.ts`, `tests/unit/systems/BossDirector.spec.ts` (debug chest index).
- [X] T054 [P] Update `.github/workflows/ci.yml` `e2e` job:
  - A `postgres:17-alpine` service.
  - `npm --prefix server ci && npm --prefix server run build`.
  - Start `node dist/main.js` in the background, with:
    - `DATABASE_URL`;
    - `JWT_ACCESS_SECRET` (a random CI-only value made in the job);
    - `DEV_TOOLS=1`, `RATE_LIMIT_PROFILE=test` and `NODE_ENV=test`;
    - `ALLOWED_ORIGINS` including the Cypress origin, and `PUBLIC_BASE_URL`.
  - Wait for `/health` (60-second timeout), then `npm run test:e2e:ci`.
  - Update `tests/unit/ci/ciConfig.spec.ts` and `specs/002-ci-merge-gates/contracts/ci-checks.md` together, test first.
- [X] T055 Rewrite `cypress/support/storage.ts` and `cypress/support/e2e.ts`:
  - Remove `seedSave`, `buildSeedSave`, `readSave` and the welcome-seen global hook.
  - Add Cypress helpers (`cypress/support/server.ts`): `cy.newGuestSession()` creates a guest through `POST /auth/guest` and seeds its tokens, `cy.devGrant(...)`, `cy.devReset()`, `cy.playerState()`.
  - Keep `buildSeedRunSnapshot` and `buildSeedTokenSet`.
  - Resume helpers for `boss-resume`, `restart-weapon`, `run-end-flow` and `accounts`: `cy.seedDeviceKey()` (writes `gem-survivor.device.v1`), `cy.startServerRun({ stageId, difficulty, dev: true })` (`POST /runs` with that key), `cy.seedActiveRunRecord({ runId, seed, snapshot })`, and `cy.playerAction(action)` (for example to equip seeded weapons).
  - `npm run typecheck:cypress` green.
- [X] T056 Move the existing specs to the real server: `happy-path`, `hero-leveling`, `lobby-only`, `restart-weapon`, `run-end-flow`, `run-loot`, `special-cooldown`, `stage-lock`, `boss-resume`.
  - The runs are dev runs (the Vite dev server sets `import.meta.env.DEV`), so the debug commands work as before.
  - Assertions on local saves become assertions on `cy.playerState()`.
  - `run-loot` asserts the chest grant on opening and the automatic pull of spilled items.
  - Check each spec with at most 5 runs of that single spec file, each under a hard timeout (`perl -e 'alarm 120; exec @ARGV' npx cypress run --spec …`). A spec that is flaky in 2 of 5 runs is reported, not investigated further.
- [X] T057 Update `cypress/e2e/accounts.cy.ts`: an automatic guest on first launch (real server), sign-in/register/upgrade against the real server, the email-sending paths still stubbed with `cy.intercept` (no real email), the welcome-screen cases removed, and the `hasProgress` warning skip. When T056 and T057 are done, no spec imports `cypress/support/legacySave.ts` (the T055 compile shim) and it is deleted. Note: the UI register test was dropped because the register form is unreachable now that every device gets a guest (upgrade covers it; register is exercised through the API helper).
- [X] T058 [P] New E2E specs:
  - `cypress/e2e/connection.cy.ts`: the connection-required screen with the server stopped via an intercept forcing network errors; a mid-run `cmd:connection-lost` pause and recovery with queued claims granted once.
  - `cypress/e2e/multi-device.cy.ts` (also covers SC-001: two sessions of one account see identical `cy.playerState()` after changes; and device A's claim after B abandoned the run is refused): register an email account through the API and sign in twice to get two sessions; start a run through the API with device key A, then open the lobby in the UI as device B: the `RunElsewhereNotice` shows, an equip and Start run are refused (nothing changes on the server; `cy.playerAction` from B gets `409 RUN_ACTIVE`), abandon from the notice, B's lobby becomes usable, and device A's `POST /runs/:id/ping` returns `RUN_NOT_ACTIVE` (R17). B's `cy.playerAction` uses an explicit second `deviceKey`, so the test proves another key is refused, not only a missing one.
  - `cypress/e2e/fresh-start.cy.ts`: seed the legacy key, see the notice once.

**Checkpoint**: the Cypress suite is green against a real server in CI.

---

## Phase 10: Polish & Cross-Cutting

- [X] T059 [P] Docs (R16):
  - `CLAUDE.md` Core Rule 2 → "The server owns player state; Vue (`useGameState`) holds a copy filled from server responses; Phaser owns ephemeral run state."
  - Commands: E2E needs the server with `DEV_TOOLS=1`.
  - `plan.md` section 16.
  - `README.md` sections: shared rules (sync-shared), Railway root directory and watch paths, `DEV_TOOLS`, E2E.
  - `docs/vision.md` section 9 (007 is server-owned state, shipped; the whole-save draft is replaced).
  - `ARCHITECTURE.md` (lines around 35, 50, 68, 92, 94, 127–129, 144 and 164: `SaveFileV1`, local autosave, the hero `localStorage` mirror, "Vue owns meta state", the removed `meta:item-upgraded`/`meta:item-dismantled` events).
- [X] T060 Performance and robustness checks (SC-004, SC-005, SC-007), documented in `specs/007-server-owned-state/checklists/performance.md`:
  - **SC-004:** measure lobby action latency against a local server with 300 ms of added round-trip delay (Chrome DevTools throttling or a proxy): time from tap to state applied, over 50 actions. Report the 95th percentile.
  - **SC-005:** run `cypress/e2e/connection.cy.ts`'s cut-and-restore case 20 times in one spec run (a loop inside the test). Every run resumes, and every claim is granted once.
  - **SC-007:** compare the run FPS (`PerformanceOverlay`, the same stage and seed, 60 seconds) with and without claims and pings, in a desktop browser. Within 5% passes. The mid-range-phone measurement is done **by the user** on a real phone (user decision 2026-10-15). List it in the checklist as an open manual check.
  - Report the numbers. If a target fails, report it to the coordinator instead of changing scope.
- [X] T061 Final verification: the client gate, `npm run verify:server`, `npm --prefix server run test:pg`, `npm run typecheck:tests`, `npm run typecheck:cypress`, `npm run test:e2e:ci` (with the server running), and a walk through quickstart.md scenarios 1–8. Report each result.

---

## Dependencies & Execution Order

- **T001** (constitution amendment, coordinator) blocks everything.
- **Phase 1** (T002–T005, plus the review fixes T062–T063) → **Phase 2** (T006–T019) → stories.
- **US1** (T020–T027) blocks US2: US2 removes the temporary run-side functions T024 keeps.
- **US2** (T028–T040) blocks US3's run parts (T041–T042) and US5 (T047–T048).
- **T081–T084** (FR-014b, FR-014c) depend on T047–T048, T055 and T056; T058's `multi-device.cy.ts` depends on them.
- **US4** (T043–T046) depends on US2 (T039's account-switch path, `useRunSync.ts`, `RunsService`) and T027.
- **US6** (T049–T050) depends on T026.
- **Phase 9** depends on all stories, except that T051–T056 ran before T081–T084 (the US5 change of 2026-10-18); T057–T058 run after them. **Phase 10** is last.
- Within a phase: the test task before its implementation task. Tasks touching the same file run in order.

### Parallel opportunities

- Phase 1: T004 alongside T002/T003.
- Phase 2: T006, T009, T010, T016, T017, T018 and T019 touch different files and can be batched together. T007, T008 and T011 follow their tests.
- Phase 9: T053 and T054 are independent of each other. T058 depends on T081–T084 (its `multi-device.cy.ts`).

The coordinator runs batches one at a time, never in parallel (workflow rule); [P] only marks tasks that may share a batch.

## Implementation Strategy

- **MVP** = Phase 1 + Phase 2 + US1. Lobby play is server-owned, with runs still applied in memory only.
- Then US2 (the trust boundary for rewards), US3 (required for always-online to be usable), US4, US5 and US6. Then E2E and CI, and the docs.
- **Suggested batches** for the implementer:
  1. T002–T005
  2. T006–T011
  3. T012–T019
  4. T020–T022, plus the review fix T067
  5. T023–T027, plus the review fixes T068, T069 and T070
  6. T072, then T071, then T028–T034, then T073
  7. T074, then T035–T040
  8. T041–T042
  9. T043–T046
  10. T047–T050
  11. T051–T056, then T081–T084 (user decisions 2026-10-18), then T057–T058
  12. T059–T061

---

## Phase 11: Convergence

- [X] T085 Remove `AccountView.tsx`'s unreachable no-account branches (the "Create account" button and register form shown only while `status === "none"`, and any other UI only reachable with no account), or keep a branch with a comment saying how it is reached; update their tests, per FR-019 and Constitution VI (unrequested)
