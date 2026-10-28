# Feature Specification: Drop Options on Chest Gear, Hero XP Curve and Per-Hero Passive Points

**Feature Branch**: `014-drop-options-hero-xp` (created by the user from `dev`)

**Created**: 2026-10-26

**Status**: Draft

**Input**: User description: "Drop options on chest gear + hero XP curve and per-hero passive points, with a combat balance pass folded in. Chest gear can rarely drop with 1-3 permanent drop options (65/27/8%, the enhancement stone's table and option list from feature 011), only from boss chests, only on the enhanceable slots unless decided otherwise. An item has drop options (up to 3) and stone options (up to 3), so up to 6. A stone may be applied to an item with drop options but no stone options; a Purity Stone removes only stone options; per-hero option caps still apply. Exactly 1 passive point per hero level-up, points belong to each hero. A rising hero XP curve, and less XP for replaying cleared stages (like 012's below-frontier factor). Combat balance: a hero with common gear and no passives one-hit-kills most enemies; retune enemy base HP against hero attack. The enemy-types roster planned as 014 becomes 015."

## Clarifications

### Session 2026-10-26

- Q: How rare are drop options on chest gear, and which slots can get them? → A: B: 3% of boss chest gear items, enhanceable slots only (weapon, armor, helmet, gloves, boots); amulets and rings never get drop options.
- Q: How long should one hero take to reach level 50? → A: B: about 60 h of frontier play per hero (about 2 months at 1 h a day); level 10 in about 40 min, level 25 in about 12 h; each level costs more XP than the one before.
- Q: How much less hero XP do replays of stages below the frontier give? → A: C: the material rule's numbers (full XP on the reference stage and the 2 below it, ×0.75 per stage further down, floor 10%), measured from the **hero's own** highest cleared stage, not the player's. Stage unlocks stay per player and shared by all heroes (user's follow-up: no per-hero stage progression); the hero's highest cleared stage only sets the XP factor.
- Q (follow-up): How does the player see the per-hero XP factor? → A: The stage card lists all three heroes, marks which have already cleared that stage, and shows each hero's XP percentage for it (e.g. "XP 100%" for a hero that has not cleared it or is within the full range, a lower percentage for others).
- Q: How should the passive tree fit up to 49 points per hero? → A: D: grow the tree to 49 points and make its forks exclusive: unlocking a node on one side of a fork locks the other side for that hero, so a level-50 hero has filled one chosen path and different heroes can follow different builds. (Today forks only order unlocks; a hero with 23 points gets all 11 nodes.) A tree reset is not part of this feature.
- Q: How many hits should a level-1 hero with a common +0 weapon of their class and no passives need on a regular grunt at wave 1? → A: B: 3 hits on stage 1, 6 hits on stage 20 (today about 1 and 2). Other archetypes, elites and bosses scale by the same factor unless the plan shows a reason not to.
- Q (Phase B gate): ±1 hit per class at stage 20 is impossible (class hit damage differs 2.5×); how is the target measured? → A: on the **mean of the three classes' hits** (3 at stage 1, 6 at stage 20), per-class hits reported (stage 1: Warrior 3 / Archer 4 / Mage 2; stage 20: 6 / 8 / 4). Also approved at the gate: the 28-node ranked tree of research R8 as proposed; boss and elite HP ×88/12 like regular enemies; real wave length vs the 22–30 s pacing model is measured in the Phase D play-test and retuned later if needed.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Rare chest gear with drop options (Priority: P1)

A player beats a boss and opens its chest. Very rarely the gear item in the chest arrives with 1 to 3 "drop options" already on it (the same kinds of options an Enhancement Stone gives, such as Attack % or Crit chance). The item card and the chest reveal show the options as drop options, apart from any stone options. The player can still put an Enhancement Stone on the item, which adds up to 3 stone options next to the drop options, for up to 6 options on one item. A Purity Stone clears only the stone options; the drop options stay for the item's whole life.

**Why this priority**: it is the loot-chase part of the feature (vision pillar 3) and changes the item model the other systems display; it is independent of the hero XP work.

**Independent Test**: with a dev seed that forces a drop option roll, clear a boss wave, open the chest, and check the item's drop options on the item card, then apply a stone, then a Purity Stone, and check which options remain.

**Acceptance Scenarios**:

