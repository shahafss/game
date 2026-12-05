# Quickstart: validating feature 043

## Automated

```bash
npm run lint && npm run build && npm test
npm run verify:server
npm run typecheck:tests && npm run typecheck:cypress
```

The server gate runs because `src/data` and `src/types` are synced into the server; no server source changes.
E2E (server running with `DEV_TOOLS=1`, `RATE_LIMIT_PROFILE=test`, `STARTER_WEAPONS=0`, `NODE_ENV=development`, see
README.md#e2e-tests): `npm run test:e2e:ci`, then check `pg_isready` and restart the dev Postgres if it stopped.

Key unit suites: `tests/unit/data/healing.rules.spec.ts`, `healPlacement.rules.spec.ts` (SC-002 to SC-004, 1,000 seeds
per look), `visibleView.rules.spec.ts`, `basicAttackTargeting.spec.ts`, `spawnPoints.spec.ts`, `eventShapes.spec.ts`,
`arenaRules.spec.ts`, `tests/unit/systems/HealPickupSystem.spec.ts`, `StageDirector.spec.ts`.

## Manual play check (user, phone, `npm run dev:phone`)

1. Stage 1, any hero. Until 2:00 no healing appears.
2. Take some damage. At 2:00 a meat appears somewhere on the map (often off screen). Find it and walk over it: a green
   `+N` shows and HP rises by 30% of max HP.
3. Leave meats lying (use the DEV speed button, or a DEV jump to just before a meat time and then wait; a jump past a
   meat time skips that meat by design): after three are waiting, the next timed one does not appear.
4. Walk over a meat at full HP: it is eaten with no HP change.
5. Kill the 5:00 boss: an elixir lies beside the chest (opposite side from the skill chest); walking over it heals fully.
6. Win a stage with healing on the ground: it disappears, gems and coins still fly in.
7. Quit mid-run with healing on the ground and resume: the same pickups are back.
8. Archer and Mage: stand still while enemies come from the side; they shoot only once the enemy is on screen.
9. Watch a ring event: an oval of enemies around the screen, on screen within about a second. Some regular enemies now
   appear on screen, never right next to the hero.
10. At 5:00 the boss starts on screen (above the hero in portrait).
11. Frame rate as before.
12. Edge arrow (Revision 3): with a meat or elixir on the ground out of sight, a small arrow with its icon sits at the
    screen edge pointing at it (below the top bar, orange for meat, light blue for an elixir). Walk towards it: the arrow
    slides along the edge and disappears the moment the pickup is on screen. Eat it: no arrow remains. It also shows in a
    boss fight.
