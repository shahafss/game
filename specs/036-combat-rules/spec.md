# Feature Specification: Combat rules

**Feature Branch**: `036-combat-rules`

**Created**: 2026-11-16

**Status**: Approved (2026-11-16); revised at the plan gate 2026-11-16: crit cap without compensation (FR-012)

**Input**: User description: "Feature 036 'Combat rules' (short name combat-rules): align the browser game's combat rules with Unity decisions #1 and #12 (docs/unity-rewrite/inventory/00-index.md; architecture D11, D12). (1) Defence: DEF reduces damage the hero takes through one mitigate rule used by every hero-damage path (touch, axe swing, shaman bolt, bomber blast): taken = max(1, round(raw × K / (K + DEF))), K = 100 as a data value; the Blink landing shield still blocks everything. (2) XP above the level-up threshold carries over to the next level. (3) Crit chance is capped at 50%, and the Mage is re-tuned so it kills as fast as today (user option A). (4) The bow and staff fire as soon as an enemy comes in range instead of burning their cooldown with no target. Unchanged: Cleave knockback, Focus floor."

## Context

The Unity rewrite plan decided to fix a set of combat rule quirks (inventory decisions #1 and #12;
`docs/unity-rewrite/inventory/02-hero-combat.md` oddities #1, #2, #5 and #8; architecture D11 and D12), and the user
asked for the browser game to get the same rules so the two versions match. This is the fifth of eight alignment
features (032 to 039).

Today, from the player's side:

- **Defense does nothing.** The Warrior's class bonus and level growth, plate gear, the Defense item option and four
  passive-tree nodes (Iron Skin, Endurance, Bulwark, Fortress) all raise Defense, and the lobby shows it, but every hit
  on the hero deals its full damage (02 #1).
- **Extra XP is thrown away.** A big XP gem that overfills the level bar is cut to the bar's size; the next level always
  starts from an empty bar, and gems picked up in the same moment as the level-up give nothing (02 #5).
- **Crit chance has no ceiling.** Crit chance keeps rising past 100%, where every hit crits and more crit chance is
  worthless. Only the Mage gets there: a Mage geared for the stage has about 41% crit chance on stage 1, 67% on
  stage 10, 82% on stage 25 and about 100% from stage 30 on (02 #2).
- **One crit roll is shared by every enemy an attack hits.** A sword swing that hits five enemies either crits all five
  or none; the staff's lightning chain and the bow's arrows (all arrows of a shot, and every enemy an arrow pierces)
  share the roll made when the attack started, and so does each Arrow Storm arrow. The six active skills and the area
  hits of the special skills already roll for each enemy they hit.
- **The bow and staff waste their timer.** With no enemy in range, the bow and the staff still use up their attack
  timer, so an enemy that walks into range can wait up to a full attack before being shot (02 #8).

The user's choices (decisions of 2026-11-10 and 2026-11-12):

- Defense uses the shape `damage taken = max(1, round(damage × K / (K + Defense)))` with K = 100 (approved
  2026-11-12). It never reaches zero damage and needs no cap.
- Crit chance is capped at 50%. The user first chose to re-tune the Mage so it kills as fast as today (option A,
  2026-11-12), then dropped the re-tune at the plan gate (2026-11-16): "mage was already over powered". No value
  compensates the cap; the user tests the Mage by hand and tunes later if needed.
- XP carries over; the bow and staff fire as soon as an enemy is in range.
- Crit is rolled for each enemy a hit lands on (user, 2026-11-16 at the plan gate): an attack or skill that hits several
  enemies can crit some and not others.
- Unchanged on purpose: the Cleave knockback (02 #7) and the Focus floor (02 #6).

### What the cap does to the Mage

Measured with the game's balance model (a hero geared for the stage), only the Mage ever goes above 50% crit chance;
the Warrior tops out near 40% and the Archer near 44%, so the cap changes nothing for them. The Mage keeps its crit
damage and crits at most half the time:

| Mage (geared for the stage) | Today: crit chance / crit damage | After | Average hit |
|---|---|---|---|
| Stage 1, level 1 | 41% / 220% | unchanged (under the cap) | same |
| Stage 10, level 15 | 67% / 296% | 50% / 296% | −14% |
| Stage 25, level 21 | 82% / 357% | 50% / 357% | −26% |
| Stage 50, level 27 | 104% / 397% | 50% / 397% | −37% |

The time-to-kill targets of `docs/vision.md` 4.4, measured on the average of the three heroes, still hold: a stage's
grunt at 00:00 takes 2.19 to 2.83 s (target 2.0 to 3.0 s) and boss 1 at most 51 s (target 22.5 to 67.5 s). The Mage
alone kills about 1.6 times slower than today on stage 50.

### Defense with real gear (K = 100)

| Hero | Defense | Damage taken | Example: stage-10 grunt at 10:00 hits for 37 |
|---|---|---|---|
| Mage (cloth gear has no Defense) | 0 | 100% | 37 |
| Archer geared for stage 10 / stage 50 | 5 / 8.4 | 95% / 92% | 35 / 34 |
| Warrior level 1, starting sword only | 5 | 95% | 35 |
| Warrior geared for stage 10 (level 15) | 27 | 79% | 29 |
| Warrior level 50, no gear | 29.5 | 77% | 29 |
| Warrior geared for stage 50 (level 27) | 43 | 70% | 26 |
| Warrior level 50, Legendary +15 plate, all four Defense passive nodes maxed | 147.5 | 40% | 15 |
| The same with a +30% Defense option total | 192 | 34% | 13 |

A stage-1 grunt at 00:00 hits for 6: a Warrior with Defense 17 (stage-1 plate) takes 5, with Defense 43 takes 4. A
stage-50 boss at 10:00 hits for 2,204: a Warrior with Defense 43 takes 1,541.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Defense protects the hero (Priority: P1)

A Warrior in plate takes less damage from every enemy hit than a Mage in cloth would from the same hit, and the more
Defense the hero has, the less damage gets through.

**Why this priority**: Defense is a stat the player can raise in four places today and it does nothing; it is the
largest rule change in this feature.

**Independent Test**: start a run with a Warrior whose Defense is 27 on stage 10; let a grunt touch the hero once at a
known time. The hero loses `round(raw × 100 / 127)` HP, not the raw damage. A Mage with Defense 0 loses the raw damage.

**Acceptance Scenarios**:

1. **Given** a hero with Defense 27 and an enemy touch hit of 37, **When** the hit lands, **Then** the hero loses 29 HP.
2. **Given** a hero with Defense 27, **When** an axe swing, a shaman bolt or a bomber blast hits for 37, **Then** each
   takes 29 HP, the same as a touch hit.
3. **Given** a hero with Defense 0, **When** any enemy hit lands, **Then** the hero loses exactly the hit's damage, as
   today.
4. **Given** a hero with very high Defense, **When** a hit of 1 or 2 lands, **Then** the hero still loses at least 1 HP.
5. **Given** the Mage's Blink landing shield is up, **When** any hit lands, **Then** the hero loses nothing, as today.
6. **Given** a boss touches the hero, **When** the hit lands, **Then** Defense reduces it the same way.

---

### User Story 2 - Extra XP is kept (Priority: P1)

XP that overfills the level bar counts toward the next level instead of being lost.

**Why this priority**: it changes how fast every run levels up, for every hero.

**Independent Test**: on stage 1 at run level 1 (30 XP needed), with 25 XP in the bar, pick up gems worth 10 XP. The
level-up offer appears; after the pick, the bar starts at 5 XP toward level 3.

**Acceptance Scenarios**:

1. **Given** 25 of 30 XP, **When** gems worth 10 XP are collected, **Then** a level-up offer appears and, after the pick, the
   bar shows 5 XP toward the next level.
2. **Given** a level-up was just triggered, **When** more gems are collected in the same moment, **Then** their XP also
   counts toward the next level.
3. **Given** the XP carried over already fills the next level too, **When** the player picks a card, **Then** the next
   level-up offer follows right after, one offer at a time, until the remaining XP is below the next level's need.
4. **Given** a level-up offer is open with carried XP waiting, **When** the player reloads and resumes the run, **Then**
   the offer comes back and the carried XP is still there after the pick.

---

### User Story 3 - Crit chance stops at 50% and is rolled for each enemy (Priority: P2)

No hero crits more than half the time. Crit damage stays as it is. Every enemy an attack hits gets its own crit roll.

**Why this priority**: it matches the Unity rule, but changes only the Mage's numbers in practice (it hits less hard on
average from about stage 4 on; the user accepts this: the Mage was too strong).

**Independent Test**: give a Mage 67% crit chance and 296% crit damage. Over many hits, about half crit and each crit
deals 296% damage. A Warrior at 50% whose swing hits ten enemies shows a mix of crit and normal damage numbers.

**Acceptance Scenarios**:

1. **Given** a hero with 40% crit chance, **When** it attacks, **Then** crit chance and crit damage are as today.
2. **Given** a hero with 67% crit chance and 296% crit damage, **When** it attacks, **Then** hits crit 50% of the time
   and each crit deals 296% damage.
3. **Given** a hero with 104% crit chance, **When** it attacks, **Then** not every hit crits; half do.
4. **Given** the rule, **When** any damage that can crit is dealt (basic attacks of every weapon, all six active
   skills, all three special skills), **Then** the same capped chance applies.
5. **Given** a Mage already at 50% or more picks the Critical Eye card, **When** the card applies, **Then** its crit
   chance stays at 50% (the card adds nothing for it; accepted, the user will judge it while testing).
6. **Given** a Mage with 67% crit chance and 296% crit damage in the lobby, **When** the player opens the Character
   stats panel, **Then** Crit Chance shows 50% marked as the maximum, and Crit Dmg shows 296% as today.
7. **Given** a sword or fist swing hits several enemies, **When** the damage is dealt, **Then** each enemy is rolled for
   separately: some may take crit damage and others normal damage.
8. **Given** the staff's lightning chains through several enemies, **When** each bolt lands, **Then** each enemy is
   rolled for separately.
9. **Given** a bow shot of several arrows, or an arrow that pierces several enemies, **When** an arrow hits an enemy,
   **Then** that hit is rolled for when it lands; the same holds for each Arrow Storm arrow.

---

### User Story 4 - The bow and staff shoot as soon as an enemy is in range (Priority: P2)

When the bow or staff is ready and no enemy is in range, it waits ready and shoots the moment an enemy comes in range.

**Why this priority**: it removes a delay the player can feel when enemies are few, but changes nothing in a crowd.

**Independent Test**: start an Archer run with no enemy in range for longer than one attack; walk an enemy into range.
The bow starts its attack on the next game step, not up to one attack later.

**Acceptance Scenarios**:

1. **Given** a ready bow and no enemy in range, **When** an enemy enters range, **Then** the bow starts its attack on the next
   game step (the arrow leaves after the usual draw time).
2. **Given** a ready staff and no enemy in range, **When** an enemy enters range, **Then** the staff strikes on the next
   game step.
3. **Given** enemies are always in range, **When** the hero attacks, **Then** the attack rate is the same as today.
4. **Given** a long wait with no enemy in range, **When** an enemy enters range, **Then** only one attack fires at once
   (no burst of stored attacks).
5. **Given** the sword or bare fists, **When** no enemy is in range, **Then** they keep swinging as today.

### Edge Cases

- Defense below 0 cannot happen; if it ever did, it counts as 0.
- A hit with raw damage that rounds to 0 after Defense still deals 1. A contact that deals no damage today (a frozen
  enemy, a closed touch window, the victory collection, the DEV invulnerable switch) still deals none.
- Defense changes during a run only if a future card adds it; the rule reads the hero's current Defense at each hit.
- The DEV combat readout counts the damage the hero actually took, after Defense.
- XP carried over while a skill chest screen is open counts like XP carried over during a level-up offer.
- A run that ends (death, victory, surrender) while an offer is pending does not grant further offers.
- Crit chance exactly 50% is under the cap: nothing changes.
- Arrows already look the same whether they crit or not, so deciding the crit when the arrow lands changes nothing in
  flight; the crit shows in the damage number, as for every other hit.
- An arrow that hits a shieldbearer's front arc deals no damage and makes no crit roll, as today.
- When a boss chest or a card pick reaches a Mega and a level-up offer opens at the same moment (a gem collected in the
  same frame), the level-up cards cover most of the Mega flash. Accepted as a rare case, like the limit accepted in
  feature 032.
- The bow during the Archer's Arrow Storm keeps today's rule: no basic shot while the storm holds the bow, and at most
  one shot ready when it ends.
- The server's limit on how many level-ups a run can have already assumes every XP point counts, so carried XP never
  goes past it.

## Requirements *(mandatory)*

### Functional Requirements

**Defense**

- **FR-001**: Every hit that damages the hero (enemy touch, enemy axe swing, boss touch, shaman bolt, bomber blast)
  MUST reduce the hero's HP by `max(1, round(raw × K / (K + Defense)))`, where `raw` is the hit's damage today and
  Defense is the hero's current Defense.
- **FR-002**: K MUST be 100 and MUST be one named value in the game's data, read by that one rule.
- **FR-003**: One rule MUST compute the damage taken for all hit types; no damage path may skip it or apply Defense a
  second time.
- **FR-004**: The Blink landing shield, the DEV invulnerable switch, the victory collection and the touch window MUST
  keep working exactly as today (a blocked hit deals nothing and is not reduced first).
- **FR-005**: The Character stats panel MUST show, next to Defense, the share of damage the hero no longer takes
  (for Defense 27: "−21% damage taken").

**XP carry-over**

- **FR-006**: XP above the current level's need MUST count toward the next level after the pick.
- **FR-007**: XP collected after a level-up is triggered and before the pick (the same moment, or while a level-up or
  skill chest screen is open) MUST also count toward the next level.
- **FR-008**: When carried XP meets the next level's need, the next level-up offer MUST follow right after the pick, one
  offer at a time.
- **FR-009**: A reload and resume during a pending offer MUST keep the carried XP.
- **FR-010**: The XP bar MUST show the carried XP after the pick.

**Crit chance**

- **FR-011**: The chance that a hit crits MUST be at most 50%.
- **FR-012**: Crit damage MUST stay as it is: nothing compensates the cap (user decision 2026-11-16, replacing the
  earlier crit-to-crit-damage conversion).
- **FR-013**: FR-011 MUST apply to every hit that can crit: the basic attack of every weapon, the six active
  skills and the three special skills.
- **FR-014**: The Character stats panel MUST show the crit chance the hero fights with: at most 50%, marked as the
  maximum when capped. Crit damage shows as today.
- **FR-015**: The stats the lobby sends to start a run and the stats the server stores MUST stay uncapped; the cap is
  applied where crits are rolled and where the stat is shown (architecture D12).
- **FR-016**: The game's balance model MUST use the same capped chance, and the existing time-to-kill targets MUST still
  hold without changing any other value. Balance tests that encode the uncapped chance are updated to the cap.

**Bow and staff**

- **FR-017**: When the bow's or staff's attack is ready and no enemy or boss is in range, the attack MUST stay ready
  instead of being used up.
- **FR-018**: A ready bow or staff MUST attack on the first game step an enemy or boss is in range.
- **FR-019**: At most one attack may be ready at a time.
- **FR-020**: The sword and bare fists MUST keep today's timing; the Arrow Storm's hold on the bow MUST keep today's
  rule.

**Unchanged and records**

- **FR-021**: The Cleave knockback and the Focus floor MUST stay as they are.
- **FR-022**: Crit rolls MUST come from the run's seeded random streams, one roll per enemy or boss hit, in the order
  the hits happen, so a run stays reproducible from its seed: the combat stream for basic attacks, active skills and
  every arrow hit (bow and Arrow Storm), the skills stream for the special skills' area hits (as today). A hit that deals no damage (a shield block) makes no
  roll.
- **FR-023**: The new rules (damage taken, crit cap, XP carry-over) MUST be pure rules in the shared
  rules layer, so the Unity port and a later server check can reuse them.
- **FR-024**: The Unity rewrite records MUST be updated: an entry in `12-changes-since-inventory.md`, notes on the
  affected `02-hero-combat.md` lines. Decision #12 and architecture D12 already say "capped at 50%"; they gain only a
  note that no compensation was made. The 12 entry and the 02 notes also record the per-enemy crit roll (FR-025).
- **FR-025**: The crit roll MUST be made separately for each enemy or boss a hit lands on: every target of a sword or
  fist swing, every target of the staff's chain, and every arrow hit (bow and Arrow Storm, including each enemy a
  piercing arrow passes through). The arrow's crit is decided when it hits, from the hero's crit chance and crit damage
  at that moment.

### Key Entities

- **Defense constant K**: one data value, 100.
- **Crit cap**: one data value, 50%.
- **Carried XP**: the run's XP toward the next level, kept across a level-up and saved with the run.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every hit type, a hero with Defense D loses exactly `max(1, round(raw × 100 / (100 + D)))` HP; a hero
  with Defense 0 loses exactly what it loses today.
- **SC-002**: A Warrior geared for stage 10 takes 21% less damage and one geared for stage 50 takes 30% less than today;
  the Mage takes the same damage as today.
- **SC-003**: No XP is lost: over a run, the total XP collected equals the XP spent on level-ups plus the XP in the bar.
- **SC-004**: Over 10,000 attacks with crit chance above 50%, the crit rate is 50% ± 1.5 points.
- **SC-005**: In the balance model, the Warrior's and the Archer's average damage per hit is unchanged on every stage
  from 1 to 50, the Mage's equals the capped value (about −14% on stage 10, −37% on stage 50), and the time-to-kill
  targets still hold.
- **SC-006**: With no enemy in range for any length of time, the bow and staff start their attack within one game step
  of an enemy entering range.
- **SC-007**: With enemies always in range, the bow's and staff's attacks per minute are the same as today.
- **SC-008**: No server change is needed: the server's checks pass for runs played with the new rules.
- **SC-009**: A sword swing at 50% crit chance that hits 10 enemies, repeated 1,000 times with the seeded stream, crits
  50% ± 1.5 points of the enemy hits, and at least 90% of the swings show both crit and normal hits.

## Assumptions

- Enemy damage, enemy HP and every other balance value stay as they are. The Warrior becomes tougher (about 20% to 30%
  less damage taken when geared for the stage); this is the intent of decision #1, and no compensating change is made.
  The Mage hits less hard once its crit chance passes 50%; this is intended (user, 2026-11-16) and the time-to-kill
  targets of `docs/vision.md` 4.4 still hold.
- The server needs no change. It does not roll crits or apply hero damage, it keeps the uncapped stats (architecture
  D12), and its level-up limit already counts every XP point. The new shared rules reach the server's copy of the rules
  layer but the server does not use them.
- The cap follows the hero's in-run crit chance, including Critical Eye cards picked during the run.
- Item tooltips, item option texts and skill-tree node texts keep showing the raw crit chance they add.
- The player is the sole player and data may be wiped, but no stored data changes here.
- The bow's and staff's earlier first shot is a small damage gain for the Archer and the Mage when enemies are sparse;
  it is not compensated.
