# Feature Specification: Healing Pickups and Screen-Fair Combat

**Feature Branch**: `claude/043-healing-pickups-af7ee5` (worktree from `dev`; the user names and commits the branch)

**Created**: 2026-12-04

**Status**: Approved by the user 2026-12-04 (after Revisions 1 and 2 at the Phase A gate); Revision 3 (edge arrows) asked
for by the user 2026-12-05 at the Phase D gate

**Input**: User description: "Feature 043 — Healing pickups. Design accepted by the user 2026-12-03: meat heals 30% of max HP,
elixir heals fully (bosses and stage scripts only); timed meat on every stage at 2:00, 4:00, 7:00, 9:00, 12:00 and 14:00,
landing about 300 px from the hero in a seeded random direction, on screen, never in a rock, never expiring, at most 3 waiting;
enemies and mini-bosses never drop healing, the bosses at 5:00 and 10:00 each drop one elixir next to their chest; no healing
before 2:00; the pickup radius and magnet do not pull healing, the hero walks over it, at full HP it stays, on victory
leftovers vanish; the heal schedule is stage data with the default list; no server change, pure rule, placement from the run
seed, hard mode uses the same schedule. Open: two new icons (meat and elixir)."

**Revision 1 input** (user, 2026-12-04, at the Phase A gate): "At full HP the heals can still be picked up (in vain). [...]
On mobile viewport, enemies can be spawned very far from the hero and outside of the visible view of the user.
Additionally, the heroes attack enemies outside of the visible view. This is not good. In mobile viewport we should spawn
enemies much closer (can be spawned slightly in the not visible part); heroes should be able to attack enemies only inside
the visible view. Heals can be spawned anywhere, even outside the visible view, which will make the player search for them
on the map when in need."

**Revision 2 input** (user, 2026-12-04, at the Phase A gate): "Where meat lands: anywhere on the map (not on
objects), not only 300 to 600 px from the hero. Enemies can arrive from slightly off screen, but they can also be spawned
in the visible view (with a minimum space from the hero)."

**Revision 3 input** (user, 2026-12-05, at the Phase D gate, after a local play-test): "I remember that we said that
there will be an indication of where is the meat/potion so that the player will find it easily. I didnt see any
indication." The user accepted the recommendation: a small arrow with the pickup's icon at the screen edge, pointing to
each healing pickup that is off screen, gone once the pickup is on screen.

## Context

Today the hero can only regain HP from the heal fallback card (30% of max HP, offered only when no real card is left) and
from lifesteal gear. A run that takes a few hits early has no way back, and the game has no moment where the player chooses
to walk somewhere to recover. Feature 041 made the first 2:00 a one-hit opening and then toughens regular enemies in steps
at 2:00, 5:00, 7:30, 10:00 and 12:30. This feature adds healing the player finds on the ground, on a fixed schedule so it
is fair and predictable, and keeps the opening tension by giving nothing before 2:00.

Revision 1 adds a related fairness fix: combat should happen where the player can see it. On a phone in portrait the game
view is only about 390 px wide, yet today:

- the Archer's bow reaches 520 px and the Mage's staff 480 px, so both shoot enemies the player cannot see, off the sides
  of the screen;
- the "ring" event places its enemies on a fixed 360 px circle around the hero, which on a phone is far off screen to the
  sides (and on a wide desktop screen is actually inside the view);
- the boss arena (radius 400 px) can put the boss off screen to the sides on a phone.

Regular enemies, rushes and swarms already start about 60 to 100 px outside the view edge. The new rule for every spawn:
anywhere inside the view or slightly off screen, but never close to the hero.

Times in this spec are **stage time** (the clock shown in the HUD). Stage time stops while a boss fight is on, so nothing
timed happens during a boss fight. The **visible view** is the part of the game world shown on the player's screen at that
moment, whatever the screen's size and shape (phone portrait, tablet, desktop).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Meat appears on a schedule and heals when walked over (Priority: P1)

At 2:00 into a stage, a piece of meat drops somewhere on the map (the whole 3000 x 3000 px field): sometimes in view,
usually somewhere else, so a hurt player goes looking for it. Walking over it heals 30% of max HP. More meat follows at 4:00, 7:00, 9:00, 12:00
and 14:00. Meat waits on the ground until the hero walks over it; the pickup radius and the magnet never pull it. Walking
over meat at full HP eats it anyway, for nothing, so the player has to steer around it to save it.

