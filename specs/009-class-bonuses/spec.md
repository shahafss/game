# Feature Specification: Class Bonuses for Own-Class Gear

**Feature Branch**: `009-class-bonuses`

**Created**: 2026-10-19

**Status**: Approved (Phase A, 2026-10-19)

**Input**: User description: "Feature 009 — class bonuses (roadmap step 3 "Single-player depth", second slice; docs/vision.md §4.1). Any hero can equip any gear; a hero gets extra benefit from gear of their own class. Weapons map to a class via weaponType (sword = Warrior, bow = Archer, staff = Mage); armor-like gear (armor, helmet, gloves, boots) maps via the catalog theme (plate = Warrior, leather = Archer, cloth = Mage). Amulets and rings are classless and never give a class bonus. The form of the bonus (percentage on the item's stats, an extra effect, or a set bonus), how it relates to the existing hero–weapon synergies (008 FR-015: synergies change attack behaviour only, never stats; Warrior + sword = +30% sword reach, Archer + bow = +1 pierce, Mage + staff = +1 bolt), whether and how the stats panel and item views show the bonus, and the balance effect in numbers are open design questions for the user. Constraints: every rule that changes player state or combat lives in shared pure logic used by the game and the server; in-run stats must keep equal the stats panel; no DB migration expected unless the design needs one; the balance effect must be stated in numbers and approved. Builds on 008 (7 slots, 21-item themed catalog)."

Context: roadmap step 3 ("Single-player depth", `docs/vision.md` §8) is split into small features. 008 shipped seven gear slots and a 21-item catalog in which every weapon has a type (sword, bow, staff) and every armor-like item a theme (plate, leather, cloth), each tied to one hero; in 008 the theme is descriptive only. This feature makes it matter: a hero wearing gear of their own class gets more from it. After 009 come upgrades to +15, enhancement stones, and class-favoured stages with focus targeting.

## Clarifications

### Session 2026-10-19

- Q: What form should the class bonus take? → A: A set bonus: it depends on how many own-class pieces the hero wears together (FR-002).
- Q: Which pieces count toward a set, and at how many does the bonus unlock? → A: The weapon, armor, helmet, gloves and boots all count (up to 5 pieces); tiers unlock at 2, 4 and 5 own-class pieces (FR-002).
- Q: What does each tier give? → A: The stats of the worn own-class pieces get +10% at 2 pieces, +20% at 4 and +30% at 5; only the highest reached tier applies (FR-002, FR-003, FR-008).
- Q: What happens to the existing hero–weapon synergies? → A: They stay exactly as they are: an own-class weapon alone still triggers its synergy, and the set bonus comes on top (FR-005).
- Q: How does the Character screen show the set bonus? → A: A set line under the paper doll (for example "Plate set 3/5 · +10% (4 pieces: +20%)"), stats panel totals that include the bonus, and a small match marker on own-class items; no per-stat breakdown (FR-006). (Set line text superseded by the Phase D feedback below.)

### Session 2026-10-19 (Phase D feedback)

- Q: The set line's "+10% (4 pieces: +20%)" is unclear (10% of what?) and too long. What should the line show? → A: Only the set name and count with an info mark, for example "Plate Set 2/5 ⓘ". Tapping the line opens a small tooltip titled "Gear stats bonus" with the rows "2 pieces: +10%", "4 pieces: +20%", "5 pieces: +30%"; the highest reached tier is highlighted (none below 2) (FR-006).
- Q: Should the match marker (the small gold ★ in the tile corner) change? → A: No, keep the star.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An own-class set makes a hero stronger (Priority: P1)

A player dresses the Warrior in plate and a sword. With two own-class pieces the stats of those pieces rise by 10%, with four by 20%, with all five by 30%. The same pieces on the Mage give only their normal stats. The stats panel and the run agree on the hero's numbers.

**Why this priority**: this is the feature; it gives each hero a reason to wear their own class's gear and the player a reason to build all three heroes.

