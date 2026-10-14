# Feature Specification: Hero Level Stat Growth

**Feature Branch**: `003-hero-leveling`

**Created**: 2026-10-11

**Status**: Draft

**Input**: User description: "Finish M15 hero leveling (plan.md §15.2/§15.3): hero levels must raise the hero's base stats. Hero XP is already earned per run and saved per hero as heroProgression[heroId] = { xp, level } (level = floor(xp / XP_PER_HERO_LEVEL)), but the computed character stats (hero archetype base + gear + passive skill tree) ignore the hero level, so levelling currently has no gameplay effect. Each hero level should increment the hero's base stats, the levelled stats must apply in runs, and the hero selection carousel in the lobby should display the hero's level and stats (plan.md §15.3). Existing saves with accumulated hero XP must keep working."

## Context

Today every hero (Warrior, Mage, Archer) earns hero XP at the end of each run (50 per wave
survived, plus 500 for a victory; 50 per wave on surrender) and gains one level per 1,000 XP.
Levels are saved per hero and shown on the hero selection carousel as "Lv.N" (starting at
"Lv.0") with an XP bar, but a level has no effect on the hero's stats. This feature makes levels
matter: levels start at 1, each level above 1 grows the hero's stats, the grown stats are what
the hero plays with, and the lobby, the character stats panel, and the run results screen show
them.

## Clarifications

### Session 2026-10-12

- Q: Which stats grow per level and by how much? → A: Each level above 1 adds 10% of the hero's
  own archetype bonus, plus +2 HP for every hero (see FR-002 table).
- Q: Is there a maximum hero level? → A: Yes, level 50. At the cap the XP bar shows "MAX".
- Q: UI scope? → A: The carousel, a level contribution in the character stats panel, and a
  "Level up!" message on the run results screen.
- Q: Level numbering? → A: Levels start at Lv.1 (not Lv.0). Level 1 gives no bonus, so new
  players play exactly as they do now.
- ~~Q: Should the hero card show how much of each stat comes from levels? → A: Yes, as
  `HP +84 (+24)` chips.~~ Superseded below.
- ~~Q: At level 1, may the Mage card gain a crit damage chip? → A: Yes.~~ Superseded below.

### Session 2026-10-12, later (after the user tested the implementation)

- Q: Long stat chips overflow the narrow carousel cards. What should the cards show? → A: Remove
  the stat chips from the carousel cards entirely. Each card keeps the hero name, the level badge,
  the XP bar ("MAX" at the cap) and the special skill row. Stats, including the level
  contribution, are shown in the Character tab's stats panel only.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Levelled heroes are stronger in runs (Priority: P1)

A player who has levelled a hero starts a run with that hero and plays with stats that include
the hero's level bonus, on top of the archetype bonus, equipped gear, and the passive skill
tree.

**Why this priority**: This is the whole point of the feature. Without it, hero XP is a number
with no gameplay value.

**Independent Test**: Give a hero a known amount of hero XP, start a run with that hero, and
check that the run's starting stats equal the stats of the same hero at level 1 plus
(level − 1) × the per-level gain for each stat.

**Acceptance Scenarios**:

1. **Given** a Warrior at level 1 with no gear and no passive nodes, **When** the player starts
   a run, **Then** the run uses exactly the same stats as before this feature.
2. **Given** a Warrior at level 4, **When** the player starts a run, **Then** HP is 24 higher
   (3 × 8) and DEF is 1.5 higher (3 × 0.5) than at level 1, and every other stat is unchanged.
3. **Given** a levelled hero with gear and passive nodes, **When** the player starts a run,
   **Then** the level bonus adds to the archetype, gear, and passive bonuses; it does not
   replace or scale them.
4. **Given** a player who resumes a saved mid-run, **When** the run continues, **Then** the
   hero's stats include the level bonus the hero had when the run was started.
5. **Given** two heroes at different levels, **When** the player switches the selected hero,
   **Then** the stats used for the next run reflect only the selected hero's own level.
6. **Given** a hero at level 50 with more XP than level 50 needs, **When** the player starts a
   run, **Then** the hero has the level 50 bonus and no more.

---

### User Story 2 - The lobby shows each hero's level (Priority: P2)

On the hero selection carousel the player sees each hero's level and progress toward the next
level. The cards no longer show stat chips; the hero's stats, including what the level adds, are
in the Character tab (User Story 3).