**Why this priority**: This is the feature: a reliable way to recover HP that asks the player to make a choice.

**Independent Test**: Start any stage, take some damage, let the clock reach 2:00, find the meat on the map and walk
over it; HP
rises by 30% of max HP (or to full, whichever is less) and the meat is gone.

**Acceptance Scenarios**:

1. **Given** a run on any stage at stage time 1:59, **When** the clock reaches 2:00, **Then** one meat appears on the
   ground at a seeded spot anywhere on the map, possibly far outside the visible view, not on any object (rock, prop,
   chest or other pickup), and reachable on foot.
2. **Given** the hero is at 50% HP and a meat is on the ground, **When** the hero walks over it, **Then** the meat is
   consumed and the hero's HP becomes 80% of max HP.
3. **Given** the hero is at 90% HP, **When** the hero walks over a meat, **Then** the meat is consumed and HP becomes 100%
   (the extra is lost).
4. **Given** the hero is at full HP, **When** the hero walks over a meat, **Then** the meat is consumed and HP stays full
   (the meat is wasted).
5. **Given** a meat lies just outside the hero's body but inside the pickup radius (with or without a magnet effect),
   **When** gems and coins are pulled to the hero, **Then** the meat does not move.
6. **Given** the stage clock is at 0:00 to 1:59, **Then** no healing pickup of any kind appears.

---

### User Story 2 - Bosses drop an elixir (Priority: P1)

When the player kills the boss at 5:00 or 10:00, an elixir drops next to the boss's chest. Walking over it restores the
hero to full HP. The boss at the end of the stage (15:00) ends the run with victory and drops no elixir.

**Why this priority**: Boss fights are the hardest moments; a full heal after each one is the reward that lets the player
face the next third of the stage.

**Independent Test**: Kill the 5:00 boss while hurt, walk over the elixir beside the chest; HP is full.

**Acceptance Scenarios**:

1. **Given** the 5:00 boss dies, **Then** exactly one elixir lies on the ground next to the boss's chest, not on top of it
   and not inside a rock.
2. **Given** the hero is at 20% HP, **When** the hero walks over the elixir, **Then** HP becomes 100% and the elixir is gone.
3. **Given** the hero is at full HP, **When** the hero walks over the elixir, **Then** the elixir is consumed and wasted.
4. **Given** the 10:00 boss dies, **Then** one elixir drops the same way.
5. **Given** a regular enemy or a mini-boss dies, **Then** no healing pickup drops.

---

### User Story 3 - The hero only attacks what the player can see (Priority: P1)

On a phone in portrait, the Archer and the Mage no longer shoot at enemies off the sides of the screen. Every attack that
picks a target (basic attacks, aimed skills, bounces and lock-ons) picks only enemies inside the visible view. When no
enemy is in view, aimed attacks wait.

**Why this priority**: Shooting at invisible enemies makes the game feel random and hides the danger; the player should
see every fight the hero takes part in.

**Independent Test**: On a phone-sized screen, stand still with the Archer while an enemy walks in from the side; the
Archer fires only once the enemy has entered the screen.

**Acceptance Scenarios**:

1. **Given** a phone portrait view (390 px wide) and an enemy 300 px to the side of the hero (off screen, inside bow
   range), **When** the Archer's attack is ready, **Then** the Archer does not shoot at it.
2. **Given** the same enemy walks 20 px into the view, **Then** the Archer shoots at it.
3. **Given** a Mage chain lightning hits an enemy near the screen edge, **Then** it bounces only to enemies inside the
   view.
4. **Given** an arrow or projectile already in flight leaves the view, **Then** it may still hit what it touches on its
   way (only choosing targets is limited, not where shots can travel).
5. **Given** a wide desktop view in which an enemy is inside the view but beyond the weapon's range, **Then** the hero
   still does not attack it (range still applies; the view is an extra limit, never a longer reach).
6. **Given** a boss fight on a phone, **Then** the boss starts inside the visible view, so the hero can attack it without
   searching for it.

---

### User Story 4 - Enemies start close: on screen or just off it (Priority: P1)

Every enemy the stage sends (regular stream, rushes, rings, swarms, mini-bosses) starts inside the visible view or
slightly off screen, never far away, and never close to the hero. On a phone, the ring event closes in from around the
screen instead of from far off the sides.

