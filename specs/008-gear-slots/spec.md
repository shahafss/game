# Feature Specification: Helmet, Gloves and Boots Slots and Themed Gear

**Feature Branch**: `008-gear-slots`

**Created**: 2026-10-18

**Status**: Approved (Phase A, 2026-10-18)

**Input**: User description: "Feature 008 — new gear slots: helmet, gloves and boots (roadmap step 3 "Single-player depth", first slice; docs/vision.md §4.1). Gear goes from 4 slots (weapon, armor, amulet, ring) to 7 slots (weapon, armor, helmet, gloves, boots, amulet, ring). Each hero keeps its own loadout across all 7 slots; the inventory stays shared; any hero can equip any gear in the new slots. New catalog items exist for the three new slots and can drop from runs (claimed via the server's run claims), be equipped/unequipped, upgraded (existing +0..+10 rules) and dismantled through the existing server actions, with their stats counting toward hero stats in runs. The server owns all player state (constitution v2.1.0, Principle II): slot rules live in shared src/data rules synced to the server, server actions validate and apply equips with the ledger where currencies change. UI (paper doll, inventory, stats panel, enhancement screen) shows the 7 slots, mobile-first. Class bonuses for own-class gear are explicitly OUT of scope (next feature). The balance effect of the new items (more total stats per hero, loot table share) must be stated explicitly in the spec. Branch from 007-server-owned-state."

Context: roadmap step 3 ("Single-player depth", `docs/vision.md` §8) is split into features of about 007's size or smaller. On 2026-10-18 the user chose this slice for 008: the three new slots, without class bonuses. During clarification the user widened the catalog: armor, helmet, gloves and boots each get plate, leather and cloth variants, and amulet and ring get more variants, so the class-bonus feature can build on themed gear. Class bonuses become the next feature, then upgrades to +15, enhancement stones, and class-favoured stages with focus targeting. Feature 007 is the base: the server owns player state, every lobby change is a server action, and loot from a run is claimed on the server.

## Clarifications

### Session 2026-10-18