**Independent Test**: with the development tools, grant a sword and four plate pieces; equip them on the Warrior one at a time and check that the stats panel matches the tier after each step (none at 1, +10% at 2 and 3, +20% at 4, +30% at 5); move the set to the Mage and check that only the items' normal stats count. Start a run with the Warrior and confirm the in-run stats equal the panel.

**Acceptance Scenarios**:

1. **Given** the Warrior wearing one plate piece, **When** the player views the stats, **Then** no set bonus applies.
2. **Given** the Warrior wearing a sword and a plate helmet, **When** the player views the stats, **Then** the stats of those two pieces count +10%; the other worn pieces count normally (FR-002).
3. **Given** the Warrior wearing a sword and four plate pieces, **When** the player views the stats, **Then** the stats of all five pieces count +30% (not +10% + +20% + +30%).
4. **Given** the same five pieces, **When** the Archer or the Mage wears them, **Then** they get exactly the items' normal stats, as in 008.
5. **Given** an amulet or a ring, **When** any hero wears it, **Then** it never counts toward a set and its stats are never raised.
6. **Given** the Warrior wearing a sword, **When** a run starts, **Then** the existing +30% sword reach synergy still applies, with or without a set bonus (FR-005).
7. **Given** a hero with a set bonus, **When** a run starts, **Then** the in-run stats equal the stats panel's numbers.

---

### User Story 2 - The player can see the set and its progress (Priority: P2)

On the Character screen the player sees how many own-class pieces the selected hero wears, the current bonus and what the next tier gives, and can tell which items match the hero's class, so they know which pieces to chase.

**Why this priority**: a hidden bonus doesn't change player choices; the bonus works without the display, though.

**Independent Test**: with the Warrior selected and three plate/sword pieces worn, the set line reads "Plate Set 3/5 ⓘ" and tapping it shows the tier chart with "2 pieces: +10%" highlighted; plate items and the sword carry the match marker, cloth items don't; switching to the Mage shows the Mage's own count.

**Acceptance Scenarios**:

1. **Given** a selected hero wearing N own-class pieces, **When** the player opens the Character screen, **Then** a set line shows the set name and N/5; tapping it opens a tooltip with all tiers and the reached one highlighted (none below 2) (FR-006).
2. **Given** a selected hero, **When** the player looks at the stats panel, **Then** the totals include the set bonus, with no separate per-stat breakdown.
3. **Given** a selected hero, **When** the player looks at items on the Character screen and in its inventory picker, **Then** the hero's own-class items carry a match marker and other items don't.

---

### Edge Cases