**Why this priority**: Enemies that start far off screen arrive late and in clumps the player cannot read, and this is
worst on phones, the main platform. Enemies may appear on screen, but never right next to the hero, where they would
feel unfair.

**Independent Test**: On a phone-sized screen, watch a ring event start: every ring enemy appears on screen or just off
its edge, none within 220 px of the hero, and all are on screen within about a second.

**Acceptance Scenarios**:

1. **Given** any screen size, **When** any enemy spawns away from the world border, **Then** it starts inside the view
   or no more than 100 px beyond its nearest edge, and at least 220 px from the hero.
2. **Given** a phone portrait view, **When** a ring event starts, **Then** its enemies surround the hero in an oval that
   follows the screen, on screen or just off it.
3. **Given** a wide desktop view, **When** a ring event starts, **Then** its enemies surround the hero in the same way,
   following the wide view.
4. **Given** the hero stands near the world border so the view reaches past it, **Then** enemies still start inside the
   world, as close to the rule above as the border allows (today's world-border behaviour stays).

---

### User Story 5 - Healing stays fair: limits, victory and resume (Priority: P2)

Healing never piles up: at most 3 meats wait on the ground, and a timed meat is skipped (not delayed) while 3 are waiting.
When the stage is won, healing still on the ground vanishes instead of flying to the hero. When a run is resumed, the
healing that was on the ground is back where it was, and meat already dropped is not dropped again.

**Why this priority**: Without the cap, a player who leaves meat lying around could stockpile it for later; without
correct resume, quitting and resuming would duplicate or lose healing.

**Independent Test**: Leave the meats of 2:00, 4:00 and 7:00 on the ground (3 meats waiting); at 9:00 no fourth meat
appears. Eat one; at 12:00 a meat appears again.

**Acceptance Scenarios**:

1. **Given** 3 meats are on the ground, **When** the next timed meat is due, **Then** it is skipped and no meat appears for
   that entry, now or later.
2. **Given** 3 meats are on the ground and the 5:00 or 10:00 boss dies, **Then** the boss's elixir still drops (the cap
   counts meat only and never blocks an elixir).
3. **Given** meat or an elixir is on the ground, **When** the final boss dies and the run is won, **Then** the healing
   pickups disappear and are not pulled to the hero, while gems, coins and loot behave as they do today.
4. **Given** a run is saved mid-stage with 2 meats and 1 elixir on the ground and the 4:00 meat already dropped, **When**
   the run is resumed, **Then** the same 3 pickups are on the ground at the same places, and the next meat comes at 7:00.

---

### User Story 6 - Each stage's heal schedule is data (Priority: P3)

Every stage reads its heal schedule from stage data. Today every stage (1 to 50, normal and hard) uses the default list:
meat at 2:00, 4:00, 7:00, 9:00, 12:00 and 14:00. A later feature (stage scripts, feature 041 part B) can give a stage its
own list (add entries, replace entries, or drop an elixir at a set time) without changing how healing works.

**Why this priority**: The player sees no difference today; it keeps the door open for scripted stages.

**Independent Test**: The automated checks read the schedule for each stage and difficulty and find the default list; a
test stage with a custom list drops healing at its own times instead.

**Acceptance Scenarios**:

1. **Given** any stage 1 to 50 on normal or hard, **Then** its heal schedule is the default list of 6 meats.
2. **Given** a stage whose data lists a custom schedule (for example meat at 3:00 and an elixir at 8:00), **Then** healing
   drops at those times and not at the default times.

---

### Edge Cases

- **Objects and walls**: a meat never lands on a rock, prop, chest, other pickup or any other object, and never outside
  the walkable stage. If the seeded spot is taken, the next spot from the same seeded sequence is tried. It never lands
  under the hero (at least about 100 px away), so it is never eaten the instant it appears.
- **Far away meat**: a meat can land across the map from the hero; on a big field that is a long walk. This is on
  purpose: finding food is part of the play.
- **Meat out of sight** (Revision 3): every healing pickup outside the view gets an edge arrow (FR-032); the player
  still walks to it (no pull, no minimap). Ground pickups outside the view may be hidden for speed as other ground loot
  is today, as long as they are there when the player arrives.
