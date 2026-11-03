# Quickstart: Stage Art, Slice B — Blocking Obstacles (feature 021)

## Prerequisites

- The Summer pack at `~/Downloads/craftpix-901235-2d-rpg-summer-tileset/` (only to rebuild the
  art; the built files are committed).
- `npm install` done; the server running for a real run (see README).

## Build the art (by hand)

```bash
STAGE_PACKS_DIR=~/Downloads npm run stage-art:build
```

Expected: the `props-atlas` line reports 23 frames (13 props + 10 obstacles), the look total stays
under 524,288 bytes (SC-006), four files in `src/assets/stages/sunlitMeadow/`.

## Automated checks

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

Covers ([contracts/obstacle-rules.md](./contracts/obstacle-rules.md),
[contracts/obstacles-in-run.md](./contracts/obstacles-in-run.md)): layout determinism, count, gaps
and start clearance on every meadow stage (SC-003, SC-004); push-out, slide and the 10,000-step
walker simulation (SC-002); projectiles, bolts and lightning against active and faded obstacles
(SC-008); props without stones/stumps and away from obstacles; build lists, frame heights, shapes
inside frames and the budget (SC-006); `StageObstacles`, the arena link, the pool passes and the
RunScene wiring with the Phaser stub. The server's copy compiles the new pure modules.

## Manual checks with the user (dev build: `npm run dev`)

1. **Obstacles and blocking (US1, SC-001)**: start stage 1. Rock piles, boulders, barrels and
   stumps lie on the field; the start area is clear. Walk straight into each kind (the hero stops)
   and at an angle (the hero slides and goes on). Turn on the DEV obstacle outlines to check that
   each shape matches the piece's solid part; tune shapes in `stageLooks.config.ts`.
2. **Enemies (US1 scenarios 4–5)**: kite a crowd around a rock pile; spawn the debug crowd and push
   into a cluster of obstacles: no enemy inside a rock, enemies steer around and keep chasing, also a lone enemy meeting a rock
   head-on (none stays stuck behind one);
   watch a rush and a knocked-back enemy hit a rock.
3. **Drawing (FR-009, FR-011)**: every hero, enemy (all types and an elite), drop, effect, damage
   number and the arena wall draws over the obstacles; nothing is ever hidden.
4. **What blocks (US4, SC-007)**: without walking, say which pieces block; the obstacles' shadow is
   clearly stronger than the props'; plants, mushrooms and puddles never block.
5. **Projectiles (FR-008, reversed 2026-11-02)**: shoot the bow (also a piercing build), a skill
   projectile and the staff at enemies behind a rock: every shot flies over the rock and hits.
   Stand behind a rock from a shaman: its bolt flies over and hits. No impact effect.
6. **Drops (US2 scenario 3)**: kill enemies pressed against rocks and open a chest next to one:
   every gem, chest and gear drop lies outside and can be picked up. The magnet pulls gems over
   rocks.
7. **Arena (US2 scenarios 4–5)**: jump the clock to the first boss near obstacles (DEV panel): the
   obstacles inside the circle fade out and the fight is on open ground; after the kill they fade
   back in, and the boss chest, gems and the hero are moved out if one returns under them. Reload
   during a boss fight: the arena's obstacles are gone at once.
8. **Layout (US3)**: restart stage 1 and resume a run (reload mid-run): same obstacles; stage 6 has
   another layout. Resume with the hero saved next to a rock: never inside.
9. **Fallback (FR-020)**: stage 2 looks and plays exactly as before (no obstacles).
10. **Performance (US5, SC-005)**: on an iPhone 11, stage 1 with the debug crowd at 3,000 enemies:
    compare the frame rate with the slice A build (the `dev` commit before this feature): within
    3 fps.

Tuning (count, scales, shapes, weights, gap, start clearance, shadow, fade, impact tint) changes
only `scripts/stage-art/config.ts` (then rebuild) and `src/data/stageLooks.config.ts`.
