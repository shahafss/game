# Quickstart: validating feature 019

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

Covers: the effects atlas frames and budget, the build config, the arrow hit rule at many angles
(SC-002a), the projectile's arrow look and hitbox, the bow start point in both facings (SC-003),
the spark pool (no objects after set-up, skip when full, clock, clear; SC-004), the RunScene hit
flow (narrow phase, sparks, shield, pierce) and that bow/storm/skill-card rules are unchanged
(SC-002). See [research.md R12](./research.md).

## 2. Rebuild the effects atlas (needs the three packs in ~/Downloads)

```bash
npm run effect-art:build
```

Expected: the report lists 15 frames and a total well under 262,144 bytes; a second run leaves
`git status src/assets/effects` unchanged. With one pack folder renamed, it names that folder,
exits with an error and writes nothing.

## 3. By eye in the game (the check with the user)

```bash
npm run dev
```

Start a run with the Archer (bow):

- Every basic attack shows arrows, head first, in the art's colours, leaving the bow at the
  release (face left/right, walk and stand). Multi-shot fans and pierce look as before.
- Crit volleys show arrows of the same size as normal ones.
- Each arrow hit shows a short red splash spraying along the flight; a piercing arrow splashes on
  each enemy; a shieldbearer's front block shows only the block spark.
- Arrow Storm: three rings of arrows pointing outward from the hero, no green.
- Skill-card shots still show dots, no splash.
- Pause during a splash: it freezes; resume: it finishes. Win or die mid-splash: nothing stays.

Tune by eye (all in `src/data/effectArt.config.ts` / `heroArt.config.ts`): `ARROW_LENGTH_PX`,
`WEAPON_ART.bow.arrowStart`, `SPARK_SIZE_PX`, `SPARK_ORIGIN_*`,
`SPARK_SPRAY_ANGLE_RAD`, the depths.

## 4. Crowd performance (SC-005)

In a dev build, open the dev panel, spawn the 3,000-enemy crowd with the Archer at a high attack
speed, fire Arrow Storm, and compare the average frame time (dev timings) with the build before
this feature (`git stash` is not used: compare against a checkout of the previous commit). Within
2% passes; otherwise lower `ARROW_LENGTH_PX` first (research R6).
