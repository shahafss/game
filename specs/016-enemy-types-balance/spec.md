# Feature Specification: First Five Enemy Types and Combat Balance

**Feature Branch**: `016-enemy-types-balance` (created by the user)

**Created**: 2026-10-30

**Status**: Draft

**Input**: User description: "Feature 016: first five enemy types + combat balance pass." Agreed design input from the pre-Phase A discussion (2026-10-30, memory note `project_next_feature_015.md`): a shared enemy-type framework; five types (Swarmer, Archer/Shaman, Bomber, Shieldbearer, Splitter); up to 3 featured special types per stage chosen by rule, entering at 06:00 on the debut stage and one minute earlier per later stage down to 02:00; the stat-only caster becomes the real ranged shooter from stage 6; rewards scale with toughness; a Splitter's own kill gives nothing and its reward is split evenly between its copies (drops at chance / N), so the server limits hold unchanged; pooled enemy shots and no per-frame allocation at 3,000 enemies; a balance pass measured as time to kill in seconds (about 2.5 s for a grunt at 00:00 for the base hero and for a hero geared for the stage's band, late minutes still pressing with a typical card build); dev tools (spawn type X, feature override, DEV STATS time-to-kill readout). Out of scope: Totem, Charger, Summoner, Blinker, Frost wraith and focus targeting (feature 017); elite versions of types and theme bosses (later). Placeholder looks until the visual polish milestone. Data may be wiped; no player-state migrations.

## Clarifications

### Session 2026-10-30

- Q: Which special types does a stage feature besides the type that debuts on it? → A: A: rotate. A debuting type takes one slot; the other slots go to the remaining unlocked types in start-stage order, starting at index (stage number mod their count); with 3 or fewer unlocked, all are featured.
- Q: Which hero level and passives does the band-geared reference hero have on stage s? → A: B: the level the pacing (frontier) model gives a player on first reaching stage s (hours on the earlier stages × hero XP per hour), with all passive points (one per level) spent on the class's damage passives in a fixed order per class.
- Q: Which card build does the late-run balance check assume at each minute? → A: A: a hand-written table of stat cards (attack, attack speed, crit) a hero typically holds at 03:00, 06:00, 09:00 and 12:00, applied to the basic attack only. Weapon skill cards are judged in play through DEV STATS; the user will redo and retune the weapon skill cards in a separate later feature.

### Session 2026-10-30 (Phase B, plan probe)