- **Edge arrows and the HUD**: an arrow never sits under the top HUD bar; arrows of pickups in nearly the same direction
  may overlap (at most four exist). Arrows show during boss fights and hide while the game is paused only as the rest of
  the scene does.
- **Boss fight in progress**: stage time is stopped, so no timed meat drops during a boss fight; a timed time that falls
  in the 20 s before a boss never exists in the default list. A custom schedule MUST follow the same 20 s rule. A meat
  never lands inside a boss arena wall that is still standing (there is none outside a fight).
- **Mini-boss at the same time**: a mini-boss or timeline event at a meat time does not change the meat; both happen.
- **Debug time jump** (dev only): entries whose time a jump skips over count as passed and never drop, so healing never
  drops in a burst; the next entry after the new time drops normally.
- **Hero dies with healing on the ground**: the run ends as today; the pickups simply go with the run.
- **Elixir and chest overlap**: the elixir lands beside the chest, never on it, so picking one does not need the other.
- **Healing while a level-up offer is open or the game is paused**: nothing moves and nothing is eaten until play resumes.
- **Lifesteal and the heal card**: unchanged; they work alongside the pickups.
- **No enemy in view**: aimed attacks hold; area and orbiting skills (for example Toxic Pool, Golden Ward, the Warrior's
  swing) keep working on whatever they touch, as today.
- **Enemy on the view edge**: an enemy counts as in view while its centre is inside the visible view.
- **Screen resized or rotated mid-run**: the new view applies from the next spawn and the next target choice.
- **Enemies that move off screen**: an enemy that walks out of view stops being a target for new attacks; an attack
  already chosen (an arrow in flight, a locked-on volley arrow) carries on.
- **Bosses in the arena**: the boss starts inside the view; if the player later walks so the boss leaves the view, the
  hero stops aiming at it until it is back in view (the arena size stays as today).
- **Mage's Void Blink auto-target and other special skills**: already limited to the view; unchanged.

## Requirements *(mandatory)*

### Functional Requirements

**Heal amounts**

- **FR-001**: A **meat** MUST restore 30% of the hero's max HP at the moment it is eaten, the same share as the heal
  fallback card, without going above max HP.
- **FR-002**: An **elixir** MUST restore the hero to full HP.
- **FR-003**: Both heals MUST read their amounts from one place in the game's tuning data; the meat share MUST be the
  same value the heal fallback card uses, so the two cannot drift apart.

**Timed meat**

- **FR-004**: Every stage (1 to 50, normal and hard) MUST have a heal schedule in its stage data. The default schedule,
  used by every stage today, is one meat at each of 2:00, 4:00, 7:00, 9:00, 12:00 and 14:00 of stage time.
- **FR-005**: No healing of any kind MUST appear before 2:00 of stage time (feature 041's one-hit opening stays intact).
- **FR-006**: No schedule entry MAY fall inside the 20 s before a boss time or at a boss time; automated checks MUST
  reject a schedule that breaks this.
- **FR-007**: When a timed meat is due, it MUST land at a spot chosen from the run's seed anywhere on the walkable stage
  (the whole field), in view or not. The spot MUST NOT be on any object (rock or other obstacle, decorative prop, chest,
  gear, coin pile or other pickup), MUST be reachable on foot, and MUST be at least about 100 px from the hero.
- **FR-008**: The same run seed, schedule entry, hero position, stage layout and objects on the ground MUST always give the
  same landing spot, so a later replay can check it (constitution IX). The choice of spot and the schedule rule MUST be pure game rules with no
  engine dependency.
- **FR-009**: At most 3 meats MAY wait on the ground. A timed meat that is due while 3 are waiting MUST be skipped for
  good (not delayed). Elixirs do not count toward this cap.
- **FR-010**: Healing pickups MUST NOT expire while the run goes on.

**Boss elixirs**

- **FR-011**: When the boss at 5:00 or at 10:00 dies, exactly one elixir MUST drop next to that boss's chest, not on top
  of it and not inside a rock. The boss that ends the stage MUST NOT drop one.
- **FR-012**: Regular enemies and mini-bosses MUST NOT drop healing.

**Picking up**

- **FR-013**: The hero MUST pick up healing only by touching it (walking over it). The pickup radius, its bonuses and any
  magnet effect MUST NOT pull or collect healing.
- **FR-014**: Touching healing MUST always consume it, also at full HP; at full HP the heal is wasted.
- **FR-015**: Eating healing MUST show clear feedback: the pickup disappears, the HP bar rises (when not already full),
  and a short heal effect (for example a green "+HP" number or a brief green glow on the hero) plays.
- **FR-016**: On victory, healing still on the ground MUST vanish and MUST NOT be pulled to the hero; gems, coins and gear
  keep today's victory behaviour.

**Run state and resume**

- **FR-017**: Healing pickups on the ground and the schedule's progress (which entries already dropped or were skipped)
  MUST be part of the mid-run save. A resumed run MUST restore the same pickups at the same places and MUST NOT drop an
  entry again.
- **FR-018**: A run saved before this feature MAY be discarded or resumed with no healing on the ground and the schedule
  continuing from the saved stage time (no player data migration; sole-player rule).

**Attacks only inside the visible view**

- **FR-019**: Every attack that chooses a target MUST choose only among enemies and bosses whose centre is inside the
  visible view at the moment of choosing: every hero's basic attack, the basic-attack cards (Multishot targets and volley
  lock-ons, Chain Lightning bounces), aimed active skills, and any other automatic target choice. Weapon and skill ranges
  still apply; the view only removes targets, it never extends reach.