1. **Given** a boss chest that holds a gear item, **When** the server rolls the item and the drop option chance succeeds, **Then** the item has 1, 2 or 3 drop options (65% / 27% / 8%), each a different option from the 12-option list with a value inside that option's range.
2. **Given** an item with drop options and no stone options, **When** the player applies an Enhancement Stone, **Then** the stone adds 1 to 3 stone options, none of which repeats an option already on the item, and the drop options are unchanged.
3. **Given** an item with drop options and stone options, **When** the player applies a Purity Stone, **Then** only the stone options are removed and the drop options stay.
4. **Given** an item with drop options and stone options, **When** the player tries to apply an Enhancement Stone, **Then** it is refused until the stone options are reset (feature 011 rule, applied to stone options only).
5. **Given** a hero whose gear together exceeds an option's per-hero cap (counting drop and stone options), **When** the hero's stats are computed, **Then** that option is limited to its cap.
6. **Given** an item with drop options, **When** the player upgrades it (success, failure or level drop), moves it to another hero, or opens it in the inventory, **Then** its drop options are unchanged.
7. **Given** an item with drop options, **When** the player dismantles it, **Then** the confirmation lists the drop options (and any stone options) that will be lost.
8. **Given** gear that comes from a kill or an elite (not a boss chest), **Then** it never has drop options.

---

### User Story 2 - Hero levels give that hero passive points (Priority: P1)

Each hero levels up from the XP they earn in runs. Every level-up gives that hero exactly 1 passive point, which only that hero can spend on their own passive tree. Runs no longer give passive points directly, and there is no shared pool across heroes.

**Why this priority**: it is the user's core decision for hero progression and the main new source of hero power, which the balance pass depends on.

**Independent Test**: give a hero enough XP for 3 level-ups through a run, check that hero has 3 more points and the other heroes have none, then spend them on that hero's tree.

**Acceptance Scenarios**:

1. **Given** a hero at level 4, **When** a run's XP takes them to level 6, **Then** that hero gains exactly 2 passive points and no other hero gains any.
2. **Given** a finished run of any length or difficulty, **Then** the run grants no passive points by itself (the wave thresholds 1/5/10/20 and the hard bonus are removed); points come only from level-ups.
3. **Given** the Skills screen for a hero, **Then** it shows that hero's own unspent points, and spending points takes them only from that hero.
4. **Given** a hero at the maximum level, **When** they finish more runs, **Then** they gain no further points.
5. **Given** a fork in the tree, **When** a hero unlocks a node on one side, **Then** the other side's nodes show as locked for that hero and the server refuses them, while another hero may take the other side.
6. **Given** a level-50 hero who has spent all points along one path, **Then** all 49 points are spent and no node they could still unlock remains.

---

### User Story 3 - Rising XP curve and reduced XP on replays (Priority: P2)

Each hero level takes more XP than the one before, so early levels come quickly and late levels take longer. Replaying a stage well below the stages that hero has already cleared gives less hero XP, so the best XP comes from pushing new stages, while a new hero still levels at full speed on easy stages.

**Why this priority**: shapes the pacing of hero progression; depends on Story 2's level-up points to matter.

**Independent Test**: check the XP needed for levels 2, 10, 25 and 50 against the FR-009 curve; finish the same run with a hero on their highest cleared stage and on a stage far below it and compare the XP granted; check a fresh hero gets full XP on stage 1.

**Acceptance Scenarios**:

1. **Given** the XP table, **Then** the XP needed for each next level is never smaller than for the level before, and is larger at level 40 than at level 10.
2. **Given** the same run result on a hero's highest cleared stage and on a stage 5 below it, **When** the server grants XP, **Then** the lower stage gives 42% of the XP (FR-010).
3. **Given** a player whose highest unlocked stage is 20 and a hero that has cleared nothing yet, **When** that hero plays stage 1, **Then** it gets full XP, while the material factor still follows the player's frontier.
4. **Given** the stage card of stage 8, a Warrior who has cleared up to stage 12 and an Archer who has cleared nothing, **Then** the card shows the Warrior as cleared with "XP 56%" and the Archer as not cleared with "XP 100%" (next to the existing material factor).

---

### User Story 4 - Combat balance pass (Priority: P2)

A hero with common gear and no passive skills no longer kills most regular enemies in one hit. Regular enemies take a few hits at stage 1 and more at later stages, so gear, upgrades and passive points visibly matter.

**Why this priority**: the user's 013 play-test found the game too easy; the new passive points add hero power, so the balance has to be set together with them. Final judgement is by play in Phase D.

