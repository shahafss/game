# Feature Specification: Class-Locked Equipment

**Feature Branch**: `031-class-locked-equipment`

**Created**: 2026-11-09

**Status**: Approved (2026-11-09)

**Input**: User description: "Feature 031: class-locked equipment. A hero can only equip weapons and armor of their own class. Warrior: swords and Plate gear. Mage: staves and Cloth gear. Archer: bows and Leather gear. Amulets and rings have no class and stay equippable by any hero (to confirm in clarify). The inventory stays shared across heroes, so other-class items still drop and stay useful for the other heroes. Remove the hero–weapon synergy concept […]. The server is the authority […]. Lobby UI: the player cannot equip a wrong-class item […]. Already-equipped wrong-class items: pick the simplest safe handling […]. Check starter weapons, admin grants and the run start path […]. Open questions for clarify: class set bonus, picker display of wrong-class items, showing each item's class, jewelry, synergy effects."

## Clarifications

### Session 2026-11-09

- Q: When the hero–weapon synergy is removed, do its three effects (bow +1 pierce, sword +30% reach, staff +1 bolt) move into the weapons' own values or get dropped? → A: Dropped. A new in-run skill card that grants these effects gradually is planned as a separate feature after 031 (out of scope here).
- Q: What happens to the class set bonus (+10/20/30% at 2/4/5 own-class pieces) and the ★ own-class marker? → A: Both are removed: no set bonus, no set line in the stats panel, no ★ marker anywhere.
- Q: In a paper doll slot picker, how do items of another class appear? → A: Hidden: the picker lists only items the shown hero can wear (plus the empty-state text when none fit). The inventory grid still shows every item, and an other-class item's tooltip shows the class-lock line (worded in the last answer below) in place of the Equip button.
- Q: Should items show their class beyond the class-lock line? → A: Weapons get the same class line armor already has in the tooltip and item card (e.g. "Sword · Warrior weapon"). No new marker on inventory tiles.
- Q: Do amulets and rings stay classless? → A: Yes. Any hero can equip any amulet or ring, and one can move between heroes as today.
- Q: (added by the user after clarify) What does the inventory tooltip show for an item the shown hero cannot equip? → A: A line "Can be equipped by <Warrior/Mage/Archer> only" in warning red, in place of the Equip button. Same tooltip on the Character and Blacksmith inventories.

### Session 2026-11-09 (Phase B gate)

- Q: Removing the set bonus makes the reference hero miss the feature 016 time-to-kill target (grunt 2.71–3.51 s against 2.0–3.0 s). Keep today's difficulty by re-fitting enemy HP, or accept harder runs until a balance session? → A: Re-fit enemy HP (one constant) so the feature 016 targets hold and the game is as hard as today.
- Q: (added by the user at the gate) Anything else in this feature? → A: Remove the in-run DEV STATS panel entirely (it was already commented out by hand) and remove the in-run Skill Bar, to free up the battle view (User Story 5).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Only own-class gear can be equipped (Priority: P1)

The player picks a hero and equips gear. Weapons and armor belong to one class: swords and Plate gear to the Warrior, staves and Cloth gear to the Mage, bows and Leather gear to the Archer. A hero can equip only items of their own class. Amulets and rings have no class and any hero can equip them (confirmed in clarify). If anything (a stale screen, a second device, a hand-made request) still asks to equip a wrong-class item, the game refuses it, nothing changes, and the player sees why.

**Why this priority**: This is the feature. Without the rule nothing else in this spec means anything.

**Independent Test**: With a Warrior selected, try to equip a bow, a Leather helmet and a ring by every way the game offers, and by a direct request. The ring equips. The bow and the helmet are refused with a clear message, and the Warrior's gear stays as it was.

**Acceptance Scenarios**:

1. **Given** the Warrior is selected and the inventory has a sword, **When** the player equips the sword, **Then** it is equipped on the Warrior.
2. **Given** the Warrior is selected and the inventory has a staff, **When** an equip request for the staff on the Warrior reaches the server, **Then** the server refuses it with a dedicated "wrong class" error code, the Warrior's gear does not change, and the player sees a message naming the class the item belongs to.
3. **Given** the Mage is selected, **When** the player equips any ring or amulet, **Then** it is equipped, whatever hero last wore it.
4. **Given** the Archer wears a Leather helmet, **When** the player selects the Warrior and looks at the Leather helmet, **Then** the game offers no way to put it on the Warrior.
5. **Given** a sword is worn by the Warrior, **When** the Mage tries to take it, **Then** the request is refused and the sword stays on the Warrior. (Moving an item between heroes is only possible for classless jewelry, or for a later hero of the same class if one is ever added.)

