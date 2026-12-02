# Feature Specification: Opening balance

**Feature Branch**: `041-opening-balance`

**Created**: 2026-12-02

**Status**: Approved (2026-12-02), including the four proposed defaults

**Input**: User description: "Opening balance (combat balance tuning, part A: numbers only). Make the first minutes of every stage feel like Survivor.io's opening: one-hit kills for the first 2 minutes, enemy toughness rising in steps, much faster early level-ups, the first mini-boss at 3:00, and a lower spawn start that climbs faster. Add a crowd check to the balance model. Scripted enemy phases, the warning banner and the big wave are part B, a later feature."

## Context

Today, from the player's side, on stage 1 (normal):

- A regular enemy (a grunt) has 233 HP. A new hero with only its starter weapon hits for 33 (Warrior), 42 (Archer) or 54 (Mage), so a
  grunt takes 5 to 8 hits. The hero geared for the stage needs about 2.5 seconds per grunt; that is the current
  balance target.
- 1.2 enemies arrive every second from the first second, rising to 3.6 a second at 15:00. A hero that needs 2.5
  seconds per enemy removes about 0.4 a second, so the crowd grows from the start. In the user's play-tests a new
  player died before 2:00 (2026-11-01) and a geared Archer needed 11 to 14 hits per grunt (2026-10-30).
- Enemy HP and damage rise smoothly all stage (about 7 times by the end). The player never notices a moment when the
  stage gets harder.
- The first level-up needs 30 kills, so it comes after 25 seconds at the very best; a run reaches level 4 at most by
  2:00.
- The first mini-boss arrives at 1:00 on stage 1 (then every 90 seconds).

What the user recorded in Survivor.io (stage 1, new player, 2026-11-24) and wants here:

- For the first 2 minutes every hit kills. This is the hook for a new player.
- About 1.3 kills a second in the first 30 seconds, about 3 a second after that, about 4 a second from 1:30.
- Level-ups at 0:09, 0:25, 0:57, 1:13, 1:27 and 1:57.
- At 2:00 the enemies become tougher in one step, and stay tougher.
- The first mini-boss comes at 3:00.
- The player is powerful but not safe: the health bar was nearly empty by 2:00.

The user's decisions (2026-11-24):

- One-hit kills for the first 2 minutes, for a hero geared for the stage, on every stage.
- Enemy toughness rises in steps, not smoothly.
- Much faster early level-ups.
- First mini-boss at 3:00.
- The user wants fewer enemies. The discussion ended on a lower start that climbs faster, not a cut over the whole
  stage; the exact shape is proposed here and awaits approval.
- The work is split: this feature changes numbers only. Scripted enemy phases (one type at a time, swarmers replacing
  grunts at 1:30), the warning banner and the big wave at 2:00 are the next feature, after the user play-tests this
  one.

**Proposed here and approved by the user on 2026-12-02** (each is a default the spec uses):

1. A brand-new hero (starter weapon only) also one-hits the stage-1 opening enemies (FR-002).
2. The spawn-rate shape of FR-012 to FR-014.
3. The step times of FR-005: 2:00, 5:00, 7:30, 10:00 and 12:30.
4. Enemy damage rises in the same steps as enemy HP, and the opening damage stays as it is today (FR-006).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every hit kills in the opening (Priority: P1)

A new player starts stage 1 with a hero that has only its starter weapon. Each basic attack kills the enemy it hits. The same holds on
every later stage for a hero whose gear matches the stage: for the first 2 minutes of stage time, regular enemies fall
to one hit.

**Why this priority**: it is the hook the user wants, and it is the largest change to the balance target. The other
stories are tuned around it.

**Independent Test**: start stage 1 with a new account for each class and watch the first 2 minutes; then start
stages 8, 15, 30 and 50 with the reference gear for that stage (dev tools) and watch the same.

**Acceptance Scenarios**:

1. **Given** a hero at hero level 1 with only its starter weapon on stage 1, **When** a basic attack without a critical hit lands on a
   regular enemy before 2:00 of stage time, **Then** the enemy dies, for the Warrior, the Archer and the Mage.
2. **Given** the hero geared for stage N (any stage 1 to 50), **When** a basic attack without a critical hit lands on
   a regular enemy before 2:00 of stage time, **Then** the enemy dies, for all three classes.
3. **Given** a hero whose gear is one rarity band behind the stage, **When** it attacks an opening enemy, **Then** the
   enemy may need two hits; one-hit kills are promised only to the hero geared for the stage.
4. **Given** the opening of any stage, **When** enemies reach the hero, **Then** they hurt it as much as today's
   enemies do at 00:00; the opening is not made safe.