- Q: How strong are the new helmet, gloves and boots compared with the existing gear? → A: Half strength: each new piece has about half the stat budget of an existing armor, amulet or ring piece at the same rarity and level, so a fully geared hero gains about 1.5 existing pieces' worth of stats and no retuning is needed (FR-004, FR-012).
- Q: How do gear drops split between slots? → A: Every catalog item stays equally likely (today's rule). *(Numbers superseded by the catalog answers below: with three items per slot, each slot gets 1/7 of gear drops, FR-006.)*
- Q: Where do helmets, gloves and boots go in the inventory filters? → A: Under the existing "Armor" filter; no new filter (FR-010).
- Q: How many catalog items does each new slot get? → A: Three per slot now, plate, leather and cloth, including the existing armor slot (FR-004).
- Q: What happens to the existing "Vest of Dexterity"? → A: It becomes the leather armor, with the same identity and stats, so every owned vest is unchanged; a plate armor and a cloth armor are added (FR-004, SC-005).
- Q: Do plate, leather and cloth differ in stats before class bonuses exist? → A: Yes. Same total stat budget within a slot, different themes: plate leans to health and defence, leather to movement and attack speed, cloth to attack and critical hits (FR-004).
- Q: With 17 items, "every item equal" would cut amulet and ring to 5.9% each. How should drops split? → A: Add more amulets and rings now; jewelry doesn't need class-specific stats. Read as three amulets and three rings (the existing one plus two new each), so every slot has three items and "every item equal" gives each slot 1/7 of drops (FR-004, FR-006). Confirmed by the user at the spec gate.

### Session 2026-10-19

- Q: A Warrior with a sword got +20% attack speed at run start (an existing hero–weapon synergy) that the stats panel didn't show and that was lost on the next stat recalculation, so run stats didn't match the panel (SC-002). What should change? → A: Every hero–weapon synergy changes how the attack behaves, never a stat. The Warrior + sword synergy becomes +30% sword hit radius (140 → 182 px) instead of +20% attack speed; Archer + bow (+1 pierce) and Mage + staff (+1 bolt) are unchanged (FR-015).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Heroes wear helmet, gloves and boots (Priority: P1)

A player opens a hero's Character screen and sees seven gear slots: weapon, armor, helmet, gloves, boots, amulet and ring. They pick a helmet, gloves or boots from the shared inventory and equip it; the hero's stats go up, and in the next run the hero is stronger by exactly that amount. Any hero can wear any helmet, gloves or boots, and each hero keeps their own pieces.

**Why this priority**: this is the feature. Without equipping, the new items are worthless.

**Independent Test**: with an account that owns one helmet, one pair of gloves and one pair of boots (granted with the existing development tools), equip them on one hero, check the stats panel, start a run and confirm the hero's in-run stats include them; switch to another hero and confirm their slots are empty.

**Acceptance Scenarios**:

1. **Given** a hero with an empty helmet slot and a helmet in the inventory, **When** the player equips the helmet, **Then** the server accepts it, the helmet shows in the hero's helmet slot, and the stats panel includes the helmet's stats.
2. **Given** a helmet worn by the Warrior, **When** the player equips the same helmet on the Mage, **Then** it moves to the Mage and the Warrior's helmet slot is empty (same rule as the existing slots: an item is worn by at most one hero).
3. **Given** a hero wearing gloves, **When** the player equips other gloves, **Then** the new gloves replace the old ones, which go back to the inventory unequipped.
4. **Given** a hero wearing boots, **When** the player unequips them, **Then** the slot is empty and the hero's stats drop by the boots' stats.
5. **Given** a hero wearing all seven slots, **When** a run starts, **Then** the hero's in-run stats equal the stats panel's numbers.
6. **Given** a helmet, **When** the player equips it, **Then** it always goes to the helmet slot (an item only fits its own slot; the equip action takes the slot from the item), and an unequip naming a slot that doesn't exist is refused.

---

### User Story 2 - The new items drop from runs (Priority: P1)

During a run, enemies, elites and boss chests can drop helmets, gloves and boots, just like the existing gear. Collected pieces are claimed on the server and are in the inventory afterwards, with the same rarity rules as other drops.

**Why this priority**: the only way a normal player gets the new items.

**Independent Test**: play runs (or use the development drop tools) until a helmet, gloves or boots drops; collect it, finish the run, and find it in the inventory with the rarity it showed in the run.

**Acceptance Scenarios**:

1. **Given** a run in progress, **When** a gear drop is rolled, **Then** it can be a helmet, gloves or boots, with the share stated in FR-006.
2. **Given** a collected helmet, **When** the run ends, **Then** the helmet is in the account's inventory, recorded like every other claimed item.
3. **Given** a run is still active, **When** the player looks at a helmet that run dropped on any device, **Then** it is greyed out and can't be equipped, upgraded or dismantled until the run ends (existing 007 rule, FR-010a).

---

### User Story 3 - Upgrade and dismantle the new items (Priority: P2)

On the Enhancement screen, helmets, gloves and boots can be upgraded from +0 to +10 and dismantled, with the same costs, chances and refunds as any other item of that rarity and level.

**Why this priority**: keeps the new items on equal terms with the old ones; the rules already exist, so this mostly means the screens list the new items.

**Independent Test**: upgrade a pair of gloves a few times and dismantle a pair of boots; confirm the costs and refunds match those of an armor piece of the same rarity and level.

**Acceptance Scenarios**:

1. **Given** gloves at +3, **When** the player upgrades them, **Then** the cost, success chance shown and result follow the existing upgrade rules for +3.
2. **Given** boots of a given rarity and level, **When** the player dismantles them, **Then** the refund equals that of any other item with the same rarity and level, and the change is recorded in the ledger.
3. **Given** a worn helmet that is upgraded, **When** the upgrade succeeds, **Then** the hero's stats panel shows the new value at once.

---

### User Story 4 - Choose between plate, leather and cloth (Priority: P2)

Armor, helmets, gloves and boots come in plate, leather and cloth, each leaning to different stats, and there are now several amulets and rings. A player compares variants and picks the stat mix that suits a hero, although any hero can wear any of them.

**Why this priority**: gives the new slots real choices and prepares themed gear for class bonuses; the slots work without the variants.

**Independent Test**: grant one plate, one leather and one cloth helmet with the development tools; check that each shows its theme and different stats, and that the same helmet gives the Warrior and the Mage identical stats.

**Acceptance Scenarios**:

1. **Given** a plate, a leather and a cloth item of the same slot, rarity and level, **When** the player compares them, **Then** each shows its theme and a different stat mix with about the same total budget.
2. **Given** a cloth helmet, **When** the Warrior wears it, **Then** the Warrior gets exactly the stats the Mage would get (no class bonus in this feature).
3. **Given** an account that owned a "Vest of Dexterity" before the update, **When** the player opens the inventory, **Then** the vest is there with the same stats and level, shown as the leather armor.

---

### User Story 5 - Find the new items in the inventory (Priority: P3)

The inventory's filters and sorting cover the new items, so a player can find helmets, gloves and boots quickly on a phone.

**Why this priority**: convenience; the items are usable without it.

**Independent Test**: own several items of every slot; use each filter and check that every item appears under exactly the filters that should show it.

**Acceptance Scenarios**:

1. **Given** items of all seven slots, **When** the player chooses the "Armor" filter (FR-010), **Then** helmets, gloves and boots are listed and nothing is missing from "All".
2. **Given** an item tile for a helmet, gloves or boots, **When** it is shown anywhere in the game (inventory, paper doll, drop, results), **Then** its slot is recognisable by name and icon.

---

### Edge Cases

- **Existing accounts**: items and loadouts from before this feature are unchanged (an owned vest simply counts as the leather armor); the new slots are simply empty.
- **A run active while the update ships**: a run that started before the update keeps working. The server decides each claimed drop with its current rules, so the item shown on the ground may differ from the one granted; the results and inventory show what was granted, and nothing outside the server's limits is ever granted. (Rare: handle simply, no migration of active runs; plan research R6.)
- **Older client against the new server**: client and server ship together; a stale browser tab that doesn't know the new slots may show them wrongly until reloaded, but it never sends actions for them, so the account can't be corrupted. (Rare: no extra version handling.)
- **Unknown slot in an action**: refused with the existing "unknown slot" error, as today.
- **Full inventory**: the new items obey the existing inventory rules; this feature adds no new limit.
- **Hero stats display**: with seven slots filled, the stats panel and paper doll still fit a 390×844 portrait screen without horizontal scrolling.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The game MUST have seven gear slots: weapon, armor, helmet, gloves, boots, amulet and ring. Each hero has their own loadout of up to one item per slot; the inventory stays shared by all heroes.
- **FR-002**: Any hero MUST be able to equip any helmet, gloves or boots. An item fits only its own slot, and an item is worn by at most one hero at a time (the existing equip rules, extended to the new slots).
- **FR-003**: Equipping and unequipping the new slots MUST be server actions validated against the current player state (ownership, slot, item not locked by an active run), the same as the existing slots. As today, equips change no currency and write no ledger rows.
- **FR-004**: The catalog MUST hold three items for every slot (21 in total), each using the existing five rarities and upgrade scaling:
  - **Weapon**: the existing sword, bow and staff, unchanged.
  - **Armor, helmet, gloves, boots**: a plate, a leather and a cloth item each. Plate is themed to the Warrior, leather to the Archer, cloth to the Mage. Within a slot the three share the same total stat budget but lean to different stats: plate to health and defence, leather to movement and attack speed, cloth to attack and critical hits. The existing "Vest of Dexterity" is the leather armor and keeps its identity and stats.
  - **Amulet, ring**: three each, the existing one plus two new ones with different stat mixes, not tied to a class.
  - **Stat budgets**: armor, amulet and ring items keep the stat budget of today's vest, amulet and ring. Helmet, gloves and boots items each have about half the stat budget of an existing armor, amulet or ring piece, so the three new slots together add about 1.5 existing pieces' worth of stats to a fully geared hero.
- **FR-005**: The stats of worn helmets, gloves and boots MUST count toward the hero's stats everywhere the existing gear counts: the stats panel, the run start, and in-run combat. The server's view of a run's loadout MUST include all seven slots.
- **FR-006**: Every catalog item, including all new ones, MUST be able to drop wherever gear drops today (regular enemies, elites, boss chests), decided by the run's server-provided seed, and be claimed through the existing run claims within the server's limits. The number of gear drops per run MUST stay the same as today; only which items drop changes. Every catalog item stays equally likely (today's rule). With 21 items (three per slot), each item gets 1/21 ≈ 4.8% of gear drops and each slot 1/7 ≈ 14.3%. Compared with today: weapons fall from 50% to 14.3% of drops (each weapon type from 16.7% to 4.8%); armor, amulet and ring each fall from 16.7% to 14.3%; helmet, gloves and boots get 14.3% each.
- **FR-007**: All new items MUST be upgradable from +0 to +10 and dismantlable with the existing costs, success chances, level-drop rules and refunds (by rarity and level, not by slot). Upgrades and dismantles stay server actions recorded in the ledger.
- **FR-008**: The active-run item lock (007 FR-010a) MUST apply to the new items: items an active run granted can't be equipped, upgraded or dismantled on any device until the run ends.
- **FR-009**: The Character screen MUST show all seven slots of the selected hero in a layout that fits a 390×844 portrait screen and works by touch; the existing locked "Gloves"/"Boots" placeholders are replaced by real slots.
- **FR-010**: The inventory filters MUST cover every slot, so each item appears under "All" and under the filter for its kind. Helmets, gloves and boots go under the existing "Armor" filter (Armor = armor, helmet, gloves, boots; Weapon and Jewelry unchanged); no new filter is added.
- **FR-011**: The Enhancement screen MUST list and handle all new items like the existing ones.
- **FR-012**: The balance effect of this feature MUST be stated in numbers in the plan (exact stats per item) and approved by the user. As specified here: (a) a fully geared hero gains about 1.5 existing non-weapon pieces' worth of stats from helmet, gloves and boots, at equal rarity and level; (b) armor, amulet and ring variants don't raise the ceiling of those slots, they only offer other stat mixes; (c) gear drops shift as in FR-006, most notably a given weapon type becomes about 3.5 times rarer (16.7% → 4.8% of drops). Stages, enemies and rewards are not retuned in this feature unless the user decides otherwise.
- **FR-013**: The game rules for slots, the new catalog items and the drop share MUST live in the shared rules used by both the game and the server, so the server applies the same rules the game shows (constitution Principles I, II and IX).
- **FR-015**: Hero–weapon synergies MUST change only how the basic attack behaves, never a hero stat, so in-run stats always equal the stats panel (SC-002). The Warrior + sword synergy gives +30% sword hit radius (140 → 182 px) in place of +20% attack speed; the Archer + bow and Mage + staff synergies stay as they are.
- **FR-014**: Class bonuses for own-class gear are out of scope. Plate, leather and cloth items carry their class theme (shown on the item, for example in its name or details) but give every hero exactly the same stats; amulets and rings have no class.

### Key Entities *(include if feature involves data)*

- **Gear slot**: one of seven places on a hero where one item can be worn: weapon, armor, helmet, gloves, boots, amulet, ring.
- **Catalog item**: a base item for one slot, with a name, icon and base stats; armor-like items (armor, helmet, gloves, boots) also have a theme. Rarity and upgrade level work as for every item.
- **Gear theme**: plate (Warrior), leather (Archer) or cloth (Mage); weapons keep their existing type (sword, bow, staff). Purely descriptive in this feature; the next feature uses it for class bonuses.
- **Hero loadout**: per hero, which owned item is worn in each of the seven slots. Owned by the server.
- **Drop share**: the chance that a gear drop is of a given slot or base item; part of the shared drop rules.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A player can equip a helmet, gloves and boots on a hero in under 30 seconds from the lobby, on a phone-sized screen, with no scrolling sideways.
- **SC-002**: In 100% of tested cases, a hero's in-run stats equal the stats panel's numbers with all seven slots filled.
- **SC-003**: Over a large number of simulated gear drops (at least 10,000), the share of each slot matches the decided drop share within 1 percentage point.
- **SC-004**: Upgrade costs, success chances and dismantle refunds for the new items equal those of an existing item of the same rarity and level in 100% of tested cases.
- **SC-005**: Every account that existed before the update keeps exactly the same items, stats, levels, loadouts and currencies after it.
- **SC-006**: The balance effect (FR-012) is written down with numbers before implementation starts and is approved by the user; at equal rarity and level, the three new slots together add no more than about 1.5 existing non-weapon pieces' worth of stats.

## Assumptions

- Item names, icons and exact stats are set in the plan within FR-004's budgets and themes; the existing items keep their stats.
- The paper doll keeps its current look (slots on both sides of the hero portrait); the exact arrangement of seven slots is a layout choice made in the plan.
- `docs/vision.md` §4.1 is updated with the armor themes (plate, leather, cloth) and the 21-item catalog, as the constitution asks when a feature fills in a vision decision.
- No new currency, material, inventory limit or ledger reason is needed; upgrades and dismantles reuse the existing ones.
- Starting gear for new accounts is unchanged (no free helmet, gloves or boots).
- The development tools that grant or drop items can produce the new items, so they can be tested without grinding.
- No change to how many items drop per run, to rarity odds, to stages or to enemies.