---

### User Story 2 - The lobby shows what each hero can wear (Priority: P1)

On the Character screen (inventory and paper doll slot picker) and on the Blacksmith screen's inventory, the player can see at a glance which items the shown hero can wear, and can't start an equip that would be refused. It works by tap on a phone as well as by mouse.

**Why this priority**: Without it, the player taps "Equip" and gets refused, which feels broken. The server rule (US1) keeps state correct; this story keeps the game pleasant.

**Independent Test**: On a phone-sized screen with each hero in turn, open every slot picker and tap through the inventory. No wrong-class item can be equipped from any screen. Pickers list only wearable items, and every wrong-class tooltip shows the red "Can be equipped by <Hero> only" line without hover.

**Acceptance Scenarios**:

1. **Given** the Warrior is shown, **When** the player opens the helmet slot picker, **Then** wrong-class helmets are not listed; only Plate helmets appear.
2. **Given** the Warrior is shown, **When** the player taps a Cloth item in the inventory (Character or Blacksmith screen) and opens its tooltip, **Then** the tooltip shows the line "Can be equipped by Mage only" in warning red in place of the Equip button, readable without hover. The item's other actions (Blacksmith upgrade and enhancement) are unchanged.
3. **Given** a slot picker where the inventory has items for that slot but none of the shown hero's class, **When** it opens, **Then** it shows an empty state that says no item for this slot fits this hero (e.g. "No helmets this hero can wear."), not the plain "no items" text.
4. **Given** the Warrior wears a legacy wrong-class item (from before this feature), **When** the player opens that slot's picker, **Then** the worn item is still listed, marked equipped, so it can be unequipped.
5. **Given** the player switches the shown hero, **When** the inventory and pickers redraw, **Then** what can be equipped follows the newly shown hero at once.

---

### User Story 3 - The hero–weapon synergy is gone (Priority: P2)

The old bonus for a hero carrying "their" weapon (Archer + bow: +1 pierce, Warrior + sword: +30% hit reach, Mage + staff: +1 lightning bolt) no longer exists as a separate rule, because every hero now carries a matching weapon. The code, its tests and the comments that mention it are removed. The three effects are dropped, not moved into the weapons: every hero's basic attack becomes slightly weaker (arrows pierce one fewer enemy, sword reach is back to its base value, the staff fires one bolt). A later feature adds an in-run skill card that grants these effects gradually.

**Why this priority**: It is clean-up that follows from US1. It changes combat feel, so it must not happen by accident.

**Independent Test**: Start a run with each hero and their weapon. Arrow pierce, sword reach and bolt count equal the weapon's base values with no synergy added. No code or log line mentions a synergy.

**Acceptance Scenarios**:

1. **Given** the synergy is removed, **When** a run starts, **Then** no synergy is applied or logged, and the basic attack uses the weapon's own values only.
2. **Given** the Archer with a bow, the Warrior with a sword and the Mage with a staff, **When** each attacks, **Then** the arrow pierces exactly the bow's base pierce, the sword reaches exactly its base range, and the staff fires exactly its base bolt count.

---

### User Story 4 - The class set bonus and the ★ marker are gone (Priority: P2)

Today a hero gets +10/20/30% stats for 2/4/5 worn own-class pieces (weapon, armor, helmet, gloves, boots), the stats panel shows a "Plate Set N/5" line, and own-class items carry a ★ "Matches <hero>" marker. With class-locked equipment every worn piece is own-class, so both lose their meaning. The set bonus, its stats-panel line and the ★ marker are removed everywhere (inventory tiles, paper doll slots, slot picker rows). A hero's stats come from their level, passives and the items' own stats only, so a fully geared hero has up to 30% lower stats than today.

**Why this priority**: It affects stats and balance, but class-locked equipping (US1, US2) works without it.

**Independent Test**: Equip 0, 2, 4 and 5 set pieces on a hero. The stats are the plain sum with no set bonus at any count, the stats panel shows no set line, and no tile or picker row shows a ★.

**Acceptance Scenarios**:

