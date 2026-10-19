# Implementation Plan: Server-Owned Player State

**Branch**: `007-server-owned-state` | **Date**: 2026-10-15 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/007-server-owned-state/spec.md`

## Summary

The server becomes the only source of truth for player state.

- **Server data:** state lives in Postgres: `player_states`, `items`, `runs`, `run_claims`, an append-only `ledger_entries`, plus `action_requests` for idempotency and `review_flags`.
- **How changes happen:** the game changes state only through one `POST /player/actions` endpoint (a typed action union) and a set of `/runs` endpoints. Each request runs in one transaction that locks the account's state row.
- **Shared rules:** the rules the server needs move out of Phaser and the composables into pure functions in `src/data/`. Examples: item creation, chest and gear rolls, upgrades, dismantle, skill nodes, stage unlocks, XP, gold and passive-point formulas. A build step copies `src/types` and `src/data` into the server, so both sides run the same rules.
- **Runs:** the server starts every run with a 128-bit seed. The game's chance-based run events follow seeded streams. The contents of each regular drop, elite drop and boss chest are derived from the seed, the drop kind and its index, so the server decides them and grants them when the game claims them. A chest is granted whole when it opens. Claims and the run-end report are checked against limits computed from the same wave data and spawn rules (moved into `src/data`). Dev runs on a dev server skip those limits, so debug shortcuts keep working.
- **Client:** `useGameState` becomes an in-memory copy filled from server responses. Local `SaveFileV1` persistence is removed (fresh start). The game needs a connection, with a reconnect pause during runs. A guest account is created automatically on first launch.

## Technical Context

**Language/Version**: TypeScript strict. Client on Vite + Vue 3 TSX + Phaser 4. Server: NestJS 11, TypeScript ~5.9, Node 22, CommonJS, SWC.

**Primary Dependencies**: Existing only: axios (client), Drizzle ORM + pg, `@nestjs/throttler`. **No new npm dependencies.** The seeded RNG is about 40 lines in `src/data/rng.ts`. `nanoid` is removed from `src/data` (the client still uses it in `src/composables`).

**Storage**: Postgres 17 (Railway); PGlite in server unit tests; Testcontainers Postgres in `test:pg`. On the client, only auth, tokens, the device key and the active-run record (R10).

**Testing**: Vitest (client and server), Cypress E2E against a real server in CI (R14), `test:pg` for locking and concurrency.

**Target Platform**: Web (Netlify) now; Capacitor iOS/Android later (M17). The server runs as a single Railway instance.

**Project Type**: Web game client plus an HTTP API server in one repository (`src/`, `server/`).

**Performance Goals**:
- 95% of lobby actions show their result within 1 second (SC-004).
- Run frame rate within 5% of today with claims and pings on (SC-007): requests happen outside Phaser's update loop, triggered by bridge events.

**Constraints**:
- Requests for one account are applied one at a time (row lock).
- Every action is idempotent.
- Balances equal the ledger.
- The device's clock is never trusted.
- About 100 players, $60–80 per month.

**Scale/Scope**:
- About 100 accounts and a handful online at once.
- 8 action types and 6 run endpoints.
- About 12 client composables and components touched; 9 E2E specs moved onto a real server.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design (below).*

| Principle (v2.1.0) | Status | How |
|---|---|---|
| I. Bridge-Only Boundary | Pass (v2.1.0) | Phaser keeps talking to Vue only through `PhaserBridge`. The new events (`cmd:connection-lost`/`-restored`, the changed `run:loot-collected` and `cmd:start-run`) are declared in `BridgeEventMap`. `src/api` stays pure, and components reach it only through composables. The server imports values from `@/types/*` and `@/data/*` through `sync-shared` (R1), which Principle I allows since the 2.1.0 amendment (user-approved 2026-10-15). Purity is enforced by ESLint, the boundary tests and the DOM-free server typecheck. |
| II. Server-Owned Player State | Pass | The server owns every field (FR-001). The game sends actions only (R7) and never whole state. The server decides upgrade rolls and drop contents (R3, R7). The server starts runs with a seed and grants rewards within limits (R5, R6). Device storage holds only auth, tokens, the device key and the active run (R10). Offline means the connection screen, and runs pause (R9). `SaveFileV1` is retired under the transition rule (fresh start). |
| III. Test-First | Pass | Every task starts with a failing test. The rules' existing tests move with them. Tests that encode local saves are updated or removed in the task that removes the behaviour, with the reason stated. The gates are `npm run lint && npm run build && npm test` and `npm run verify:server`; `test:pg` runs in CI. |
| IV. Strict TS & Style | Pass | Shared union types in `src/types/api.ts`. New UI in TSX with Emotion object styles. No `any`. |
| V. Mobile-First Performance | Pass | No allocations added to Phaser hot paths: the RNG streams are plain objects created once per run, and claims are emitted on collection events (already outside the hot loop). New listeners are cleaned up in `onUnmounted` and `shutdown`. |
| VI. Simplicity | Pass, with notes | No new dependencies. One action endpoint instead of eight. No persisted state cache. The copy-shared build step is the only new mechanism (Complexity Tracking). |
| VII. Security | Pass | Atomic, retry-safe actions (R4). Per-account rate limits (R12). No logging of tokens or emails. Dev tools exist only when not in production and `DEV_TOOLS=1`, and startup refuses that flag in production (R13). No admin actions in this feature. |
| VIII. Fair Economy | Pass | Every currency and item change goes through the ledger in the same transaction (R4). Upgrade odds are shown before confirming (`previewUpgrade`). Nothing is bought; no cash-out. Leaderboards don't exist yet, but runs are server-started and checked, ready for them. |
| IX. Server-Run Multiplayer & Portable Logic | Pass | Touched rules move to pure `src/data/*.rules.ts` (R2). Run randomness that affects results follows the server seed through named streams; a test requires a `// visual-only random` or `// dev-only random` marker on every remaining `Math.random` line (R3). No multiplayer in scope. |

**Re-check after Phase 1 and plan review round 1:** all principles pass. The Principle I amendment (T001) was made as 2.1.0 on 2026-10-15. The dev reset keeps the ledger append-only (Principle VIII).

**Re-check 2026-10-18 (FR-014b, FR-014c, R17):** all principles pass. The server enforces the view-only rule (II, VII); components reach it through composables (I); the 15-second interval is installed once and removed on unmount (V); the unused "another device" dialog variant is removed (VI); every change is test-first in T081/T083 (III).

## Project Structure

### Documentation (this feature)

```text
specs/007-server-owned-state/
├── spec.md
├── plan.md              # This file
├── research.md          # R1–R17 decisions
├── data-model.md        # Server tables, shared DTOs, client local records
├── quickstart.md        # Run, check, deploy
├── contracts/
│   ├── player-api.md    # /player and /runs HTTP contract (+ /dev)
│   └── client-state.md  # Composables, bridge events, screens
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── types/
│   ├── api.ts               # + PlayerStateDto, PlayerAction, ActionResultDto, run DTOs, error codes, hasProgress
│   └── save.ts              # SaveFileV1 & co. removed; MidRunSnapshot (+ rngState, drop/elite/chest counters, drop & chest identity; collectedLoot kept)
├── data/                    # shared rules layer (pure; copied to the server)
│   ├── rng.ts               # new: sfc32, deriveSeed, state get/set
│   ├── runRandom.ts         # new: named run streams (R3)
│   ├── waves.config.ts      # + spawn rules, effectiveWaveDefinition (moved from SpawnDirector)
│   ├── loot.rules.ts        # new: rollChestLoot, goldForKill, rollGearDrop, drop chances (moved)
│   ├── rewards.rules.ts     # new: computePassivePointsReward (moved), heroXpForRun re-export
│   ├── stages.rules.ts      # new: pure markStageCompleted / evaluateUnlocks
│   ├── passiveSkills.rules.ts  # new: canUnlockNode
│   ├── upgrade.rules.ts     # new: applyUpgradeRoll, dismantle (pure)
│   ├── equipment.rules.ts   # new: equip with transfer (pure)
│   ├── runLimits.ts         # new: minDurationMs, maxKillGold, maxGearDrops, boss waves
│   ├── itemFactory.ts       # createItem takes an id (nanoid removed)
│   └── playerMessages.ts    # new: refusal code → player text
├── api/
│   ├── http.ts              # + X-Device-Key provider
│   ├── player.ts            # new
│   └── runs.ts              # new
├── composables/
│   ├── useGameState.ts      # server-backed copy (applyServerState / clearState / refresh)
│   ├── usePlayerActions.ts  # new
│   ├── useRunSync.ts        # new (replaces the writes in useGameplaySync)
│   ├── useConnection.ts     # new
│   ├── useAuth.ts           # auto guest, hasProgress, guestReminderSeen, state reset on account change
│   ├── usePersistence.ts    # save functions removed; device + active-run records; legacy key check
│   └── useEnhancement.ts, usePassiveSkillTree.ts, useStageManager.ts, useEquipWithTransfer.ts, useGameplaySync.ts
├── components/
│   ├── meta/                # ConnectionRequiredScreen, SessionEndedScreen, FreshStartNotice,
│   │                        # RunActiveElsewhereDialog, RunElsewhereNotice (R17), GuestReminder; AccountView texts; WelcomeScreen removed
│   └── game/ReconnectingOverlay.tsx
├── game/
│   ├── scenes/RunScene.ts   # RunRandom streams from seed; claims instead of grants; connection pause
│   └── systems/             # Math.random → streams (Spawn, Combat, LevelUp, SpecialSkill, attacks, GearDrop, Boss)
└── App.tsx                  # connection gate, session-ended screen, fresh-start notice

server/
├── scripts/sync-shared.mjs  # new (R1)
├── src/shared/              # generated copy (gitignored)
├── src/player/              # new module: controller, PlayerStateService, ActionsService, LedgerService
├── src/runs/                # new module: controller, RunsService, ClaimsService, expiry sweep
├── src/dev/                 # new, dev-only module
├── src/common/account-throttler.guard.ts   # new (R12)
├── src/auth/auth.service.ts # create state in createGuest/register; hasProgress
├── src/db/schema.ts         # + 7 tables; drizzle/ new migration
├── test/                    # player, actions, runs, claims, limits, ledger, dev, deletion, boundary update
└── test-pg/                 # concurrency + randomized SC-002 test

cypress/                     # specs moved to a real server; dev-endpoint setup helpers
.github/workflows/ci.yml     # e2e job: Postgres service + server start
CLAUDE.md, plan.md, README.md, docs/vision.md   # doc follow-ups (R16)
```

**Structure Decision**: Keep the two existing projects: the client in `src/`, and `server/` as an independent npm project. The shared rules layer is `src/types` + `src/data`, copied into the server at build time (R1). New server modules follow 006's layout (`auth`, `db` and so on).

## Implementation phases (for /speckit-tasks)

1. **Prerequisite:** the Principle I amendment (done, 2.1.0), then the shared build pipeline (`sync-shared`, aliases, boundary rules, Railway notes). Prove it with a server test that imports a value from `@/data`.
2. **Shared rules:** move the rules to `src/data/*.rules.ts` with their tests; add `rng.ts` and `runLimits.ts`; change `createItem` to take an id.
3. **Server state and actions:** schema and migration, state creation in the auth transactions, the ledger, idempotency, `GET /player/state`, `POST /player/actions` (all 8 actions), per-account throttling, deletion cascade tests, `test:pg` concurrency.
4. **Server runs:** start, claims, ping, resume, end, abandon, expiry, review flags, limit checks, the SC-003 property test.
5. **Client state:** the API modules, `useGameState` as a copy, `usePlayerActions`, rewiring the composables, removing local saves, the fresh-start notice.
6. **Client runs:** seeded streams in Phaser, claims instead of grants, `useRunSync`, the resume and abandon flows, the reconnect pause.
7. **Accounts and connection UI:** automatic guest, session-ended screen, `hasProgress` warning skip, guest reminder, connection screen.
8. **E2E and CI:** real-server E2E job, dev-endpoint helpers, the existing specs moved over, new specs for Stories 3–6.
9. **Docs:** CLAUDE.md, plan.md, README, docs/vision.md; the Railway steps in quickstart.

## Complexity Tracking

| Violation or addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| The server imports values from `@/types` and `@/data` (allowed by the 2.1.0 amendment) | The server must apply exactly the game's rules and data (FR-006, FR-011, SC-006) | Duplicating the rules on the server drifts and breaks SC-006; a shared npm workspace means moving all of `src/types`/`src/data` and rewriting imports (R1) |
| A build-time copy of `src/types` + `src/data` into `server/src/shared` | Keeps `server/` independent and works with SWC, Vitest and Railway | SWC can't compile outside `sourceRoot` cleanly; esbuild loses decorator metadata; Docker adds a whole build system (R1) |
| E2E now needs a running server and Postgres in CI | Progress lives only on the server, and a stubbed API would be a second implementation of the rules | A full `cy.intercept` fake server duplicates every action and could hide real bugs (R14) |
| Railway root directory changes to the repository root | The server build needs `src/types` and `src/data` | No other way for the build to see the shared source |
