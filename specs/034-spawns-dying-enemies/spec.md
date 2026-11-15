# Feature Specification: Spawns and dying enemies

**Feature Branch**: `034-spawns-dying-enemies`

**Created**: 2026-11-15

**Status**: Approved (2026-11-15)

**Input**: User description: "Feature 034 'Spawns and dying enemies' (short name: spawns-dying-enemies). Aligns the browser game with Unity rewrite decisions #13 and #6 (docs/unity-rewrite/inventory/00-index.md; architecture.md D24 and section 4.6). (1) Enemies always spawn inside the map: rush lines, swarm clusters and the 220 px push-out of edge spawns get the same 48 px inset from the world edge that edge and ring spawns already use (inventory 03 #12). (2) A killed enemy's 1,000 ms death animation always plays to the end: the enemy's slot is freed at once (spawn sequence and server caps unchanged) and the death plays on as a view-only corpse that a new spawn can never take or cut short; a boss start still clears corpses (inventory 03 #1, 10 #1). Keep constitution Principle V bounded pool growth."

## Context

The Unity rewrite plan decided two enemy rules (inventory decisions #13 and #6), and the browser game is being aligned
with them so the two versions match when compared. This is the third of eight alignment features (032 to 039).

Today, from the player's side:

- **Enemies from outside the map.** Near the edge of the 3,000 × 3,000 field, a rush line, a swarm cluster or a normal
  spawn pushed away from the hero can appear beyond the map's border and walk in from the void (inventory 03 #12, edge
  case "Spawn points outside the world").