1. **Given** a hero wears 5 own-class set-slot pieces, **When** the stats panel shows their stats, **Then** no set bonus is added and no "Set N/5" line appears.
2. **Given** any hero and any gear, **When** the server and the lobby compute the hero's stats (including the run-start stats), **Then** both give the same result with no set bonus.
3. **Given** any screen that shows items, **When** it renders, **Then** no ★ match marker or "Matches <hero>" label appears.

---

### User Story 5 - A cleaner battle view (Priority: P3)

During a run the HUD no longer shows the DEV STATS panel (the grid of ATK, HP, DEF, ASPD, SPD, CRIT, CRIT×, PICK pills shown in development builds) or the Skill Bar (the row of owned active skills with their level pips). The battle area has more free space. The player still sees their skills and levels on the level-up cards and in the pause screen, as today.

**Why this priority**: a view clean-up the user asked for at the Phase B gate; independent of the class lock.

**Independent Test**: Start a run in a development build, pick two active skills and reach a Mega. No DEV STATS panel and no Skill Bar appear at any point; the XP bar, timer, counters, pause button, HP bar, special skill button, the Mega flash and the developer controls still work.

**Acceptance Scenarios**:

1. **Given** a development build, **When** a run is in progress, **Then** no DEV STATS panel is shown.
2. **Given** a run where the hero owns active skills, **When** a skill is picked, levelled or becomes a Mega, **Then** no Skill Bar is shown, and the Mega screen flash still plays.
3. **Given** the HUD without these two parts, **When** the player uses the rest of the HUD, **Then** everything else behaves as before.

---

### Edge Cases

