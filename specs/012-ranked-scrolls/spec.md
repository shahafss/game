# Feature Specification: Ranked Upgrade Scrolls and Materials as Inventory Items

**Feature Branch**: `012-ranked-scrolls`

**Created**: 2026-10-21

**Status**: Revised 2026-10-22 (stage-based drop model, clarify session 2026-10-22); re-approved 2026-10-22; boss-chest scrolls moved into the budget at the Phase B redo (2026-10-22, user choice A)

**Input**: User description: "Ranked upgrade scrolls, and scrolls and stones as inventory items (inspired by Cabal Online). Feature 010's rare scrolls (the +11..+15 upgrade cost; called 'upgrade scrolls' since feature 011) stop being a counted balance and become items in the inventory. Scrolls come in 4 ranks: low, medium, high, highest. Each rank upgrades only a rarity band; the user's example: low = common + uncommon, medium = rare, high = epic, highest = legendary. Enhancement Stones and Purity Stones (feature 011, counted balances today) also become inventory items, with one inventory-item design for all three material kinds."

Context: roadmap step 3 ("Single-player depth", `docs/vision.md` §8). Feature 010 added upgrades to +15; attempts for +11 to +15 cost 1, 1, 2, 2 and 3 **rare scrolls** (vision §4.2), a single counted balance shown in the lobby's currency bar. Rare scrolls drop only from boss chests: wave 20 at 30%, wave 30 at 60% (011 removed the dismantle source). Feature 011 added **Enhancement Stones** and **Purity Stones**, also counted balances, shown in the Blacksmith's Enhance mode and in run results. Rarities are common, uncommon, rare, epic and legendary. Stages have 10, 15, 20, 25 and 30 waves, with a boss every 10 waves.

The user wants upgrade materials to feel like loot (Cabal Online style): scrolls become inventory items in four ranks tied to the item's rarity, and both stone kinds become inventory items too, all three with one shared design. The user's standing intent (011): material sources stay few and rare, and dismantling never gives materials.

## Clarifications

### Session 2026-10-21

- Q: Where should upgrade scrolls drop, and what decides each scroll's rank? → A: Option A plus a per-kill source. Boss chests keep today's chances (wave 20: 30%, wave 30: 60%, 1 scroll), and **every enemy killed on every stage** can also drop a scroll at a much lower chance, so novice players can earn (and later sell) scrolls too. Each scroll's rank is a weighted roll: Low 50%, Medium 30%, High 15%, Highest 5% (FR-005).
- Q: Which upgrade levels should need scrolls, and how many per attempt? → A: **Every upgrade, from +1.** Three 5-level steps: +1 to +5 cost 1 scroll per attempt, +6 to +10 cost 2, +11 to +15 cost 3, always of the rank that matches the item's rarity. Gold, diamonds, success and level-drop chances stay as in 010 (FR-003).
- Q: Now that every upgrade needs scrolls, how many scrolls should a full normal run give on average? → A: Option A: from kills, about **1 scroll per full stage-1 run** and about **5 per full stage-5 run**, on the Enhancement Stone curve shape; boss-chest scrolls come on top (FR-005).
- Q: How should scrolls and stones appear in the inventory: stacked or one tile each, and where? → A: **Stacks of at most 5.** One tile holds up to 5 of the same material (kind and rank); more fill further tiles (12 Low scrolls = tiles of 5, 5 and 2). The inventory's filter buttons (All, Weapon, Armor, Jewelry) are replaced by **two tabs: Gear** (all gear, jewelry included) **and Materials** (all scrolls and stones) (FR-009, FR-010).
- Q: What should happen to the rare scrolls players already hold when they become ranked items? → A: Whatever is least work; the only player today is the developer. **D: reset to zero.** Applied to all three counted balances (rare scrolls, Enhancement Stones, Purity Stones): the old balances are dropped without conversion, and the development tools grant new material items (FR-013).

### Session 2026-10-22

Scope change after the Phase B gate. The earlier answers' fixed numbers (Q1's flat rank roll, Q3's "about 1 per stage-1 run and 5 per stage-5 run") are superseded by the stage-based model below; the boss-chest source, the ranks, the 1/2/3 costs, stacks and the reset stay.