**Independent Test**: a pure calculation of hits-to-kill for each regular archetype at stages 1 and 20 with a common +0 weapon, hero level 1 and no passives, checked against the targets in FR-013; then a play-test.

**Acceptance Scenarios**:

1. **Given** a level-1 hero with a common +0 weapon of their class and no passives, **When** they hit a regular grunt at stage 1 wave 1, **Then** it takes 3 hits (FR-013), not one.
2. **Given** the same hero at stage 20 wave 1, **Then** a grunt takes 6 hits.

---

### Edge Cases

- A stone rolls an option already present as a drop option: the stone's roll excludes options already on the item, so no item ever holds the same option twice.
- An item with 3 drop options and 3 stone options holds 6 different options; nothing more can be added until the stone options are reset.
- A Purity Stone on an item with drop options but no stone options: refused (nothing to reset), and no stone is spent.
- A run that crosses several levels at once grants one point per level crossed; XP past the maximum level gives no further levels or points.
- A hero switched mid-session: XP and points always go to the hero who played the run.
- A replay XP factor and a victory bonus: the factor applies to the run's whole XP, bonus included.
- Existing accounts: the user is the only player and data may be wiped, so heroes, points and items are reset rather than converted (no migration).
- A hero that has cleared no stage gets full XP on every stage; the XP factor never depends on another hero's progress.

## Requirements *(mandatory)*

### Functional Requirements

**A. Drop options on chest gear**

- **FR-001**: A gear item from a boss chest MUST have a chance to roll drop options, decided by the server from the run's seed. The chance is **3% per chest gear item** on an enhanceable slot (normal and hard alike). Gear from kills and elites never has drop options.
- **FR-002**: Drop options exist only on the enhanceable slots (weapon, armor, helmet, gloves, boots); a chest amulet or ring never rolls them. The chance is shown to the player in the Blacksmith's Enhance view (there is no chest odds view).
- **FR-003**: When the chance succeeds, the item gets 1, 2 or 3 drop options at 65% / 27% / 8%, chosen without repeats from feature 011's 12 options, each equally likely, each with a value inside that option's range (same rules as an Enhancement Stone roll).
- **FR-004**: An item holds two separate groups: drop options (0-3, permanent) and stone options (0-3). No option appears twice on one item across both groups.
- **FR-005**: Drop options MUST never be removed or changed: they survive every upgrade outcome, move with the item between heroes and through the inventory, and are lost only when the item is dismantled.
- **FR-006**: Feature 011 changes: an Enhancement Stone MAY be applied to an item that has drop options but no stone options; it is refused while the item has stone options. A Purity Stone removes only stone options and is refused on an item without stone options. Drop options do not block either action.
- **FR-007**: The per-hero option caps (feature 011) apply to the sum of drop and stone options over all the hero's gear.
- **FR-008**: The item card, chest reveal, Blacksmith Enhance view and dismantle confirmation MUST show drop options and stone options as two distinguishable groups; the dismantle confirmation lists both.

**B. Hero XP and passive points**

