# Quickstart: validating class-locked equipment (feature 031)

## Automated

```bash
npm run lint && npm run build && npm test
npm run verify:server
npm run typecheck:tests && npm run typecheck:cypress
```

E2E (server running with `DEV_TOOLS=1 RATE_LIMIT_PROFILE=test STARTER_WEAPONS=0 NODE_ENV=development`
on Postgres; see README.md#e2e-tests):

```bash
npx cypress run --spec cypress/e2e/class-lock.cy.ts
```

What the automated checks prove:

| Check | Proves |
|---|---|
| `equipmentRules.spec.ts` (every hero × every catalog base) | FR-001, FR-002, SC-001, SC-002 at rule level |
| `server/test/playerActions.spec.ts` class-lock cases | FR-003: 6 hero × wrong weapon pairs and wrong armor per slot refused with `ITEM_WRONG_CLASS`, nothing changed; jewelry on all 3 heroes allowed; unequip of a legacy wrong-class item allowed |
| `server/test/starterWeapons.spec.ts` | FR-011 |
| `usePlayerActions.spec.ts`, `useEquipWithTransfer.spec.ts` | FR-004 local refusal and server-refusal rollback with the class message |
| `InventoryGrid.spec.ts` / `ItemTooltip` spec, `PaperDollView.spec.ts`, `BlacksmithView.spec.ts` | FR-005, FR-005a, FR-006, US2 AS1–AS5 |
| `characterStatsRules.spec.ts`, `server/test/runs.spec.ts` | FR-010, SC-006 (no set bonus, same stats on both sides) |
| `BasicAttackSystem.spec.ts` + grep | FR-009, SC-005 |
| `class-lock.cy.ts` | US1 + US2 end to end on a phone-sized viewport (390 × 844) |
| `combatBalance.spec.ts`, `enemies.spec.ts` | FR-013, SC-008 (re-fit keeps the feature 016 windows) |
| `HudLayer.spec.ts`, `LevelUpDirector.spec.ts` | FR-014, FR-015, SC-009 |

SC-005 / SC-007 grep (same as tasks.md T019). The first must print nothing; the second may print only lines that state the feature 031 removal as a reason and the CSS false positive in `src/components/game/levelUp/cardIcon.ts`:

```bash
grep -rni "synergy" src tests server/src server/test cypress --exclude-dir=shared
```

```bash
grep -rni "class-match\|class-set-row\|ClassMatchBadge\|classSet\|CLASS_SET\|useClassSetCount\|matchLabelFor\|class set\|set bonus" src tests server/src server/test cypress --exclude-dir=shared
```

## Manual (user, phone)

1. Fresh account (or wiped data). Grant one item of every base from the Blacksmith dev panel
   ("all gear").
2. Character screen, Warrior shown: tap a Cloth item → tooltip shows "Can be equipped by Mage
   only" in red, no Equip button. Tap a Plate item → Equip works. Tap a ring → Equip works.
3. Open the helmet picker: only Plate helmets listed, no ★ anywhere. Switch to the Mage: the
   inventory tooltips and pickers follow at once.
4. Blacksmith: same tooltip behaviour; upgrade and enhance still work on any item.
5. Item tooltips of weapons show "Sword · Warrior weapon" etc.; rings and amulets show no class
   line. No "Plate Set N/5" line under the paper doll.
6. Start a run with each hero: arrows pierce, sword reach and bolt count are the weapon's base
   values (no synergy log line in the console). Kill speed on stage 1 feels like before the
   feature (enemy HP re-fitted, FR-013).
7. During a run (dev build): no DEV STATS pill grid and no Skill Bar; pick active skills up to a
   Mega — the Mega flash still plays, the pause screen still lists the skills, and the dev
   Performance overlay ("Stats" button) still works.