- Q: How should material drops scale when waves, enemies and the number of stages (100+ planned) will keep being retuned? → A: Each stage has a **material budget**: the expected number of scrolls, Enhancement Stones and Purity Stones a full normal run gives. The budget comes from a formula on the stage number, and the chance per kill is derived from the budget and the stage's current waves. Retuning enemies or waves then leaves the rewards per run unchanged (FR-005, FR-005a).
- Q: How should the stage affect what drops? → A: The budget and the scroll rank odds both rise with the stage and level off, so the rules still hold at stage 100 and beyond. Stage 1 gives mostly Low scrolls (Highest possible but very unlikely); later stages shift toward higher ranks. Enhancement and Purity Stones move to the same budget model (FR-005a, FR-005b).
- Q: How do we stop players farming materials on easy early stages? → A: Material drops are reduced on stages well below the player's highest unlocked stage, so the best materials come from the stages at the player's frontier (FR-005c).
- Q: How fast should a player progress? → A: Slowly. Maxing gear should take months of daily play, like Survivor!.io; players must not reach end game in a week or two. The spec states a pacing target in play time that a simulation checks (FR-005d, SC-006).
- Q: Should a daily limit on replaying already-cleared stages be part of this feature? → A: B: no; it becomes its own feature after 012 (with a one-sentence constitution clarification that a replay limit on cleared stages is not a stamina system). 012 relies on FR-005c against farming. Stage-based gear rarity is also its own feature.
- Q: How strongly are material drops reduced below the player's highest unlocked stage? → A: A: full drops on the highest unlocked stage and the 2 below it; each stage further down gives 25% less (×0.75 per stage); never below 10%.
- Q: What pacing target are the drop formulas tuned to? → A: A: for one item of the rarity that is common at the player's frontier stage, at about 1 hour of play a day: +10 in about 2 weeks, +15 in about 3 months (≈90 days).
- Q (Phase B redo): With boss chests fixed at 30% (wave 20) and 60% (wave 30), chests alone give the whole pacing target on stage 5 and kill drops become almost zero (a new player's first scroll after about 8 hours). Keep the fixed chances? → A: **A: boss-chest scrolls join the stage budget**: the boss counts as a heavy kill (as Enhancement Stones already do), so every boss chest (waves 10, 20, 30, …) can hold a scroll at a chance derived from the budget. The plan's assumptions (about 30 s per wave, 50% wins on the frontier) are confirmed.
- Q (Phase D test, 2026-10-22): Real runs take about 22 s per wave (stage 1 in 3 min, stage 5 in about 11 min), not the assumed 30 s, so the approved budget gives +10 in about 9 days and +15 in about 75 days. Retune or keep? → A: Keep the budget; the faster pacing is fine. The pacing assumption becomes 22 s per wave and the target becomes +10 in about 9 days and +15 in about 75 days, with the same ±15%. This supersedes the 2-weeks / 3-months numbers of the pacing answer above.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Upgrade with the scroll rank that fits the item (Priority: P1)

A player wants to upgrade an item; every attempt from +1 needs scrolls. At the anvil they see which scroll rank this item needs (based on its rarity), how many the attempt costs, and how many of that rank they own. Scrolls of any other rank don't count for this item. The attempt spends the right number of scrolls of the right rank, as well as gold and diamonds, as in 010.

**Why this priority**: this is the core rule change; it ties the long upgrade climb to item quality.

**Independent Test**: with the development tools, grant scrolls of each rank, then try to upgrade one item of each rarity at several levels; check that only the matching rank is accepted and spent, and that a player who has only other ranks is refused with the missing rank named.

**Acceptance Scenarios**:

1. **Given** a rare item at +7 and 2 medium scrolls, **When** the player views it at the anvil, **Then** they see "Medium scroll × N" in the cost, their medium scroll count, and the success and level-drop chances.
2. **Given** that state, **When** the +8 attempt is made (success or failure), **Then** exactly 2 medium scrolls are spent, and no other rank is touched.
3. **Given** a legendary item and only low, medium and high scrolls, **When** the player views it, **Then** the attempt is unavailable and the missing "Highest scroll" is named.
4. **Given** a common item and an uncommon item, **When** each is upgraded, **Then** both use low scrolls.
5. **Given** a common item at +0 and 1 low scroll, **When** it is upgraded to +1, **Then** 1 low scroll is spent along with the gold; with no low scroll the attempt is unavailable.
6. **Given** items at +4, +9 and +14, **When** each is viewed at the anvil, **Then** the scroll cost shown is 1, 2 and 3.

---

### User Story 2 - Scrolls and stones live in the inventory (Priority: P1)

A player opens their inventory, which now has two tabs, Gear and Materials. The Materials tab shows upgrade scrolls by rank, Enhancement Stones and Purity Stones as stacks of up to 5, each with an icon, a name and a count, in one consistent look. Tapping one shows what it is, what it is used for, and where it comes from. The currency bar no longer shows a scroll balance.

**Why this priority**: making materials into items is half of the request; it is also the base for trading later (vision §4.8).

**Independent Test**: grant each material, open the inventory on a 390×844 phone viewport, and check that every kind and rank appears with the right count and details, that gear still appears and works as before, and that the counts match the server.

**Acceptance Scenarios**:

1. **Given** a player with 7 low scrolls, 1 highest scroll, 2 Enhancement Stones and no Purity Stones, **When** they open the Materials tab, **Then** they see low scroll stacks of 5 and 2, a highest scroll (1) and an Enhancement Stone stack (2), and no Purity Stone tile.
2. **Given** a material in the inventory, **When** the player taps it, **Then** a tooltip shows its name, rank (for scrolls), count, what it is used for (for scrolls, which rarities) and where it drops; it offers no Equip action.
3. **Given** the inventory on the Character screen or in the Blacksmith, **When** it opens, **Then** it shows the Gear tab (all gear, jewelry included, no Weapon/Armor/Jewelry filters) and a Materials tab one tap away; gear sorting, equipping and selection work as before and materials never land in a gear slot.
4. **Given** the lobby currency bar, **When** it shows, **Then** it shows gold and diamonds only (no rare scroll pill).
5. **Given** the Blacksmith, **When** the player is in either mode, **Then** the anvil shows the counts of the materials that mode uses (Upgrade: the rank the selected item needs; Enhance: Enhancement and Purity Stones), read from the inventory items.

---

### User Story 3 - Earn ranked scrolls in runs (Priority: P1)

A player plays runs and now and then a boss chest or, much more rarely, any killed enemy gives an upgrade scroll of some rank. Better ranks are rarer, and later stages give more materials and better ranks; farming stages far below the player's best gives less. The scroll appears in the run results with its rank and then in the inventory.

**Why this priority**: without sources, ranked scrolls block every upgrade.

**Independent Test**: with a fixed seed and the development tools, simulate many runs per stage and check that scroll ranks drop at the approved rates, each scroll is granted once by the server, and the run results list each scroll with its rank.

**Acceptance Scenarios**:

1. **Given** a run that opens a boss chest, **When** it holds a scroll (at the chance the stage's budget gives, FR-005a), **Then** its rank is rolled with that stage's rank odds (FR-005b), and the result shows the rank.
2. **Given** a run on stage 1, **When** many enemies die, **Then** a scroll can drop from a kill at the stage's low per-kill rate, never zero, mostly as a Low scroll.
3. **Given** a run that ends (won, lost or quit), **When** the results show, **Then** they list every scroll by rank and every stone earned.
4. **Given** a claimed scroll or stone, **When** the server grants it, **Then** it is added once to the inventory and recorded in the ledger, and claims beyond what the run could have dropped are refused.
5. **Given** the same seed, **When** a chest is opened, **Then** its pre-existing loot (items, gold, diamonds) is the same as before this feature (stone chances change by FR-005a).

---

### Edge Cases

- A repeated or concurrent upgrade request (double tap, retry): scrolls are spent exactly once.
- An upgrade that fails on the server (network, refused, item locked by a run elsewhere): no scroll is spent.
- An item that fails and drops a level across a step boundary (for example +11 back to +10): the next attempt costs the scroll count of its new target level.
- A brand-new player with no scrolls cannot upgrade anything until the first scroll of the right rank drops; the per-kill rates (FR-005) must make that reachable in early play.
- A player whose last scroll of a rank is spent: that rank's last stack disappears.
- Spending scrolls across stacks (3 scrolls from stacks of 5 and 1): the partial stack empties first, leaving one stack of 3.
- A rank whose rarity band holds no items the player owns: the scroll is still kept and shown.
- Dismantling never gives scrolls or stones (011 FR-019a stays).
- A run resumed after a reload keeps the scrolls dropped but not yet granted, like other run loot.
- Materials never count toward class sets, aura, glow or stats.

## Requirements *(mandatory)*

### Functional Requirements

**Scroll ranks**

- **FR-001**: Upgrade scrolls MUST come in 4 ranks: Low, Medium, High and Highest. Each rank MUST be usable only on items of its rarity band: Low for common and uncommon, Medium for rare, High for epic, Highest for legendary.
- **FR-002**: Every upgrade attempt MUST cost the FR-003 number of scrolls of the rank that matches the item's rarity. Scrolls of other ranks MUST NOT be accepted, substituted or converted.
- **FR-003**: Every upgrade attempt, from +1 to +15, MUST cost scrolls of the item's rank, in three 5-level steps: **+1 to +5: 1 scroll; +6 to +10: 2 scrolls; +11 to +15: 3 scrolls** per attempt (success or failure). This replaces 010's 1, 1, 2, 2, 3 for +11 to +15. Gold, diamonds, success and level-drop chances stay as in 010 (vision §4.2). The plan computes the new expected scroll totals to +5, +10 and +15 (including retries and level drops) and updates vision §4.2.
- **FR-004**: Before every attempt the anvil MUST show the rank and count needed, the player's count of that rank, and the odds (Principle VIII). A missing rank MUST be named.

**Drops**

- **FR-005**: Scrolls MUST drop from two sources, by chance only, never guaranteed:
  - **Boss chests**: every boss chest can hold 1 scroll, at a chance derived from the stage's budget (FR-005a), in which the boss counts as a much heavier archetype than any other enemy. Non-boss chests give none.
  - **Any non-boss enemy killed, on every stage**, at a low per-kill chance derived from the stage's budget (FR-005a), so a player on stage 1 can also earn scrolls, rarely. A boss's scroll is its chest's. Stronger archetypes (elites, then brutes and casters) are likelier to drop one than grunts; the chance is never zero for the weakest enemy in wave 1 of stage 1.
  - Every scroll drop, from either source, rolls its rank independently with the **rank odds of the run's stage** (FR-005b).
  Dismantling gives none (011 FR-019a).
- **FR-005a**: Every stage MUST have a **material budget**: the expected number of scrolls (from kills and boss chests), Enhancement Stones and Purity Stones in one full normal run of that stage. The budget is a formula on the stage number that rises with the stage and levels off (no unbounded growth), so it stays sensible for stages 1 to at least 200 without new code. The per-kill chances are computed from the budget and the stage's wave table, so changing enemies, wave sizes or wave counts leaves the budget per run unchanged. Later stages MUST always give more materials per minute of play than earlier ones. Enhancement and Purity Stones move from 011's fixed curve to this model (Purity Stones stay 5 times rarer than Enhancement Stones). Hard difficulty gives more, as today, but less per minute than the next normal stage.
- **FR-005b**: Scroll **rank odds MUST depend on the stage**: on stage 1 mostly Low, with Highest possible but very unlikely; each later stage shifts the odds toward higher ranks, levelling off at a stage the plan sets. The odds of the stage are shown wherever drop sources are described (material tooltip).
- **FR-005c**: Material drops (scrolls and stones, kills and chests) MUST be reduced on stages well below the player's highest unlocked stage, decided by the server from the player's progress at run start: full drops on the highest unlocked stage and the 2 stages below it; each stage further down multiplies the drop chances by 0.75 (3 below: 75%, 4 below: 56%, 5 below: 42%, …); never below 10%. The factor is shown to the player before the run (stage card).
- **FR-005d**: The budgets MUST be tuned to this **pacing target**: for one item of the rarity that is common at the player's frontier stage, playing about 1 hour a day on the frontier stages, reaching **+10 takes about 9 days** and **+15 about 75 days** on average (Phase D answer, 2026-10-22; was 2 weeks / 3 months), counting the scrolls of the item's rank (the plan states its assumptions on run length and how often players win). A simulation MUST check the formulas against this target, so later retunes of enemies, waves or stages can be checked the same way.
- **FR-006**: Every scroll drop MUST be decided by the server from the run's seed and granted by the server, which refuses claims beyond what the run could plausibly have dropped. Any new random draw in a chest MUST come after the chest's existing draws, so its pre-existing loot is unchanged for the same seed.
- **FR-007**: Run results MUST list every scroll by rank and every stone earned.

**Materials as inventory items**

- **FR-008**: Upgrade scrolls (each rank), Enhancement Stones and Purity Stones MUST be held as inventory items, server-owned, with one shared item design (icon, name, rank where there is one, count, description, uses, sources). They replace the counted balances.
- **FR-009**: Material items MUST stack: a stack holds 1 to 5 units of one material (kind, and rank for scrolls) and shows its count. More than 5 units fill further stacks, all full except at most one (for example 12 Low scrolls show as 5, 5 and 2). Gaining a material fills the partial stack first; spending takes from a partial stack first, so at most one partial stack per material remains. An empty stack disappears. Gear items are unchanged.
- **FR-010**: The inventory's filter buttons (All, Weapon, Armor, Jewelry) MUST be replaced by two tabs, wherever the inventory grid is shown (Character screen and Blacksmith): **Gear**, the default, with every gear item including amulets and rings and the existing sort (by power, by level); and **Materials**, with every scroll and stone stack in a fixed order (scrolls Low → Highest, then Enhancement Stones, then Purity Stones). Gear behaves as before in every other way (equip, upgrade, enhance, dismantle, selection). Materials MUST NOT be equipped, upgraded, enhanced or dismantled; in the Blacksmith, tapping a material shows its tooltip and never selects it for the anvil.
- **FR-011**: Tapping a material MUST open a tooltip with its name, rank, count, use (for scrolls: which rarities) and drop sources; no Equip action.
- **FR-012**: The currency bar MUST stop showing rare scrolls. The Blacksmith's Upgrade mode MUST show the count of the scroll rank the selected item needs; its Enhance mode MUST keep showing the Enhancement and Purity Stone counts, now read from the inventory.

**Migration, economy and safety**

- **FR-013**: The old counted balances (rare scrolls, Enhancement Stones, Purity Stones) MUST be removed when the feature ships, without conversion into items (the only account today is the developer's). Every player starts this feature with no material items; the development tools (FR-016) grant them.
- **FR-014**: Every material change (drop, spend, development grant) MUST happen on the server in an atomic, retry-safe action and be recorded in the append-only ledger. Materials MUST NOT be bought with gems or real money (Principle VIII).
- **FR-015**: Material items MUST be unbound (not tied to a hero) so a later trading feature can move them; no trading in this feature.
- **FR-016**: The development tools MUST be able to grant scrolls of each rank, Enhancement Stones and Purity Stones (development builds only).
- **FR-017**: `docs/vision.md` §4.2, §5.1 and the decision log MUST be updated with this feature's decisions.

### Key Entities

- **Upgrade scroll**: a material item with a rank (Low, Medium, High, Highest); spent on every upgrade attempt (1/2/3 per attempt by 5-level step) of items in its rarity band; dropped by enemy kills and boss chests; unbound.
- **Enhancement Stone / Purity Stone**: 011's materials, now material items; rules for use and drops unchanged.
- **Material item (stack)**: the shared inventory item design for all three kinds (kind, rank where there is one, count of 1 to 5), owned by a player, never equipped.
- **Stage material budget**: per stage, the expected scrolls, Enhancement Stones and Purity Stones of a full normal run, and the scroll rank odds; formulas on the stage number that level off. Boss-chest scrolls are part of the scroll budget.
- **Rank–rarity map**: Low → common, uncommon; Medium → rare; High → epic; Highest → legendary.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every rarity and every target level +1 to +15, an upgrade accepts only the matching rank and spends exactly 1, 2 or 3 scrolls by step; tested for all 5 rarities and all 15 levels.
- **SC-002**: Across simulated full runs, for every stage tested (1 to 5, and at least stages 50, 100 and 200 with synthetic wave tables), the average materials per full normal run is within ±10% of the stage's budget, each rank's share is within ±2 percentage points of the stage's rank odds, materials per minute rise with the stage, and boss-chest scroll hits are within ±2 percentage points of the chance the budget gives. Changing the wave table (for example doubling enemies per wave) leaves the budget per run within ±10%.
- **SC-003**: No scroll or stone is lost or duplicated by a retried, doubled or concurrent request.
- **SC-004**: On a phone, a player can find each material in the inventory and tell which scroll rank an item needs within a few seconds, without help.
- **SC-005**: For the same seed, every chest's pre-existing loot (items, gold, diamonds) is identical before and after this feature; all 010 and 011 upgrade, enhance and dismantle tests still pass, updated only where scrolls become ranked items or upgrades from +1 now cost scrolls (with the reason stated).
- **SC-006**: The pacing simulation gives about 9 days to +10 and about 75 days to +15 (FR-005d), each within ±15%.

## Assumptions

- The rank–rarity map is the user's example (FR-001).
- Enhancement and Purity Stones keep 011's rules (one generic stone, options, reset, Purity 5 times rarer); their storage, display and drop curve change (FR-005a).
- Inventory size stays unlimited; materials don't take gear space limits (none exist today).
- Materials never count toward class sets, aura, glow, stats or the hero's loadout.
- Dismantling still gives only gold and diamonds.
- Old counted balances are dropped, not converted (FR-013); no other player data changes.
- Out of scope: a daily limit on replaying cleared stages, and stage-based gear rarity; each is its own later feature that reuses this feature's stage formulas.
