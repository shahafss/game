# Feature Specification: Enhancement Stones and the Blacksmith Redesign

**Feature Branch**: `011-enhancement-stones`

**Created**: 2026-10-21

**Status**: Approved (Phase A, 2026-10-21)

**Input**: User description: "Enhancement stones (docs/vision.md §4.3, roadmap step 3) plus a complete redesign of the Blacksmith screen and the anvil, so that upgrading and enhancing are clearly separate and consistently named."

Context: roadmap step 3 ("Single-player depth", `docs/vision.md` §8) is split into small features. 008 shipped seven gear slots, 009 class set bonuses and 010 upgrades to +15. Vision §4.3 promises **enhancement stones** that add random stats or effects to an item, like MU Online's excellent options, rare and tradeable, with rerolling, stacking limits and stone types left to this feature. Today the lobby's "Blacksmith" tab (🔨) is where items are **upgraded** (+0 to +15), dismantled and equipped, and its screen and code use the word "enhancement" for upgrading. From this feature on, **upgrading** means raising an item's +level and **enhancing** means applying an enhancement stone; the screen, its names and the code follow that split.

The user's design answers (2026-10-21, before Phase A):

1. Options are both plain stat boosts and special effects (for example lifesteal, crit, chance to freeze, more gold).
2. An item rolls 1 to 3 options, not tied to rarity: 1 is most likely, 2 less, 3 rarest. Any eligible gear can roll any option.
3. No re-roll on the stone itself. A separate rare item resets an item's options so another enhancement stone can be tried.
4. One generic enhancement stone, for weapon, armor, helmet, gloves and boots. Never jewelry (amulet, rings).
5. Stones can drop from any enemy or chest. Stronger enemies, later waves and later stages give a higher chance; weak enemies a very low but non-zero chance.
6. Stones are unbound and will be tradeable once trading exists (roadmap step 5). No trading in this feature.
7. Options are kept when the item is upgraded and don't scale with its +level.
8. Balance anchor: the full class set bonus (+30% on the 5 class pieces ≈ +23% of a hero's gear stats). Options also include effects, so the spec states the balance effect explicitly (FR-016).

## Clarifications

### Session 2026-10-21

- Q: Which options should an enhancement stone be able to roll, and with what values? → A: Option A: 12 options with equal weight. Six stat options as a percentage of the hero's total stat, six effects, each with a cap over all gear; 1/2/3 options at 65/27/8%; "more gold" is allowed (gold earned by play, not bought) and counts for run gold only (FR-004).
- Q: What should the reset item be called, how rare should it be, and where should it come from? → A: Option B: a **Purity Stone**. It drops anywhere an enhancement stone can (any enemy, boss chests) at 1/5 of the enhancement stone's chance; no dismantle source. An item must be reset before a new enhancement stone can be applied (FR-005, FR-007).
- Q: How many enhancement stones should a full run give on average? → A: Rarer than first offered; the user wants stones to need grinding, not come 1–2 per 30-wave run. Targets: about **0.5 per full stage-5 run** (30 waves; about 40% of such runs give at least one) and about **0.05 per full stage-1 run** (10 waves; about 1 in 20 runs); Purity Stones at 1/5 of that (about 1 in 10 full stage-5 runs) (FR-008).
- Q: How far should the Blacksmith redesign go? → A: Option A with one change. The 🔨 Blacksmith tab stays, with an Upgrade | Enhance switch at the top over one shared inventory grid and a redesigned anvil panel and result animation for each mode (Upgrade: cost, odds, level drop, Dismantle; Enhance: stone counts, 1/2/3 odds, option list with ranges, Reset). **No Equip/Unequip buttons on the anvil**: the player equips or unequips by tapping an item and choosing Equip/Unequip in the tooltip that opens. The ⭐ "Upgrades" tab (the passive skill tree) is renamed "Skills". The code is renamed to match (FR-017, FR-018).
- Q: (Phase B gate) The spec's "+4% per wave, +25% per stage" can't meet the 0.05 / 0.5 targets. Which wins? → A: The targets. The growth is +2% per wave and +5% per stage (FR-008); 0.049 stones per full normal stage-1 run and 0.503 per stage-5 run.
- Q: (Added by the user, changing a 010 decision) Should dismantling give stones or scrolls? → A: **No.** Dismantling never gives enhancement stones, Purity Stones or rare scrolls; otherwise players would dismantle every drop to farm them. 010's 25% rare-scroll chance on dismantling an item at +8 or higher (or a legendary) is removed; rare scrolls come only from boss chests. Dismantle's gold and diamond refunds are unchanged (FR-019a).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Enhance an item with a stone (Priority: P1)

A player who owns an enhancement stone opens the Blacksmith, chooses enhancing, and picks a weapon, armor, helmet, gloves or boots that has no options yet. Before committing they see what the stone does: the chance of getting 1, 2 or 3 options, the list of options it can roll with each option's value range, and that the stone is used up. They apply the stone. The server rolls the number of options and each option's kind and value, takes one stone, and the item now shows its options wherever the item is shown (tile, card, tooltip) and in the hero's stats.

**Why this priority**: this is the feature. It gives gear a second, random axis of value beside rarity and +level, and it is the first use of the new stone.

**Independent Test**: with the development tools, grant stones, enhance one item of each eligible slot, and check that each roll gives 1 to 3 distinct options with values inside the shown ranges, that exactly one stone is spent per roll, and that the item's options and the hero's stats match what the server recorded.

**Acceptance Scenarios**:

1. **Given** a player with 2 stones and an un-enhanced helmet, **When** they select the helmet in the enhancing area, **Then** they see the stone count, the 1/2/3-option chances, every option the stone can roll with its value range, and an "Enhance" action.
2. **Given** that state, **When** they enhance the helmet, **Then** one stone is spent, the helmet has 1 to 3 different options with values inside the shown ranges, and the result is shown on the anvil.
3. **Given** a player with no stones, **When** they view the enhancing area, **Then** the enhance action is unavailable and the missing stone is named.
4. **Given** an amulet or a ring, **When** the player views it in the enhancing area, **Then** it cannot be enhanced and the reason is shown (jewelry never takes stones).
5. **Given** an item that already has options, **When** the player views it in the enhancing area, **Then** the enhance action is unavailable and the player is told to reset the item first (FR-005).
6. **Given** an enhanced item equipped on a hero, **When** the player opens the Character screen, **Then** the stats panel includes the item's stat options, and the item's effect options are listed.

---

### User Story 2 - Options work in the run (Priority: P1)

A player runs with enhanced gear. Stat options raise the hero's stats like any other gear stat. Effect options do what they say during the run: lifesteal heals the hero by part of the damage dealt, crit options raise crit chance or crit damage, a freeze chance sometimes freezes an enemy that is hit, more gold raises the gold earned in the run, and a skill cooldown option shortens the hero's special skill cooldown (the full list is in FR-004).

**Why this priority**: options that change nothing in the run have no value; this is half of the core loop.

**Independent Test**: with the development tools, give a hero an item with each effect option at a high test value, start a run, and observe each effect (healing on hit, frozen enemies, extra gold) and that the in-run stats equal the Character screen's stats.

**Acceptance Scenarios**:

1. **Given** a hero whose gear has a stat option (for example +attack), **When** a run starts, **Then** the run uses the same stat value the Character screen showed.
2. **Given** a hero with a lifesteal option, **When** the hero damages enemies, **Then** the hero heals by the option's share of the damage dealt, never above maximum HP.
3. **Given** a hero with a freeze-chance option, **When** the hero hits an enemy, **Then** the enemy is frozen for 1.5 s with the option's chance; bosses are never frozen (FR-012).
4. **Given** a hero with a more-gold option, **When** the run grants gold, **Then** the gold grows by the option's value, and the server accepts it within its limits.
5. **Given** several items with the same option, **When** a run starts, **Then** the option's values add up, within the caps in FR-004.

---

### User Story 3 - Earn stones in runs (Priority: P1)

A player plays runs and, now and then, an enemy or a chest drops an enhancement stone. Weak enemies early on almost never drop one; stronger enemies, later waves, later stages and chests drop them more often. The stone is picked up like other loot and, once the server grants it, appears in the player's stock and in the run's results.

**Why this priority**: without a source there is nothing to enhance with (the development tools aside); the drop curve is what makes stones rare.

**Independent Test**: with a fixed seed and the development tools, play or simulate runs and check that stones drop at the rates of the approved drop table, that each picked-up stone is granted by the server once, and that the run results list the stones.

**Acceptance Scenarios**:

1. **Given** a run on stage 1, **When** many weak enemies die in early waves, **Then** stones drop at the very low base rate, and the rate is never zero.
2. **Given** a run in a later wave or a later stage, or a stronger enemy, **When** it dies, **Then** the stone chance is higher, as in the drop table (FR-008).
3. **Given** a boss chest, **When** it opens, **Then** it can hold an enhancement stone and, separately, a Purity Stone with the table's chances, and the chest's other loot is the same as before this feature for the same run.
4. **Given** a picked-up stone, **When** the run's loot is granted, **Then** the server adds it once, records it, and refuses claims beyond what the run could plausibly have dropped.
5. **Given** a run that ends (won, lost or quit), **When** the results show, **Then** they list the stones earned.

---

### User Story 4 - Reset an item's options (Priority: P2)

A player who dislikes an item's options uses a rare Purity Stone on it. The item loses all its options and can be enhanced again with a new stone.

**Why this priority**: it gives players a second chance at good options and a goal for the rare Purity Stone, but story 1 works without it.

**Independent Test**: with the development tools, grant a Purity Stone, reset an enhanced item, and check that its options are gone, one Purity Stone is spent, and the item can be enhanced again.

**Acceptance Scenarios**:

1. **Given** an enhanced item and one Purity Stone, **When** the player resets the item after confirming, **Then** the options are removed, one Purity Stone is spent, and the item shows no options.
2. **Given** an item with no options, **When** the player views the reset action, **Then** it is unavailable.
3. **Given** a player with no Purity Stone, **When** they view an enhanced item, **Then** the reset action is unavailable and the missing Purity Stone is named.

---

### User Story 5 - A redesigned Blacksmith (Priority: P2)

A player opens the Blacksmith and immediately sees two separate jobs, switched at the top: **upgrading** an item (+level, with gold, diamonds and rare scrolls, as in 010) and **enhancing** it (options, with enhancement stones and Purity Stones). The anvil is redesigned for both. Words are consistent: "Upgrade" always means +level, "Enhance" always means stones and options, in every label, message and result.

**Why this priority**: the old screen calls upgrading "enhancement"; adding stones to it unchanged would confuse players. The redesign is part of the feature, but the rules in stories 1 to 4 are the core.

**Independent Test**: open the Blacksmith on a 390×844 phone viewport, upgrade one item and enhance another, and check that the two jobs are clearly separate, every label uses the agreed names, every 010 upgrade behaviour still works, and dismantling gives no scrolls or stones.

**Acceptance Scenarios**:

1. **Given** the Blacksmith, **When** it opens, **Then** an Upgrade | Enhance switch shows the two modes and the player can change mode in one tap; the inventory grid stays the same in both.
2. **Given** any Blacksmith text (labels, buttons, results, error messages), **When** it refers to +levels, **Then** it says "upgrade"; **When** it refers to stones or options, **Then** it says "enhance" or "enhancement".
3. **Given** the redesigned screen, **When** the player upgrades an item, **Then** costs, odds, results and level drops behave exactly as in 010.
4. **Given** an item at +9, **When** the player dismantles it, **Then** they get the gold and diamond refund and never a rare scroll, enhancement stone or Purity Stone (FR-019a).
5. **Given** an item in the Blacksmith grid, **When** the player taps it, **Then** it is selected for the anvil and its tooltip offers Equip or Unequip; the anvil itself has no Equip/Unequip buttons.
6. **Given** the bottom tab bar, **When** the player looks for the passive skill tree, **Then** its tab is called "Skills".

---

### User Story 6 - Options stay with the item (Priority: P3)

A player upgrades an enhanced item, moves it to another hero, or dismantles it. The options behave predictably: they stay through upgrades at the same values, move with the item, and are gone when the item is dismantled.

**Why this priority**: consistency rules; small, but every later feature (trading) relies on them.

**Independent Test**: enhance an item, upgrade it several levels (including a failed attempt with a level drop), move it to another hero and dismantle it; check the options at each step.

**Acceptance Scenarios**:

1. **Given** an enhanced item at +5, **When** it is upgraded to +6, or an attempt fails and drops a level, **Then** its options and their values are unchanged.
2. **Given** an enhanced item on hero A, **When** it is equipped on hero B, **Then** the options move with it.
3. **Given** an enhanced item, **When** it is dismantled, **Then** the options are gone and no enhancement stone, Purity Stone or rare scroll is given, and the dismantle confirmation says the options are lost.

---

### Edge Cases

- A stone or reset action that fails on the server (network, refused, run active on another device): nothing is spent, the item is unchanged, and the player sees why.
- A repeated or concurrent enhance or reset request (double tap, retry): exactly one enhancement stone or Purity Stone is spent and the item is rolled once.
- An equipped item is enhanced or reset: the hero's stats update right away, on the Character screen and in the next run.
- An enhanced item that is locked (in use by a run elsewhere): enhance and reset are refused like upgrades are today.
- A roll never gives the same option twice on one item.
- Effects that stack across items (for example two lifesteal options) never exceed the caps in FR-004.
- A run resumed after a reload keeps the stones dropped but not yet granted, like other run loot.
- Gold from a more-gold option must stay inside the server's run gold limits, which grow with the option instead of refusing honest runs.
- Options are percentages of the hero's total stat, so a stat option's effect grows as the hero gets stronger; the caps bound it.
- A player with enhancement stones but only jewelry and already-enhanced gear: the Enhance mode shows nothing enhanceable and says why.
- Bosses and freeze: bosses are immune, so freeze never trivialises a boss fight (FR-012).

## Requirements *(mandatory)*

### Functional Requirements

**Stones and options**

- **FR-001**: The game MUST have one enhancement stone, a material the player holds in a count, usable on any weapon, armor, helmet, gloves or boots of any rarity, and MUST NOT allow it on an amulet or a ring.
- **FR-002**: Enhancing an item MUST spend exactly one stone and give the item 1, 2 or 3 options. The number of options MUST NOT depend on rarity, slot or +level. 1 option MUST be most likely, 2 less likely and 3 rarest; the exact chances are part of the approved option table (FR-004).
- **FR-003**: Each option MUST be drawn from one shared option list, open to every eligible slot, with no duplicate option on one item. Each option has a kind (a stat boost or a special effect) and a value drawn from its range.
- **FR-004**: The option table MUST be the approved one below. Every option has the same weight. An item gets 1 option with a 65% chance, 2 with 27% and 3 with 8%. Stat options are a percentage of the hero's total stat (after gear, levels and the class set), so they are worth the same on any rarity. Values are drawn uniformly within the range (whole numbers for percentages and points, the lifesteal range in steps of 0.1%). The cap is the most all of a hero's gear can give together.

  | Option | Kind | Value per option | Cap (all gear) |
  |--------|------|------------------|----------------|
  | Attack | stat | +4–10% | +30% |
  | Max HP | stat | +4–10% | +30% |
  | Defense | stat | +4–10% | +30% |
  | Attack speed | stat | +2–6% | +20% |
  | Move speed | stat | +2–5% | +15% |
  | Pickup radius | stat | +5–15% | +40% |
  | Crit chance | effect | +1–3 points | +10 points |
  | Crit damage | effect | +5–15 points | +50 points |
  | Lifesteal | effect | heals 0.5–1.5% of damage dealt | 5% |
  | Freeze on hit | effect | 2–5% chance to freeze the enemy hit for 1.5 s; bosses are immune | 15% |
  | More gold | effect | +5–15% of gold earned in the run | +40% |
  | Skill cooldown | effect | −3–8% special-skill cooldown | −25% |

  A "more gold" option is allowed under Fair Economy (Principle VIII): it is earned by play, never bought, and raises only gold earned in runs.
- **FR-005**: A stone MUST NOT be applied to an item that already has options; the item must be reset first (FR-007). (Confirmed 2026-10-21.)
- **FR-006**: All rolls (option count, kinds and values) MUST be decided on the server, which spends the stone and records the change in the ledger in the same atomic action. The client only shows the result.

**Reset item**

- **FR-007**: The game MUST have a rare reset item, the **Purity Stone**, that removes all of an item's options, spending one Purity Stone, after a confirmation that names what is lost. It works on the same slots as the enhancement stone. It drops anywhere an enhancement stone can (any enemy, boss chests) at 1/5 of the enhancement stone's chance in the same situation (FR-008), as its own independent draw; it has no other source (dismantling gives none).

**Drops**

- **FR-008**: Enhancement stones MUST be able to drop from any enemy and from boss chests, with this shape: a per-kill chance by enemy strength (grunts and runners 1×, brutes and casters 3×, elites 20×, bosses 300×), rising 2% per wave and 5% per stage (changed from "about 4% and 25%" at the Phase B gate, 2026-10-21: the steeper growth gives about 1.33 stones per stage-5 run and can't meet the targets below); each boss chest has its own draw, which is the boss's 300× chance. The chance MUST stay above zero for the weakest enemy in wave 1 of stage 1. The exact chances are tuned in the plan so that a full run gives on average about **0.05 stones on stage 1** (10 waves) and about **0.5 stones on stage 5** (30 waves), with the stages between on the same curve. Purity Stones (FR-007) drop at 1/5 of these chances.
- **FR-009**: A stone drop MUST be picked up in the run like other loot and granted by the server, which MUST refuse stone claims beyond what the run could plausibly have dropped (stage, time played, waves reached, the drop table).
- **FR-010**: Any new random draw in a chest MUST come after the chest's existing draws, so that for the same seed the chest's existing loot is unchanged. Stone drops in a server-started run MUST use that run's seed.

**Options in play**

- **FR-011**: Stat options MUST add to the hero's stats through the same calculation used for the Character screen, the run and the server's run snapshot, so the three always agree. Effect options MUST work in every run as described by the option table. Equal options on several items MUST add up, with a cap per effect stated in the option table.
- **FR-012**: Freeze on hit MUST freeze the enemy hit for 1.5 s (it stops moving and attacking); a hit on an already frozen enemy restarts nothing beyond 1.5 s from that hit. Bosses MUST be immune.
- **FR-013**: Options MUST be kept, at the same values, through every upgrade attempt (success, failure or level drop), MUST NOT scale with the item's +level, MUST move with the item between heroes, and MUST be lost when the item is dismantled, which gives no stone of either kind (FR-019a).

**Display**

- **FR-014**: Before the player commits an enhancement stone or a Purity Stone, the game MUST show what will happen: for an enhancement stone, the 1/2/3 chances and every possible option with its range; for a reset, the options that will be lost (Principle VIII: odds shown before committing).
- **FR-015**: An item's options MUST be shown wherever the item's details are shown (item card, tooltip, Blacksmith), and an enhanced item MUST be recognisable on its tile. The player's enhancement stone and Purity Stone counts MUST be visible in the Blacksmith and in the run results when earned.

**Balance**

- **FR-016**: Balance against the class set reference (the full set's +30% on the 5 class pieces ≈ +23% of gear stats ≈ +16% of a hero's total stats, since gear is about 70% of them). With the FR-004 table, an item averages 1.43 options and a fully enhanced 5-piece set 7.15, so each option kind appears about 0.6 times per set:
  - **Expected stats** (average rolls): about +4% attack, HP and defense, +2.4% attack speed, +2.1% move speed and +6% pickup radius. Far below the class set's +16%, because a stone spreads its value over 12 options.
  - **Expected effects**: +1.2 points crit chance, +6 points crit damage, 0.6% lifesteal, a 2.1% freeze chance, +6% run gold and −3.3% skill cooldown.
  - **Best case** (rare, needs many stones and resets): a stat or effect focused on all 5 pieces reaches its cap (for example +30% attack, 5% lifesteal, a 15% freeze chance, +40% gold). That is about twice the class set's gain for one stat; the caps exist to stop it there.
  - Stat options alone MUST NOT give more than the class set's gain on an average roll; tests check the expected values above with the shipped table.

**Blacksmith redesign**

- **FR-017**: The Blacksmith MUST separate upgrading (+level with gold, diamonds and rare scrolls, and dismantling) from enhancing (enhancement stones, options, reset with a Purity Stone), with names used consistently in all player-facing text: "upgrade" only for +levels, "enhance"/"enhancement" only for stones and options. The ⭐ "Upgrades" tab (the passive skill tree) MUST be renamed "Skills", so "upgrade" means +level everywhere. The code MUST follow the same names: the current upgrade screen and its logic stop being called "enhancement", and "enhancement" names only stone code.
- **FR-018**: The Blacksmith screen and the anvil MUST be redesigned, touch-first at 390×844:
  - The 🔨 Blacksmith tab keeps its name and icon. At the top, an **Upgrade | Enhance** switch changes mode in one tap; below it, one inventory grid shared by both modes.
  - **Upgrade mode**: the anvil shows the selected item, the target level, the cost, the success and level-drop chances, the Upgrade action and Dismantle.
  - **Enhance mode**: the anvil shows the selected item and its options, the player's enhancement stone and Purity Stone counts, the 1/2/3 chances, the full option list with ranges, the Enhance action and Reset.
  - Each mode has a redesigned anvil look and its own result animation, made in code.
  - The anvil has **no Equip/Unequip buttons**. Tapping an item in the grid selects it for the anvil and opens its tooltip, which offers Equip/Unequip (the moving-between-heroes confirmation still applies).
- **FR-019**: All 010 upgrade behaviour (costs, odds, level drops, glow, aura) MUST be unchanged by the redesign.
- **FR-019a**: Dismantling MUST NOT give enhancement stones, Purity Stones or rare scrolls. 010's rare-scroll chance on dismantling (25% for an item at +8 or higher or a legendary) is removed, together with its notice in the dismantle confirmation; rare scrolls come only from boss chests (010's wave-20 and wave-30 chances). Dismantle's gold and diamond refunds are unchanged. 010 tests that expect a dismantle scroll are updated in the same task, with this reason.

**Economy, server and safety**

- **FR-020**: Enhancement stones and Purity Stones MUST be server-owned player state, recorded in the append-only ledger on every change (drop, enhance, reset, development grant), and MUST NOT be bought with gems or real money, directly or through odds (Principle VIII).
- **FR-021**: Stones MUST be unbound (not tied to a hero) so a later trading feature can move them; this feature adds no trading.
- **FR-022**: Enhance and reset actions MUST be atomic, safe to retry, rate-limited like other player actions, and refused while the item is locked by a run on another device.
- **FR-023**: The development tools MUST be able to grant enhancement stones and Purity Stones (development builds only).
- **FR-024**: `docs/vision.md` §4.3 and its decision log MUST be updated with this feature's decisions, including the removed dismantle scroll chance and the "Skills" tab name.

### Key Entities

- **Enhancement stone**: a material counted per player; spent one per enhancement; dropped by enemies and chests; unbound.
- **Purity Stone** (the reset item): a rare material counted per player; spent one per reset; removes all options from one item; drops like the enhancement stone at 1/5 of its chance; unbound.
- **Item option**: one entry on an item: its kind (a stat or an effect), its value. An item has 0 (not enhanced) or 1 to 3 options; no duplicate kinds.
- **Option table**: the shared rules (FR-004): 12 options, each with a kind, a value range and a cap over all gear, and the 1/2/3 chances (65/27/8%).
- **Stone drop table**: the chance of a stone by enemy strength, wave and stage, and by chest.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Across 10,000 simulated enhancements, the share of 1, 2 and 3-option results and every option's value spread match the approved table within ±1 percentage point, and no item gets a duplicate option or a value outside its range.
- **SC-002**: Across simulated full runs, the average enhancement stones per run is 0.05 on stage 1 and 0.5 on stage 5, and Purity Stones 1/5 of that, each within ±10%; the weakest enemy's chance is above zero.
- **SC-003**: For every enhanced hero tested, the Character screen's stats, the run's stats and the server's run snapshot are identical.
- **SC-004**: A fully enhanced 5-piece set with average rolls gives a stat gain no greater than the class set's gain, and no option total ever exceeds its cap (FR-004, FR-016).
- **SC-005**: In a usability check on a phone, a player who has never seen the new screen can upgrade one item and enhance another without help, and never confuses the two.
- **SC-006**: No enhancement stone, Purity Stone or option is lost or duplicated by a retried, doubled or concurrent request, and every change appears in the ledger.
- **SC-007**: For the same seed, every boss chest's pre-existing loot is identical before and after this feature.
- **SC-008**: Every 010 upgrade test still passes unchanged in meaning after the redesign; dismantle tests pass with the rare-scroll chance removed (FR-019a), and no dismantle ever grants a scroll or stone.

## Assumptions

- The enhancement stone and the Purity Stone are counted materials like rare scrolls (a number per player), not individual items in the gear inventory; this fits "unbound" and later trading.
- Dismantling an enhanced item gives no extra reward for its options (FR-019a).
- Options don't count toward the class set bonus or the hero aura, and don't change rarity, glow or the +level.
- Effect options apply only in runs; they don't change lobby gold, upgrade odds or drop rates. More gold affects only gold earned in runs (kill gold and chest gold), not run-end rewards or dismantle refunds.
- Existing items start with no options; no migration rolls options for them.
- The 010 upgrade ladder and the boss-chest rare scroll chances are unchanged; only the dismantle scroll chance is removed (FR-019a).
- Run gold limits on the server grow with the hero's more-gold total, so honest runs aren't refused.
- Leaderboards don't exist yet; options are earned by play only, so they meet Principle VIII when leaderboards arrive.
