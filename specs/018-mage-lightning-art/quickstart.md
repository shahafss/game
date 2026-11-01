# Quickstart: validating feature 018

## 1. Automated gate

```bash
npm run lint && npm run build && npm test
```

Covers: effects budget and atlas frames, build input check, staff tip maths, the effect pools
(no objects created after set-up, skip when full, frame stepping, clear), and the attack (beams
from the staff tip and between chained enemies, a halo per target, damage unchanged, no Graphics
or tweens). See [research.md R10](./research.md).

## 2. Rebuild the effects atlas (needs the pack in ~/Downloads)

```bash
npm run effect-art:build
git status src/assets/effects
```

Expected: the report lists 6 frames and a total well under 262,144 bytes; on a second run
`git status` shows no change. With `EFFECT_PACKS_DIR=/nonexistent` it prints the missing folder,
exits with an error and changes nothing.

## 3. By eye in the game (the check with the user)

```bash
npm run dev
```

Start a run with the Mage holding a staff (synergy: 2 bolts):

- Each attack shows a flickering cyan lightning beam from the staff's crystal to the first enemy
  and from it to the second; a cyan halo flashes on each; no purple.
- Turn left/right, walk and stand: the beam always leaves the crystal.
- Targets, damage numbers and fire rate look as before.
- Pause (ESC) during a beam: it freezes; resume: it finishes. Die or win mid-beam: nothing is left
  on screen afterwards.
- Dev crowd spawn (3,000): no visible frame-rate drop compared with the previous build.

Tune by eye if needed (all in `src/data/effectArt.config.ts` / `heroArt.config.ts`): beam width,
additive blending, halo cyan, the staff's beam start point (`WEAPON_ART.staff.beamStart`).
