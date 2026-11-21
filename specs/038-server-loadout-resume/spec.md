# Feature Specification: Server loadout and true resume

**Feature Branch**: `038-server-loadout-resume`

**Created**: 2026-11-18

**Status**: Approved 2026-11-19 (FR-007 default confirmed: resume with the saved gear)

**Input**: User description: "Feature 038 'server loadout and true resume' (Unity decisions #3 and #7). #3: the server's copy of the loadout (and xpFactor) returned by POST /runs is the truth; the run plays with it, it is saved with the run, and a resume uses the same copy; this also fixes the 037 gap where a chest gold pile shows the client's gold bonus instead of the server's run bonus; the lobby's later gear changes and the 3 s loadout re-push no longer reach a running run. #7: a resume brings the run back as it was: the special skill's cooldown, the active skill cooldowns, enemy spawn strength (no re-scaling to the save time) and drop positions (no fresh ±12 px scatter). Out of scope: enemy states (mid-charge, mid-cast) and flying projectiles. Open question to confirm: if a resumed run's saved gear no longer exists (an admin deleted an item), resume with the saved gear (recommended)."

## Context

The Unity rewrite plan decided two things about runs (inventory index decisions #3 and #7; `01-run-loop.md` O5–O7,
`03-enemies.md` oddity #10, `04-loot-items.md` oddity #4, `08-server-contract.md` oddity #5, `09-state-persistence.md`
oddities #1 and #5; architecture section 4.8). The browser game gets the same rules so the two versions match. This is
the seventh of eight alignment features (032 to 039). The scope was agreed with the user on 2026-11-12.

Today, from the player's side:

- **Two copies of the hero's gear.** When a run starts, the server takes its own copy of the hero's gear and stats and
  sends it back, together with the hero XP share of the run (less XP on replays). The game ignores that answer and plays
  with the lobby's copy. The server uses its own copy for its gold checks. The two copies match almost always; they
  differ when Start is pressed while an equip is still on its way to the server, or when an admin changed the hero's
  gear during the run (08 #5).
- **A chest gold pile can show the wrong amount.** Since feature 037, a chest's gold lies on the ground as a pile. The
  pile's amount uses the lobby's gold bonus, while the server grants the gold with its own run copy's bonus. When the
  copies differ, the pile says one number and the counter gets another.
- **A resume mixes today's gear with the saved weapon.** A resumed run takes the hero's stats and item effects from the
  lobby at resume time, but the basic attack from the weapon saved with the run; HP is only cut down to the new maximum
  (01 O6).
- **The lobby keeps re-sending the gear to the running game.** Every save (about every 3 s) and every loot report
  re-sends the hero's gear to the game, which redraws the hero each time (09 #1, 01 O13).
- **A reload changes the run** (01 O7, 03 #10, 04 #4):
  - The special skill is always ready after a resume, so reloading the page is a way to refresh it.
  - The six active skills (Fireball, Golden Ward, Shuriken, Toxic Pool, Twin Fang, Wind Boomerang) lose their
    cooldowns.
  - Every saved enemy is rebuilt with the strength of the save time: a grunt that appeared at 1:00 and was saved at
    5:00 comes back with 5:00 damage, speed and maximum HP.
  - Every saved drop on the ground moves by up to 12 px in each direction at each resume.

The decisions: the server's copy of the gear is the truth (#3), and a resume brings the run back as it was (#7). For
#7 the user chose (2026-11-12) the special skill's cooldown, the active skill cooldowns, enemy strength and drop
positions. Enemy states (an enemy mid-charge or mid-cast) and projectiles in flight are left out.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The run plays with the gear the server recorded (Priority: P1)

The player equips a new Epic sword and presses Start straight away. The server records the hero's gear at that moment
and answers with it. The run plays with exactly that gear: the hero's stats, item effects (gold bonus, lifesteal,
cooldown reduction and the rest), weapon and look all come from the server's answer. A chest gold pile shows the amount
the counter will receive. Changing gear in another tab or by an admin during the run does not change the running hero.

**Why this priority**: It is the base of the feature: the resume of User Story 2 and the gold amounts both depend on
the run having one copy of the gear.

**Independent Test**: Start a run, change the hero's gear on the server during the run (admin panel), then check that
the hero's stats, look and a chest gold pile's amount stay those of the start answer, and that the gold the counter
receives equals the pile's amount.

**Acceptance Scenarios**:

1. **Given** the server answered a run start with a loadout, **When** the run begins, **Then** the hero's stats, item
   effects, weapon and look are those of that loadout, even if the lobby's copy differs.
2. **Given** a run with a gold bonus of +20% in the server's loadout and +0% in the lobby's copy, **When** the hero
   opens a chest whose roll holds 100 gold, **Then** the gold pile carries 120 and picking it up adds 120 to the
   counter.
3. **Given** a running run, **When** the lobby's copy of the gear changes (an equip, a claim, a save, a refresh),
   **Then** the running hero's stats, effects, weapon and look do not change and the hero is not redrawn.
4. **Given** a run start answer with a hero XP share of 50%, **When** the run is saved, **Then** the share is kept with
   the run together with the loadout.

---

### User Story 2 - A resume uses the same gear (Priority: P1)

The player reloads the page mid-run and presses Continue. The run comes back with the same gear, stats, item effects,
weapon and look it had before the reload, whatever happened to the lobby's gear meanwhile.

**Why this priority**: Without it a resume still mixes two copies of the gear (01 O6).

**Independent Test**: Start a run, let it save, change the hero's gear through the admin panel, reload, Continue, then
compare the hero's stats, maximum HP, weapon and look with those before the reload.

**Acceptance Scenarios**:

1. **Given** a saved run, **When** the lobby's gear changed before Continue, **Then** the resumed run uses the gear,
   stats, item effects and weapon saved with the run, and HP is the saved HP (not cut down to a new maximum).
2. **Given** a saved run whose saved gear was deleted from the account meanwhile (an admin deleted an item), **When**
   the player presses Continue, **Then** the run resumes with the saved gear, as if the item still existed, until the
   run ends.

---

### User Story 3 - A reload does not refresh skills (Priority: P2)

The player uses the special skill and reloads two seconds later. After Continue the special skill still needs the rest
of its cooldown, and each active skill continues its cooldown where it was.

**Why this priority**: Today a reload is a free special skill refresh. It is the case decision #7 names first.

**Independent Test**: Use the special skill, wait for a save, reload, Continue, then check the cooldown ring and the
time until the skill can be used again; do the same with an active skill on cooldown.

**Acceptance Scenarios**:

1. **Given** a run saved with 10 s left on the special skill's cooldown, **When** it is resumed, **Then** the special
   skill shows and needs 10 s left before it can be used.
2. **Given** a run saved with the special skill ready, **When** it is resumed, **Then** the special skill is ready.
3. **Given** a run saved with Fireball 1.2 s from its next cast, **When** it is resumed, **Then** Fireball casts
   1.2 s of play time after the run continues, not at once and not after a full cooldown.
4. **Given** a Mage saved while holding Void Blink's target (cooldown full and held), **When** it is resumed, **Then**
   the special skill is on its full cooldown counting down (the held blink is not restored).

---

### User Story 4 - Enemies and drops come back as they were (Priority: P2)

The player reloads at 5:00 of a stage. Each enemy comes back with the strength it appeared with: a grunt from 1:00
keeps its 1:00 damage, speed and maximum HP. Every drop on the ground lies exactly where it lay.

**Why this priority**: It completes "the run comes back as it was" for what the player sees on screen.

**Independent Test**: Save a run with enemies from different spawn times and drops on the ground, reload, Continue,
then compare each enemy's maximum HP, damage and speed, and each drop's position, with the values before the reload.

**Acceptance Scenarios**:

1. **Given** a grunt that appeared at 1:00 with 40 maximum HP and 20 HP left, saved at 5:00, **When** the run is
   resumed, **Then** the grunt has 40 maximum HP, 20 HP, and its 1:00 damage and speed.
2. **Given** a saved run with drops (gear, stones, scrolls, chest pieces, XP gems) on the ground, **When** it is resumed
   several times in a row, **Then** every drop lies at exactly its saved position each time.
3. **Given** a saved elite, splitter copy or boss, **When** it is resumed, **Then** it keeps its saved strength the same
   way.

### Edge Cases

- **A run saved before this feature** (no loadout saved with it): it resumes with the lobby's copy of the gear, as
  today; enemies come back with today's re-scaling and skills ready. Data may be wiped, so this path needs no more care.
- **The server's start answer has no usable loadout** (cannot happen with today's server): the run does not start and
  the player sees the normal start failure; the game never falls back to the lobby's copy for a new run.
- **Gear deleted or changed by an admin during a run**: the run keeps playing and resumes with the saved gear (User
  Story 2, scenario 2). Claims and the end report are unchanged; the server already uses its own copy for its checks.
- **Account switch or sign-out during a run**: unchanged; the run is wrapped up as today and the saved loadout goes with
  its record.
- **A resume straight into a boss fight or the victory collection**: the saved enemy strength, skill cooldowns and drop
  positions apply the same way.
- **Enemy states and projectiles** (out of scope): an enemy saved mid-charge, mid-cast, frozen or knocked back comes
  back in its normal state; projectiles, bolts and active skill effects in progress (a Toxic Pool on the ground, a
  Golden Ward shield) are not restored, as today.
- **A level-up offer pending at the save**: unchanged; the run still plays 150 ms before the offer comes back (01 O10
  stays a known difference from the Unity plan).
- **Chest spill rest timers**: unchanged; restored chest pieces can be picked up at once (a known difference from the
  Unity plan, architecture 2.6).

## Requirements *(mandatory)*

### Functional Requirements

**Server loadout (decision #3)**

- **FR-001**: A new run MUST play with the loadout (hero, stats, gear, item effects) of the server's start answer: the
  hero's stats, item effects, basic attack weapon and look come from it.
- **FR-002**: The run's record on the device MUST keep that loadout and the run's hero XP share from the start answer,
  from the moment the run starts until the record is deleted.
- **FR-003**: Every gold amount the run shows or counts that depends on the gold bonus (kill gold, kill coin piles,
  chest gold piles) MUST use the gold bonus of the run's loadout, so a chest gold pile's amount equals what the server
  grants for it.
- **FR-004**: While a run is active, changes to the lobby's copy of the gear (equips, claims, saves, refreshes, admin
  changes) MUST NOT change the running hero's stats, effects, weapon or look, and MUST NOT redraw the hero.
- **FR-005**: The lobby MUST stop re-sending the gear to the game on every save and loot report during a run (09 #1).
  The lobby's own screens keep showing the lobby's copy.

**True resume (decisions #3 and #7)**

- **FR-006**: A resume MUST rebuild the hero from the loadout saved with the run, not from the lobby's copy, and MUST
  restore the saved HP as saved.
- **FR-007**: A resume MUST use the saved loadout even when an item in it no longer exists in the account (confirmed
  by the user 2026-11-19).
- **FR-008**: A save MUST record the special skill's remaining cooldown, and a resume MUST restore it. A Mage's held
  Void Blink target is not restored; it resumes as a full cooldown counting down.
- **FR-009**: A save MUST record each active skill's remaining time until its next cast, and a resume MUST restore it.
- **FR-010**: A save MUST record each enemy's spawn-time strength (maximum HP, damage, speed and any other value set
  from the stage time at spawn), and a resume MUST restore it instead of re-scaling to the save time. This covers
  regular enemies, elites, featured types, splitter copies and bosses.
- **FR-011**: A resume MUST place every saved drop at exactly its saved position, with no new scatter. New drops made
  during play keep today's scatter.
- **FR-012**: Random numbers MUST NOT change because of this feature: drop rolls, chest contents and the order of
  random draws stay the same as today for the same seed and play.

**Out of scope (kept as today)**

- **FR-013**: Enemy states (charging, casting, priming, frozen, knockback, attack cycle, shield facing, first-hit
  stamps), projectiles and bolts in flight, active skill effects in progress, pending splitter splits, the 150 ms play
  before a pending level-up offer and chest spill rest timers are not saved or changed.
- **FR-014**: No server change. The server already records the loadout and the hero XP share at the start and uses its
  own copy for its checks; its start, resume, claim and end answers stay as they are.

**Documentation**

- **FR-015**: The inventory files and the change log (`12-changes-since-inventory.md`) MUST record what changed, with
  inline "Changed by 038" notes on the old behaviour lines (01 O5–O7 and O13, 03 #10, 04 #4, 08 #5, 09 #1 and #5).

### Key Entities

- **Run loadout**: the hero, stats, gear, equipped slots and item effects the server returned at the run start. Kept
  with the run record; the only gear the run plays with.
- **Hero XP share**: the share of the run's hero XP the hero keeps (1 down to 0.1), from the start answer; kept with the
  run record.
- **Run save (snapshot)**: today's saved run state, extended with the special skill's remaining cooldown, each active
  skill's remaining cooldown and each enemy's spawn-time strength.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a run whose lobby gear differs from the server's start loadout, the hero's stats, effects and weapon
  match the server's loadout in 100% of runs.
- **SC-002**: A chest gold pile's amount equals the gold the counter receives for it in 100% of pickups, including runs
  where the lobby's gold bonus differs from the run's.
- **SC-003**: After a resume, the hero's stats, maximum HP, HP, weapon and look equal those before the reload, whatever
  the lobby's gear became meanwhile.
- **SC-004**: After a resume, the special skill's and each active skill's remaining cooldown equal the saved values
  (within one frame).
- **SC-005**: After a resume, each restored enemy's maximum HP, HP, damage and speed equal its saved values, and every
  restored drop's position equals its saved position exactly, over five resumes in a row.
- **SC-006**: During a run, the game receives no gear updates from the lobby (zero hero redraws caused by saves or loot
  reports).
- **SC-007**: Drop rolls and chest contents for a fixed seed and play are identical before and after this feature.

## Assumptions

- The gear saved with the run lives in the run's record on the device, as in the Unity plan (architecture 4.8). The
  server's resume answer is not extended (architecture section 13: no server change for #3 or #7).
- The hero XP share is only kept with the run; the game does not use it during play (the result screen keeps showing
  the server's end answer, as today).
- Saves keep today's timing (about every 3 s and at the other existing moments); "as it was" means as at the last save.
- The save's existing limits (2,000 enemies, 500 gems) stay.
- Data may be wiped (sole player): no migration of stored records beyond the fallback in Edge Cases.
- The DEV dev-start path follows the same rules (the server answers it with a loadout too).