- Q: FR-023 and FR-024 cannot both hold on stage 1 (today's code: base hero 1.64 s, band-geared hero 0.40 s for a stage-1 grunt at 00:00; a full common +8 set is about 4x the base hero's damage rate). Which target leads? → A: the band-geared hero (FR-024) leads: enemy HP is tuned so it holds on every stage. The base hero's time to kill is reported, not asserted (FR-023 becomes a report).
- Q: How are the "hours on the earlier stages" of FR-024 defined? → A: the expected time to the first win on each earlier stage, at a win rate of 80% (not the frontier model's 50%, which the user finds too low for this purpose, especially on early stages). Only the FR-024 level model uses 80%; the frontier model's material, gear and XP pacing keep their own win rate.

### Session 2026-10-30 (Phase B, plan review round 1)

- Q: The bolt (160 px/s for 1.5 s, 240 px) cannot reach a hero standing still at the Shaman's distance. What changes? → A: the bolt lives 3.0 s (480 px reach); speed and distances unchanged.
- Q: Adding a type to the random mix at its entry minute often delays its first appearance by 20–30 s; SC-001 says 06:00 ± 5 s. → A: guarantee it: the first regular stream spawn at or after a featured type's entry minute is that type (deterministic), then it joins the mix by weight.
- Q: A full set of the band's newest rarity at +8 takes tens of hours (about 106 Low scrolls for a common set); which reference sets the 2.5 s target? → A: a full 7-slot set of the band's newest rarity at **+0**.
- Q: When and for which hero must one basic hit kill a Swarmer? → A: drop that requirement; Swarmers stay fragile, and two basic hits are acceptable at higher stages.

### Session 2026-10-30 (Phase B gate)

- Q: On a band's first stage the newest rarity is only 10% of drops, yet enemy HP steps up there. Accept the step, or follow the drop share? → A: accept the step. Plan approved.

### Session 2026-10-30 (Phase C, T019–T024 review)

- Q: T023 raised `TIME_HP_DAMAGE_RISE` from ×3.518 to ×6.9, which also raises enemy damage (015 FR-007 had ×3.5 for both). Split HP and damage rises, keep one constant, or lower card values? → A: keep 6.9 for both HP and damage.
- Q: Boss 2 and boss 3 take about 86 s and 164 s for the band-geared hero (no cards) while boss 1 is about 45 s. → A: accept; tune in Phase D.
- Q: A mini-boss right after boss 1 can have more HP than the boss of the same minute. → A: keep the elite below the boss: a mini-boss never has more HP than the boss would have at the same stage, minute and difficulty (task T034).
- Q: With the clamp, every mini-boss has exactly the boss HP for that minute. Keep it, or make the mini-boss clearly weaker? → A: the mini-boss has 50% of the boss HP of the same stage and minute (normal-difficulty boss HP); this replaces the ×10 grunt rule for the elite (task T034, revised).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - New enemy types that play differently (Priority: P1)

The player meets enemies that do more than walk at the hero. Swarmers pour in as fast groups that die to one hit. A Shaman hangs back and lobs slow bolts the hero can sidestep. A Bomber runs in, stops close by, flashes, and explodes, so the hero must step out of the blast or kill it first. A Shieldbearer shrugs off arrows from the front until the hero gets round its side or closes in. A Splitter bursts into three small fast copies when it dies. Each type looks different enough (tint, size, shape) to be recognised at a glance in a crowd.

**Why this priority**: variety is the point of the feature; every other story either places these types in a stage or tunes them.

**Independent Test**: on a dev run, spawn each type with the dev panel and check its behaviour against the acceptance scenarios, with nothing else on the field.

**Acceptance Scenarios**:

1. **Given** a group of Swarmers, **When** they spawn, **Then** 8 to 12 arrive together from one edge, move faster than runners, and each is fragile: it has a quarter of a grunt's HP, (no hit target; clarification, plan review round 1).
2. **Given** a Shaman, **When** it nears the hero, **Then** it stops at about 260 px, and every 2.5 s fires one straight bolt at the hero's position at the moment of firing. The bolt moves at about 160 px/s, hurts only heroes, disappears after 3.0 s or on hitting the hero, and a hero who keeps moving sideways can avoid it.
3. **Given** a Shaman whose hero moves closer, **When** the distance falls well below 260 px, **Then** the Shaman backs away to keep its distance, but never faster than its move speed, and it can still be cornered.
4. **Given** a Bomber, **When** it gets within about 60 px of the hero, **Then** it stops and flashes for 0.8 s and then explodes; a hero inside 80 px of it takes the blast damage once, a hero outside takes none, and other enemies in the blast take no damage.
5. **Given** a flashing Bomber, **When** the hero kills it before the flash ends, **Then** it dies without exploding and gives its normal reward.
6. **Given** a Bomber that explodes, **Then** it is gone afterwards and gives no XP, gold or drops (it was not killed).
7. **Given** a Shieldbearer, **When** a projectile (an arrow or a projectile card weapon) hits it inside the 120° arc it is facing, **Then** the projectile is stopped and deals no damage; a hit from outside the arc, a sword swing, staff lightning, or area damage hurts it normally.
8. **Given** a Shieldbearer, **When** the hero circles it, **Then** it turns toward the hero slowly enough that a hero moving round it at normal speed can reach its side or back.
9. **Given** a Splitter, **When** it dies, **Then** 3 small, faster copies appear around its position with 30% of its maximum HP each; a copy that dies does not split again.
10. **Given** any new type, **When** it is on the field with grunts and runners, **Then** it can be told apart by its look alone.

---

### User Story 2 - Stages mix types by rule, entering by minute (Priority: P1)

Every stage from stage 3 on features a few special types on top of grunts, runners and brutes. A type's first stage introduces it late in the run (06:00), so it arrives as a surprise; on each later stage it comes one minute earlier, until it is part of the stage from 02:00. No stage throws every unlocked type at the player at once: at most 3 special types are featured, so each stage has its own character and tends to favour a class.

**Why this priority**: without placement the types never appear in normal play; the rule also carries the class-affinity goal of the vision.

**Independent Test**: unit-check the featured types and entry minutes for a table of stages; play stage 3 and stage 9 with the speed control and check when each featured type first appears.

**Acceptance Scenarios**:

1. **Given** stages 1 and 2, **Then** the regular stream holds only grunts, runners and brutes, and no special type appears in any event.
2. **Given** the debut stage of a type (Swarmer 3, Shaman 6, Bomber 9, Shieldbearer 13, Splitter 16), **Then** that type is featured on it and first appears at 06:00 of stage time.
3. **Given** a featured type on stage start + k, **Then** it enters at max(02:00, 06:00 − k minutes).
4. **Given** any stage, **Then** at most 3 special types are featured, and only types whose start stage has been reached.
5. **Given** a type not featured on a stage, **Then** it never appears on that stage, in the stream or in events.
6. **Given** the same stage and difficulty, **Then** the featured types and entry minutes are always the same; given the same run seed, the order and positions of spawns are the same.
7. **Given** a swarm, ring or rush event after a featured type's entry minute, **Then** the event's mix may include that type; before the entry minute it does not.

---

### User Story 3 - Fair rewards and unchanged server limits (Priority: P1)

Tough types are worth more than grunts, while a Splitter's copies cannot be farmed for extra loot. The player's gold, XP and drops from a run stay within the limits the server already computes from the stage schedule, so no honest run is ever capped or flagged because of the new types.

**Why this priority**: the server owns rewards (Principle II); a type that breaks the limits would cap or flag honest runs.

**Independent Test**: unit-check reward values and the split; run the server limit tests with a simulated run in which every regular enemy is a Splitter family, and check that the totals stay below every limit.

**Acceptance Scenarios**:

1. **Given** a kill, **Then** it gives: Swarmer 1 XP and 0 gold; Shaman and Bomber 3 XP and 4 gold; Shieldbearer and Splitter 5 XP and 6 gold (before the stage-time gold growth and the loadout's gold bonus, as for every type today).
2. **Given** a Splitter's death, **Then** the Splitter itself gives no XP, gold or drop roll; its XP and gold are divided evenly among its 3 copies, with any remainder going to the last copy spawned (5 XP → 1, 1, 3; 6 gold → 2, 2, 2).
3. **Given** a Splitter copy's death, **Then** it rolls every kind of drop at the Splitter's chance divided by 3, so a whole family has the same expected drops as one Splitter kill.
4. **Given** copies alive when a boss minute clears the field, **Then** they vanish with no reward, like every regular enemy today.
5. **Given** a run whose every regular enemy was a Splitter family, **Then** its reported kill gold and its drop claims stay within the server's existing limits for the stage time.
6. **Given** the server's run limits, **Then** their rules are unchanged by this feature: the gold limit moves only where a new type's gold value raises the "best gold value of the mix" it already uses, and the material limits follow the per-kill chances of the unchanged per-run material budget (a new mix spreads the same budget over different kills).

---

### User Story 4 - A combat balance that measures time to kill (Priority: P2)

The developer can see, for any stage and stage time, how long each class takes to kill each type, for three reference heroes: the base hero, a hero geared for the stage's band, and a hero with a typical in-run card build. The numbers are tuned so that a grunt at 00:00 takes about 2.5 s for a band-geared hero on the stage they farm (the base hero's time is reported), and so that the last minutes of a stage still press a hero with a typical card build.

**Why this priority**: the user's play-test note says the game feels easy, but it predates features 014 and 015; the measure must exist before tuning, and the final numbers come from Phase D on the phone.

**Independent Test**: unit tests compute the time-to-kill tables and assert the targets within their tolerance; the play-test report prints them.

**Acceptance Scenarios**:

1. **Given** the base hero (level 1, a common +0 class weapon, no passives, no cards), **Then** the mean over the three classes of the time to kill a stage-1 grunt at 00:00 is computed and shown in the play-test report (no target; clarification 2026-10-30, Phase B).
2. **Given** a hero geared for a stage's band (see FR-024), **Then** the mean time to kill that stage's grunt at 00:00 is 2.5 s ± 20%, on every stage from 1 to 50.
3. **Given** the reference stat-card build of each listed minute (FR-025), **Then** the mean time to kill a grunt at 06:00, 09:00 and 12:00 is at least the mean at 03:00, on every stage.
4. **Given** the time-to-kill measure, **Then** it uses each class's real attack rate (cooldown and attack speed), damage and crit expectation, not a hit count.
5. **Given** each new type, **Then** its time to kill is reported next to the grunt's, including the number of basic hits the reference hero needs for a Swarmer (reported, no target).

---

### User Story 5 - Fast testing on the phone (Priority: P2)

On a dev build the developer can spawn any type next to the hero in a chosen count, force a run's stream to a single type, and read live numbers that show whether combat feels right: time to kill by type, kills per minute, damage taken per minute, and how many enemy bolts are alive.

**Why this priority**: tuning happens on the phone in Phase D; without these tools each check needs a full run.

**Independent Test**: on a dev build, use each control once and see its effect; on a production build, check the controls and readouts are absent.

**Acceptance Scenarios**:

1. **Given** the dev panel, **When** the developer picks a type and a count of 1, 10 or 50, **Then** that many of the type spawn at the edge spawn points (as many as the enemy cap allows), with the stats of the current stage and stage time.
2. **Given** the feature override set to a type, **Then** every regular stream spawn and event enemy is of that type from then on, until it is cleared; setting it does not change the schedule's counts.
3. **Given** a dev run, **Then** DEV STATS shows the mean time to kill by type over the last 60 s, kills per minute, hero damage taken per minute, and the number of enemy bolts alive.
4. **Given** a production build, **Then** none of these controls or readouts exist.

---

### Edge Cases

- **Bolt pool full**: when 200 bolts are alive, a Shaman that is due to fire skips that shot and waits for its next one. It never stops working.
- **Bomber and the arena**: a Bomber flashing when a boss minute starts vanishes with the field and does not explode.
- **Bomber and death**: a hero who dies to a blast ends the run as a normal death.
- **Hero invulnerable (dev)**: blasts and bolts deal no damage, as other enemy damage does today.
- **Splitter at the cap**: when the enemy cap leaves room for fewer than 3 copies, only the copies that fit spawn. The reward is still split as if all 3 had spawned, so the lost copies' share is lost (the cap only lowers honest totals).
- **Splitter killed by area damage with its copies**: copies spawn after the hit that killed the parent and are not hit by that same hit.
- **Shieldbearer and piercing**: a piercing arrow stopped by the shield stops there and does not continue to enemies behind it.
- **Shieldbearer and knockback**: a sword hit from the front still knocks it back, as for other enemies.
- **Swarmer group and the cap**: a group that does not fully fit spawns what fits; the rest of the group is skipped, as for events today.
- **Resume**: a resumed run restores each enemy as its type with its saved HP. A Bomber in its flash restarts its approach. A Splitter copy stays a copy (it does not split). Bolts in flight are not saved.
- **Frozen or knocked-back enemies**: a frozen Shaman does not fire; a frozen Bomber's flash is paused; a frozen Shieldbearer does not turn.
- **Entry minute inside a boss quiet window or a boss fight**: the type enters as soon as regular spawning runs after its entry minute.
- **Stage 50 with all five unlocked**: still at most 3 featured.

## Requirements *(mandatory)*

### Functional Requirements

**Types and behaviour**

- **FR-001**: The game MUST have five new regular enemy types with their own behaviour: Swarmer, Shaman (the ranged caster; the roster's "Archer/Shaman"), Bomber, Shieldbearer and Splitter (with its Splitter copy). Grunt, runner and brute keep today's behaviour.
- **FR-002**: The stat-only `caster` archetype MUST be replaced by the Shaman. No stage-1-to-5 stream or event holds a Shaman or a caster.
- **FR-003**: Each type MUST have its own placeholder look (tint, size and/or shape), told apart from grunts, runners, brutes, mini-bosses and the other new types at phone size.
- **FR-004 (Swarmer)**: Swarmers MUST spawn in groups of 8 to 12 (the size drawn from the run's spawn stream) at one edge point, MUST move faster than runners and MUST have a quarter of a grunt's HP (FR-010). The number of hits is reported, not a target.
- **FR-005 (Shaman)**: A Shaman MUST keep about 260 px from the hero (approach when farther, back away when much closer, at its move speed), and MUST fire one bolt every 2.5 s while within range of the hero. The bolt flies straight at the hero's position at the moment of firing, at about 160 px/s. It hurts heroes only, deals the Shaman's damage once, and ends on hitting a hero or after 3.0 s.
- **FR-006 (Bomber)**: A Bomber MUST run at the hero, stop within about 60 px, flash for 0.8 s, then explode once. Every hero within 80 px at the moment of the blast takes the Bomber's blast damage. The blast never damages enemies. A Bomber has no swing and no contact damage. A Bomber killed before the blast does not explode and gives its reward; a Bomber that explodes gives no reward and is not a kill.
- **FR-007 (Shieldbearer)**: A Shieldbearer MUST face toward the hero, turning at a limited rate (about 90° per second). A projectile that hits it within ±60° of its facing MUST be stopped with no damage, including piercing projectiles. Melee hits, staff lightning, chain lightning and area damage MUST hurt it from any side.
- **FR-008 (Splitter)**: A Splitter's death MUST spawn 3 Splitter copies around its position, each with 30% of the Splitter's maximum HP and a higher move speed. Copies MUST NOT split. Copies spawned beyond the enemy cap are dropped.
- **FR-009**: Every new type MUST be affected by freeze, knockback, crowd separation and the boss-minute clear like today's regular enemies, with the behaviour pauses listed in Edge Cases.

**Stats**

- **FR-010**: Each new type MUST have base stats on the same scale as today's archetypes, grown by the same stage and stage-time rules. The starting values are:

  | Type | HP (stage 1, 00:00) | Damage | Move speed | Mass | XP | Gold |
  |---|---|---|---|---|---|---|
  | Swarmer | 22 | 3 | 160 | 1 | 1 | 0 |
  | Shaman | 147 | 10 (per bolt) | 65 | 1 | 3 | 4 |
  | Bomber | 117 | 30 (blast) | 110 | 1 | 3 | 4 |
  | Shieldbearer | 367 | 12 | 50 | 3 | 5 | 6 |
  | Splitter | 293 | 10 | 60 | 2 | 5 | 6 |
  | Splitter copy | 30% of the Splitter | 5 | 100 | 1 | split | split |

  These values are tuned in Phase D on the phone; the requirement is that they live in the shared rules and that User Story 4's checks hold.

**Placement**

- **FR-011**: Each special type MUST have a start stage: Swarmer 3, Shaman 6, Bomber 9, Shieldbearer 13, Splitter 16.
- **FR-012**: A stage MUST feature at most 3 special types, decided by a pure rule from the stage number only (not the seed or the difficulty):
  - when 3 or fewer special types are unlocked, all of them are featured;
  - otherwise the type whose start stage equals the stage number (if any) takes one slot, and the remaining slots go to the other unlocked types, listed in start-stage order, taken in order (wrapping round) from index `stageNumber mod (number of those types)`. Neighbouring stages therefore differ and every unlocked type keeps returning. Class leaning (vision 4.4a) comes from which types meet on a stage; feature 017's types make it stronger.
- **FR-013**: A featured type MUST enter the regular stream at `max(2, 6 − (stage − startStage))` minutes of stage time, and MUST NOT appear before that minute in the stream or in events. The first regular stream spawn at or after that minute MUST be that type (types sharing an entry minute take the following spawns in start-stage order); after it the type spawns by its weight.
- **FR-014**: After its entry minute a featured type MUST have a weight in the stream's mix, and swarm, ring and rush events whose mix is drawn from the stream MAY include it. A Swarmer draw in the stream spawns a whole group, and the group consumes as many scheduled spawns as its size, so the schedule's counts (and the server's kill limit) stay the same.
- **FR-015**: All placement rules MUST be pure and shared with the server, and every random choice (type picks, group sizes, positions) MUST come from the run's seeded streams (Principle IX).

**Rewards and server limits**

- **FR-016**: Rewards MUST follow FR-010's XP and gold columns, with today's stage-time gold growth and the loadout's gold bonus applied as for every type.
- **FR-017**: A Splitter's own death MUST give no XP, gold or drop roll. Its XP and gold MUST be divided evenly between its 3 copies, with the remainder on the last copy spawned. Each copy MUST roll every drop (gear, scrolls, stones, purity, any material) at the Splitter's chance divided by 3.
- **FR-018**: The server's end-report and claim limits MUST stay valid with no change to their rules: kills, gold and drops of any honest run with the new types MUST fall within them. A unit test MUST check a worst-case run (every regular enemy is the highest-reward type, and every Splitter's copies all die) against the limits.
- **FR-019**: A Bomber that explodes and copies dropped by the cap MUST NOT count as kills.

**Performance**

- **FR-020**: Enemy bolts MUST come from a fixed pool of 200, created once; a Shaman with no free bolt skips its shot.
- **FR-021**: The new behaviours MUST NOT allocate memory per frame, and a field of 3,000 enemies with every new type present MUST hold the frame rate measured for 015 on the user's phone (checked in Phase D with the DEV STATS timings).

**Combat balance**

- **FR-022**: A pure balance model MUST compute the time to kill in seconds for each class, type, stage and stage time, from the class's attack damage, attack rate (cooldown and attack speed) and crit expectation.
- **FR-023**: The balance model MUST report the base hero's (level 1, a common +0 class weapon, no passives, no cards) time to kill a stage-1 grunt at 00:00 (mean of the three classes). It is not a target: the band-geared hero of FR-024 leads the tuning (clarification 2026-10-30, Phase B).
- **FR-024**: A hero geared for a stage's band MUST kill that stage's grunt at 00:00 in 2.5 s ± 20% (mean of the three classes), on every stage. The band-geared hero is: a full 7-slot set of the band's newest rarity at +0 (clarification, plan review round 1); the hero level the pacing (frontier) model gives a player on first reaching that stage (hours on the earlier stages × hero XP per hour, where the hours on a stage are the expected time to its first win at an 80% win rate); and all of that level's passive points (one per level) spent on the class's damage passives in a fixed order per class. The check therefore depends on the pacing model; a change to the pacing model reruns it.
- **FR-025**: The balance rules MUST hold a hand-written reference table of the stat cards (attack, attack speed, crit chance, crit damage) a hero typically holds at 03:00, 06:00, 09:00 and 12:00. Applied to the basic attack only, the mean time to kill a grunt at each listed minute MUST be at least the mean at 03:00, on every stage, so the last minutes do not get easier as the build grows. Weapon skill cards are not modelled; their effect is judged in play through DEV STATS (FR-029).
- **FR-026**: The tuning MAY change enemy base HP, the stage-time rise and card values, but MUST keep the per-stage growth rules of 013/014 unless the balance checks need otherwise; any change MUST be shown in the play-test report.

**Dev tools (DEV only, Principle VI)**

- **FR-027**: The dev panel MUST let the developer spawn a chosen type (any regular type, new or old) in a count of 1, 10 or 50 at the edge spawn points, with the current stage-time stats, up to the cap.
- **FR-028**: The dev panel MUST have a feature override that forces every stream and event spawn to one chosen type, and a way to clear it. The override changes only the type, never the schedule's counts.
- **FR-029**: DEV STATS MUST show the mean time to kill by type over the last 60 s of stage time, kills per minute, hero damage taken per minute, and enemy bolts alive.
- **FR-030**: Dev tools work only on dev runs, which the server already treats as unlimited. A production build MUST NOT contain them.

**Persistence**

- **FR-031**: The resume snapshot MUST save each enemy's type (including whether it is a Splitter copy). A snapshot from before this feature MAY be discarded (no player-state migration; the user is the only player).

### Key Entities

- **Enemy type**: a regular enemy kind with base stats (HP, damage, speed, mass, XP, gold), a start stage, a behaviour and a placeholder look. Grunt, runner, brute and the five new types; the Splitter copy is a type spawned only by a Splitter.
- **Featured set**: the special types of one stage (at most 3), each with its entry minute; a pure function of the stage number.
- **Enemy bolt**: a pooled projectile fired by a Shaman, with a position, a direction, a speed, a damage value and a life time; it hits heroes only.
- **Reward share**: the part of a Splitter's XP, gold and drop chance that one copy carries.
- **Reference hero**: a hero configuration used by the balance model: base hero, band-geared hero of a stage, or the typical card build of a minute.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On each debut stage (3, 6, 9, 13, 16), the newly unlocked type appears for the first time at 06:00 ± 5 s of stage time, and stages 1 and 2 never show a special type.
- **SC-002**: In a play-test, the user can tell each of the five types apart in a crowd at phone size without help.
- **SC-003**: A hero moving sideways at normal speed avoids at least 9 of 10 Shaman bolts fired from 260 px; a hero who steps out of a Bomber's flash at normal speed avoids the blast.
- **SC-004**: The balance model's tables meet FR-024 and FR-025 on stages 1, 10, 20, 30, 40 and 50 for every class mean, and report FR-023.
- **SC-005**: No honest run, including the simulated worst case of FR-018, is capped or flagged by the server because of the new types.
- **SC-006**: A 3,000-enemy field with every new type present holds the 015 frame rate on the user's phone, and an enemy-bolt count at the pool size causes no visible hitch.
- **SC-007**: After the Phase D play-test the user reports that stage 1 no longer feels "one hit for everything" and that the final minutes of a stage are harder than the first.
- **SC-008**: With the dev panel, the user can check any type's behaviour within 30 s of starting a dev run.

## Assumptions

- The type is called **Shaman** in the game; it replaces the stat-only caster. The stationary healer of the roster is called **Totem** (feature 017), so the two names do not clash. "Archer" stays a hero class name only.
- The staff attack is instant lightning, not a travelling projectile, so the Shieldbearer's front block stops the Archer's arrows and projectile card weapons but not the Mage's staff. The Shieldbearer therefore favours Warrior and Mage over Archer.
- Bombers and Shamans have no melee swing; their damage is the blast and the bolt. Swarmers, Shieldbearers, Splitters and copies hurt the hero by touch and swing as regular enemies do today.
- The mini-boss stays an elite; elite versions of the new types are a later feature.
- Hard difficulty uses the same featured types and entry minutes as normal, with today's denser schedule.
- Bolts and blasts count as enemy damage for the invulnerable dev switch, like touch and swing damage (they deal raw damage; no enemy damage is reduced by defence today).
- The existing balance check of feature 014 (hits to kill) is replaced by the time-to-kill model; its 3 / 6 hit targets are superseded by FR-024 (FR-023 is a report).
- The server's limit functions are shared rules (`@/data`), so a new type's gold value reaches them through the stream's mix with no server code change.
- Player data may be wiped; a resume snapshot from before this feature is discarded.
- Weapon skill cards (and their Mega forms) are not changed or modelled here; the user will redo and retune them in a separate later feature.
- Focus targeting, the Totem, Charger, Summoner, Blinker and Frost wraith are feature 017.
