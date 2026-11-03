# Quickstart: validating feature 023

## 1. Automated gate

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

```bash
npm run typecheck:tests
```

Covers: the effects atlas frames and budget, the build config, the slash placement at many aims
in both facings (SC-003), the slash pool (no objects after set-up, hidden until the wind-up ends,
12 frames in 300 ms, frozen at zero delta, follows the hero, skip when full, clear; SC-004,
SC-005), the sword's splashes and the fist unchanged, and that hits, damage, crits, knockback and
the swing are unchanged (SC-002). See [research.md R12](./research.md).

## 2. Rebuild the effects atlas (needs the four packs in ~/Downloads)

```bash
npm run effect-art:build
```

Expected: the report lists 27 frames and a total under 262,144 bytes; a second run leaves
`git status src/assets/effects` unchanged. With the 837255 pack folder renamed, it names that
folder, exits with an error and writes nothing.

## 3. By eye in the game (the check with the user)

The dev server in this worktree uses another port than the main checkout (the API stays on 3000):

```bash
npx vite --port 5175
```

Start a run with the Warrior (sword; its reach is 117 px with the hero-weapon synergy, so the fit
is judged there):

- Every attack shows the fire slash once, in its own colours, starting as the sword starts to
  slash; no pale wedge or outline. Crits look the same.
- Aim right, left, up, down and diagonally: the slash covers the area that gets hit (outer edge
  at about the reach, body over the 90° wedge), sweeping the same way as the sword in both
  facings; it stays with the hero while walking.
- The first two frames (the build-up streak, about 50 ms) are drawn beside the hero, outside the
  hit wedge (research R1); accepted by the user at the Phase B gate as the swing's build-up,
  re-checked here with the final tuning.
- Each enemy or boss hit shows one red splash spraying away from the hero; a swing into a crowd
  may skip some splashes; damage numbers and kills are as before.
- The fist (no weapon) still shows its drawn arc and no splash.
- Pause mid-slash: it freezes; resume: it finishes. Win, die or quit mid-slash: nothing stays.
- Change the game speed (dev timings): the slash plays faster/slower with it.

Tune by eye (all in `src/data/effectArt.config.ts`): `SLASH_ORIGIN_X/Y`,
`SLASH_FORWARD_ANGLE_RAD`, `SLASH_REACH_FRACTION`, `SLASH_ART_ARC_DEG`, `SLASH_FPS`,
`SLASH_DEPTH`.

## 4. Crowd performance (SC-006)

In a dev build, spawn the 3,000-enemy crowd from the dev panel with the Warrior at a high attack
speed and compare the average frame time (dev timings) with the build before this feature (a
checkout of the previous commit, not `git stash`). Within 2% passes; otherwise lower the slash
build scale first (research R9).