- **Upgraded items**: the set bonus is a percentage of the pieces' current stats, so it follows their rarity and upgrade level (FR-003); an upgrade of a worn own-class piece updates the panel at once.
- **Moving an item between heroes**: the set is counted per hero; moving a plate helmet from the Warrior to the Mage lowers the Warrior's count and doesn't count for the Mage.
- **Other-class sets**: only the hero's own class counts. A Mage wearing five plate pieces gets no bonus.
- **Unequipping below a tier**: dropping from 4 to 3 pieces drops the bonus from +20% to +10% at once; from 2 to 1 removes it.
- **Existing accounts**: no item, loadout or currency changes; heroes already wearing own-class gear simply become stronger after the update.
- **A run active while the update ships**: a run that started before the update keeps the stats it started with; the next run uses the new rules. (Rare: handle simply.)
- **Older client against the new server**: client and server ship together; a stale tab may show stats without the bonus until reloaded. Nothing it sends can corrupt the account. (Rare: no extra version handling.)

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every weapon and armor-like item MUST belong to exactly one class: sword, plate = Warrior; bow, leather = Archer; staff, cloth = Mage. Amulets and rings belong to no class. Any hero can still equip any item (unchanged).
- **FR-002**: The class bonus MUST be a set bonus. A hero's set count is the number of worn pieces of the hero's own class among weapon, armor, helmet, gloves and boots (0–5). At 2 or 3 pieces the stats of those own-class pieces count +10%, at 4 pieces +20%, at 5 pieces +30%; below 2 there is no bonus. Only the highest reached tier applies (tiers don't add up). Pieces of another class, amulets and rings are never raised.
- **FR-003**: The set bonus MUST be a percentage of the own-class pieces' current stats (after rarity and upgrade level), so it keeps its value as items improve.
- **FR-004**: The class bonus MUST count everywhere the hero's stats count: the stats panel, the run start and in-run combat; in-run stats MUST equal the stats panel's numbers in every case (008 SC-002). The server MUST compute a run's stats with the same rule.
- **FR-005**: The existing hero–weapon synergies (Warrior + sword +30% sword reach, Archer + bow +1 pierce, Mage + staff +1 bolt) MUST stay exactly as they are: an own-class weapon alone triggers its synergy, independent of the set count, and the set bonus comes on top. Synergies keep changing attack behaviour only, never stats (008 FR-015).
- **FR-006**: The Character screen MUST show, for the selected hero: a set line under the paper doll with the set's theme and the count out of 5 and an info mark (for example "Plate Set 3/5 ⓘ"); tapping the line opens a small tooltip titled "Gear stats bonus" listing every tier ("2 pieces: +10%", "4 pieces: +20%", "5 pieces: +30%") with the highest reached tier highlighted (none below 2), closed by tapping the line again or anywhere outside; stats panel totals that include the set bonus, without a per-stat breakdown; and a small match marker on the hero's own-class items. The layout MUST fit a 390×844 portrait screen.
- **FR-007**: The class rules (which item belongs to which class, and the bonus) MUST live in the shared rules used by both the game and the server, so the server applies the rule the game shows (constitution Principles I, II and IX).
- **FR-008**: The balance effect MUST be stated in numbers in the plan (per tier, at common +0 and legendary +10) and approved by the user before implementation. As specified here, with the 008 budget yardstick (points per item: weapon 17, armor 10, helmet/gloves/boots 5, amulet 6, ring 7): a full own-class set is 42 of a fully geared hero's 55 points; +30% adds about 12.6 points, about +23% gear stats for that hero. Every class's full set has the same 42 points, so the three heroes gain equally. Stages, enemies, drops and rewards are not retuned unless the user decides otherwise.
- **FR-009**: The feature MUST NOT change any stored item, loadout or currency; existing accounts keep exactly what they own.

### Key Entities

- **Item class**: the hero an item belongs to, derived from its weapon type or armor theme; none for amulets and rings.
- **Class set**: per hero, the worn own-class pieces among weapon, armor, helmet, gloves and boots; its count (0–5) picks the tier.
- **Set bonus tier**: 2 pieces +10%, 4 pieces +20%, 5 pieces +30% on the stats of the own-class pieces; part of the shared stat rules.
- **Hero–weapon synergy**: the existing change to the basic attack when a hero wields their own weapon type (behaviour only, not stats).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of tested cases, a hero's in-run stats equal the stats panel's numbers, with and without own-class gear.
- **SC-002**: In 100% of tested cases (every count from 0 to 5, for each hero), the set bonus equals the decided tier on exactly the own-class pieces, and the same pieces give the other two heroes no bonus.
- **SC-003**: Amulets and rings never give a class bonus, in 100% of tested cases.
- **SC-004**: A player can tell from the Character screen, without starting a run, the selected hero's set count (on the set line), the current bonus and all tiers (in the set line's tooltip, reached tier highlighted) and which items match the hero.
- **SC-005**: The balance effect is written down with numbers and approved by the user before implementation starts.
- **SC-006**: Every account that existed before the update keeps exactly the same items, levels, loadouts and currencies after it.

## Assumptions

- The class of an item comes from the shared catalog (weapon type, armor theme); nothing new is stored on items, so no database migration is needed.
- The existing theme line on items ("Plate · Warrior gear") stays; weapons may show their class the same way.
- Rounding of raised stats follows the existing item stat rounding; the exact rule is set in the plan.
- No new item, slot, currency, ledger reason or drop rule is added.
- `docs/vision.md` §4.1 is updated with the decided set bonus, as the constitution asks when a feature fills in a vision decision.