- **FR-020**: Attacks that do not choose a target (area, orbiting and swing attacks) and shots already in flight MUST
  keep today's behaviour: they hit whatever they touch, in view or not.
- **FR-021**: The "in view" test MUST be a pure game rule taking the visible view as input, so it gives the same answer
  for the same positions and view in every check (constitution IX).

**Spawning close: in view or just off it**

- **FR-022**: Every enemy the stage sends (regular stream, rush, ring, swarm, mini-boss) MUST start either inside the
  visible view or no more than 100 px beyond its nearest edge, on every screen size and shape, and MUST start at least
  220 px from the hero (today's minimum spawn distance; a tuning value for the play-test). Near the world border, today's
  rule of keeping enemies inside the world wins.
- **FR-023**: The ring event MUST surround the hero inside that same area (in view or slightly off screen, at least the
  minimum distance from the hero), following the view's shape, instead of a fixed 360 px circle; on a narrow phone view
  the ring is an oval. Its enemy count and timing stay as today. Rushes and swarms keep their shapes (a line from one
  side, a clump) and obey the same area.
- **FR-024**: A boss MUST start inside the visible view when its fight begins. The arena's size and rules stay as today.
- **FR-025**: The number, timing and strength of enemies MUST NOT change (feature 041's schedule, toughness steps and
  balance checks stay as they are); only where enemies start changes.

**Art**

- **FR-026**: Meat and elixir MUST each have their own new icon on the ground, readable at the size of other ground
  pickups on a phone screen, clearly different from gems, coins, chests and gear, and fitting each of the five stage looks.
- **FR-027**: Any new art MUST come from a source whose licence allows use in a commercial game, recorded with the
  feature as earlier art features did.

**Scope and documentation**

- **FR-028**: No server change and no player-state change: HP, pickups, spawn places and targets stay ephemeral run state.
  Hard mode uses the same heal schedule, heal amounts and view rules.
- **FR-029**: A stage's schedule MUST be able to hold entries of either kind (meat or elixir) at set times, so later stage
  scripts can add or replace timed entries. Event-triggered healing (big wave start, low HP) is out of scope.
- **FR-030**: `docs/vision.md` MUST be updated with the healing rules (amounts, default schedule, boss elixirs, no pull,
  eaten even at full HP, cap of 3, lands anywhere on the map) and the view rules (attacks only in view, spawns in view or just
  off it, at least the minimum distance from the hero).
- **FR-031**: Automated checks MUST fail when FR-001, FR-002, FR-004, FR-005, FR-006, FR-007, FR-008, FR-009, FR-011,
  FR-012, FR-014, FR-019, FR-022, FR-023 or FR-032 stop holding.
- **FR-032** (Revision 3): While a healing pickup (meat or elixir) is on the ground outside the visible view, the screen
  MUST show an edge arrow for it: a small arrow at the edge of the screen pointing from the hero towards the pickup, with
  the pickup's own icon beside it on the inner side, both fixed to the screen. The arrow sits where the line from the
  hero's screen position to the pickup crosses the screen edge, kept inside the screen by a margin (larger at the top so
  it clears the HUD bar), and slides along the edge as the hero moves. It disappears in the same frame the pickup
  enters the view or is eaten, and on victory and teardown. One arrow per pickup (at most 4). Drawing the arrows creates
  no objects per frame.