---

### User Story 2 - The stage gets harder in steps the player can feel (Priority: P1)

At 2:00 the enemies stop dying in one hit. From then on the stage gets harder at a few fixed moments, not gradually,
so the player notices each one and their gear, upgrades and skill picks decide how far they get.

**Why this priority**: without the step at 2:00 the one-hit opening would last all stage; the two belong together.

**Independent Test**: play stage 1 past each step time and watch the hits a grunt takes just before and just after;
the balance report lists enemy HP and damage per step.

**Acceptance Scenarios**:

1. **Given** the hero geared for the stage, **When** stage time passes 2:00, **Then** a newly spawned grunt or runner
   needs more than one basic attack.
2. **Given** two enemies of the same type spawned between two neighbouring step times, **When** their strength is
   compared, **Then** it is equal.
3. **Given** any step time, **When** it passes, **Then** newly spawned enemies are stronger than before it, never
   weaker, in both HP and damage.
4. **Given** an enemy that spawned before a step, **When** the step passes, **Then** that enemy keeps the strength it
   spawned with.
5. **Given** a boss or a mini-boss, **When** it appears, **Then** it is as strong as it is today at that stage time.

---

### User Story 3 - Level-ups come fast at the start (Priority: P2)

The first level-up arrives about 10 seconds into the run and five or six have come by 2:00, so the player owns several
skills when the enemies get tougher.

**Why this priority**: the user observed that the skills carried the Survivor.io opening; basic attacks alone would
not survive past 1:30. It depends on the kill pace of stories 1 and 4.

**Independent Test**: play the first 2 minutes of stage 1 killing what arrives and note the time of each level-up.

**Acceptance Scenarios**:

1. **Given** a run on any stage where the hero kills every enemy as it arrives and collects the XP, **When** 7 to 13
   seconds have passed (about 9 on stage 1), **Then** the first level-up is offered.
2. **Given** the same run, **When** 2:00 is reached, **Then** the run level is 6 or 7 (five or six level-ups).
3. **Given** the same run played to 15:00, **When** it ends, **Then** the final run level is within 10% of the level
   the same run reaches today, so the rest of the skill build is not sped up or starved.
4. **Given** stage 50, **When** the same run is played, **Then** each of the first six level-ups comes within 26
   seconds of the same level-up on stage 1 (today the gap is up to 36 seconds).

---

### User Story 4 - A calm first half minute, then the crowd builds (Priority: P2)

The run starts with few enemies, so even the slowest hero clears them with basic attacks alone. After the first
half minute the enemies come faster, and the first mini-boss arrives at 3:00, not in the first minute.

**Why this priority**: the user asked for fewer enemies; the start is where the hero has nothing but the basic attack.

**Independent Test**: count the enemies that arrive in the first 30 seconds and by 2:00 on stage 1 (the dev overlay
shows the count), and note when the first mini-boss appears.

**Acceptance Scenarios**:

1. **Given** stage 1 on normal, **When** the first 30 seconds are played, **Then** about 21 regular enemies arrive
   (0.7 a second; today 37).
2. **Given** stage 1 on normal, **When** stage time reaches 2:00, **Then** enemies arrive at about 2 a second
   (today about 1.5).
3. **Given** any stage, **When** the whole 15 minutes are played, **Then** at least as many regular enemies arrive in
   total as today.
4. **Given** any stage and difficulty, **When** the run starts, **Then** the first mini-boss appears at 3:00 and the
   later ones follow at the stage's usual interval.

---

### User Story 5 - The balance model checks the crowd, not only one enemy (Priority: P3)

When someone later changes enemy HP, hero damage, attack speed or the spawn rate, the automated balance check tells
them whether each class can still keep up with the enemies arriving in the opening, and reports the same comparison for
the later minutes.

**Why this priority**: the balance swung from too easy (after feature 013) to too hard (after feature 016) because the
check looked only at the time to kill one enemy. It protects the result of this feature.

**Independent Test**: raise the opening spawn rate or enemy HP in a scratch change and see the check fail with the
class and stage time named.

**Acceptance Scenarios**:

1. **Given** the reference hero of each class with basic attacks only, **When** the check compares enemies killed per
   second with enemies arriving per second over the first 30 seconds, **Then** it passes only if every class kills at
   least as fast as they arrive, on stages 1, 10, 20, 30, 40 and 50.
2. **Given** the balance report, **When** it is printed, **Then** it lists, per class and for 0:30, 1:00, 2:00, 3:00,
   6:00, 9:00 and 12:00, the enemies arriving per second and the enemies the modelled hero kills per second.
