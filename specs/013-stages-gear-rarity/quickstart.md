# Quickstart: Validate Feature 013

## Prerequisites

- `npm install` at the root and in `server/`; Postgres for the server and E2E (see README.md#server, README.md#e2e-tests).
- Fresh data is fine: the user may wipe all accounts (FR-019).

## Automated checks

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

```bash
npm run test:e2e:ci
```

Key specs and what they prove:

| Spec | Proves |
|---|---|
| `tests/unit/data/stagesRules.spec.ts` | 50 stages, names/tiers, wave counts, unlock only by clearing (SC-001) |
| `tests/unit/data/waves.spec.ts` | boss waves = round waves, half-wave company, 1/2/3 bosses, hard ≤ 5, per-stage scaling and caps (FR-004–FR-007) |
| `tests/unit/data/gearRarity.spec.ts` | rarity bands: no tier below its entry stage, shares 10% → 90%, odds sum to 1 for any stage, ladder regular ≤ elite ≤ chest, chest gear chance per boss wave, same draw never rarer on a lower stage (FR-008–FR-010) |
| `tests/unit/data/gearScarcity.spec.ts` | SC-002 checks on every stage; reports items per hour per tier and hours to a full set at stages 1, 8, 15, 20, 30, 41, 50 (not asserted); hard ÷ normal = 1.5 ± 10% on every stage, chests included (SC-006); +15 of a tier beats +8 of the next (FR-021) |
| `tests/unit/data/lootRules.spec.ts` | golden regular/elite bases unchanged for fixed seeds; chest draw order (gear chance, fixed draw count); per-stage hard gear factor (SC-005, FR-011) |
| `tests/unit/data/materialPacing.spec.ts` | first Low 45 min; stage 5 +10/+15; stage 20 rare +15; stage 50 epic +15; materials per hour never drop N→N+1 (SC-003, SC-004) |
| `tests/unit/data/runLimits.spec.ts`, `server/test/runClaims.spec.ts` | multi-boss chest limit, chest index limit (`chest_index_over_bosses`), boss-wave kills counted, hard gear limits (FR-017) |
| `server/test/runEnd.spec.ts` | victory unlocks N+1 only; a high wave without a win unlocks nothing |
| `cypress/e2e/stage-lock.cy.ts` | 50 stages in the lobby, jump bar, START disabled on locked stages (FR-018) |

## Manual checks (Phase D, user)

1. New account: the lobby shows stage 1 unlocked, 49 locked; the jump bar reaches stage 41–50 in one tap.
2. Use the dev grant to unlock stages 1–21; **Frontier** jumps to stage 21 ("Cursed Crypt V", 20 waves).
3. Play stage 1 to wave 10: one boss arrives with regular enemies; every drop is common; the boss's chest always gives gold and diamonds and sometimes (about 1 in 4) a common item. With a dev unlock, stage 8 starts dropping a few uncommons and stage 15 a few rares; no rare ever drops below stage 15. Wave spawning feels about as long as before; the enemies are just more and tougher.
4. Stage 21 (dev unlock), wave 20: two bosses with company, two chests, both granted (server log shows two chest claims).
5. Hard on stage 1, wave 10: five bosses, five chests (each sometimes with an item); fewer gear drops per kill than on normal.
6. Normal and hard on a stage 41+ run (dev unlock): check the frame rate with up to 500 enemies alive at once (up to 485 normal / 2,425 hard enemies per wave; those beyond 500 wait and spawn as room frees up, none is lost); note whether phones could take a higher limit and whether the 10-chest pool fills when chests are not picked up; both exist today and get heavier with this feature.
7. Time stages 1, 10, 11 and 20 (SC-007): each should feel harder than the one before; retune `STAGE_HP_DAMAGE_GROWTH`, the count and speed constants in `waves.config.ts` if not.