**Why this priority**: Players need to see that levels matter, but the gameplay effect (P1)
delivers value even without this display.

**Independent Test**: Give a hero XP, open the lobby, and check that the hero's card shows the
right level and the right progress toward the next level, and no stat chips.

**Acceptance Scenarios**:

1. **Given** a hero that has never been played, **When** the player views the carousel, **Then**
   the card shows "Lv.1", an empty XP bar, and the special skill row, and no stat chips.
2. **Given** a Mage at level 3, **When** the player views the carousel, **Then** the Mage card
   shows "Lv.3" and no stat chips.
3. **Given** a hero with 2,400 XP, **When** the player views the carousel, **Then** the card
   shows "Lv.3" and the XP bar is 40% full.
4. **Given** a hero at level 50, **When** the player views the carousel, **Then** the card shows
   "Lv.50" and the XP bar is full and labelled "MAX".
5. **Given** a run that just ended and raised the hero's level, **When** the player returns to
   the lobby, **Then** the carousel shows the new level without reloading the game.

---

### User Story 3 - The player sees level-ups and where the level bonus goes (Priority: P3)

When a run raises the hero's level, the run results screen tells the player with a "Level up!"
message and the new level. In the character stats panel the player can see how much of each
stat comes from the hero's level, alongside the existing gear and passive tree contributions.

**Why this priority**: These make levelling feel rewarding and transparent, but players can
already see their level and total stats through stories 1–2.

**Independent Test**: Finish a run that pushes the hero's XP across a level boundary and check
the results screen; then open the character stats panel with a levelled hero and check each
level contribution against (level − 1) × per-level gain.

**Acceptance Scenarios**:

1. **Given** a hero at level 2 with 900 XP toward level 3, **When** a run ends that awards 200
   hero XP, **Then** the run results screen shows "Level up!" and the new level, 3.
2. **Given** a run that awards enough XP for several levels at once, **When** the results screen
   appears, **Then** it shows one "Level up!" message with the final new level.
3. **Given** a run that ends without raising the hero's level, or a hero already at level 50,
   **When** the results screen appears, **Then** no level-up message is shown.
4. **Given** a hero at level 5, **When** the player opens the character stats panel, **Then**
   every stat that grows with level shows a separate level contribution equal to 4 × that
   stat's per-level gain, and the total equals the run's starting value for that stat.
5. **Given** a hero at level 1, **When** the player opens the panel, **Then** no level
   contribution is shown.

---

### Edge Cases

- A save from before this feature stores levels counted from 0 (e.g. a hero with 2,400 XP is
  stored as level 2). The level is always derived from XP, so that hero shows Lv.3 and gets the
  bonus for level 3; XP is never lost. Players will see every hero's displayed level go up by
  one after the update, while the XP behind it is unchanged.
- A save whose stored level is missing or does not match its XP uses the level derived from XP.
- A hero that has never been played has no progression entry: it is treated as level 1 with
  0 XP and no bonus.
- A hero at level 50 keeps earning and saving XP (no data is thrown away), but its level and
  stats stop at level 50 and the XP bar shows "MAX".
- A run that grants several levels at once (e.g. a victory awarding 1,500 XP at level 1) grants
  every level earned, up to the cap, and all gains apply from the next run.
- Hero XP is awarded at the end of a run, so a level gained during a run takes effect from the
  next run, never mid-run.
- A run abandoned from the lobby (surrender on the resume prompt) awards XP and can raise the
  level, but it has no results screen, so there is no level-up message; the carousel shows the
  new level.
- Stats that are fractions (DEF, attack speed, critical chance, critical damage) must show
  sensibly rounded values, and per-level gains must not produce floating-point noise such as
  0.30000000000000004.
- With high levels, gear, and passive nodes, critical chance can exceed 100%. Existing game rules
  already treat that as "every hit crits"; this feature does not add a new limit.
- Resetting progress resets every hero to level 1 with 0 XP and removes all level bonuses.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST derive each hero's level from that hero's accumulated hero XP:
  level = 1 + one level per full 1,000 XP, starting at level 1 with 0 XP, capped at level 50
  (reached at 49,000 XP).