3. **Given** a change that makes an opening enemy need two hits from the reference hero, **When** the checks run,
   **Then** they fail and name the stage and class.

---

### Edge Cases

- A critical hit or a stronger hero changes nothing in the opening: the enemy still dies in one hit.
- Timeline events that start before 2:00 (the swarm at 1:15 on stage 1) use the opening strength, so their enemies
  also die in one hit.
- A boss arrives at 5:00 and 10:00, where a step also falls: the step applies to the regular enemies that spawn after
  the boss fight; the boss itself is unchanged.
- A run resumed from a save: enemies saved before a step come back with the strength they had, as today.
- Hard difficulty multiplies the number of enemies as today (2.5 times); the lower start and the crowd check's promise
  apply to normal. Hard is reported, not a target.
- The enemy cap (3,000 alive at once) still applies; a faster climb must not hit it in normal play on stage 1.
- A player who stands still and collects no XP levels later than the model; the level-up times are promises for a
  player who kills and collects.
- Enemy types that enter on later stages (swarmer, shaman, bomber, shieldbearer, splitter) enter after 2:00 or are not
  "one-hit" types; the one-hit promise covers the types that the stage sends before 2:00.

## Requirements *(mandatory)*

### Functional Requirements

**One-hit opening**

- **FR-001**: On every stage 1 to 50, for the first 2:00 of stage time, every regular enemy the stage sends MUST die to
  one basic attack without a critical hit from the hero geared for that stage, for each of the three classes. The hero
  geared for the stage is the existing reference hero (a full set of the stage band's newest rarity at +0, the pacing
  model's hero level for first reaching the stage, passive points on damage).
- **FR-002**: On stage 1 the same MUST hold for a new hero: hero level 1 with only the starter weapon every new
  account has equipped, for each class. (A hero with no weapon at all fights with fists and is not covered.)
- **FR-003**: This target REPLACES the feature 016 target (a stage's grunt at 00:00 dies in 2.5 s +/- 20% for the
  geared hero). The base hero's kill time on later stages is reported, not a target.
- **FR-004**: The damage an opening enemy deals MUST stay what it is today at 00:00 of that stage.

**Toughness in steps**

- **FR-005**: Regular-enemy HP and damage MUST change only at fixed stage times ("steps") and stay constant between
  them. The steps are at 2:00, 5:00, 7:30, 10:00 and 12:30 on every stage.
- **FR-006**: HP and damage MUST rise at every step and never fall. After the step at 2:00 a grunt and a runner MUST
  each need at least 2 basic attacks from the hero geared for the stage (small types such as the swarmer may still
  die in one hit; plan review 2026-12-02).
- **FR-007**: After the last step, regular-enemy HP and damage MUST be within 10% of today's values at 15:00 for that
  stage, so the end of a stage is as hard as today.
- **FR-008**: An enemy keeps the strength it spawned with; a step affects only enemies that spawn after it.
- **FR-009**: Boss and mini-boss HP and damage at their times MUST stay as today (boss fight lengths are out of
  scope). Enemy speed over the stage and kill gold are unchanged.
- **FR-010**: The existing rule that the reference card build never kills a grunt clearly faster late in the stage
  than at 03:00 MUST still hold with the new numbers, restated for steps: at 06:00, 09:00 and 12:00 the time to kill
  may be at most 5% shorter than at 03:00.

**Level-ups**

- **FR-011**: The run level curve MUST give, for a hero that kills every scheduled enemy as it arrives and collects
  the XP: the first level-up between 7 and 13 seconds (about 9 on stage 1; widened from 8 to 12 at the plan review
  2026-12-02, because stages differ slightly), and run level 6 or 7 at 2:00, on every stage. The final run
  level at 15:00 MUST be within 10% of today's for the same run. Every stage keeps the same level pace, as today.

**Spawn rate and mini-boss**

- **FR-012**: On stage 1 normal, regular enemies MUST arrive at 0.7 a second (0.6 to 0.74 allowed after the play-test; above 0.74 the Mage cannot keep up on
  stage 39, plan review 2026-12-02)
  for the first 30 seconds, then climb to about 2 a second at 2:00.
- **FR-013**: The total of regular enemies over a full stage MUST NOT be lower than today's on any stage, and the
  arrival rate MUST never fall as stage time passes. The per-stage count growth and the hard multiplier apply as
  today.
- **FR-014**: With these rates, each class's reference hero using basic attacks only MUST be able to kill at least as
  many enemies per second as arrive during the first 30 seconds (see FR-016).
- **FR-015**: The first mini-boss MUST appear at 3:00 on every stage and difficulty. Later mini-bosses follow at the
  stage's current interval (90 seconds on stage 1 down to 60 on stage 50), with the current quiet time before a boss.

**Crowd check**

- **FR-016**: The balance model MUST compute, per class, stage and stage time, the enemies arriving per second and the
  enemies the modelled hero kills per second. An automated check MUST fail when, in the first 30 seconds, any class's
  reference hero with basic attacks only kills more slowly than enemies arrive, on stages 1, 10, 20, 30, 40 and 50
  (normal).
- **FR-017**: The play-test report MUST list both rates per class at 0:30, 1:00, 2:00, 3:00, 6:00, 9:00 and 12:00, and
  the hits a regular enemy takes before and after each step. Minutes after the opening are information, not targets
  (active skills are still not modelled).
- **FR-018**: Automated checks MUST fail when FR-001, FR-002, FR-006, FR-007, FR-011, FR-013 or FR-015 stop holding.

**Consistency**

- **FR-019**: The game and the server MUST keep reading the same spawn schedule, timeline, enemy strength and level
  rules, so a run played on the device is still accepted by the server's checks.
- **FR-020**: `docs/vision.md` MUST be updated: the enemy toughness target, the growth over the stage, the timeline's
  first mini-boss, the spawn rate and the run level curve, plus a decision-log row.
- **FR-021**: No player data changes are needed; a run saved before this feature may be discarded.

### Key Entities

- **Opening**: the first 2:00 of stage time of any stage; the period of one-hit kills.
- **Toughness step**: a fixed stage time at which newly spawned regular enemies become stronger; five per stage.
- **Reference hero**: the hero geared for a stage, as defined by feature 016; the yardstick for FR-001.
- **Arrival rate**: regular enemies arriving per second at a stage time, for a stage and difficulty.
- **Kill capacity**: enemies per second the modelled hero of a class can kill at a stage time.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On stage 1 a new hero (level 1, starter weapon only) kills every enemy it hits with one basic attack for the first 2
  minutes, for all three classes.
- **SC-002**: On stages 1, 10, 20, 30, 40 and 50 the hero geared for the stage does the same.
- **SC-003**: In the first 30 seconds of stage 1 no more than about 21 regular enemies arrive, and every class clears
  them with basic attacks alone.
- **SC-004**: A player who kills and collects gets the first level-up within 7 to 13 seconds and has had five or six
  level-ups by 2:00.
- **SC-005**: Just after 2:00, 5:00, 7:30, 10:00 and 12:30 a grunt takes more hits than just before; between
  those times the hits stay the same for an unchanged hero.
- **SC-006**: The first mini-boss appears at 3:00 on every stage.
- **SC-007**: In the user's phone play-test, a new hero (starter weapon only) on stage 1 is still alive at 2:00 in at least 4
  of 5 runs with each class, and has lost a clear part of its health by then (powerful, not safe).
- **SC-008**: Boss 1 takes the hero geared for the stage the same time as today (within 5%).
- **SC-009**: The verification commands pass, and the new checks fail when an opening enemy needs two hits or when a
  class cannot keep up in the first 30 seconds.

## Assumptions

- "Regular enemy" means the types of the normal enemy stream and of timeline events; bosses and mini-bosses are not
  included. On stage 1 the opening sends grunts, then runners from 1:00.
- A basic attack "without a critical hit" is the yardstick, so luck is not needed.
- The step times and the 0.7 a second start are start values; the user's phone play-test may move them inside the
  stated ranges without a new spec.
- Enemy HP between the first and last step is set in planning so that each step is felt (a grunt takes at
  least one more hit from an unchanged reference hero after each step; small types such as the swarmer may not) and FR-007 and FR-010 hold.
- Because the opening enemies are much weaker than today, the first 2 minutes are easier than today on purpose, and
  each enemy stays somewhat weaker than today for most of the stage (a step starts at or below today's smooth value);
  the danger comes from enemy damage staying as it is and from the faster climb in numbers.
- Level-up card content, skill strength, hero attack speed and hero damage are not changed here. If the play-test
  shows the opening is too easy or too hard, enemy numbers move first.
- Hard difficulty keeps its current multipliers; it is not retuned here.
- Out of scope, planned as the next feature (part B): scripted enemy phases, the warning banner and the big wave at
  2:00. Also out of scope: boss 2 and boss 3 fight lengths, new enemy types, focus targeting.
- There is one player and data may be wiped, so no migration of saved runs or player state is needed.
