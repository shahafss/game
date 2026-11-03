# Feature Specification: Timed Stages (Survivor.io-style)

**Feature Branch**: `015-timed-stages` (created by the user from `dev`)

**Created**: 2026-10-28

**Status**: Draft

**Input**: User description: "Survivor.io-style timed stages (feature 015). Replace waves with one stage timer, continuous time-scheduled spawning, three boss fights in a closing arena, a rule-generated timeline of timed events, a squeezable crowd, and HUD changes." Full agreed scope: memory note `project_next_feature_015_survivorio.md` (2026-10-28): stage timer from 00:00, 15 min per stage (longer stages after 20 open), nonstop spawning with no wave banners, bosses at 05:00 / 10:00 / 15:00 in a walled arena (regular enemies vanish with no gold or XP, timer paused), hard mode = one stronger boss, a rule-generated timeline with rush / ring / swarm burst / mini-boss events, a squeezable crowd with one spacing constant, a full-width XP bar, a timer badge with boss warning, kill and gold counters, XP gems in 3 colours that keep homing, an enemy cap above 500 set from a phone stress test with pools sized to match. The spec covers the server end report and limits, per-minute pacing, material and hero XP models, the resume snapshot, the dev jump-to-time tool and the E2E specs that use waves. Data may be wiped; no migrations. New enemy types are feature 016.

## Clarifications

### Session 2026-10-28

