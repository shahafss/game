# Quickstart: validating feature 027 (special skills rework)

## Prerequisites

- The CraftPix packs in `~/Downloads`: `craftpix-net-840730-free-animated-explosion-sprite-pack`,
  `craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games` and the five hero packs
  (see `src/assets/heroes/SOURCES.md`).
- `npm install` done.

## 1. Rebuild the art (by hand, once per art change)

```bash
EFFECT_PACKS_DIR=~/Downloads npm run effect-art:build
```

```bash
HERO_PACKS_DIR=~/Downloads npm run hero-art:build
```

Expected: the effects build prints 58 frames and a total of about 430 KB of 524,288 bytes, then
writes 2 files. The hero build finishes without a placement error, and `git diff --stat
src/assets/heroes` shows `warrior.rig.json` and `archer.rig.json` changed.

## 2. Automated gates

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

These cover (contracts in [contracts/](./contracts/)):
- SC-001: `expectedSkillHit` at `bandGearedPower(10, 15)` ≈ 571 / 2,037 / 178 (Cleave / Blink /
  Storm per arrow), against today's 149 / 325 / 22.
- SC-002, SC-003: every target hit by `hitArea` gets one `onDamageDealt`; bosses are hit and never
  pushed; crits are rolled per target.
- SC-004: the core shows frame 0 at the end of the window; the charge runs on the raw delta while
  `timeScale` is 0.2.
- SC-005: 48 arrows over 2,400 ms, each from hero + orbit offset, straight outward.
- SC-006: no damage at the tap; damage at 600 ms.
- SC-007: 100 casts of each skill, zero `add.*` / `make.*` / `tweens.add` / `time.delayedCall` /
  texture calls after construction.
- SC-009: the effects budget test (≤ 512 KB) and the hero budget test (≤ 1 MB).

## 3. Play-test with the user (desktop, `npm run dev`, dev tools on)

Start a run with each hero (SPACE or the HUD button fires the skill):

| Hero | Check |
|------|-------|
| Warrior | The Jump Start then Jump Loop clips play, the hero rises about 55 px with a shrinking shadow and lands at about 0.6 s. Shake, cracks that fade, a dust ring, and the inner then outer ring of spikes that rise and sink. Enemies are pushed and a boss is not. One number per target, with some crits orange. Try every armor look and no armor (Barbarian). |
| Archer | The Throwing clip plays, the held bow hides and the thrown bow spins out (with its glow on a +6 bow). It orbits 3 times on a widening orbit, and the arrows form spiral arms. No basic attacks while the bow is out. It returns and shows in the hand. Try every look and the bare Archer Guy. |
| Mage | During the 2 s window, the purple circle stays on top while bolts snap in, the dome shrinks and the core gathers into a point. Then the departure flash and the Explosion_5 blast at the landing, and a boss in range takes damage. Repeat with the dev speed lowered, and pause mid-window (everything freezes). |
| All | End the run (quit, die, win) during each skill: nothing is left on screen and no arrow or damage comes after the end. |

Tuning by eye with the user (values in `src/data/specialSkills.config.ts`): core size, bolt rate,
dome alpha, spike size, circle colour (purple → cyan if it looks bad), and the Explosion_6 landing
swap (research R1a) if Explosion_5 looks bad.

## 4. Device check (SC-008)

On an iPhone 11-class device (`npm run dev:phone`), spawn 3,000 enemies with the dev panel and
cast each skill several times. With the dev timing panel open (`DevTimings`), compare the average
frame time during casts with the build before this feature (stay within 5%) and look for frames
over 50 ms at the cast, the landing or the burst of 100 damage numbers (research R6).