### Key Entities

- **Healing pickup**: an item on the ground of kind meat or elixir, with a position. It exists until eaten, until the run
  is won (vanishes), or until the run ends.
- **Heal schedule**: per stage, an ordered list of entries (stage time, kind). The default list holds 6 meats.
- **Schedule progress**: which entries of the current run have already dropped or been skipped; saved with the run.
- **Heal amounts**: meat share of max HP (shared with the heal fallback card) and elixir (full).
- **Visible view**: the rectangle of the game world shown on the player's screen right now; the input to both the target
  rule and the spawn rule.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On every stage 1 to 50, normal and hard, a player who never eats meat sees meat appear at 2:00, 4:00 and
  7:00 and no more until one is eaten; a player who eats each meat sees all 6 appear, at the listed times (within 0.1 s
  of stage time).
- **SC-002**: No healing pickup appears before 2:00 on any stage, in 100% of automated checks.
- **SC-003**: Across at least 1,000 seeded placement checks on every stage look, every meat spot is on the walkable
  stage, on no object, reachable, at least 100 px from the hero, and the spots spread over the whole field (not only
  near the hero).
- **SC-004**: The same seed, entry, hero position, layout and objects on the ground give the same spot in 100% of repeat
  checks.
- **SC-005**: Each kill of the 5:00 and 10:00 bosses drops exactly one elixir; kills of regular enemies, mini-bosses and
  the final boss drop none.
- **SC-006**: A hurt hero who walks over meat gains exactly 30% of max HP (capped at full); over an elixir, reaches full
  HP; at full HP either pickup is consumed with no HP change.
- **SC-007**: On a phone-sized view (390 x 844) and on a desktop view (1920 x 1080), in 100% of automated checks no attack
  chooses a target outside the view, and every spawned enemy away from the world border starts inside the view or at
  most 100 px outside it, and at least 220 px from the hero.
- **SC-008**: In a play-test on the user's phone, the Archer and the Mage never shoot at enemies off the sides of the
  screen, ring enemies are on screen within about a second of the ring starting, searching for meat feels like a choice
  and not a chore, and the frame rate is the same as before the feature.
- **SC-009**: A run quit and resumed mid-stage shows the same healing on the ground and drops no entry twice.
- **SC-010** (Revision 3): In 100% of automated checks, an off-view healing pickup has exactly one visible edge arrow
  inside the screen margins pointing at it (within 1 degree), and an in-view or eaten pickup has none; in the user's
  play-test, an off-screen meat is found by following its arrow.

## Assumptions

- Stage time stops during boss fights (feature 015), so no timed meat ever lands inside a boss arena; elixirs land where
  the boss dies, next to its chest.
- Distances are in game units; the game has no camera zoom today, so on a phone 1 game px is 1 screen point.
- The visible view is the whole game view on screen; HUD panels drawn over it do not shrink it.
- The hero's body (touch) reach decides eating, not the pickup radius; the exact touch size is set in the plan.
- The 5:00 and 10:00 bosses already drop a chest (feature 028/037); the elixir uses the same moment and place.
- Hard mode uses the same schedule; harder enemies already make the heals matter more there.
- The run seed used today for other seeded run choices is reused for meat spots; no new server data is needed.
- The field is 3000 x 3000 px today; meat may land anywhere on it.
- Enemies that start on screen appear the way spawned enemies appear today; no new spawn effect is added.
- On a phone, enemies will now reach the hero sooner after spawning (especially ring enemies). Feature 041's balance
  checks count enemies, not their start places, so they stay valid; the play-test (SC-008) confirms the feel.
- The Archer and the Mage keep their ranges (520 and 480 px); on a phone the view, not the range, now limits them to the
  sides. Above and below, a phone view (about 422 px from the hero) still limits them before their range does.
- The two new icons are an open art task for the plan (the project has no food or potion art yet); the plan picks a
  licensed pack or draws them, as earlier art features did.
- The mid-run save lives on the device only, so adding pickups to it needs no server change.
- The sole player's data may be wiped; no save migration is needed.
