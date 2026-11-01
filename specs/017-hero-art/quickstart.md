# Quickstart: validating hero art (feature 017)

## Prerequisites

- Node 22 (`.nvmrc`), `npm ci` (installs `sharp` as a dev dependency).
- For the build and the pack comparison only: the three CraftPix chibi packs (Armored Knight,
  Archer, Shaman; research R19) plus the Archer/Barbarian/Mage chibi pack 661390 (its Barbarian
  Warrior's Body, arms, Head and Face and its Archer Guy's Head and Face are used, R19.10, R19.13)
  and the Magician chibi pack 781165 (only its Magician_2's Head and Face, R19.13): five packs
  unzipped in one folder (`HERO_PACKS_DIR`, e.g. `~/Downloads`), see contracts/build-script.md.
- For E2E: the server running with `DEV_TOOLS=1`, `RATE_LIMIT_PROFILE=test`,
  `NODE_ENV=development` on a Postgres (README.md#e2e-tests).

## 1. Rebuild the assets (only when the packs, scales or mapping change)

```bash
HERO_PACKS_DIR=~/Downloads npm run hero-art:build
```

Expect: the console report lists 8 files in `src/assets/heroes/` (3 rig files, `parts.json`, 2
atlases × image + JSON), both atlases on one page each, and a total under 1 MB. Running it twice
gives no git diff.

Without the variable: `HERO_PACKS_DIR is not set …`, exit code 1, no file changed.

## 2. Automated checks

```bash
npm run lint && npm run build && npm test
```

Covers: look mapping (75 class-gear cases, empty slots → base look, amulet/ring, weapons by
type), part composition (`composePart`), frame lookup and facing dead zone (R19.4), the hitbox
centred at both facings, Spriter sampler fixtures, bake rules, atlas packer,
size budget (fails above 1 MB), the shared module's import boundary, glow on the new targets,
`HeroRigCanvas` / `HeroPortrait` data attributes, the result modal delay.

```bash
npm run typecheck:tests && npm run typecheck:cypress
```

## 3. Local comparison against the pack's own frames (skipped in CI)

```bash
HERO_PACKS_DIR=~/Downloads npx vitest run tests/unit/heroArt/packComparison.spec.ts
```

Expect: every hero × clip sample of the base characters, and every same-pack swapped character
(White Armored Knight, Archer 2–3, Shaman 1–2 folders; R19.8), passes (mask IoU ≥ 0.95, colour
diff ≤ 12/255); failures write side-by-side PNGs to the folder named in the output.

## 4. E2E

```bash
npm run test:e2e:ci
```

`cypress/e2e/hero-art.cy.ts`: dying shows the result screen only after the Died animation
(`deathAnimMs` 500 in `run:ended`; modal absent shortly after, present after); surrendering
shows it with no delay; the Character screen reports `data-look-*` for equipped gear.
`cypress/e2e/upgrades.cy.ts` T020: two filters on the +15 weapon and armor glow copy, small
filter areas.

## 5. By eye (user)

1. `npm run dev`, start a run with each hero, no gear (Warrior = Medieval Knight, Archer =
   Archer 1, Mage = Shaman 3, with the bare body of R19.10 and the bare head and face of R19.13:
   Barbarian, Archer Guy, Magician 2 heads): move left, right, up and down (3/4 view facing right, mirrored
   left, R19), stand still, swing, get hit. The hero faces the movement, breathes when idle,
   flashes white on a hit; the hitbox (dev physics debug) stays centred at both facings.
2. Equip each class set at common, rare and legendary: helmet (the head only: the face, eyes,
   brows and mouth, stays the hero's own with any helmet and in the blink), armor (body and
   arms), gloves, boots change on the hero to the pack's 1st, 2nd and 3rd character; swapped parts
   sit right (no gaps, a big helmet head not floating); the weapon (the game's sword, bow or staff
   PNG, same at every rarity, research R17) stays in the hand, on top.
3. Equip a plate helmet at epic: Templar head, no face drawn (the one helmet that hides it).
4. Weapon and armor at +6, +9, +11, +13, +15: outlines in 010's colours, pulse, aura from +11.
5. Character screen and carousel: same looks, blinking, crisp on a phone.
6. Die in a run: the hero falls (Dying, about 0.5 s), then the result screen.
7. iPhone 11: stage 40+, full crowd (`Crowd 3000` in the dev panel), +15 weapon and armor: the
   dev frame timings show no drop against the build before this feature.