- Q: Do stages after 20 get longer than 15:00? → A: A: 15:00 on every stage; difficulty comes from enemy strength, density and events. The length stays a single rule so it can grow later.
- Q: With the length fixed by the timer, what makes hard harder for regular enemies? → A: A: a denser crowd: about 2.5× normal's spawn rate (up to the enemy cap) with the same per-enemy strength as normal; materials stay 1.5× per run, which is now also 1.5× per hour because hard runs are the same length.
- Q: What does a mini-boss chest hold? → A: A: a small chest: less gold and fewer diamonds than a boss chest, a chance of one material (inside the material budget), and gear at today's 5% elite chance. Boss chests are unchanged.
- Q: Should difficulty rise by the same amount from 00:00 to 15:00 on every stage? → A: A: yes, the same rise on every stage: enemy HP and damage about ×3.5 from 00:00 to 15:00 (today's stage-1 first-to-last-wave rise), on top of the per-stage growth. Today's longer ramps on later stages (up to ×57) are dropped.
- Q (spec gate): How many regular enemies does the resume snapshot keep? → A: Up to 2,000 (the nearest first), measured in the Phase D stress test: if saving a full crowd every 3 s causes a visible hitch on the user's phone, the limit is lowered to the largest count that does not.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A timed stage with nonstop enemies and three boss fights (Priority: P1)

The player starts a stage. A timer at the top counts up from 00:00. Enemies stream in without pause from the start and keep getting denser and stronger as the minutes pass; there is no "Wave 3" banner, no break, and no waiting for the screen to clear. Shortly before 05:00 the timer warns that a boss is coming. At 05:00 the timer stops, every regular enemy on the field disappears, and a wall closes into an arena around the hero with the boss inside. The player fights the boss alone; when it dies it leaves a chest, the wall comes down, the timer resumes and enemies stream in again. The same happens at 10:00, and at 15:00 the final boss appears. Beating the final boss wins the stage.

**Why this priority**: it is the core loop the user asked for after playing Survivor.io; every other story builds on the timer and the boss phases.

**Independent Test**: play stage 1 (or use the dev jump-to-time tool) and check: the timer runs from 00:00, enemies spawn without a break, at 05:00 the regular enemies vanish and an arena forms with one boss, the timer stands still during the fight, and resumes after the kill; a victory comes only after the 15:00 boss dies.

**Acceptance Scenarios**:

1. **Given** a new run, **When** it starts, **Then** the timer shows 00:00 and counts up in whole seconds, and enemies start spawning within the first seconds without any wave banner.
2. **Given** a run at 03:30, **When** the screen has no enemies left, **Then** new enemies keep arriving on the schedule; nothing waits for the field to clear.
3. **Given** a run at 04:59, **When** the timer reaches 05:00, **Then** the timer pauses, every regular enemy (including elites and mini-bosses) disappears without giving gold, XP, kills or drops, an arena wall closes around the hero's position and one boss appears inside it.
4. **Given** a boss fight, **When** the hero tries to leave the arena, **Then** the wall stops the hero; no regular enemy spawns while the fight lasts.
5. **Given** XP gems and gold already on the ground when a boss fight starts, **Then** they are still collected (gems keep homing to the hero, also through the wall).
6. **Given** a boss fight, **When** the boss dies, **Then** it drops a chest, the wall disappears, the timer resumes from 05:00 (or 10:00) and regular spawning continues where the schedule left off.
7. **Given** the 15:00 boss, **When** it dies, **Then** the run is a victory once the chest is collected (today's end-of-run collection), and the next stage unlocks.
8. **Given** a hero who dies at any time, including during a boss fight, **Then** the run ends as a death with the time survived.
9. **Given** hard difficulty, **Then** each boss minute brings exactly one boss, stronger (more HP and damage) than the normal-mode boss of the same stage, and never several bosses.

---

### User Story 2 - The server accepts and rewards time-based runs (Priority: P1)

When a run ends, the game reports the stage time survived and the number of bosses killed instead of the waves survived. The server checks that report and every mid-run claim against limits computed from the stage's time schedule, and grants hero XP, gold and materials per minute played, tuned so a player progresses at about the same pace per hour of play as today even though a stage 1 run grows from about 4 minutes to 15.

**Why this priority**: without it no timed run can be rewarded or unlock a stage; it is the server half of Story 1 (Principle II: the server grants rewards within limits it computes from the stage and the time played).

**Independent Test**: end runs through the API with honest and inflated reports (time beyond the wall time, victory with 2 bosses, gold above the limit, a chest claim before 05:00) and check what the server grants, caps or refuses; check the pacing model tests for XP and materials per hour.

**Acceptance Scenarios**:

1. **Given** a run that reports 15:00 of stage time and 3 bosses killed as a victory, after at least 15 minutes of wall time, **Then** the server records a victory, unlocks the next stage and doubles the hero XP (today's victory rule).
2. **Given** a victory report with 2 bosses killed, or with less than the stage length, **Then** the server turns it into a death and records a review flag.
3. **Given** a report whose stage time is longer than the time since the server started the run (plus a small tolerance), **Then** the time is cut back to what the wall time allows and a review flag is written.
4. **Given** a report whose kill gold exceeds the most gold the schedule allows up to the granted time, **Then** the gold is cut to the limit (with the loadout's gold bonus) and flagged.
5. **Given** a chest claim whose stage time is before the first boss or the first mini-boss, **Then** the server refuses it; a chest claim count above the bosses and mini-bosses scheduled by that time is refused.
6. **Given** two runs on stage 1 that end at 07:30 and 15:00, **Then** the hero XP of each is proportional to its minutes of stage time (the victory doubling aside), and XP per hour of play is the same on every stage.
7. **Given** the per-minute pacing model, **Then** the time anchors of features 012/013/014 still hold within ±10%: the first Low scroll in about 45 minutes of frontier play, hero level 10 in about 40 minutes, level 50 in about 60 hours.

---

### User Story 3 - Timed events break up the stream (Priority: P2)

At set moments the stage throws something different at the player: a rush (a wall of fast enemies charging in from one side), a ring (a circle of enemies closing in around the hero), a swarm burst (a sudden dense cluster), and every one or two minutes a mini-boss, a big elite that leaves a chest when it dies. Which events a stage has, how often and how strong, comes from a rule on the stage number, so later stages have more and harder events without anyone writing each stage by hand.

**Why this priority**: events are what make a 15-minute stage feel varied instead of a flat stream; they depend on Story 1's timer.

**Independent Test**: generate the timeline of stages 1, 20 and 50 and check event types, times and strength against the rule; play stage 1 with the dev jump tool to each event and see it happen.

**Acceptance Scenarios**:

1. **Given** the same stage and difficulty, **Then** every run has the same timeline (same events at the same times); only positions and directions vary with the run's seed.
2. **Given** stage 1, **Then** its timeline has a mini-boss every 1–2 minutes and at least one rush, one ring and one swarm burst before 15:00; no event starts during a boss fight or in the 20 seconds before a boss minute.
3. **Given** stage 30 compared with stage 1, **Then** its events are more frequent or larger (more enemies per event) by the rule.
4. **Given** a ring event, **Then** the enemies appear on a circle around the hero and walk inward, leaving the hero a way out only by fighting through.
5. **Given** a rush event, **Then** a line of fast enemies enters from one side of the screen and crosses the field toward the hero.
6. **Given** a mini-boss, **When** it dies, **Then** it drops a chest whose contents follow FR-022, and the mini-boss counts as one kill.
7. **Given** a mini-boss still alive when a boss minute arrives, **Then** it vanishes like any other regular enemy, with no chest.

---

### User Story 4 - A big, squeezable crowd (Priority: P2)

Many more enemies can be on screen at once than today's 500. They no longer stack into one blob on the same spot: each keeps a little personal space, so the crowd looks like a crowd, but they can still be squeezed together, so the player can still gather a mass of enemies and wipe it with a special (Void Blink, Cleave). Fast enemies slip around slow ones instead of queuing behind them, and heavy ones (bosses, brutes) shove light ones aside.

**Why this priority**: it is what makes the stream feel like Survivor.io, but the timer works without it.

**Independent Test**: spawn a full crowd with the dev tools on the user's phone, read the frame rate on the performance overlay, then gather enemies around a standing hero and check they fill a squeezed group that a Void Blink hits almost entirely.

**Acceptance Scenarios**:

1. **Given** many grunts chasing a standing hero, **Then** they settle around the hero with a gap of about the spacing constant between bodies, not all on one point and not as a rigid ring of full bodies.
2. **Given** the spacing constant at 0, **Then** enemies overlap freely as today; at 1 they keep full body distance.
3. **Given** a runner behind a group of grunts, **Then** it moves around them and reaches the hero sooner than the grunts in front of it.
4. **Given** a brute or boss walking into grunts, **Then** the grunts are pushed aside and the brute or boss is barely slowed.
5. **Given** the chosen enemy cap reached, **Then** no more enemies spawn until some die, and the game stays at the frame-rate target of SC-004.
6. **Given** a crowd killed at once by a special, **Then** every killed enemy's XP reaches the hero (no gem is lost because the gem pool is full).

---

### User Story 5 - A Survivor.io-style HUD (Priority: P2)

At the top of the screen a full-width XP bar shows the hero's run level and fills as gems are collected; when it fills it flashes and the existing level-up choice appears. Below it, where the wave badge was, the stage timer counts up, with a warning a few seconds before each boss minute. Counters show the kills and the gold earned this run. XP gems come in three colours by value, green for small, blue for medium and gold for large, so the player can see which gems are worth more.

**Why this priority**: it tells the player what is going on; it depends on Story 1 for the timer and kills.

**Independent Test**: start a run, kill enemies and check the kill and gold counters and the XP bar; let the XP bar fill and see the flash before the level-up choice; jump to 04:50 and see the boss warning.

**Acceptance Scenarios**:

1. **Given** a run, **Then** the XP bar spans the full width at the top and shows the current run level.
2. **Given** the XP bar filling, **Then** it flashes once and then the level-up choice opens as today.
3. **Given** 10 seconds before a boss minute, **Then** the timer badge shows a boss warning until the fight starts.
4. **Given** a kill, **Then** the kill counter increases within 0.1 s plus one frame; vanished enemies never count.
5. **Given** gold from a kill, **Then** the gold counter shows the run's kill gold (the same value later reported to the server).
6. **Given** a grunt, a brute and a mini-boss killed, **Then** their gems show in green, blue and gold (FR-031), and all gems still fly to the hero on their own.

---

### User Story 6 - Resume a timed run, and the developer's jump-to-time (Priority: P2)

A player who reloads or loses the connection mid-run resumes at the same stage time, in the same phase: if a boss fight was on, the arena is back around the same spot with the boss at its saved HP. The kill count, gold, XP, level, loot and the timeline's progress come back. A developer can jump a dev run to any stage time (for example 04:50, just before the first boss) to test events and bosses.

**Why this priority**: resume is a shipped promise (feature 007, boss-resume fix); the jump tool makes this feature testable by hand and in E2E.

**Independent Test**: seed a resumable run in the middle of a boss fight (rewritten `boss-resume.cy.ts`), reload, resume, and check the timer, the arena and the boss HP; in a dev run, jump to 04:50 and see the boss at 05:00.

**Acceptance Scenarios**:

1. **Given** a run saved at 07:12 outside a boss fight, **When** it resumes, **Then** the timer shows 07:12, the kills and gold counters show their saved values, and spawning continues from the schedule at 07:12 (events already fired do not fire again).
2. **Given** a run saved during the 10:00 boss fight with the boss at 40% HP, **When** it resumes, **Then** the arena wall stands at the saved centre, the boss has its saved HP, no regular enemy is present and the timer shows `BOSS 2/3` with the stage clock held at 10:00 (paused).
3. **Given** a run saved with many enemies alive, **Then** the saved snapshot stays within the size limit of FR-040 whatever the number of enemies.
4. **Given** a dev build, **When** the developer jumps to 04:50, **Then** the timer shows 04:50, the schedule continues from there and the boss arrives at 05:00; earlier bosses skipped by a jump are treated as killed only for the timer, not for claims; killing the 15:00 boss still ends the dev run as a victory with the real boss kill count.
5. **Given** a production build, **Then** the jump tool does not exist.
6. **Given** a dev build on the phone, **When** the developer sets speed ×4 and turns on Invulnerable, **Then** a full stage, with its stream, events and three bosses, plays in about 4 minutes and ends in a victory; **Next boss** at 02:00 jumps to 04:50 (FR-047a).

---

### Edge Cases

- The hero dies in the same frame the boss dies: the death wins (as today); the chest is not granted unless it was collected.
- The final boss dies but the hero dies before collecting the chest: the run is still a victory (the boss kill decides, as today's VictoryCollector), and uncollected loot follows today's end-of-run rule.
- A level-up choice or the pause menu is open at a boss minute: the timer is already paused, so the boss phase starts when play resumes.
- The arena would close partly off the map edge: the arena centre is moved inside the map so the whole arena fits.
- A gear drop or chest lies outside the arena when the wall closes: it stays there and can be picked up after the wall drops.
- The enemy cap is full when an event fires: the event spawns what fits; the rest is skipped, not queued (server limits are maxima, so fewer spawns are always within them).
- The gem pool is full: the new gem's XP is added to an existing gem (or straight to the hero), never lost.
- A mini-boss and a boss minute overlap: the timeline never schedules a mini-boss in the last 20 s before a boss minute; one still alive at the boss minute vanishes with no chest (Story 3, scenario 7).
- Surrender: reported like a death with the time survived; surrender XP rules unchanged.
- A run resumed after the server's run expiry: unchanged (feature 007 rules).
- A run started before this feature (old snapshot with waves): data may be wiped; an old snapshot is discarded, not converted.

## Requirements *(mandatory)*

### Functional Requirements

**A. Stage timer and stage length**

- **FR-001**: Every stage MUST be played against one stage timer that counts up from 00:00. Waves are removed as a player-visible concept (no wave number, no wave banner, no break between waves, no `run:wave-changed`/`run:wave-break` events).
- **FR-002**: The stage length is **15:00 of stage time on every stage** (1–50). It is one rule of the stage number, so later stages can be made longer without other changes; the boss minutes follow it (FR-010).
- **FR-003**: Stage time runs only while the run is in play: it stops during boss fights, the pause menu, the level-up choice and any disconnect pause.
- **FR-004**: The stage list and stage card show the stage length (for example "15:00") instead of the wave count; the player's best progress, today "Best: Wave N", becomes the best stage time survived (same scope as today's `highestWave`).

**B. Spawn schedule**

- **FR-005**: Regular enemies MUST spawn continuously on a schedule of stage time: a spawn rate and an enemy mix for each moment of the stage, from the start of the run to the stage length. Spawning never waits for the field to clear.
- **FR-006**: The schedule MUST be a pure rule of the stage number and the difficulty (the same for every run of that stage and difficulty), shared by the game and the server. Randomness in where enemies appear comes from the run's seed (Principle IX).
- **FR-007**: Enemy strength (HP, damage, speed) MUST grow with stage time inside a stage, replacing the per-wave growth. The rise inside a stage is the **same on every stage**: HP and damage go up about ×3.5 from 00:00 to 15:00 (today's stage-1 rise over its 10 waves; speed rises by today's stage-1 speed ramp), on top of the per-stage growth. At 00:00 an enemy is as strong as today's wave 1 of that stage, so feature 014's balance targets (3 hits at stage 1 start, 6 at stage 20 start) still hold.
- **FR-008**: The schedule's enemy mix keeps today's archetype order (grunts first, then runners, brutes, casters) by stage time instead of by wave, and today's start stages per type. The regular "elite every 5th wave" is removed; elites appear only as mini-bosses (FR-020).
- **FR-009**: Kill gold grows with stage time instead of by wave, with the same growth on every stage (today's stage-1 first-to-last-wave growth, about ×2 from 00:00 to 15:00), matching FR-007.

**C. Boss fights**

- **FR-010**: Each stage has boss minutes at 05:00, 10:00 and 15:00 (on longer stages: at one third, two thirds and the end of the stage length, per FR-002). The last one is the final boss.
- **FR-011**: When stage time reaches a boss minute: the timer pauses, every regular enemy, elite and mini-boss is removed with no gold, XP, kill count, drop or chest; enemy projectiles are cleared; an arena wall closes around the hero's current position (moved inward if needed so it fits on the map) and one boss spawns inside, away from the hero.
- **FR-012**: During a boss fight no regular enemy spawns, no timeline event fires, and the hero cannot pass the arena wall. XP gems, gold and loot already on the ground keep their usual pickup behaviour (gems keep homing through the wall).
- **FR-013**: When the boss dies it drops a chest (today's boss chest rules), the wall is removed and stage time resumes from the boss minute; the schedule continues from that time.
- **FR-014**: A victory MUST require the stage length reached and all 3 bosses killed. The final boss's death ends the run as a victory through today's end-of-run collection.
- **FR-015**: Normal and hard bring exactly one boss per boss minute. On hard the boss is stronger than the normal boss of the same stage (more HP and damage; the multipliers are set in the plan and tuned in play-test). The "up to 5 bosses" hard rule and the 2–3 bosses on late stages are removed.
- **FR-016**: Boss strength grows from the first to the final boss of a stage (default: by the stage-time growth of FR-007).
- **FR-017**: Hard difficulty for regular enemies is a **denser crowd**: about 2.5× normal's spawn rate at every stage time (event sizes scale the same way), limited by the enemy cap, with the same per-enemy strength as normal. Today's 5× quantity and 0.4× interval rules are removed. Hard keeps 1.5× the material budget per run (now also 1.5× per hour, since hard runs are the same length).

**D. Timeline events**

- **FR-018**: Each stage MUST have a timeline of timed events generated by a pure rule from the stage number and difficulty (which event types, how often, how many enemies), not hand-authored per stage. The timeline is the same for every run of a stage and difficulty.
- **FR-019**: Event types in this feature: **rush** (a line of fast enemies entering from one side and crossing toward the hero), **ring** (enemies placed on a circle around the hero, walking inward), **swarm burst** (a sudden dense cluster near the edge of the screen) and **mini-boss** (FR-020). The timeline format MUST allow more event types to be added later (feature 016 brings new enemy types through it).
- **FR-020**: A mini-boss (an elite, larger and stronger than regular enemies, the visual of today's elite) appears every 1–2 minutes of stage time on every stage, at times set by the rule; never during a boss fight or in the 20 s before a boss minute.
- **FR-021**: No event fires during a boss fight or in the 20 s before a boss minute. Event enemies count toward the enemy cap like any other enemy.
- **FR-022**: A mini-boss drops a **small chest** when it dies: less gold and fewer diamonds than a boss chest of the same stage, a chance of one material (counted inside the material budget, FR-044), and a gear item at today's elite chance (5%, times hard's stage factor as today; stage-based rarity of feature 013). It is decided on the server from the run's seed like other claims, and it replaces today's elite gear drop. Boss chests are unchanged apart from FR-045.
- **FR-023**: Later stages MUST have more or stronger events by the rule (more enemies per event, shorter gaps or new event types unlocking by stage), shown in a table in the plan for stages 1, 10, 20, 30, 40, 50.

**E. Crowd and capacity**

- **FR-024**: Enemies MUST keep a soft personal space from each other, controlled by one spacing constant (0 = overlap as today, 1 = full body distance). The shipped value is chosen in play-test within 0.25–0.5; it is a single named constant.
- **FR-025**: The separation MUST be soft: a dense group can be pushed tighter than the spacing (for example by enemies behind), so gathering enemies for an area special stays strong (SC-006).
- **FR-026**: Faster enemies MUST steer around slower ones in their way, and heavier enemies (bosses, brutes, mini-bosses) push lighter ones more than they are pushed.
- **FR-027**: The separation MUST cost a bounded amount per frame regardless of crowd density (each enemy compares itself only with nearby enemies, on a spatial grid), with no per-frame allocations (Principle V). The per-enemy neighbour work is capped (each enemy considers at most a fixed number of nearest neighbours), so a packed crowd costs about the same per frame as a spread-out one (Phase D, 2026-10-29: a packed 3,000 crowd dropped the frame rate).
- **FR-027a**: An enemy that is blocked (another enemy is between it and the hero, inside its personal space and roughly in its path) MUST stop walking towards the hero and hold its place, so a crowd settles in rings around the hero instead of pressing inward. When the way opens (an enemy ahead dies or moves), it walks on and fills the gap. Separation pushes still apply to a holding enemy. Decided from the code alone each frame, with no global slot bookkeeping. (Phase D, 2026-10-29: switched off with `HOLD_ENABLED = false` by the user's decision, because back rows froze after the hero moved; the bounded cost of FR-027 already keeps a packed crowd cheap. Kept in the code for a later retune.)
- **FR-028**: The enemy cap MUST be raised above 500 and set to the largest value at which the user's phone holds the SC-004 frame rate with separation on, in a stress test run in Phase D. A cap always exists. (Phase D, 2026-10-29: 1,500 held 60 fps, so the user raised it to 3,000 for the next play-test.)
- **FR-029**: The XP gem pool and the projectile pool MUST be sized for the chosen enemy cap. When the gem pool is full, a new gem's XP MUST still reach the hero (merged into an existing gem or granted directly); XP is never silently dropped.

**F. HUD and gems**

- **FR-030**: The HUD MUST show a full-width XP bar at the top with the run level; when it fills, it flashes once, then the existing level-up choice opens.
- **FR-031**: The wave badge becomes the stage timer (mm:ss). From 10 s before each boss minute until the fight starts it shows a boss warning; during the fight it shows that a boss fight is on.
- **FR-032**: The HUD MUST show a kill counter and a gold counter for the run. Kills count every enemy the hero kills (regular, event, mini-boss, boss), never a vanished enemy. Phaser counts kills and sends kills and gold to Vue at most 10 times a second. Kills are display only and in the resume snapshot; the server does not receive or check them.
- **FR-033**: XP gems MUST show one of three colours by their XP value: green (small), blue (medium) and gold (large). Each enemy type has its own XP value (default: grunt and runner green, brute and caster blue, mini-boss and boss gold; thresholds in the plan). Gems keep homing to the hero as today.
- **FR-034**: The run result screen shows the time survived and the kills instead of the waves survived.

**G. Server: end report, claims and limits**

- **FR-035**: The end report MUST carry the stage time survived (ms) and the bosses killed instead of `survivedWaves`. The server's limits MUST be computed from the shared schedule and timeline (the same rules the game plays with): stage time at most the wall time since the server started the run plus a tolerance; at most the stage length; bosses killed at most the boss minutes reached.
- **FR-036**: A victory is accepted only if the stage time is at least the stage length and the bosses killed equal the stage's boss count (3). Otherwise it is turned into a death and flagged (today's review-flag rules).
- **FR-037**: The kill gold limit MUST be the most gold the schedule, the timeline and the bosses can give up to the granted stage time, times the loadout's gold bonus and today's tolerance.
- **FR-038**: Every claim MUST carry the stage time it happened at instead of a wave. Gear and material claims are limited by the kills the schedule allows up to that time; elite (mini-boss) and chest claims by the mini-bosses and bosses scheduled up to that time; a claim later than the ended run's stage time is refused.
- **FR-039**: `waveCountForStage`, the wave definitions, wave-based limits (`minMsToReachWave`, `bossesUpToWave`, ...) and the player's `highestWave` field are removed or replaced by their time-based versions; nothing wave-based is left in the shared rules, the API types or the server.

**H. Resume snapshot**

- **FR-040**: The resume snapshot MUST drop `currentWave` and `spawnedThisWave` and add: stage time, the phase (playing or boss fight 1/2/3), the arena centre during a boss fight, bosses killed, the kill count and the timeline progress (which events already fired). The boss's HP is restored exactly. Regular enemies are saved up to a fixed maximum, the nearest to the hero first. The maximum is set in the Phase D stress test on the user's phone (together with FR-028): it is 2,000 (every enemy at a cap up to 2,000; the nearest 2,000 at a higher cap) unless saving a full crowd causes a visible hitch, in which case it is lowered to the largest count that does not. Bosses and mini-bosses are always saved.
- **FR-041**: A resumed run MUST continue the schedule and the timeline from the saved stage time, without repeating events that already fired.
- **FR-042**: An older snapshot (with waves) is discarded, not converted; existing data may be wiped (no migrations).

**I. Pacing and rewards**

- **FR-043**: Hero XP MUST be granted per minute of stage time survived (a victory doubles it, as today), with the same rate on every stage, retuned so feature 014's anchors still hold (level 10 in about 40 min, level 25 in about 12 h, level 50 in about 60 h of frontier play). The replay XP factor of feature 014 is unchanged.
- **FR-044**: The material budget (scrolls, stones, Purity Stones) MUST be expressed per minute of stage time instead of per wave and retuned so features 012/013's pacing anchors hold per hour of play (first Low scroll in about 45 minutes, the per-stage curve, the hard multiplier). Boss and mini-boss chests are part of the budget.
- **FR-045**: Chest contents that grow by wave today (gold, diamonds, gear chance) MUST grow by stage time (or boss index) instead, keeping today's range from the first to the last boss chest of a stage.
- **FR-046**: Gear drop chances and stage-based rarity (feature 013) are unchanged per kill; the gear scarcity rule that reads the wave tables is recomputed from the schedule.

**J. Developer tools and tests**

- **FR-047**: A dev-only command MUST jump a running dev run to a given stage time (for example 04:50). Bosses skipped by the jump count for the timer only, not as kills or chests. A dev run that jumped past a boss still wins when the 15:00 boss dies, and it reports the real boss kill count; the server's victory rule (all 3 bosses killed) applies to non-dev runs only (plan decision 1, approved 2026-10-28). It is gated behind `import.meta.env.DEV` and the server's dev flag, like the other dev commands.
- **FR-047a**: In a dev build, the in-run HUD MUST show a touch-friendly dev controls panel (next to the existing DEV STATS panel) so a full stage can be play-tested on the phone without 15 minutes of real play (user request, 2026-10-28). It holds:
  - **+1:00**: jumps forward one minute of stage time (FR-047 rules apply to any boss skipped).
  - **Next boss**: jumps to 10 s before the next boss (the start of the boss warning). Disabled when that point is already passed or no boss is left.
  - **Speed ×1 / ×2 / ×4**: runs the whole simulation faster (stage clock, spawns, events, movement, attacks, cooldowns, physics, pickups). Real-time things stay real time: the 3 s heartbeat save and the run's real elapsed time sent to the server. Each run starts at ×1.
  - **Invulnerable**: turns on the existing `cmd:debug-invulnerable` for the run.
  - Both jump buttons are disabled during a boss fight and while the game is paused. The panel does not exist in a production build. Dev runs skip the server's duration rule (FR-047), so a faster clock is accepted.
- **FR-048**: The E2E specs that use waves MUST be updated: `boss-resume.cy.ts` rewritten to resume in a boss fight by stage time and phase; the wave fields in `multi-device.cy.ts` (claim body), `hero-leveling.cy.ts` (XP for a short surrender) and `run-loot.cy.ts` (developer chest) moved to stage time.
- **FR-049**: Unit tests that encode wave behaviour are rewritten for time in the same task that changes the behaviour, with the reason stated (Principle III); none are deleted to pass.

### Key Entities

- **Stage length**: the stage time needed to win a stage (15:00 on every stage, per the Clarifications and FR-002). Derived from the stage number.
- **Spawn schedule**: for a stage and difficulty, the spawn rate, enemy mix and enemy strength at each stage time. Pure, shared by game and server.
- **Timeline**: for a stage and difficulty, the ordered list of timed events (type, start time, size, strength), plus the boss minutes. Pure, shared by game and server.
- **Timeline event**: one rush, ring, swarm burst or mini-boss at a stage time, with its enemy count and strength; extensible with new types.
- **Boss phase**: the state of a boss fight: which boss (1–3), arena centre and radius, boss HP.
- **Run end report**: outcome, stage time survived (ms), bosses killed, kill gold.
- **Run claim**: kind, index, stage time (replaces wave).
- **Resume snapshot**: as today without waves, plus stage time, phase, arena centre, bosses killed, kills, timeline progress; at most a fixed number of regular enemies.
- **XP gem**: value and colour tier (green / blue / gold).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A full stage 1 victory takes 15:00 of stage time plus the three boss fights; no screen in the run mentions waves.
- **SC-002**: In a 15-minute stage, at least 95% of the stage time has enemies on screen (no empty breaks), and the player meets at least 7 mini-bosses and 3 other events.
- **SC-003**: Every server limit test passes with the time-based rules: an honest run is never capped, and each inflated report or claim in Story 2's scenarios is capped or refused.
- **SC-004**: With the chosen enemy cap reached and separation on, the user's phone keeps at least 55 fps on average over 30 s (target 60), measured on the performance overlay in the Phase D stress test.
- **SC-005**: With the shipped spacing value, at least 40 grunts gathered around a hero who stands still for 5 s are all within the Void Blink radius (200 px) of the hero.
- **SC-006**: No XP is lost: in a test that fills the gem pool, the XP the hero receives equals the sum of the killed enemies' XP values.
- **SC-007**: The pacing tests show hero XP and materials per hour of frontier play within ±10% of today's anchors (FR-043, FR-044) on stages 1, 10, 20, 30, 40 and 50.
- **SC-008**: A run resumed in the middle of a boss fight shows the same stage time, phase, arena position and boss HP as when it was saved (rewritten `boss-resume.cy.ts` passes).
- **SC-009**: The user, in the Phase D play-test, judges the stage flow (stream, events, bosses, crowd) as clearly closer to Survivor.io than the wave version.

## Assumptions

- The user is the only player and data may be wiped (user decision 2026-10-23): no migration of runs, snapshots or `highestWave`; old snapshots are discarded.
- Pacing keeps today's per-hour anchors rather than today's per-run rewards: a 15-minute stage 1 run gives about four times what a 3.7-minute run gives today.
- The stage timer pauses with the existing pause reasons (menu, level-up, disconnect); a boss fight is one more reason for stage time not to advance.
- The arena is a circle (radius set in the plan, about one screen height) centred on the hero's position when the boss minute arrives.
- Enemy projectiles, if any exist when a boss fight starts, are removed with the enemies.
- Enemies that fall far behind the hero follow today's behaviour (the plan may recycle far-away enemies closer if the stream thins out; not required).
- Kills are not reported to the server and are not used for rewards or limits.
- The combat balance targets of feature 014 are kept at 00:00 of each stage; the feel of a 15-minute ramp is judged in the Phase D play-test, and numbers are retuned there if needed.
- There is no dev "jump to wave" tool today (tests seed a snapshot with `currentWave`); FR-047 adds a jump-to-time command and the tests seed snapshots by stage time.
- Feature 016 (new enemy types: swarmer, archer, bomber, ...) enters through the timeline of this feature and is out of scope here.
