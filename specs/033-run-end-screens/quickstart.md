# Quickstart: checking feature 033

**Feature**: 033-run-end-screens | **Date**: 2026-11-14

## Prerequisites

- Local server with the dev tools (README.md#server): `DEV_TOOLS=1`, `NODE_ENV=development`, on Postgres.
- Client: `npm run dev`. A fresh guest is easiest (best time 0).

## Automated

```bash
npm run lint && npm run build && npm test
```

```bash
npm run typecheck:tests && npm run typecheck:cypress
```

```bash
npm run verify:server
```

E2E (server running as in CLAUDE.md, with `RATE_LIMIT_PROFILE=test` and `STARTER_WEAPONS=0`):

```bash
npx cypress run --spec cypress/e2e/run-end-flow.cy.ts
```

The specs that use `surrenderFromPause` (accounts, enhancement, hero-art, hero-leveling, run-loot) must still pass.

## Manual checks

1. **Pause-menu Surrender (FR-001–FR-004).** Start a run as a fresh guest and survive about 10 s. Pause, press
   Surrender, then confirm.
   - The result screen first shows "⏳ SAVING", then "🏳 SURRENDERED / Battle Report".
   - The stage card's best time now shows the run's time (a surrender counts like a death).
   - The network tab shows `outcome: "surrender"` in the end request.
2. **Death.** Let the hero die. After the fall, the screen shows "☠ RUN ENDED / Battle Report", and the best time rises.
3. **Refused victory (FR-004, story 2 #4).** Dev runs skip the server's caps, so use the browser's request override,
   or rely on the Cypress test that rewrites the end response's `outcome` to `death`. Expected: after the victory
   collection, "☠ RUN ENDED / Battle Report" plus "This run couldn't be fully verified." if `capped` is set.
4. **Joystick in the lobby (FR-007).** With touch emulation on (devtools), drag on empty lobby space on each tab: no
   joystick ring appears. Start a run and drag: the joystick works. Open the pause menu and drag on its empty area: no
   joystick.
5. **Keys plus joystick (FR-008).** On a touch-emulated desktop, hold the joystick to the right and press Up: the hero
   moves up-right. Hold Left and Right together: no sideways movement.
6. **Run screens close (FR-009).**
   - Pause, stop the server, press Restart (the abandon succeeds only if the server goes down between the two
     requests). The Cypress-free way is the unit tests; by hand, use the dev account's "ended elsewhere" path: start a
     run on this device, abandon it from a second tab or the admin panel, and wait for the next claim. Expected: the
     game returns to the lobby with the notice, and no pause menu or level-up screen is left on top.
