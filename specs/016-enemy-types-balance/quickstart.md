# Quickstart: validating feature 016

## Gates

```bash
npm run lint && npm run build && npm test
npm run verify:server
npm run typecheck:tests && npm run typecheck:cypress
npm run test:e2e:ci   # server with DEV_TOOLS=1, RATE_LIMIT_PROFILE=test, NODE_ENV=development (README.md#e2e-tests)
```

There is no database migration. A resume snapshot from before this feature is discarded on load (FR-031).

## Scenarios

| # | What | How | Expected |
|---|---|---|---|
| 1 | Featured types and entry minutes (US2, SC-001) | `tests/unit/data/featuredTypes.spec.ts`, `spawnSchedule.spec.ts` | the research R4 table; stages 1–2 have none; ≤ 3 on every stage 1–50; `compositionAt` holds a type only from its entry minute; no caster anywhere |
| 2 | Debut timing in play (SC-001) | dev run stage 3, speed ×4, Invulnerable | first swarmer group at 06:00 ± 5 s; stage 9: bomber at 06:00, swarmer from 02:00, shaman from 03:00 |
| 3 | Swarmer (US1 AS1) | dev panel: Type swarmer, Force type, stage 3 | groups of 8–12 from one edge, faster than runners, fragile (a quarter of a grunt's HP) |
| 4 | Shaman and bolts (US1 AS2–3, SC-003) | dev panel: Type shaman ×1; stand, then strafe; then walk at it | stops at ~260 px, one bolt every 2.5 s, bolts miss while strafing, it backs away but can be cornered; `bolts n/200` in DEV STATS |
| 5 | Bomber (US1 AS4–6) | Type bomber ×1; wait, then step away during the flash; another one: kill it during the flash | stops at ~60 px, flashes 0.8 s, blast hurts only inside 80 px; killed in the flash: no blast, normal reward; exploded: no kill counted |
| 6 | Shieldbearer (US1 AS7–8) | Archer: Type shieldbearer ×1, shoot from the front, then circle; Mage: staff from the front | front arrows stopped (no damage number, a pierce arrow stops); side and back hits land; staff lightning always lands |
| 7 | Splitter (US1 AS9, US3 AS2–3) | Type splitter ×1, kill it | 3 small, faster copies with 30% HP; no gem from the parent; copies drop 1/1/3 XP; copies never split |
| 8 | Rewards and limits (US3, SC-005) | `runLimits.spec.ts` worst case, `lootRules.spec.ts`, `materialDrops.spec.ts`; `npm run verify:server` | every limit holds; the full-run budget is unchanged |
| 9 | Balance model (US4, SC-004) | `combatBalance.spec.ts` (prints the report) | band-geared (+0 set) mean 2.0–3.0 s on stages 1–50; 06/09/12 ≥ 03:00; the boss-1 bound holds; base hero, elite, boss, the new types and swarmer hits reported |
| 10 | Resume (FR-031) | `usePersistence` spec; dev: spawn each type, reload mid-run | types come back with their HP; a copy stays a copy with its share; a pre-016 snapshot (with `caster`) is discarded |
| 11 | Dev tools (US5, SC-008) | `cypress/e2e/dev-enemy-types.cy.ts`; `npm run build` + preview | spawn ×10 adds enemies; force changes the stream; DEV STATS shows TTK / kills/min / dmg/min / bolts; none of it in the production build |
| 12 | Looks (SC-002) | play stage 16+ with all types featured or forced in turn | each type recognisable at phone size |

## Phase D (user, on the phone)

1. **Frame rate (FR-021, SC-006)**:
   - Use a dev build on the phone, Invulnerable, ×1 speed.
   - Fire `Fill crowd`, then Force type in turn: shaman (until `bolts 200/200`), bomber, splitter, then mixed.
   - The pass mark is the 015 frame rate, read from DEV STATS (timings and fps).
2. **Kill rate (plan gate decision 2)**: on stages 1, 10 and 30, compare DEV STATS kills/min with the scheduled spawns/min (`spawnRateAt`) over a full run with a reference-geared hero.
3. **Feel (SC-007)**: play stage 1 with a fresh hero and with a geared hero, and a mid stage with each class. Report whether grunts still die in one hit and whether the last minutes are harder than the first.
4. **Tuning**: change only the named constants (R2, R4 weights, R1 behaviour constants, R10 weights). Rerun `combatBalance.spec.ts` and paste its report into the play-test report.
