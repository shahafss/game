# Quickstart: Level-Up Card Look

How to check feature 030 end to end. Details live in [research.md](research.md),
[data-model.md](data-model.md) and [contracts/](contracts/).

## Prerequisites

- The six CraftPix icon packs unzipped in `~/Downloads` (or `EFFECT_PACKS_DIR`), see
  [contracts/card-icons.md](contracts/card-icons.md).
- Node 22, `npm ci`; for E2E the Cypress binary and a server with `DEV_TOOLS=1` (README.md#e2e-tests).

## 1. Build the card icon sheet

```bash
EFFECT_PACKS_DIR=~/Downloads npm run card-art:build
```

Expected: `src/assets/cardIcons/card-icons.webp` written, size printed ≤ 102,400 bytes
(about 75 KB); `git status` shows no change under `src/assets/skills/`.

## 2. Automated checks

```bash
npm run lint && npm run build && npm test
```

```bash
npm run typecheck:tests && npm run typecheck:cypress
```

```bash
npm run verify:server
```

```bash
npm run test:e2e:ci
```

### 2a. E2E on separate ports (coordinator and implementers)

The user's own servers run on 3000/5173, so E2E runs on 3100 (server) and 5174 (Vite) with a
scratch database. These two servers are the only allowed long-running processes; start the
server in the background, and stop it when Cypress is done (Vite is stopped by
`start-server-and-test` when Cypress exits).

```bash
npm --prefix server run build
```

```bash
cd server && PORT=3100 NODE_ENV=development DEV_TOOLS=1 RATE_LIMIT_PROFILE=test STARTER_WEAPONS=0 ALLOWED_ORIGINS=http://localhost:5174 DATABASE_URL=<scratch Postgres database URL> node dist/main.js
```

```bash
VITE_API_BASE_URL=http://localhost:3100 npx start-server-and-test "npx vite --port 5174 --strictPort" http://localhost:5174 "npx cypress run --config baseUrl=http://localhost:5174 --env apiBaseUrl=http://localhost:3100"
```

Add `--spec cypress/e2e/levelup-cards.cy.ts` to `cypress run` for one spec. Then stop the server
process (its PID from the background start). If 3100 is taken by another process, use 3102 and
change `VITE_API_BASE_URL` to match.

Expected: all green. The card-face, card-icon asset, build-config, director `build` and modal
tests are part of `npm test`; `cypress/e2e/levelup-cards.cy.ts` checks the strip after a pick.

## 3. Manual play-test (phone, 360 px wide or the user's iPhone)

1. Start a run and reach the first level-up: title plate "Level up", empty strip, 3 tall cards
   side by side with icons, name plates without "Lv.", 5 diamond pips (first blinking), red "New"
   tags, sockets with grey rings, "Choose Your Power" hint; nothing scrolls (FR-001–FR-003).
2. Tap a card: it lifts with a gold ring, the others drop, the screen fades, the run resumes
   within 700 ms; a second quick tap does nothing (FR-020).
3. Next level-up: the picked skill sits in its strip slot with level 1; offered owned skills are
   outlined in gold (FR-004, FR-005).
4. With an active at level 3 and its passive not owned, the level 4 card shows
   "Mega needs <passive>" with a lock mark (FR-012).
5. Reach a Mega (active 4 + its passive): gold plate with the Mega name and "<active> evolves",
   gold border, larger gold Mega icon, light sweep every few seconds, text without "MEGA …:"
   (FR-014, FR-015); after the pick the strip slot shows the Mega icon in a gold frame (FR-006).
6. Fill the build (dev tools) until only fallbacks are offered: stone plate, own icon,
   no pips, "Reward" footer, no tag or socket (FR-016); a 1–2 card offer keeps the card size and
   is centred.
7. Open the 05:00 boss chest: "Skill chest" title, strip with the new levels, cards rise, new
   pips pop left to right, cards ignore taps, Continue fades out and resumes (FR-017, FR-018).
8. Turn on Reduce Motion (iOS Settings → Accessibility → Motion): entry, pick, pop and sweep
   become plain fades (FR-021).
9. Resume a saved run with skills: the next level-up's strip shows the restored build.
10. Watch for stutter during entry, pick and the Mega sweep on the iPhone (SC-003).

## 5. Revision 2 re-test (second round, 2026-11-09)

1. Pause / Run in Progress: tap an icon → the tooltip floats right under that icon's row (it may
   cover later rows); nothing moves and the panel does not grow; it fades out by itself after 1 s;
   tapping another visible icon moves it and restarts the second; the tapped icon gets no gold
   border (Revision 3).
2. Level-up and chest cards: the name is a full-width banner flush with the card's top; the "New"
   tag sits on the icon's top-left corner; long names (Wind Boomerang, Golden Ward, Meteor Strike)
   and the Mega sub-line still fit.

## 4. Revision 1 re-test (2026-11-09 play-test feedback)

1. Desktop: hover a level-up card: it lifts and returns smoothly (about 150 ms), no jump (FR-013).
2. The "Level up" and "Skill chest" title plates show a gold glint circling the frame; with Reduce
   Motion on, the frame is still gold and does not move (FR-026).
3. The title plate and the normal name plates are dark bronze with gold text; the Mega plate is
   still bright gold and the fallback plate stone (FR-027).
4. Pause mid-run with several skills including a Mega (dev tools help): "Skills Acquired" shows small
   icons with levels, the Mega with its Mega icon and gold frame; tap an icon → tooltip with name,
   level and text; tap another → it moves; tap again or elsewhere → it closes (FR-028–FR-031).
5. Open a boss chest that raises an active to 5, then pause: the Mega shows (FR-029).
6. Close the tab mid-run, reopen the lobby: the Run in Progress screen shows the same icons and
   tooltips (FR-032).
