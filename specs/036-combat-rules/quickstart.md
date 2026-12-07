# Quickstart: validate feature 036

## Automated

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

```bash
npm run typecheck:tests
```

Key unit specs (new or changed): `tests/unit/data/heroCombat.rules.spec.ts`, `tests/unit/data/runLevel.rules.spec.ts`
(or the existing run-level spec), `tests/unit/data/basicAttack.rules.spec.ts`, `tests/unit/data/combatBalance.spec.ts`,
`tests/unit/systems/LevelUpDirector.spec.ts`, `tests/unit/systems/BasicAttackSystem.spec.ts`, the attack strategy
specs, the crit-site specs, a RunScene hero-damage spec, `tests/unit/components/CharacterStatsPanel.spec.ts`.

E2E (server with `DEV_TOOLS=1`, see README.md#e2e-tests): `cypress/e2e/gear-slots.cy.ts`, `happy-path.cy.ts`,
`special-cooldown.cy.ts`, `levelup-cards.cy.ts` (level-up and stats flows) must still pass; a failure that also happens
on `dev` is a known flake.

## Manual (dev build, DEV tools)

1. **Defense** (US1): Warrior with stage-10 plate (Defense 27), stage 10; let a grunt touch the hero. The DEV combat
   readout's damage taken is about 79% of the same hit on a Mage. Blink shield: Mage blinks into a crowd, takes 0.
2. **Panel** (US1, US3): Warrior lobby shows `Defense 27 −21% damage taken`. A Mage above 50% crit chance shows
   `Crit Chance 50% max`; its Crit Dmg is unchanged. Play a Mage run on a stage you know to judge whether it needs
   tuning (no compensation was made, by design).
3. **Crit per enemy** (US3 AS7–AS9): a Warrior swinging into a tight group shows a mix of crit (`N!`) and normal
   damage numbers in one swing; a staff chain and a piercing arrow do the same.
4. **XP** (US2): stage 1, use the DEV XP grant to reach 25/30, then collect a big gem: after the pick the bar is not
   empty. With a large DEV grant, offers follow one after another.
5. **Resume** (US2 AS4): with an offer open and a part-full next bar, reload; the offer returns and, after the pick,
   the bar shows the carried XP.
6. **Bow / staff** (US4): Archer, stand where no enemy is in range for a few seconds; the first enemy that walks in is
   shot at once. Watch the dev fps readout in a dense crowd: no drop versus `dev`.