- **FR-002**: Each level above 1 MUST add the following gains to the hero's stats (10% of the
  hero's archetype bonus, plus +2 HP for every hero):

  | Hero    | Gain per level                                                         |
  |---------|------------------------------------------------------------------------|
  | Warrior | +8 HP (6 + 2), +0.5 DEF                                                |
  | Mage    | +2 HP, +1 ATK, +1% critical chance, +0.05 critical damage (+5%)        |
  | Archer  | +2 HP, +3 move speed, +0.05 attack speed                               |

- **FR-003**: The level bonus MUST equal (level − 1) × the per-level gain for each stat, so
  level 1 gives no bonus and every hero at level 1 plays exactly as before this feature.
- **FR-004**: The level bonus MUST be added on top of the base character stats, the hero's
  archetype bonus, equipped gear, and the hero's passive skill tree; it MUST NOT multiply or
  replace any of them.
- **FR-005**: The stats a run starts with MUST include the selected hero's level bonus, both for
  a new run and for a resumed run.
- **FR-006**: The level bonus MUST belong to each hero separately: one hero's level MUST NOT
  affect another hero's stats.
- **FR-007**: The hero selection carousel MUST show, for each hero, its level and its progress
  toward the next level, and MUST NOT show stat chips (user decision 2026-10-12; stats live in
  the Character tab, FR-013).
- **FR-008**: The carousel and the character stats panel MUST show the new level and stats as
  soon as a run that awarded hero XP ends, without a reload.
- **FR-009**: The maximum hero level MUST be 50. At level 50 the level bonus stops growing, XP
  continues to be saved, and the XP bar shows "MAX" instead of progress.
- **FR-010**: Existing saves MUST load without losing hero XP. The level MUST always be derived
  from XP per FR-001, regardless of the level stored in the save.
- **FR-011**: The per-level gains and the level cap MUST be defined in one place in the game's
  tuning configuration so they can be rebalanced without changes elsewhere.
- **FR-012**: Resetting progress MUST return every hero to level 1 with 0 XP and no level bonus.
- **FR-013**: The character stats panel MUST show, for each stat that grows with level, the
  amount that comes from the hero's level, separately from the gear and passive tree amounts,
  and MUST show no level amount at level 1.
- **FR-014**: When a run ends and the hero XP it awards raises the hero's level, the run results
  screen MUST show a "Level up!" message with the hero's new level. It MUST NOT show the message
  when the level did not change.

### Key Entities

- **Hero progression**: per hero, the accumulated hero XP and the level derived from it (1–50).
  Already saved today; this feature adds no new saved data.
- **Hero level growth**: per hero, the stat gain added for each level above 1, and the level cap.
  Tuning data, not saved data.
- **Hero stats**: the stats a hero plays with: base character stats + archetype bonus + level
  bonus + gear + passive skill tree.
- **Run result**: what the results screen shows after a run; gains the hero's level before and
  after the run's XP was awarded, so a level-up can be shown.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every hero at every level from 1 to 50, the stats a run starts with equal the
  level-1 stats plus (level − 1) × per-level gain for each growing stat, with no rounding error
  visible to the player.
- **SC-002**: Every hero at level 1 starts a run with exactly the same stats as before this
  feature (no regression for new players).
- **SC-003**: 100% of existing saves with hero XP load with the same XP and a level that matches
  that XP under FR-001, and the bonus for that level applies on the first run after the update.
- **SC-004**: After a run that raises a hero's level, the player sees a level-up message on the
  results screen, the new level on the hero's card the moment they are back in the lobby, and
  the higher stats in the Character tab.
- **SC-005**: A player can tell from the Character tab's stats panel which stats their hero's
  level has improved and by how much (FR-013).

## Assumptions

- The existing XP sources and amounts (50 per wave survived, +500 for a victory, 50 per wave on
  surrender) and the 1,000 XP per level rule stay as they are; rebalancing XP is out of scope.
- Level bonuses are flat additions per level, not percentages applied at run time, matching how
  gear and passive nodes already add stats.
- No new data needs to be saved: the level is derived from XP that saves already hold, so the
  save format does not change. The stored level field may be rewritten with the derived value.
- At level 50 the gains are large (e.g. Warrior +392 HP, Mage +49 ATK and +49% crit, Archer
  +2.45 attack speed); this is accepted as the long-term progression goal and can be retuned
  through FR-011.
- The special skill and its cooldown do not change with level.
- Cloud sync (M16) and mobile packaging (M17) are out of scope.
