# Feature Specification: One clock

**Feature Branch**: `039-one-clock`

**Created**: 2026-11-21

**Status**: Approved 2026-11-21 (all listed defaults taken)

**Input**: User description: "Feature 039 'One clock' — browser alignment with Unity decision #2 (inventory 01 O2, O3; 10 #2–#3; 02 #3–#4; 05 #2–#3; architecture 4.1/4.2, D20, D22). Cheap version agreed with the user 2026-11-12: no full fixed-step game loop. (1) No slowdown on 60 Hz screens. (2) Physics and the other systems advance on the same step. (3) Void Blink's slowdown ends when the Blink ends and applies to bosses too. (4) Tweens ignoring the Blink slowdown and scenery freezing while the hero dies follow the clock policy planning picks. (5) A draft 039 entry in 12-changes-since-inventory.md."

## Context

The Unity rewrite plan decided that everything in a run runs on one clock (inventory index decision #2;
`01-run-loop.md` O2 and O3, `10-performance-limits.md` #2 and #3, `02-hero-combat.md` #3 and #4,
`05-stages-visuals.md` #2 and #3; architecture sections 4.1 and 4.2, D20 and D22). The browser game gets the same
player-visible rules so the two versions match. This is the last of eight alignment features (032 to 039). The user
agreed on 2026-11-12 to the cheap version: fix what the player sees, without rebuilding the browser game around a
fixed-step loop.

Today, from the player's side:

- **Slow motion on 60 Hz screens.** For about 2 s after a run starts, after every return to the window or tab, and
  for the whole time the window is not focused, the whole game (stage clock included) runs at half speed on a 60 Hz
  screen. On a 120 Hz screen it does not. Nothing tells the player (01 O2, 10 #2).
- **Movement and hits tick at a different rate from everything else.** Movement and hit checks step 60 times a
  second whatever the screen does; every other part of the game (attacks, timers, spawns, skills) ticks once per
  drawn frame. On a 120 Hz screen about every other frame has no movement step (01 O3).
- **Void Blink leaves projectiles almost frozen.** While the Mage's Void Blink aims, the world slows to 0.2×. Arrows,
  daggers, fireballs and shurikens already in flight are slowed again on every aiming frame, so they almost stop and
  stay nearly still after the Blink ends until they expire (02 #3).
- **Bosses ignore Void Blink.** Bosses keep full speed while the rest of the world is slowed (02 #4).
- **The sword and its slash come apart during Void Blink.** The weapon swing, the item glow pulse and the hero aura
  ignore the slowdown, so the sword finishes its swing at full speed while its fire slash plays slowed (05 #2).
- **Scenery freezes while the hero dies.** During the hero's death animation, leaves and other particles, torch
  flames and obstacle fades stop (05 #3).
- **Code comments promise a frame-time cap that the game does not have**, and the developer overlay's frame time is a
  smoothed value, not the real one (10 #3).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The game runs at full speed on every screen (Priority: P1)

A player on a 60 Hz laptop starts a stage. From the first second, enemies walk, the stage clock counts and attacks fire
at the same pace as on a 120 Hz phone. When the player switches to another window and back, the game goes on at
full speed with no slow-motion stretch.

**Why this priority**: It is the only part every player meets in every run, and it changes the stage clock itself,
so survival times differ by screen today.

**Independent Test**: On a 60 Hz screen, start a run and compare the stage clock with a stopwatch over the first
10 s, and again over 10 s right after returning to the window; the clock keeps up with real time within a small
margin.

**Acceptance Scenarios**:

1. **Given** a 60 Hz screen, **When** a run starts, **Then** the stage clock advances 10 s (± 0.2 s) in 10 s of real
   time, the first 2 s included.
2. **Given** a running run on a 60 Hz screen, **When** the player clicks another window and comes back (or hides the
   tab and shows it again), **Then** there is no half-speed stretch, neither while the window is unfocused nor after
   the return.
3. **Given** the same run on a 60 Hz and a 120 Hz screen, **When** both play for 60 s, **Then** an enemy walking
   straight at the hero covers the same distance (within 2%) on both.

---

### User Story 2 - Void Blink slows everything, and only while it lasts (Priority: P1)

The Mage starts Void Blink. While it aims, every enemy, every boss, every projectile in flight and the hero's own
attack visuals move at 0.2×. When the Blink ends (the hero teleports, or it is cancelled), everything is back to full
speed at once: an arrow that was in flight when the Blink began flies on at its normal speed.

**Why this priority**: Today it breaks the Mage's main special skill: projectiles freeze for good and bosses are not
slowed, which is a visible bug in boss fights.

**Independent Test**: Fire a projectile, start Void Blink, wait, end the Blink, and measure the projectile's speed
before, during and after; during a boss fight, check that the boss's speed drops to 0.2× during the Blink and returns
to normal after.

**Acceptance Scenarios**:

1. **Given** an arrow in flight, **When** Void Blink aims for 1 s and then ends, **Then** the arrow moves at 0.2× its
   speed during the aim and at its full speed after, and its remaining range is unchanged.
2. **Given** a boss fight, **When** Void Blink aims, **Then** the boss moves and attacks at 0.2× speed, and at full
   speed again once the Blink ends.
3. **Given** a Mage with a weapon swing playing, **When** Void Blink starts mid-swing, **Then** the swing, the glow pulse and the aura slow
   with the world and the staff's attack visuals stay together.
4. **Given** projectiles of every kind (basic attack and active skills: arrows, daggers, fireballs, shurikens,
   boomerangs, ricochets), **When** several Blinks happen in a row, **Then** none of them is left slower than its
   normal speed after the last Blink ends.

---

### User Story 3 - Movement, hits and the rest of the game advance together (Priority: P2)

On any screen, a step of the game moves things and checks hits on the same time slice that attacks, timers, spawns
and skills use. A projectile that passes through an enemy hits it, also on a slow device.

**Why this priority**: The player rarely sees it directly, but it removes a screen-dependent difference and is what
makes User Story 2 possible without per-projectile speed tricks.

**Independent Test**: Run the same scripted situation (a hero firing at a line of enemies) at simulated frame rates of
30, 60, 120 and 144 frames per second; the number of hits and kills is the same within a small margin.

**Acceptance Scenarios**:

1. **Given** a 120 Hz screen, **When** the game draws a frame, **Then** movement and hit checks advance in that frame
   together with the other systems (no frame without movement).
2. **Given** a slow device drawing 30 frames per second, **When** a fast projectile crosses an enemy, **Then** it hits
   it, as it does at 60 frames per second.
3. **Given** the developer speed control at ×2 or ×4, **When** the run plays, **Then** everything speeds up together,
   as today.

---

### User Story 4 - Scenery keeps living while the hero dies (Priority: P3)

When the hero dies, the death animation plays as today and enemies hold still, but leaves keep drifting, torch flames
keep flickering and obstacle fades finish until the result screen appears.

**Why this priority**: Visual polish; small, and it matches the Unity plan.

**Independent Test**: Die in a stage with particles and torches and watch the 1.5 s before the result screen.

**Acceptance Scenarios**:

1. **Given** a stage with drifting particles and torches, **When** the hero dies, **Then** particles and torch flames
   keep moving until the result screen appears.
2. **Given** the hero dies, **When** the death animation plays, **Then** enemies, bosses, projectiles, spawns and the
   stage clock still do not move or advance (unchanged).

---

### Edge Cases

- **A very long frame** (a hitch, a slow phone, a background tab that keeps drawing): one frame never advances the game
  by more than a fixed cap (default 100 ms, as in the Unity plan); beyond that the game slows down instead of jumping.
  The cap is a named constant.
- **Hidden tab or lost focus**: a hidden tab stops the game loop and resumes it on return, as today (no pause screen).
  An unfocused but visible window keeps playing, as today, now at full speed instead of half speed. Losing focus
  still does not pause the run.
- **Void Blink cancelled** (run end, surrender, pause menu Surrender, death, shutdown): every slowed thing returns to
  its normal speed, the same as a normal Blink end.
- **Void Blink during a level-up or chest pause**: no time passes while paused, as today; the Blink's slowdown resumes
  with the run.
- **Projectiles fired during the Blink**: they move at 0.2× while the Blink lasts and at full speed after, like
  projectiles fired before it.
- **Enemy bolts and boss attacks during the Blink**: slowed like everything else on game time and back to normal after.
- **A boss whose fight starts during a Blink**: it starts slowed and returns to normal at the Blink's end.
- **Victory collection**: unchanged (raw time, no Blink, no developer speed).
- **Resume**: unchanged; the save keeps no Blink state (a resumed run starts with no Blink, as since 038).
- **Damage numbers**: they keep running on raw time (not slowed by the Blink), as today and in the Unity plan.
- **Corpses during the hero's death**: they still freeze with the scene, as today (034 note); not changed here.

## Requirements *(mandatory)*

### Functional Requirements

**Frame time (decision #2, part 1; 01 O2, 10 #2, #3)**

- **FR-001**: The game MUST NOT run slower than real time on a screen that keeps up: on 60 Hz, 120 Hz and 144 Hz
  screens, the stage clock and all game movement advance at real-time speed (± 2%), including the first seconds after
  a run starts and after any focus or visibility change.
- **FR-002**: One frame MUST advance the game by at most a fixed cap (default 100 ms, a named constant). Real time
  beyond the cap is dropped (the game slows down rather than jumping).
- **FR-003**: The time a frame advances MUST be the real time since the last frame (up to the cap), not a smoothed
  value. The developer overlay's frame time shows that real value.
- **FR-004**: Code comments that describe a frame-time cap MUST match the actual cap (10 #3).

**One step for movement and the rest (decision #2, part 2; 01 O3)**

- **FR-005**: Movement, hit checks and every other system of the run (attacks, skills, enemies, bosses, bolts, drops,
  timers, spawns, the stage clock) MUST advance on the same time slice. No frame may advance one of them without the
  others.
- **FR-006**: A projectile or attack that passes through an enemy within one frame MUST still hit it at frame times up
  to the cap of FR-002. Movement and hit checks advance at most 20 ms of game time at a time (today 16.7 ms); that is
  short enough for the fastest projectile to meet the narrowest enemy body.
- **FR-007**: The order in which systems run within a frame (01 behaviour 34) MUST stay the same, apart from where
  movement and hit checks now sit in it, which planning documents.
- **FR-008**: The developer speed control (×1, ×2, ×4) MUST keep speeding up every clock together, as today.

**Void Blink (decision #2, part 3; 02 #3, #4)**

- **FR-009**: While Void Blink aims, the game time of the run MUST run at the Blink's time scale (0.2) for everything on
  game time: the hero's movement, enemies, bosses, enemy bolts, every projectile in flight (basic and active skills),
  attacks (including the enemies' walk and attack animations, which time their swings), active skills, drops, the
  stage clock and the hero's attack visuals. What runs on raw time (special-skill
  cooldown, the Blink aim window, hurt and touch windows, damage numbers) is not slowed, as today.
- **FR-010**: When the Blink ends for any reason, everything MUST return to its normal speed at once. No speed,
  velocity or range is left changed by the Blink.
- **FR-011**: Bosses MUST be slowed by the Blink exactly like regular enemies (movement, attacks and their timers).

**View animation (clock policy for the two parts left to planning; 05 #2, #3; architecture D20)**

- **FR-012**: The hero's weapon swing, item glow pulse and aura MUST run on game time: slowed by Void Blink and sped up
  by the developer speed control, so the weapon and its attack visuals stay in step.
- **FR-013**: While the hero dies, the stage's scenery (ambient particles, torch flames, obstacle fades) MUST keep
  moving on real time until the result screen appears.

**Documentation**

- **FR-014**: `docs/unity-rewrite/inventory/12-changes-since-inventory.md` MUST get a 039 entry (draft now, final at the
  last gate) in the style of earlier entries: affected areas, the oddities it closes (01 O2, O3; 10 #2, #3; 02 #3, #4;
  05 #2, #3), what is kept, and whether the rules pack changed. Affected inventory lines get "Changed by 039" notes.

### Key Entities

- **Frame time**: the real time since the last drawn frame, capped (FR-002); the single input of a frame.
- **Game time**: frame time × developer speed × Blink time scale; what movement, enemies, bosses, projectiles,
  attacks, skills, drops, the stage clock and the hero's view animation advance by.
- **Raw run time**: frame time × developer speed; special-skill cooldown, Blink aim window, hurt and touch windows.
  Damage numbers run on the frame time itself (no developer speed), as today.
- **Blink time scale**: 0.2 while Void Blink aims, 1 otherwise; one value, never multiplied into a stored speed.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On a 60 Hz screen, the stage clock stays within 0.2 s of a stopwatch over the first 10 s of a run and
  over 10 s right after a return to the window (today it falls about 1 s behind in each).
- **SC-002**: At 30, 60, 120, 144 and 10 frames per second, movement and hit checks advance exactly the frame's game
  time, and no fast projectile passes through an enemy without a hit (automated). The same 60 s of play on a 60 Hz and
  a 120 Hz screen gives the same number of kills within 5% (by hand).
- **SC-003**: After any Void Blink ends, 100% of projectiles, enemies and bosses move at their normal speed; during the
  Blink, bosses move at 0.2× (within 5%).
- **SC-004**: During Void Blink the weapon swing and its slash finish together (the swing no longer ends at a fifth of
  the slash's time).
- **SC-005**: During the 1.5 s before the result screen after a death, scenery particles and torch flames visibly keep
  moving.
- **SC-006**: No frame-rate drop on the reference phone (iPhone, as in features 029 and 031) in a crowded stage
  compared with today.
- **SC-007**: All existing unit and E2E tests pass, adjusted only where they encoded the old timing (the 0.2ⁿ
  projectile slowdown, the unslowed boss, the half-speed clamp).

## Assumptions

- **Scope (user, 2026-11-12)**: the cheap version of decision #2. No fixed-step simulation, no interpolation, no
  change to how runs are saved; the Unity plan's fixed 1/60 s steps (D22) stay a Unity-only design.
- **Clock policy defaults (taken from the Unity plan, listed for the gate)**: the two parts the user left to planning
  follow architecture D20 and section 4.1: the hero's weapon swing, glow pulse and aura run on game time (FR-012), and
  scenery keeps moving on real time while the hero dies (FR-013). Other in-scene animations that only decorate (pickup
  flashes, chest opening) follow game time too unless planning finds one that must stay on real time; planning lists
  them.
- **Frame cap default**: 100 ms per frame, as in architecture 4.1 (today Phaser replaces deltas above 200 ms with an
  older value and averages the last 10 frames).
- **Not changed**: corpses freezing during the hero's death (Unity lets them finish; not asked), scenery not drawn
  before a run starts, victory collection on raw time, damage numbers on raw time, no pause on focus loss (a hidden
  tab only stops the loop), the 1.5 s death delay.
- **Server**: unchanged. The stage clock now keeps up with real time on 60 Hz screens, so stage times reported to the
  server only get closer to wall-clock time; any server plausibility check that compares the two is not made stricter
  here.
- **Rules pack**: expected unchanged; a pure helper for the frame cap or the clocks may be added under `src/data/`
  (constitution IX) without changing any server rule.
- **Data**: no save or migration change (the sole player's data may be wiped anyway).
