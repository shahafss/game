# Quickstart: Stage Art, Slice A (feature 020)

## Prerequisites

- The Summer pack at `~/Downloads/craftpix-901235-2d-rpg-summer-tileset/` (only needed to rebuild
  the art; the built files are committed).
- `npm install` done; the server running for a real run (see README).

## Build the art (by hand)

```bash
STAGE_PACKS_DIR=~/Downloads npm run stage-art:build
```

Expected: one report line per file of `sunlitMeadow`, a total under 524,288 bytes, and four files
in `src/assets/stages/sunlitMeadow/`. Over budget → `OVER BUDGET`, exit code 2, nothing written.

## Automated checks

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

Covers: stage names and look ids, tier tables, the seeded layout (same stage → same layout, stage 1
≠ stage 6, inside the field, no clumps), the spawn view, the build config, the shipped budget and
frame heights, `StageLookSystem`/`AmbientParticles` with the Phaser stub, RunScene preload (stage 1
loads the meadow files, stage 2 and the cold boot load none). The server's copy of `src/data`
compiles with the new stage shape.

## Manual checks with the user (dev build: `npm run dev`)

1. **Meadow look (US1, SC-001)**: start stage 1. Grass ground, low props, pollen, vignette. Walk to
   all four sides: the cobble-and-lip edge shows outside the field; the hero stops where it did
   before. Props never block anyone; every actor, drop, effect, damage number and the arena wall
   draws over them.
2. **Boss arena (US1 scenario 4)**: jump the clock to the first boss (DEV panel); the arena looks
   and works as before.
3. **Layout (US2, SC-002)**: note props near the start on stage 1; restart stage 1 and resume a run
   (reload mid-run); same props. Stage 6 has another layout.
4. **Tiers (US3)**: compare stage 1 and stage 46: 46 is clearly duskier side by side, with the same number of props and pollen, and is still recognisably the meadow.
5. **Fallback (FR-004, SC-001, SC-004)**: start stage 2; it looks exactly as before; in the browser
   network tab no `src/assets/stages/` request is made. On stage 1 only the four meadow files load.
6. **Readability (FR-011, SC-006)**: spawn every enemy type and an elite (DEV panel spawn buttons)
   on the meadow; each is easy to pick out.
7. **Pause / speed / resize**: pause and level-up freeze the pollen; debug speed ×4 speeds it up;
   rotate or resize the window: the vignette and pollen keep covering the view.
8. **Performance (US5, SC-003)**: on an iPhone 11, stage 1 with the debug crowd at 3,000 enemies,
   compare the frame rate (performance overlay) with the build before this feature: within 3 fps.

Tuning (scales, tints, densities, edge width, pollen, vignette) changes only
`scripts/stage-art/config.ts` (then rebuild) and `src/data/stageLooks.config.ts`.