- **Already-equipped wrong-class items** (from before this feature): the simplest safe handling is that nothing is migrated. Such an item stays worn and keeps working until the player unequips or replaces it, and the player can always unequip it. The lock applies to new equips only. The game never crashes, refuses a run, or computes different stats on the server and in the lobby because of one. The sole player may wipe their data instead (no player-state migrations before beta).
- **Weapon slot empty**: the run starts with the bare-hands attack, as today. The lock never forces a weapon on.
- **Starter weapons**: each hero's starter weapon (Warrior sword, Mage staff, Archer bow) already matches their class. A check keeps it that way: every starter weapon must belong to its hero's class.
- **Admin, dev and run-loot grants** create items unequipped, so the lock does not touch them. The dev "reset to starter weapons" path uses the same matched starter set.
- **Run start**: the run reads the hero's equipped weapon type. Nothing assumes it can be any type, and with the lock and starter weapons it is always the hero's own type or empty (or a legacy wrong-class weapon, which still runs as today).
- **Two devices / stale screen**: a lobby that still shows an old hero or old inventory may send a wrong-class equip. The server refuses it and the lobby rolls back its instant change with the class message.
- **Items found in a running run** keep the existing "item is in a run" refusal. If both refusals apply, either message is acceptable.
- **Unequip** is never class-checked.
- **Items with no class** (amulets, rings, and anything else whose class is undefined) are equippable by every hero.
- **Developer Performance overlay**: the separate dev-only overlay toggled by its "Stats" button (FPS, frame timings, combat numbers) is not the DEV STATS panel and stays.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Each weapon and armor item MUST belong to exactly one hero class through its base: sword → Warrior, staff → Mage, bow → Archer; Plate → Warrior, Cloth → Mage, Leather → Archer. Amulets and rings MUST have no class. (This mapping exists today and is the single source.)
- **FR-002**: A single shared equip rule MUST decide whether a hero may equip an item: allowed when the item has no class or its class is the hero's class, refused otherwise. The server and the lobby MUST use the same rule. There MUST be no lobby-only check.
- **FR-003**: The server MUST refuse an equip request for a wrong-class item with a new, dedicated error code, change nothing, and record nothing.
- **FR-004**: The lobby MUST show a player-facing message for the new error code that names the class the item belongs to (e.g. "Only the Archer can wear this."), in the same notice area used for other equipment refusals, and MUST roll back its instant equip change.
- **FR-005**: The Character screen inventory, the paper doll slot picker and the Blacksmith inventory MUST NOT offer a working equip for a wrong-class item for the shown hero. The slot picker MUST list only items the shown hero may equip, plus the item currently worn in that slot. The inventory grid MUST keep listing every item; for a wrong-class item its tooltip MUST show the line "Can be equipped by <Hero> only" (the item's class hero: Warrior, Mage or Archer) in the game's warning red, in place of the Equip button. A picker with no eligible items MUST show a "nothing this hero can wear" empty state when the slot has items of other classes.
- **FR-005a**: The item tooltip and item card MUST show a class line for every weapon that has a class, in the same place and style as the existing armor line (armor: "Plate · Warrior gear"; weapons: "Sword · Warrior weapon", "Staff · Mage weapon", "Bow · Archer weapon"). Amulets, rings and classless weapons show no class line. Inventory tiles get no new class marker.
- **FR-006**: All equip-blocking UI MUST work by tap on touch screens and MUST NOT depend on hover. Any reason text MUST be readable without hover.
- **FR-007**: Unequipping MUST NOT be class-checked.
- **FR-008**: Wrong-class items already equipped before this feature MUST stay equipped and usable until the player removes them. No data migration is done. The player MUST be able to unequip them.
- **FR-009**: The hero–weapon synergy MUST be removed: the synergy module, its application at run start, its log line, its tests, and every code comment that describes it. Its three effects are dropped; weapon attack values stay unchanged.
- **FR-010**: The class set bonus (feature 009) MUST be removed: its rules, its effect on hero stats on the server and in the lobby, the stats-panel set line, and their tests. The ★ own-class marker and its "Matches <hero>" label MUST be removed from every screen. The server and the lobby MUST compute identical stats without it.
- **FR-011**: A test MUST guarantee that every starter weapon belongs to the class of the hero it is given to.
- **FR-012**: Existing equip behaviour for allowed items MUST stay the same: a hero has at most one item per slot, an item is worn by at most one hero, equipping replaces the slot's current item, and items found in a running run stay locked.
- **FR-013**: With the set bonus removed, enemy HP MUST be re-fitted so the feature 016 time-to-kill targets still hold for the reference hero (stage grunt at 00:00 in 2.5 s ± 20% on every stage 1–50; boss 1 within its existing window). Only the shared enemy HP multiplier changes.
- **FR-014**: The in-run HUD MUST NOT show the DEV STATS panel in any build. Its code, its styles and its tests are removed (no commented-out leftovers). The developer Performance overlay and the developer controls stay.
- **FR-015**: The in-run HUD MUST NOT show the Skill Bar. Its code, its styles and its tests are removed, and the bridge event that only fed it is removed (Constitution VI: unused events are removed). The Mega screen flash stays.

### Key Entities

- **Item class**: the hero class an item base belongs to (Warrior, Mage, Archer), or none for amulets and rings. Derived from the base's weapon type or armor theme; never stored per item.
- **Equip eligibility**: whether a given hero may equip a given item; a pure function of the hero and the item's class.
- **Class-mismatch refusal**: the new error code the server returns when eligibility fails, and its player message.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 0 of the 6 hero / wrong-class weapon pairs and 0 of the hero / wrong-class armor combinations (every armor slot, every hero) can be equipped, through the lobby or by a direct server request.
- **SC-002**: 100% of hero / jewelry combinations (3 heroes × amulet and ring) can be equipped.
- **SC-003**: Every refused wrong-class equip shows its message within the same response time as other equipment refusals, and leaves the hero's gear exactly as it was.
- **SC-004**: On a phone-sized screen the player can see, without hover, which items the shown hero can wear on every screen with an equip action.
- **SC-005**: No source file, test or log output mentions a hero–weapon synergy after the feature.
- **SC-006**: For every combination of worn gear, the stats the server computes equal the stats the lobby shows, and neither includes a set bonus.
- **SC-007**: No screen shows a ★ match marker or a "Set N/5" line.
- **SC-008**: The reference hero kills the stage grunt at 00:00 in 2.0–3.0 s on all 50 stages, and boss 1 stays within 22.5–67.5 s, without the set bonus.
- **SC-009**: During a run (development and production builds) neither the DEV STATS panel nor the Skill Bar is shown.

## Assumptions

- The three heroes and three classes are fixed for this feature. A future hero that shares a class would be able to wear that class's items by the same rule.
- The sole player may wipe data; no player-state migration is in scope (project rule until beta).
- The Blacksmith screen keeps its upgrade and enhancement actions for every item, whatever its class. Only its equip action is class-locked.
- Run loot, chest options and drop rates do not change: other-class items keep dropping because the inventory is shared.
- Combat balance tuning beyond the synergy and set-bonus removals and the one enemy HP re-fit of FR-013 is out of scope (it has its own backlog item).
- The in-run skill card that grants the old synergy effects gradually is a separate, later feature.