- **Deaths cut short.** A killed enemy plays a 1-second death animation, but the game already treats its place as free.
  When many enemies spawn at once (a swarm, a rush, a busy stream), a new enemy can take over a dying one: the death
  animation stops halfway and the body jumps to the new spawn point as a fresh enemy (03 #1, 10 #1).

Both decisions are already settled in `docs/unity-rewrite/architecture.md`:

- **#13 (section 4.6):** edge and ring spawns keep today's 48 px inset from the map's border; the same inset is added to
  rush lines, swarms, and the push that keeps a spawn 220 px from the hero.
- **#6 (D24, confirmed by the user):** a killed enemy frees its place among the live enemies at once and its death
  plays on as a separate picture (a "corpse") for the full second. A corpse is never reused for a new spawn. Because the
  place is freed at once, which spawns happen and which are dropped near the 3,000-enemy limit stay exactly as today.

No questions were needed: both decisions, their wording and the corpse design were confirmed with the user during the
rewrite planning.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every death plays to the end (Priority: P1)

A player kills an enemy in the middle of a dense wave. The enemy falls and plays its whole death animation in place,
even if a swarm or rush spawns at that very moment. Example: at 9:30 the player clears a group of 40 grunts with a skill
just as a 36-enemy swarm arrives; all 40 death animations finish where the grunts fell, and none of them turns into a
swarm enemy halfway through.

**Why this priority**: a body that jumps away mid-fall is a visible glitch in the busiest, most exciting moments.

**Independent Test**: start a run, kill many enemies while new ones spawn in large numbers (debug spawn of 50, a swarm
event), and watch that every killed enemy finishes its fall where it died.

**Acceptance Scenarios**:

1. **Given** an enemy is killed, **When** a new enemy spawns within the next second, **Then** the killed enemy's death
   animation keeps playing at the same place until it has run its full 1,000 ms, and then disappears.
2. **Given** the run holds the maximum number of live enemies and some of them are dying, **When** spawns are due,
   **Then** the same spawns happen or are dropped as before this feature (a dying enemy does not hold a place).
3. **Given** a killed enemy is playing its death animation, **When** a projectile, skill, hero or other enemy passes
   over it, **Then** it is not hit, does not block, does not push the crowd and is never picked as a target.
4. **Given** death animations are playing, **When** a boss fight starts, **Then** they vanish at once together with the
   remaining enemies, as today.
5. **Given** an elite (mini-boss) or a tinted special type is killed, **Then** its death animation keeps the enemy's size and
   tint, as today.

---

### User Story 2 - Enemies always appear inside the map (Priority: P2)

A player who fights near a corner of the map sees every new enemy appear inside the field, never beyond its border.
Example: the hero stands 100 px from the top-right corner when a rush event fires toward the top edge; the rush line
forms just inside the border and charges, instead of forming 60 px outside it.

**Why this priority**: enemies walking in from the void look broken, but it only happens near the border, which players
reach less often than they see deaths.

**Independent Test**: move the hero into each corner and along each edge, trigger stream, rush, swarm, ring, mini-boss
and debug spawns, and check every enemy's start position lies inside the map with the 48 px margin.

**Acceptance Scenarios**:

1. **Given** the hero is near a map edge, **When** a rush event fires toward that edge, **Then** every rush enemy starts
   at least 48 px inside the border on both axes, and the event still spawns the same number of enemies.
2. **Given** the hero is near a map edge, **When** a swarm event fires toward that edge, **Then** every swarm enemy starts
   at least 48 px inside the border on both axes.
3. **Given** the hero stands in a corner, **When** a normal spawn would land less than 220 px from the hero and is pushed
   away, **Then** the pushed point is brought back inside the map with the 48 px margin, even if this leaves it closer
   than 220 px to the hero.
4. **Given** a splitter dies near the border, **When** its copies appear, **Then** every copy starts inside the map with
   the 48 px margin.
5. **Given** the hero is in the middle of the map, **When** any spawn happens, **Then** positions are exactly as today.

---

### Edge Cases

- **Many kills in a short time**: the number of death animations playing at once has a fixed upper limit. When it is
  reached, the oldest death animation ends early to make room; a kill or a spawn is never delayed or refused because of
  it.
- **Hero dies while enemies are dying**: death animations behave as dying enemies do today during the hero's death phase
  (they freeze with the rest of the scene). The Unity plan lets them finish on real time instead; this difference is kept
  on purpose and recorded in the changes log (planner default, reviewer question 2).
- **Pause, level-up and chest screens**: death animations pause and resume with the run, as today.
- **Frozen or knocked-back enemy killed**: the freeze and knockback end at the kill and the full death animation plays,
  as today.
- **Reload / resume**: enemies that were dying when the run was saved are not restored (as today: only live enemies are
  saved).
- **Restart, Return to Camp, DEV "trigger victory"**: all death animations are removed along with the enemies. When a run
  ends (death, victory, surrender), they stay frozen with the enemies until the run is torn down, as today.
- **Victory collect phase**: no enemies remain after the last boss; nothing changes.
- **Rush line squeezed against a border**: rush points that fall outside are moved onto the 48 px line, so part of the
  line can bunch up there; the crowd push spreads them, as ring events near an edge already do today. The rush charges at
  the hero from where the line now stands, so a hero hugging the border is still charged, not run away from.
- **Swarm squeezed against a border**: when the hero is within about half a screen of a border and the swarm comes from
  that side, its whole cluster lies outside the map, so every point gets the same border coordinate: the swarm appears
  as a short line on the 48 px margin, inside the view. Rush lines and edge spawns near a border likewise appear inside
  the view. This is expected, not a bug.
- **Enemies that later leave the map** (a charging rush enemy that overshoots the hero toward a border) are out of
  scope: decision #13 covers where enemies appear, not where they may walk.
- **Bosses** spawn in the arena and are not affected.

## Requirements *(mandatory)*

### Functional Requirements

**Spawns inside the map (decision #13)**

- **FR-001**: Every regular enemy, elite and splitter copy MUST start at a position inside the map, at least 48 px from
  the border on each axis. This covers the spawn stream (single enemies and swarmer groups), mini-bosses, rush, swarm and
  ring events, splitter copies and debug spawns.
- **FR-002**: Rush lines and swarm clusters MUST keep their shape rules (side, shift, spacing, spiral) and only have each
  enemy's point moved inside the 48 px margin; the rush heading MUST point from the middle of the line as it is placed
  (after the margin) toward the hero. Where nothing was moved, the heading is exactly today's.
- **FR-003**: For a normal spawn point, the 48 px margin MUST be applied again after the 220 px push away from the hero,
  so the margin always wins over the distance.
- **FR-004**: The order and number of random draws for every spawn kind, the number of enemies each event spawns, and
  every spawn position that was already inside the margin MUST stay exactly as today.

**Dying enemies (decision #6)**

- **FR-005**: A killed regular enemy or elite MUST free its place among the live enemies at the moment of the kill, as
  today, so the spawn stream, timeline events and the 3,000-enemy limit spawn and drop exactly the same enemies as today.
- **FR-006**: The killed enemy's death animation MUST play for its full 1,000 ms at the death position, with the
  enemy's look (type, tint and size; the clip is today's single-direction death clip), and then disappear. A new spawn
  MUST never take over, move or cut short a playing death animation.
- **FR-007**: A playing death animation MUST have no gameplay effect: it is not hit, targeted, counted as an enemy,
  collided with, or included in the crowd push, exactly as a dying enemy today.
- **FR-008**: The kill itself MUST be unchanged: the same burst, rewards (gold, XP gem, drop roll, elite chest, splitter
  split), kill count and event, in the same order as today. Each killed enemy is reported and freed exactly once.
- **FR-009**: The start of a boss fight, the DEV "trigger victory" command, and the teardown of a run (Restart, Return to
  Camp, leaving the run) MUST remove all playing death animations at once.
- **FR-010**: The number of death animations playing at once MUST have a fixed upper limit, set as a constant; when the
  limit is reached the oldest one ends early. Storage for them MUST follow the constitution's pool rules (prewarmed, or
  growing toward the fixed limit in bounded chunks; no allocation in frames between growth steps).
- **FR-011**: During the hero's death phase and while the run is paused, death animations MUST behave as dying enemies
  do today.

**Documentation**

- **FR-012**: `docs/unity-rewrite/inventory/12-changes-since-inventory.md` MUST get a 034 entry naming the oddities
  fixed (03 #1, 03 #12, 10 #1, 10 behaviour 28) and whether the rules pack changed. Inventory lines that describe the
  old behaviour MUST be marked as changed by 034.

### Key Entities

- **Live enemy**: an enemy that moves, attacks and can be hit; counts toward the 3,000 limit.
- **Death animation (corpse)**: a picture of a killed enemy playing its 1-second fall at the death position; no gameplay
  role; limited in number; removed when its animation ends, at a boss start, or at run teardown.
- **Spawn margin**: the 48 px band inside the map's border that no enemy may start in or beyond.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In automated checks that place the hero at each corner and the middle of each edge and fire every spawn
  kind (stream, swarmer group, mini-boss, rush, swarm, ring, splitter copies, debug spawn), 100% of enemies start inside
  the 48 px margin.
- **SC-002**: For a fixed seed, the sequence of spawns (time, type, group size, random draws) over all stream spawns up
  to the first boss minute on stages 1 and 50, normal and hard, and the full stage timeline is identical before and after this feature; only positions that were
  outside the margin differ.
- **SC-003**: In an automated check where spawns are due while killed enemies are dying, including at the 3,000-enemy
  limit, every death animation plays for its full second at its death position (unless the corpse limit is reached).
- **SC-004**: On the reference phone used for feature 029, a crowded late-stage run keeps the same frame rate as before
  this feature, and run start and Return to Camp stay within feature 029's times.
- **SC-005**: The kill path's rewards (kill count, gold, XP gem, drop roll, elite chest, splitter split) and their order
  are unchanged, shown by the existing and extended kill-path tests.

## Assumptions

- The corpse design (D24) is the confirmed meaning of decision #6; holding the enemy's place until the animation ends
  is not wanted, because it would change which spawns are dropped near the limit.
- The corpse limit is chosen in planning so normal play never reaches it (the Unity plan sizes it at 4,096 with "remove
  the oldest"); reaching it only shortens the oldest animations.
- Death animations are not saved on reload, as today.
- The server does not run spawn shapes, so no server behaviour changes. If the shared rules files are copied into the
  server, the copies are kept identical as usual.
- Bosses, the arena, obstacle push-out of spawn points and the movement of enemies after they appear are out of scope.
- The player is the sole player; no saved data is affected.
