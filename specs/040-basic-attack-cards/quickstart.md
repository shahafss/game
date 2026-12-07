# Quickstart: validating feature 040

## Automated

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

Focused unit suites (new or changed): `tests/unit/data/basicAttackCards.spec.ts`,
`tests/unit/data/basicAttackTargeting.spec.ts`, `tests/unit/data/skillOffers.rules.spec.ts`,
`tests/unit/data/skillsCatalog.spec.ts`, `tests/unit/systems/attacks/*`, `tests/unit/systems/LevelUpDirector.spec.ts`,
`tests/unit/systems/LightningEffectSystem.spec.ts`, `tests/unit/components/levelUp/cardFace.spec.ts`,
`tests/unit/components/acquiredSkills/acquiredSkills.spec.ts`, `tests/unit/cardArt/cardIconAssets.spec.ts`, `tests/unit/data/combatBalance.spec.ts`, and for Revision 3 `tests/unit/entities/Projectile.spec.ts`,
`tests/unit/systems/VolleyTrailSystem.spec.ts`, `tests/unit/game/RunSceneProjectileHit.spec.ts`.

## Manual play check (`npm run dev`, DEV tools)

1. **Archer without the card**: start stage 1. Shots come visibly less often than on `dev`; each arrow's damage
   number is about 1.9× as large.
2. **Offers**: grant XP repeatedly (DEV "grant XP"). Only the playing hero's card appears, first as "Lv.2". It never
   appears for another hero, and never with no weapon equipped.
3. **Mage**: pick Chain Lightning at each offer; spawn a crowd (DEV "spawn crowd"). Count beams per attack: 2, 3,
   6; take Haste, then Void Storm: up to 12 purple beams.
4. **Archer**: Multishot: 2, then 3 arrows at different enemies; with one enemy, the extra arrows fan out at 16° steps (Revision 2; was 14°);
   Lv.4 arrows pass through an enemy; Hunter's Volley: 5 golden arrows.
5. **Warrior**: Cleave: wider swing; a slash behind; longer reach; Trinity Slash (was Whirlwind) hits all around with three slashes and sometimes pushes enemies away.
6. **Slots**: fill 6 actives first: the card is no longer offered. Take the card first: only 5 normal actives can
   follow.
7. **Haste card**: shows Wind Boomerang and the hero's card as partners.
8. **Resume**: reload with the card at Lv.3; the attack keeps its Lv.3 shape and the pause screen lists the card.
9. **Phone**: on the reference phone, a full crowd with each Mega shows no visible frame drop compared with no card.

## Revision 1 play check (2026-11-23, T023) — replaces steps 3–5 where they differ

3a. **Mage**: at Lv.4 and Void Storm, walk while casting: every bolt's first beam stays attached to the staff.
3b. **Void Storm**: violet lightning with its dark outline and bright core, violet halos with a white core, and a soft
    black-purple shadow along every bolt and under every hit (preview B). Levels 1–4 and Void Blink stay cyan.
4a. **Hunter's Volley**: 5 solid gold arrows, a bit bigger than plain ones, each with a gold glow, a fading gold-orange
    trail and a few sparkles (preview C). Arrows still hit like plain arrows (no bigger hit area).
5a. **Warrior**: Lv.2 wider and 15% longer; Lv.3 adds the slash behind; Lv.4 looks like Lv.3 but pushes more often;
    Trinity Slash (was Whirlwind) hits all around at the same reach (×1.15). Only some hits push (about 3 in 10 without the card, rising to
    1 in 2 at Trinity Slash), always the same short distance. A crowd can still reach and hurt the Warrior at Trinity Slash (he is
    beatable).


## Revision 2 play check (2026-11-26, T030) — replaces the Warrior Mega and volley steps where they differ

4b. **Volley lanes**: at Multishot Lv.2–5 and Hunter's Volley, shoot at a lone enemy: the arrows leave side by side
    with visible gaps (about 24 px apart; untargeted arrows 16° apart, was 14°) from the bow, not as one blob, and arrow 0 still reaches the enemy; with two enemies in range no side arrow without a target of its own crosses the volley as it leaves the bow (an arrow aimed at the second enemy flies straight at it). (Revision 3: the arrows then curve onto their
    enemies, so every arrow now hits a lone boss; see 4c.)
5b. **Trinity Slash**: the Mega card, flash, skill list and pause screen say "Trinity Slash". Its three slashes are
    red-black with a hot white-yellow core, gold ember sparks twinkle along each slash and fade, and the ground inside
    the ring darkens softly (preview L). Levels 1–4 keep the orange fire. A Mage or Archer run looks unchanged.
6b. **Mega offers**: take a card to level 4 and own its pair (e.g. Haste for the basic-attack card): the Mega shows on
    about 4 in 5 of the next level-ups, always in the first slot, until picked (never in another slot); when nothing else is left to offer, the Mega
    is always offered; also for a skill Mega (e.g. Fireball
    Lv.4 with its pair).

## Revision 3 play check (2026-11-29, T033) — adds to step 4b

4c. **Locked arrows**: at Multishot Lv.2, Lv.3 and Hunter's Volley, against one boss (DEV tools) and one lone enemy:
    the arrows leave in the fan, then curve in and every arrow hits it. With two enemies, every arrow ends at one of
    them. Kill an enemy while arrows fly at it: those arrows fly straight on. The golden trail bends along the curve (no
    stiff streak swinging round). Against a small enemy very close to the hero, the side arrows loop round before they
    hit (accepted; does it look acceptable?). Judge: does the curve look right, and is the Archer now too strong on
    bosses? Tuning: `ARROW_HOMING_DELAY_MS`, `ARROW_HOMING_TURN_START_DEG_PER_S`,
    `ARROW_HOMING_TURN_GROWTH_DEG_PER_S2` in `src/data/basicAttackCards.config.ts` (start values 100 ms, 300 deg/s,
    1200 deg/s²).
