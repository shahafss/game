# Quickstart: validating feature 041

## Automated

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

`verify:server` re-syncs `server/src/shared`; stop a running `nest start --watch` first or expect it to restart.

Focused unit suites: `tests/unit/data/enemies.spec.ts`, `spawnSchedule.spec.ts`, `timeline.spec.ts`,
`runLevel.rules.spec.ts`, `combatBalance.spec.ts`, `runLimits.spec.ts`, `materialDrops.spec.ts`,
`lootRules.spec.ts`, `gearScarcity.spec.ts`, `materialPacing.spec.ts`.

The play-test report (crowd and step sections) is printed by the "play-test report" test of
`tests/unit/data/combatBalance.spec.ts`.

E2E (server with the README's E2E settings): `npm run test:e2e:ci`.

## Manual play check (phone, `npm run dev:phone` or a deploy)

1. **New hero, stage 1** (new account, starter weapon only), once per class: for the first 2 minutes every basic attack that
   lands kills. Few enemies in the first half minute; the first level-up comes after about 9 seconds; five or six
   level-ups by 2:00.
2. **2:00**: from here a grunt takes more than one hit. The hero has lost a clear part of its health by now but is
   alive (at least 4 of 5 runs per class).
3. **3:00**: the first mini-boss appears; none before.
4. **Steps**: keep playing past 5:00 (after boss 1), 7:30, 10:00 and 12:30 (DEV "jump to time" helps): after each,
   enemies take visibly more hits and hurt more; between steps nothing changes.
5. **Boss 1** feels as long as before.
6. **Later stage**: with gear for the stage (DEV tools), start stages 8 and 15: one-hit kills for the first 2
   minutes there too.
7. **Feel**: note whether the opening is too easy or too hard. Tune in this order: the HP factor at 2:00 (0.6), the
   2.0 a second rate at 2:00, the 0.7 a second start (0.6 to 0.74; the crowd check fails above 0.74).
