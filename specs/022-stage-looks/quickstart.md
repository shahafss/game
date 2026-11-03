# Quickstart: Stage Art, Slice C — The Other Four Stage Looks (feature 022)

## Prerequisites

- The packs in `~/Downloads` (only to rebuild the art; the built files are committed):
  `craftpix-611011-2d-rpg-autumn-tileset`, `craftpix-781551-2d-rpg-tropical-tileset`,
  `craftpix-891123-2d-rpg-winter-tileset`, `craftpix-891134-2d-top-down-dungeon-tileset`,
  `craftpix-net-101210-skull-and-bone-rpg-icons`.
- `npm install` done; the server running for a real run (see README).
- Stages 2–5 and 46–50 unlocked on the account used for the checks: already the case on the
  user's dev account (Phase B gate, 2026-11-02). Another account can unlock them through the DEV
  endpoint `POST /dev/player/grant` with `unlockStages` (`server/src/dev/dev.dto.ts`).

## Build the art (by hand, the four new looks only)

```bash
STAGE_PACKS_DIR=~/Downloads npm run stage-art:build -- autumnForest emeraldJungle frostpeakPass darkCrypt
```

Expected: one report block per look, each total well under 524,288 bytes (SC-004), four files in
each `src/assets/stages/<lookId>/`; the crypt's atlas also lists `torch` and `fire_1`–`fire_7`.
`git status src/assets/stages/sunlitMeadow` shows no change (FR-013).

## Automated checks

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

Covers ([contracts/stage-art-build.md](./contracts/stage-art-build.md),
[contracts/stage-looks-in-run.md](./contracts/stage-looks-in-run.md)): build lists and allowed pieces
per look, look filter, budget, frame heights, shapes inside frames, fire frame alignment, edge
opacity and the ground luminance band per look; the meadow's files and layouts unchanged; every
look's data rules and tier endpoints; obstacle layouts, gaps, start clearance, walker and
lone-enemy tests on every look (SC-002, SC-003); torch layout and animation; the five particle
kinds; `StageLookSystem` and RunScene preload per look (SC-001, SC-004); allocation-free updates
(FR-020). The server's copy compiles the changed pure modules.

E2E (CI, or locally per README#e2e-tests): `npm run test:e2e:ci` stays green (Cypress plays
stage 1 only).

## Manual checks with the user (dev build: `npm run dev`, or `npm run dev:phone` on a phone)

1. **Each look (US1, SC-001, SC-007)**: with stages 1–5 unlocked (Prerequisites), start them in order.
   Each shows its own ground, edge (autumn, jungle and frost cliffs; the crypt's stone wall with
   flickering torches), walk-over pieces, particles and vignette; no fallback stone tile shows;
   they read as bright to dark and match their names. Walk to each border: the camera never shows
   empty space. On the crypt, judge the wall on the top and side strips too (the band is drawn
   turned there while the torches stand upright).
2. **Tiers (US1 #3)**: compare stage 2 with stage 47, 3 with 48, 4 with 49, 5 with 50: tier X is
   gently duskier, the same place.
3. **Particles (FR-005, SC-008)**: leaves fall and sway (2), fireflies drift and pulse (3), snow
   falls (4), dust hangs (5); none looks like a gem, drop or shot; they keep moving all stage,
   pause with the game, and fill the view after a long walk.
4. **Obstacles (US2, SC-002)**: on stages 2–5 with the DEV obstacle outlines on: walk into each
   kind from several sides (stop, slide), kite a crowd around them (enemies steer around), shoot
   over them, fight a boss whose arena covers some (they fade and come back), check drops land
   outside. The walk-over pieces (plants, puddles, cracks, bones) never block; obstacles carry the
   stronger shadow.
5. **Readability (US3, SC-006)**: on each of stages 2–5, spawn a debug crowd of every enemy type
   and drop gems, a chest and gear: everything stands out at a glance on a phone (green enemies on
   the jungle, pale drops and white numbers on the snow, dark enemies on the crypt floor). Tune
   `groundTint`, `groundModulate` (rebuild), `vignetteColor`, `obstacleShadowColor` and particle
   values by eye; record the user's choices.
6. **Resume (SC-003)**: on each look, reload mid-run and resume: the same props and obstacles.
7. **Frame rate (US4, SC-005)**: iPhone 11, debug crowd 3,000 on stage 1, then 2, 3, 4, 5 in the
   same build: each within 3 fps of stage 1.
8. **Download (SC-004)**: in the browser's network panel, starting stage 4 loads only
   `frostpeakPass` files.
