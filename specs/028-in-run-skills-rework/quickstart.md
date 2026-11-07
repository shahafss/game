# Quickstart: validating feature 028

## Automated

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

```bash
npm run typecheck:tests && npm run typecheck:cypress
```

Key specs: `tests/unit/data/skillOffers.rules.spec.ts` (slots, levels, pairing, fallbacks, chest
picks), `runStats.rules.spec.ts` (order-free passives, SC-003), `runLevel.rules.spec.ts` (curve,
stage scale, pace model SC-001/SC-002), `activeSkills.rules.spec.ts` (fans, bounce order,
boomerang path, meteor fall, densest cells), `combatBalance.spec.ts` (FR-025 with 5%, SC-005),
`runLimits` specs (gold cards, SC-008), `tests/unit/systems/actives/*.spec.ts` (each active with
the phaser stub; zero allocations after the first cast), `LevelUpDirector.spec.ts`,
`SkillChestSystem.spec.ts`, `LevelUpModal.spec.ts`, `skillAssetsBudget.spec.ts` (SC-006).

E2E (CI or local with the dev server env of README.md#e2e-tests): the existing level-up flows
(`happy-path`, `run-loot`, `special-cooldown`) still pass with the new card keys.

## Art (by hand, once)

```bash
npm run skill-art:build
```

Expect a page ≤ 2048 px, 65 frames and a total under 524,288 bytes. `git status` shows only
`src/assets/skills/` (the effects atlas is untouched).

## Play test (user)

Start the dev server (`npm run dev`) and a stage-1 run with the DEV panel.

1. **Pace**: without dev XP, note the first three level-ups (expect about 25–35 s, then further
   apart). At 15:00 the run level is about 18–21 (17–20 picks). Repeat on stage 30: about the same.
2. **Slots and pairing**: with `cmd:debug-grant-xp`, pick 6 actives: no 7th is offered. Raise Twin
   Fang to 4 without Swift Feet: Blade Fury never shows. Take Swift Feet: Blade Fury can show.
3. **Each active** at levels 1, 4 and 5: Twin Fang daggers (dagger art, Mega = Dagger6 and
   piercing), Fireball explosion (hits a boss too), Meteor Strike (slanted fall, growing shadow,
   aims at crowds), Shuriken bounces enemy to enemy, Storm Star splits on its last hit, Toxic Pool
   cloud ticks, Venom Bloom pools from poisoned kills, Wind Boomerang hits out and back, Golden
   Ward ring hurts and pushes, Divine Halo larger.
4. **Passives**: DEV STATS before/after Might ×2 (+12% atk), Vitality (max and current HP up by the
   same), Haste (basic attack faster, active cooldowns unchanged), Focus (actives faster, special
   skill cooldown unchanged), Critical Eye still offered at 100% crit.
5. **Archer vs Warrior**: Twin Fang Lv1 fires at the same rate on both (SC-004).
6. **Boss skill chests**: kill the 05:00 boss (DEV jump); a tinted chest drops beside the loot
   chest; walking over it shows "Skill Chest" with 3 upgrades of owned skills, applied at once;
   Continue resumes. Same at 10:00; none at 15:00.
7. **Fallbacks**: with every slot full and most skills at 5, offers show heal / gold cards; gold
   adds to the run's gold.
8. **Resume**: quit during a run with actives and passives, resume: same skills and levels, same
   stats; a skill chest on the ground is still there.
9. **Device** (iPhone or mid-range Android, `npm run dev:phone`): all six actives at Mega on a
   late stage: no visible frame drop compared with today's busiest screen (SC-007).
10. **Revision 2 (the Megas)**: Fireball is three times as big and its Fire Explosion is centred on
    the enemy it hit (also against a shieldbearer and a boss). Meteor Strike's rock flies head
    first and lands on its shadow, with the Fire Explosion. Golden Ward / Divine Halo circle the
    hero's drawn middle (not his feet), orbs smaller and slower. Wind Boomerang level 5 is the
    Typhoon: whirlwinds in random directions that tick on everything inside. Storm Star (Shuriken
    level 5) is red fire, and its splits too. Venom Bloom level 5: black-purple pools with a green
    glow, twice as wide, cast and bloom pools alike. Divine Halo is one continuous band of 24 orbs
    with no gaps.
    **Revision 3**: the Fireball's explosion is the flame2 burst (the Fire Explosion is now the
    meteor's impact only). Divine Halo is 36 black-purple orbs of 18 px, a dark shade band and
    3 magenta running sparks; it hits within the band of plus or minus 9 px.
    **Revision 4**: Golden Ward levels 1–4 are 2, 3, 4 and 5 magenta running sparks (no more
    cyan orbs), faster each level (1.6 → 2.5 rad/s); an enemy is hit only where a spark's glow
    (7.2 px) touches it, and nobody is pushed. Divine Halo keeps its ring and band; its 3 sparks
    run faster than level 4's (3.0 rad/s) and hit on top of the band. Focus makes every level's
    sparks turn faster.
