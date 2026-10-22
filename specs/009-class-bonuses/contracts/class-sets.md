# Contract: Class Set Bonuses (feature 009)

Shared data and rules in `src/data` (synced to the server by `server/scripts/sync-shared.mjs`), plus the UI rules tests check. The balance numbers are the proposal the user approves at the Phase B gate (FR-008, SC-005).

## Item class

| Kind | Class (hero id) |
|---|---|
| sword / plate | warrior |
| bow / leather | archer |
| staff / cloth | mage |
| amulet, ring, weapon type `none`, unknown base | none |

`getItemClassHero(baseId)` reads the catalog (`theme` → `GEAR_THEME_HERO`, `weaponType` → `WEAPON_TYPE_HERO`). The hero's set name is their theme: `HERO_GEAR_THEME` = warrior → plate, archer → leather, mage → cloth.

## Set count and tiers

- Set slots: weapon, armor, helmet, gloves, boots. Count = worn items in those slots whose class is the hero's own (0–5). Amulet and ring never count.
- Tiers (only the highest reached applies):

| Own-class pieces | Bonus on those pieces' stats |
|---|---|
| 0–1 | none |
| 2–3 | +10% |
| 4 | +20% |
| 5 | +30% |

- Each raised stat: `round2(value × (1 + 0.1 × level) × (1 + bonus))`, where `value` is the item's stored (rarity-scaled) base stat. Other worn items keep `round2(value × (1 + 0.1 × level))`, exactly as today.
- `computeCharacterStats(context)` takes a required `heroId` and applies this; nothing else changes in the stat sum (hero base, hero level, gear, passive tree).

## Balance effect (FR-008)

Budget points, 008 yardstick (1 point = 1 atk = 10 hp = 1 def = 5 moveSpeed = 0.05 attackSpeed = 0.02 critChance = 0.1 critDmg = 10 pickupRadius). Fully geared hero: 55 points (weapon 17, armor 10, helmet/gloves/boots 5 each, amulet 6, ring 7). A full own-class set is 42 of them, for every class.

| Tier | Example own-class pieces | Points in set | Extra points | Extra vs 55-point gear |
|---|---|---|---|---|
| 2 pieces, +10% | weapon + armor | 27 | +2.7 | +4.9% |
| 4 pieces, +20% | weapon + armor + 2 small pieces | 37 | +7.4 | +13.5% |
| 5 pieces, +30% | full set | 42 | +12.6 | +22.9% |

Legendary +10 multiplies every item's stats by 3.0 × 2.0 = 6 (as today), so a full set's extra is 75.6 points; the percentages stay the same.

Full sets at common +0, extra from +30%:

| Class set | Set totals (sword/bow/staff + 4 pieces) | +30% adds |
|---|---|---|
| Warrior, plate | atk 14, hp 110, def 12, attackSpeed 0.25 | atk +4.2, hp +33, def +3.6, attackSpeed +0.075 |
| Archer, leather | atk 12, hp 50, def 4, moveSpeed 40, attackSpeed 0.65 | atk +3.6, hp +15, def +1.2, moveSpeed +12, attackSpeed +0.195 |
| Mage, cloth | atk 23, hp 20, moveSpeed 10, attackSpeed 0.25, critChance 0.16, critDmg 0.2 | atk +6.9, hp +6, moveSpeed +3, attackSpeed +0.075, critChance +0.048, critDmg +0.06 |

(Per-piece rounding, as for upgrade levels today, may move the last digit. Small stats lose most: the Mage's crit chance pieces 0.08 / 0.04 / 0.04 become 0.10 / 0.05 / 0.05 at +30%, so the full cloth set gives critChance 0.20 instead of 0.208.) The hero–weapon synergies are unchanged and come on top. No retune of stages, enemies, drops or rewards. A hero with 0–1 own-class pieces has exactly today's stats.

## API surface

- No new endpoint, field, event, DB column or migration. The run loadout's `stats` (client `cmd:sync-loadout` and server `snapshotLoadout`) include the bonus because both use `computeCharacterStats`.

## UI rules checked by tests

- Character screen, under the paper doll: a button `data-testid="class-set-line"` for the shown hero reading "<Theme> Set N/5" plus an "ⓘ" mark, for every count 0–5 (Phase D feedback 2026-10-19: no bonus or next tier on the line). `<Theme>` is "Plate", "Leather" or "Cloth".
- Tapping it toggles `data-testid="class-set-tooltip"` (`aria-expanded` on the button follows it): title "Gear stats bonus", then rows `data-testid="class-set-tier"`, lowest first: "2 pieces: +10%", "4 pieces: +20%", "5 pieces: +30%". The highest reached tier's row has `data-current="true"` (0–1 pieces: none; 2–3: the 2-piece row; 4: the 4-piece row; 5: the 5-piece row). A second tap on the line or a tap anywhere outside closes it; changing the shown hero closes it.
- Stats panel totals include the bonus; no separate set row or per-stat set value.
- On the Character screen (slot cards, slot picker, inventory grid), items of the shown hero's class carry `data-testid="class-match"` (label "Matches <Hero name>"); other items, amulets and rings don't. The Enhancement screen shows no marker.
- Item cards and tooltips keep showing the item's own stats, without the set bonus.
