# Quickstart: validating feature 015

## Gates

```bash
npm run lint && npm run build && npm test
npm run verify:server
npm run typecheck:tests && npm run typecheck:cypress
npm run test:e2e:ci   # server with DEV_TOOLS=1, RATE_LIMIT_PROFILE=test, NODE_ENV=development (README.md#e2e-tests)
```

Apply migration 0008 to the local Postgres before starting the server. It deletes all runs and claims and resets the best stage time.

## Scenarios

| # | What | How | Expected |
|---|---|---|---|
| 1 | Timer and stream (US1, SC-002) | start stage 1 | `00:00` counts up; enemies appear within 2 s; no wave banner; at 03:30 a cleared screen fills again |
| 2 | Boss minute (US1 AS3–6) | dev run, `cmd:debug-jump-to-time` 290000 (04:50) | `⚠ BOSS` from 04:50; at 05:00 enemies vanish (kills/gold unchanged), the wall closes, one boss; timer frozen; after the kill the chest drops, the wall opens and the timer resumes at 05:00 |
| 3 | Victory (US1 AS7, FR-014) | normal play, or dev: jump to 14:50 and kill the boss | victory only after the 15:00 boss; the next stage unlocks |
| 4 | Hard boss (US1 AS9) | hard stage 1, jump to 04:50 | exactly one boss with ×2 HP of normal |
| 5 | Server limits (US2, SC-003) | `server/test/runEnd.spec.ts`, `runClaims.spec.ts` | honest reports pass unchanged; inflated time, victory with 2 bosses, gold over the limit, a chest before 05:00 and a mini chest index over the limit are capped or refused |
| 6 | Pacing (SC-007) | `tests/unit/data/materialPacing.spec.ts`, `heroLevels.spec.ts`, `gearScarcity.spec.ts` | per-hour values within ±10% of `fixtures/pacingBaseline.ts` on stages 1/10/20/30/40/50 |
| 7 | Timeline (US3) | `tests/unit/data/timeline.spec.ts`; dev jump to 01:00 on stage 1 | the table in research R4 holds; a mini-boss appears and drops a small chest; swarm / rush / ring seen at 01:15 / 02:15 / 03:45 |
| 8 | Crowd (US4, SC-005) | `crowdSeparation.spec.ts`; in game stand still for 5 s in a crowd | ≥ 40 grunts within 200 px; visible gaps; runners slip around grunts |
| 9 | No XP lost (SC-006) | `XpSystem.spec.ts` with a full pool | XP received = sum of the values |
| 10 | HUD (US5) | play | full-width XP bar, flash before the level-up cards, timer, kills, gold; gems green/blue/gold |
| 11 | Resume in a boss fight (US6, SC-008) | `cypress/e2e/boss-resume.cy.ts` | timer `BOSS 2/3`, stage clock held at 600000 (10:00), arena at the saved centre, boss at the saved HP, no regular enemy |
| 12 | No waves left (FR-039) | `tests/unit/ci/noWaves.spec.ts` | passes |
| 13 | Dev panel (FR-047a, US6 AS6) | dev build on the phone: open `DEV`, speed ×4, Invulnerable, play | a full stage in ~4 min ending in victory; Next boss at 02:00 → 04:50; jumps disabled in the boss fight; no panel in `npm run build` + preview |

## Fast manual play-test

Use the dev panel (scenario 13): ×4 with Invulnerable to judge a whole stage (stream, events, crowd, pacing) in about 4 minutes, and Next boss for one boss or arena check. The enemy cap check in the stress test below runs at ×1, because ×4 multiplies the per-frame work.

## Phase D stress test (user, on the phone; FR-028, FR-040, SC-004)

1. Run a dev build on the phone (LAN dev server), start stage 1 with `cmd:debug-invulnerable`.
2. Set `ENEMY_CAP` to 2000, rebuild, and fire `cmd:debug-spawn-crowd { count: 2000 }` (dev panel or console).
3. Stand still and walk around for 30 s, reading the fps on the performance overlay. The pass mark is an average ≥ 55.
4. If it fails, retry at 1500, then 1000. The shipped `ENEMY_CAP` is the largest that passes. If 1000 fails, report it: the fallback (Arcade bodies off for enemies far outside the view) becomes a new task.
5. With the chosen cap full, watch for a hitch every 3 s (the heartbeat save) and on loot pickups, which also build a snapshot. If there is one, lower `SNAPSHOT_MAX_REGULAR_ENEMIES` (and `SNAPSHOT_MAX_GEMS`) until it is gone.
6. Play-test the spacing (0.25 / 0.35 / 0.5) and the spawn numbers. Write the chosen values into `crowd.config.ts` and `spawnSchedule.rules.ts`.
