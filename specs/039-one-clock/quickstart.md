# Quickstart: validating One clock (039)

## Automated

```bash
npm run lint && npm run build && npm test
```

Key specs: `tests/unit/data/runClock.rules.spec.ts`, `tests/unit/data/runClockCrossRate.spec.ts` (SC-002),
`tests/unit/game/runSceneClock.spec.ts`, `tests/unit/systems/skills/VoidBlink.spec.ts`,
`tests/unit/systems/SpecialSkillSystem.spec.ts`. Regression E2E (server with `DEV_TOOLS=1`, see README#e2e-tests):

```bash
npm run test:e2e:ci
```

The full suite, because every run's frame time changes. Known flakes: GoldenWard.spec.ts timeouts (unit, under load),
the `accounts.cy.ts` verification email under full-suite load, and the run-loot scroll height.

## Manual (user, `npm run dev`)

1. **60 Hz speed (SC-001)**: on a 60 Hz screen start a stage; compare the HUD clock with a stopwatch for 10 s from the
   start, then click another window and watch for 10 s (the run keeps playing), then come back and compare for 10 s
   again. Within 0.2 s each time.
2. **Void Blink (SC-003, SC-004)**: Mage; fire at a boss (stage with a boss, or DEV jump to 5:00), start Void Blink,
   wait, blink. During the aim the boss, all bolts and the orcs' swings crawl; after it, bolts fly at full speed and the boss walks
   normally. The staff swing and its effect end together during the aim.
3. **Death scenery (SC-005)**: die on a stage with leaves or torches; they keep moving during the death animation.
4. **Dev speed (FR-008)**: DEV ×2/×4; everything speeds up together; Blink still slows to 0.2× of that.
5. **iPhone (SC-006)**: crowded stage (DEV spawn crowd); the overlay FPS matches today's.
6. **Same game on any screen (SC-002, US1 scenario 3)**: the same stage, hero and gear, DEV ×1, 60 s with no input, on a
   60 Hz and a 120 Hz screen (or the browser's frame-rate limit). The kill counts are within 5%, and enemies reach the
   hero at the same moment. If a 120 Hz ProMotion iPhone is at hand, repeat step 5 on it.