- **FR-009**: Hero XP per level MUST follow a rising curve up to the maximum level 50: each level costs more XP than the one before (today a flat 1,000 XP), fitted to this **pacing target** for one hero playing about 1 h a day on the player's frontier stages: **level 10 in about 40 min, level 25 in about 12 h, level 50 in about 60 h**. The XP a run earns (per wave survived and per win) may be retuned to hit the target; the plan states its play-model assumptions (run length, win rate, frontier progress).
- **FR-010**: Hero XP from a run MUST be reduced on stages below **the hero's own highest cleared stage**, decided by the server at run start: full XP on that stage, on the 2 stages below it, and on any stage above it; each stage further down multiplies the run's XP by 0.75 (3 below: 75%, 4 below: 56%, …), never below 10% (the numbers of feature 012's material factor). A hero that has cleared no stage gets full XP everywhere. Stage unlocks are unchanged: they stay per player and shared by all heroes, and any hero may play any unlocked stage. The stage card MUST list all three heroes with, for each, whether that hero has cleared this stage and that hero's XP percentage on it (100% where no reduction applies).
- **FR-011**: Every hero level-up MUST give that hero exactly 1 passive point. Points belong to the hero (no shared pool); a hero spends only their own points on their own tree. Runs no longer grant passive points directly (the wave-threshold and hard-bonus grants are removed). The server decides level-ups and points from the checked run result.
- **FR-012**: The passive tree MUST be grown so that every full path from the root to the end (one side taken at each fork) holds exactly **49 points** (the points of levels 2-50), and its forks MUST be **exclusive**: once a hero unlocks a node on one side of a fork, the nodes on the other side are locked for that hero (shown as locked in the tree, refused by the server). The plan proposes the new nodes, their costs and effects for the user to approve at the Phase B gate, and states how a node with two parents (today `assassin_mark`) fits the exclusive rule. No tree reset is added in this feature.

**C. Combat balance**

- **FR-013**: Regular enemy base HP (and elite and boss HP in proportion, unless the plan shows a reason not to) MUST be retuned against hero attack so that a level-1 hero with a common +0 weapon of their class and no passives needs **3 hits on a grunt at stage 1 wave 1** and **6 hits at stage 20 wave 1**, measured as the **mean over the three classes' hits** (per-class hits reported, not asserted). Per-wave HP growth (×1.15) stays. Today's per-stage HP growth (×1.06, about ×3 from stage 1 to 20) would give about 9 hits at stage 20, so per-stage HP growth MUST be lowered to fit the 3→6 target (about ×1.037 per stage); per-stage damage growth stays ×1.06 unless the plan shows a reason to change it.
- **FR-014**: The balance numbers MUST be checked by a pure calculation (hits-to-kill per archetype at stages 1 and 20, and with a mid-game hero using passive points), so later retunes can be checked the same way. Final acceptance is the user's play-test in Phase D.
- **FR-015**: Any change in enemy HP that changes run length MUST keep the server's run limits (time played, kills, drops) valid for real play.

**D. Docs**

- **FR-016**: `docs/vision.md` MUST be updated: 4.3 (drop options and the two option groups), the hero section (XP curve, per-hero points), 4.4 ("new enemy types are feature 015"), balance numbers, and the decision log.

### Key Entities

- **Gear item**: gains a drop option group (0-3 options, permanent, set when the chest rolls it) beside its stone option group (0-3, resettable).
- **Option**: one of feature 011's 12 kinds with a rolled value; belongs to exactly one group of one item.
- **Hero progress**: per hero, XP, level (1-50), unspent passive points, highest cleared stage, and the tree allocation (which also decides which fork sides are locked).
- **Passive tree**: grown to 49 points along any full path, with exclusive forks.
- **XP curve**: XP needed for each level 2-50.
- **Replay XP factor**: per stage, from the playing hero's highest cleared stage at run start (needs a per-hero highest cleared stage; unlocks stay per player).
- **Enemy archetype stats**: base HP (retuned), damage, speed, XP and gold values.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Over a large simulated sample of boss chest gear, the share with drop options matches 3% within ±10% (relative), and the 1/2/3 split matches 65/27/8% within ±2 points.
- **SC-002**: No item ever shows more than 3 drop options, more than 3 stone options, or a repeated option; no action other than dismantling removes a drop option.
- **SC-003**: Each hero gains exactly one passive point per level-up and none from any other source; points of one hero never change when another hero plays.
- **SC-004**: In a simulation of the FR-009 play model, a hero reaches level 10, 25 and 50 within ±15% of about 40 min, 12 h and 60 h.
- **SC-005**: For the same run result, a hero gets 100% XP on their highest cleared stage and the 2 below it, 75% / 56% / 42% at 3 / 4 / 5 below, and never under 10%.
- **SC-006**: Hits-to-kill for a common-gear, level-1, no-passive hero on a wave-1 grunt average 3 over the three classes at stage 1 and 6 at stage 20 (±0.5) in the pure calculation, and the user accepts the feel in the Phase D play-test.

## Assumptions

- Feature 013 is merged before this feature's branch is made; its stage list, rarity bands and boss-only chests are the base.
- The user is the only player; existing heroes, points and items may be wiped instead of migrated.
- The XP a run earns stays based on waves survived plus a win bonus; only the amounts and the per-level curve change.
- The material factor (feature 012) keeps using the player's highest unlocked stage; only the XP factor uses the hero's own highest cleared stage.
- Drop option rolls use the same roll rules (ranges, equal odds, no duplicates) as feature 011 stones; stone roll odds and Purity Stone drop rates are unchanged.
- Odds shown to the player (constitution VIII) cover the chance of drop options on chest gear.
- The enemy-types roster is feature 015 and out of scope here.
- A passive tree reset (respec) is out of scope; while the user is the only player, data can be wiped during testing.
