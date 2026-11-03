# Feature Specification: 50 Stages with Stage-Based Gear Rarity

**Feature Branch**: `013-stages-gear-rarity` (the user creates the branch; agents do not change git state)

**Created**: 2026-10-23

**Status**: Draft

**Input**: User description: "Feature 013: 50 stages with stage-based gear rarity. Expand the game from 5 stages to 50 and make gear rarity depend on the stage, so high rarities are scarce early and earned on later stages, in step with feature 012's scroll rank odds." (full description, agreed in the design session of 2026-10-23, summarised in the Context below and turned into requirements)

Context: roadmap step 3 ("Single-player depth", `docs/vision.md` §8). Today there are 5 stages with 10, 15, 20, 25 and 30 waves, which differ only in wave count and background; all stages share one wave table, so stage 5's first 25 waves are stage 4's. A boss comes every 10 waves; a boss wave holds only the boss (on hard: 5 bosses). Gear rarity ignores the stage: regular kills drop a common item at 1%, elites drop uncommon (60%) or rare (40%) at 5%, and boss chests (2 or 3 items) roll rarity from the wave number, up to about 7% legendary at wave 30. On hard the same per-kill chances apply to 5 times the enemies.

The problem, measured in the design session: a full stage-5 run drops about 38 items, and at 22 s per wave a player finds a legendary about every 30 minutes on stage 5 and about every hour on stage 1. Rarity multiplies an item's stats by 1.0 / 1.25 / 1.6 / 2.1 / 3.0 and each upgrade level adds 10%, so a +0 legendary (3.0×) beats a +15 common (2.5×). Upgrading lower rarities is then pointless, and legendaries are worth nothing to chase or (later) trade. Feature 012 tuned scroll pacing for "the rarity that is common at the player's frontier", and its scroll rank odds already move toward higher ranks on later stages; gear rarity must move with them.

## Clarifications

### Session 2026-10-23 (design session before Phase A)

- Q: Which drops change? → A: All three gear sources follow the stage: regular kills, elites and boss chests. Drop chances (1% regular, 5% elite) and chest item counts stay; only the rarity changes (FR-008).
- Q: A rarity curve on the stage number, or hand-made tables per stage? → A: A curve with the same shape as 012's scroll rank odds, fitted to scarcity targets per stage. *(Superseded on 2026-10-25 by rarity bands, FR-009.)*
- Q: More stages now? → A: Yes, 50, generated from a formula. Stages 1–10 have 10 waves and each further block of 10 stages adds 5 waves. Bosses come only on round waves; boss waves also have regular enemies; late stages have more than one boss (FR-001 to FR-005). The user rejected an extra boss on a stage's last wave.
- Q: What makes a stage harder than the one before when all stages share one wave table? → A: Per-stage scaling of enemy strength, count and speed (FR-006). New enemy types are a separate feature (014); this feature only adds the table that says from which stage each type appears (FR-007).
- Q: Hard difficulty? → A: Hard gives 1.5 times a normal run's gear per run, at the same rarity, and at most 5 bosses per boss wave (FR-011, FR-005).
- Q: Should the below-frontier factor also lower rarity? → A: No. Rarity follows the stage played; the factor stays on materials only (FR-012).
- Q: Pacing, now that stage 5 has 10 waves? → A: The material budget becomes per wave played, with two anchors (first Low scroll on stage 1, and 012's stage-5 pacing) and pacing checks at three reference frontiers (FR-013 to FR-015).
- Q: Existing data? → A: Items keep their rarity, level and options. The developer is the only player and all player data may be erased, so no migration is needed (FR-019).

### Session 2026-10-25 (Phase B gate: answers to the plan review)

- Q: Hard gave more than 1.5× a normal run's gear on short stages, because each of hard's 5 bosses dropped a 2–3 item chest. → A: A boss chest now holds exactly **one gear item of rare, epic or legendary rarity**, plus gold and diamonds as today. Its rarity odds move with the stage: stage 1 rare 92% / epic 7.5% / legendary 0.5%, levelling toward rare 80% / epic 18% / legendary 2%. Hard's gear chance per kill is then set per stage so a full hard run gives 1.5× a normal run's gear (FR-011). *(The chest contents and the rarity curve were superseded by the second round below; the hard rule stands.)*
- Q: Scarcity targets as "one rare every N hours"? → A: No. The rule is a percentage rule per source and stage (now the bands of FR-010), and every drop is pure chance: nothing arrives on a schedule, dry spells and bursts both happen. Hours per item are reported as information only, never as targets (FR-010, SC-002).
- Q: Should the pacing model keep 22 s per wave on every stage? → A: No. Wave length grows with the stage up to a cap: 22 s on stage 1, +0.2 s per stage, 30 s from stage 41. In the game, what grows between stages is difficulty (enemy count, strength, speed), not wave length: a wave's spawning takes about as long on every stage. A later feature reworks stages, levels and waves in depth (FR-006, FR-013, FR-014).
- Q: The server does not limit a chest claim's index, so a modified client could pick the chest roll it likes. → A: Close it in this feature (FR-017).

### Session 2026-10-25 (Phase B gate, second round: gear progression)

- Q: With one rare-or-better item in every boss chest, a rare dropped about every 6 minutes and a full epic set took about 20 hours of play, so upgrading common, uncommon or rare gear was pointless. How should gear progress? → A: Gear progresses **by tier, in order**: a player first completes a full common set (one item in each of the 7 slots, any class), then finds the first uncommon, and so on. Drop odds MUST NOT depend on the player's equipped or owned items. This is done with **rarity bands by stage**: each rarity has an entry stage (uncommon 8, rare 15, epic 30, legendary 41 as a small chase) and never drops below it (FR-008 to FR-010).
- Q: What should the boss chest hold? → A: Gear only by chance (about 1 chest in 4 at the first boss wave, more on later boss waves); when it does, one item of the stage's newest tier (or, from stage 41, rarely a legendary). Gold, diamonds and materials always (FR-008, FR-010).
- Q: How long should a player keep their gear? → A: An item at +15 MUST be stronger than an item of the next tier at +8, so a new tier only pays off once it is upgraded too; the legendary stat multiplier goes from 3.0 to 2.85 to make this hold at every step, with a margin against stat rounding (FR-021). How long a player stays in a band is set by stage difficulty, tuned in Phase D toward "a player leaves a band when that tier's gear is around +8 to +10" (SC-007).

### Session 2026-10-26 (Phase B gate, third round)

- Q: Elites reach 100% of the newest tier near a band's end (stage 13, stages 26–29), the same as a chest. Keep "chest strictly rarer than elite"? → A: No: a chest's item is **at least as rare** as an elite's on average, ties allowed (FR-008, SC-002).
- Q: The browser tests drop a chest with a developer-only command (a "dev chest") to check that chest items spill correctly; with the gear chance, that chest is usually empty. → A: Add a test-only switch, and make sure neither it nor dev chests can ever reach a real player or be used to cheat (FR-022).
- Q: At most 500 enemies can be alive at once, on every device; today a spawn beyond that is thrown away and never drops anything. → A: No enemy is ever thrown away: it waits and spawns as soon as there is room. One limit for all devices, starting at 500; Phase D checks whether phones handle more (FR-006, SC-007).
- Q: Passive points and hero XP per hour change with the shorter stages. → A: Unchanged in this feature. The next feature reworks them (1 passive point per hero level-up, points per hero, an XP curve that grows with the level, less XP on replays) together with chest items that drop with options. Out of scope here.

### Session 2026-10-26 (Phase D gate: user play-test)

- Q: Runs feel too easy: the hero can run through enemies without getting hurt (regular enemies hurt only during their axe-swing frames), a level 5 archer with common gear cleared 10 waves of stage 20, and the hero aims at bosses first. Where do the combat changes go? → A: Into this feature (FR-023, FR-024); the per-stage scaling retune (SC-007) is judged after them.
- Q: How does touching an enemy hurt the hero? → A: Touching any enemy or boss deals that enemy's damage, then the hero cannot be hurt by touch again for a short window (0.4 s, today's boss-contact window, so no damage source gets weaker); the axe swing still hits as today (FR-023).
- Q: The axe swing should also be faster: how much? → A: 2×: the swing loop goes from 1 s to 0.5 s, so the first hit lands 0.15 s after a swing starts and each enemy can hit once per 0.5 s (FR-023).
- Q: Should aiming at the nearest target include bosses with no exceptions? → A: Yes: every auto-aimed attack aims at the closest living enemy or boss at that moment; bosses get no priority (FR-024).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Gear rarity follows the stage (Priority: P1)

A player progresses through gear tiers in order. On stages 1–7 every drop is common, so the player completes a common set and upgrades it. From stage 8 uncommon items start to drop and become more frequent stage by stage; rare starts at stage 15, epic at stage 30, and from stage 41 a legendary is a rare find. A boss chest sometimes holds an item of the stage's newest tier, always with gold, diamonds and materials. A new tier at +0 is weaker than the upgraded gear the player wears, so upgrading stays worth it: an item at +15 beats the next tier at +8.

**Why this priority**: this is the reason for the feature: today high rarities flood in from stage 1 and make upgrades and the chase meaningless.

**Independent Test**: check the rarity odds of every source on every stage against FR-010 (no rarity below its entry stage, sums, order between sources, movement with the stage), and report the hours per item of each tier and per full set as information; play a stage-1 run and check that every drop, chests included, is common.

**Acceptance Scenarios**:

1. **Given** a normal run on any of stages 1–7, **When** enemies, elites and bosses drop gear, **Then** every item is common.
2. **Given** a run on stage N, **When** any source drops an item, **Then** its rarity is one whose entry stage is at most N (uncommon 8, rare 15, epic 30, legendary 41), so the next tier never appears before the player reaches its band.
3. **Given** the same seed and draw on stage N and stage N+1, **When** a source drops an item, **Then** the stage-N+1 item is at least as rare.
4. **Given** a boss chest, **When** it is opened, **Then** it holds gold, diamonds and its materials, and with the chest's gear chance one item of the stage's newest tier (from stage 41 sometimes a legendary); a chest on a later boss wave of the run has at least the gear chance of an earlier one.
5. **Given** an item of tier T at +15 and an item of tier T+1 of the same base at +8, **When** their stats are compared, **Then** the +15 item is stronger, for every pair of neighbouring tiers.

---

### User Story 2 - Fifty stages to climb (Priority: P1)

A player climbs from stage 1 to stage 50. Each stage unlocks when the previous one is cleared. Stages 1–10 are short (10 waves); every 10 stages the runs get 5 waves longer, up to 30 waves on stages 41–50. Each stage is harder than the one before: enemies are tougher, more numerous and a little faster.

**Why this priority**: rarity by stage needs stages to climb; with 5 stages the curve would barely move.

**Independent Test**: open the stage selection and check 50 stages with names, wave counts and lock state; clear a stage and check the next one unlocks; compare enemy stats and counts of the same wave on stage N and stage N+1.

**Acceptance Scenarios**:

1. **Given** a new player, **When** they open the stage selection, **Then** they see stages 1 to 50; stage 1 is unlocked and every other stage is locked.
2. **Given** a player who clears stage N (wins the run), **When** the run ends, **Then** stage N+1 is unlocked; reaching a wave without clearing the stage unlocks nothing.
3. **Given** stages 1–10, 11–20, 21–30, 31–40 and 41–50, **When** a player starts a run, **Then** the run has 10, 15, 20, 25 or 30 waves respectively.
4. **Given** the same wave number on stage N and stage N+1, **When** it spawns, **Then** stage N+1's enemies have more HP and damage (before rounding; after rounding at least as much), there are at least as many of them, and they are at least as fast (within the caps of FR-006).
5. **Given** stage names, **When** the list is shown, **Then** each stage has a theme name and background from the 5 existing themes, with a tier number (for example "Cursed Crypt II").

---

### User Story 3 - Boss waves with company (Priority: P2)

On every round wave (10, 20, 30) a boss fight happens, and regular enemies keep coming during it. On later stages the last boss wave has two bosses (from stage 21) or three (from stage 41). Each boss drops its own chest.

**Why this priority**: makes boss waves part of the stage's difficulty curve; needed for the late stages, but stages are playable without it.

**Independent Test**: play or simulate a boss wave on stages 1, 21 and 41 and count bosses, regular enemies and chests.

**Acceptance Scenarios**:

1. **Given** wave 10 of any stage, **When** it starts, **Then** one boss spawns together with about half of a regular wave's enemies at that wave.
2. **Given** a 15-wave stage (11–20), **When** the run reaches wave 15, **Then** wave 15 is a regular wave (no boss); the stage's only boss wave is wave 10.
3. **Given** stage 21 or later, **When** the stage's last boss wave starts, **Then** it has 2 bosses (stages 21–40) or 3 bosses (stages 41–50); earlier boss waves in that run have 1 boss.
4. **Given** a boss wave with several bosses, **When** each boss dies, **Then** each drops its own chest, and the wave ends only when all its bosses and enemies are dead (as a wave ends today).
5. **Given** hard difficulty, **When** a boss wave starts, **Then** it has 5 bosses at most.

---

### User Story 4 - Upgrade pacing that holds across 50 stages (Priority: P2)

A player who plays about an hour a day at their frontier upgrades the rarity band's newest tier there at a steady pace: a common item at the stage-5 frontier to +10 in about 9 days and +15 in about 75; a rare item at the stage-20 frontier to +15 in about 89 days; an epic at the stage-50 frontier to +15 in about 75 days. A new player finds the first Low scroll within about 45 minutes. Moving to a longer stage never makes materials per hour drop.

**Why this priority**: keeps 012's pacing intent valid now that stage lengths change; the simulation guards later retunes.

**Independent Test**: the pacing simulation (as in 012's SC-006) at the three reference frontiers, plus a check of materials per hour on stages 10 and 11, 20 and 21, 30 and 31, 40 and 41.

**Acceptance Scenarios**:

1. **Given** the pacing simulation at the FR-014 wave length (22 s on stage 1, +0.2 s per stage, capped at 30 s), 50% wins on the frontier and 1 hour a day, **When** it runs for the stage-5, stage-20 and stage-50 frontiers, **Then** each result is within ±15% of its target (FR-014).
2. **Given** stage 10 and stage 11 (10 and 15 waves), **When** materials per hour are compared at full factor, **Then** stage 11 gives at least as many as stage 10; the same holds at stages 20/21, 30/31 and 40/41.
3. **Given** a new player on stage 1, **When** they play, **Then** their first Low scroll arrives after about 45 minutes on average.

---

### Edge Cases

- A stage whose wave count is not a multiple of 10 (15 or 25 waves) ends on a regular wave; clearing it means clearing its last wave.
- A boss wave on hard with 2 or 3 normal-difficulty bosses still has at most 5 bosses; a 1-boss wave on hard has 5, as today.
- An enemy count multiplier that would pass ×2.5 stays at ×2.5; a speed multiplier that would pass +20% stays at +20%.
- Hard's gear chance per kill becomes lower than normal's (so a hard run gives 1.5× a normal run's items, chests included, not 5×); a hard player sees fewer drops per kill than on normal, but more per run. Hard's 5 bosses per boss wave each drop a chest with the same gear chance.
- Pure chance: a player can open several boss chests in a row without gear, or get two legendaries close together; nothing in the rules evens this out. Order between tiers comes only from the entry stages, never from what the player owns.
- A player replaying a lower stage gets that stage's tiers only (for example only common on stage 3), whatever they already own.
- A chest claim whose index is higher than the number of bosses the run could have killed by that wave is refused, even if the wave has a boss.
- A player whose frontier is stage 50 replaying stage 1 gets stage-1 rarity and the materials floor of 10% (012's factor); rarity is not reduced further.
- Stage 50 is the last stage: clearing it unlocks nothing new.
- An unknown or out-of-range stage id is refused by the server at run start, as today.
- A wave bigger than the alive limit (late stages, hard) spawns in turns: enemies beyond the limit wait for room; none is lost, so every one can drop its loot.
- Two chests from bosses of the same wave are distinct claims: each is granted once, and the server refuses more chests in a wave than that wave has bosses.

## Requirements *(mandatory)*

### Functional Requirements

**Stages**

- **FR-001**: The game MUST have 50 stages, produced by one rule on the stage number rather than a hand-written list. Each stage takes its name and background from the 5 existing themes in order (Cursed Crypt, Ashen Forest, Sunken Citadel, Volcanic Wastes, Abyssal Throne) with a tier numeral for repeats (stage 6 = "Cursed Crypt II", stage 11 = "Cursed Crypt III", …); stages 1–5 keep today's names. Each stage has a short description.
- **FR-002**: Wave count by stage: 10 waves on stages 1–10, 15 on 11–20, 20 on 21–30, 25 on 31–40, 30 on 41–50.
- **FR-003**: Stage 1 is unlocked from the start. Every other stage MUST unlock when the player clears (wins) the stage before it. The old unlock conditions based on the highest wave reached are removed. Unlocking stays server-decided, from the server-checked run result.
- **FR-004**: Boss waves MUST be exactly the round waves (10, 20, 30) within a stage's wave count. A stage's last wave is a boss wave only when it is a round wave (no extra boss on waves 15 or 25). Elite waves keep today's rule (every 5th wave that is not a boss wave).
- **FR-005**: A boss wave MUST be a regular wave of about half the enemy count of a regular wave at that wave number (with the stage's scaling), plus its bosses. Bosses per boss wave on normal: 1 on stages 1–20; on stages 21–40, 2 on the stage's last boss wave and 1 on earlier ones; on stages 41–50, 3 on the last boss wave and 1 on earlier ones. On hard the boss count is multiplied as today (×5) but MUST NOT exceed 5 per wave. Every boss drops its own chest.
- **FR-006**: Enemies MUST get stronger per stage, on top of today's per-wave growth inside a run (HP and damage ×1.15 per wave, speed ×1.05 per wave, unchanged). Starting values, to be tuned by timed runs in Phase D: HP and damage ×1.06 per stage above stage 1; enemy count +4% per stage, capped at ×2.5; move speed +0.5% per stage, capped at +20%. Boss stats follow the same per-stage HP, damage and speed scaling. What grows between stages is difficulty, not wave length: a wave's spawning MUST take about as long on every stage (the spawn interval shrinks as the enemy count grows, with a floor). The longer clearing time of tougher waves is modelled by FR-014's wave length. No enemy of a wave MAY ever be skipped: when the limit of enemies alive at once (500, the same on every device) is reached, the next enemy waits and spawns as soon as one dies, and the wave ends only when all its enemies have spawned and died. Phase D checks whether phones handle a higher limit (SC-007).
- **FR-007**: A table MUST say from which stage each enemy type can appear (inside a stage, types still enter by wave as today). This feature fills it with today's types so their behaviour stays as it is; feature 014 adds new types to it.

**Gear rarity**

- **FR-008**: Gear rarity MUST depend only on the stage played (and the source), for all three sources: regular kills, elites and boss chests. It MUST NOT depend on the player's equipped or owned items. Today's drop chances (1% per regular kill, 5% per elite on normal) stay the same. A boss chest MUST always hold gold and diamonds (today's amounts) and its materials (FR-013), and holds **at most one** gear item, by the chest gear chance of FR-010. On every stage the sources keep their order: an elite's drop is on average at least as rare as a regular kill's, and a chest's item at least as rare as an elite's (ties allowed, for example where elites already drop only the newest tier). A chest on a later boss wave of a run MUST have at least the gear chance of an earlier one (today's bonus for later bosses, in this form).
- **FR-009**: Each rarity MUST have an **entry stage**: common 1, uncommon 8, rare 15, epic 30, legendary 41. No source drops a rarity on a stage below its entry stage. Between two entry stages (a **band**), regular kills and elites drop the band's two tiers (the newest tier and the one below); the newest tier's share grows linearly from 10% on the band's first stage to 90% on its last stage (stage 50 for the epic band, and held at 90% beyond). The odds hold for any stage number (stages beyond 50 later) and always sum to 1, and for the same draw a higher stage never gives a lower rarity.
- **FR-010**: The rarity rules per source (percent per dropped item):

  | Source | Stages 1–7 | From stage 8 (bands) | Legendary (stage 41 → 50, held beyond) |
  |---|---|---|---|
  | Regular kill | common 100% | newest tier: band share (10% → 90%), rest the tier below | none |
  | Elite | common 100% | newest tier: band share + 30 points (at most 100%), rest the tier below | 0.05% → 0.2% |
  | Boss chest | common | the stage's newest tier | 0.5% → 2% |

  The boss chest's **gear chance** is 25% on the run's first boss wave and +25 points per later boss wave (50% on wave 20, 75% on wave 30). Every drop is an independent draw from the run's seed; nothing guarantees a rarity after a time or a number of drops. The plan reports, as information, the items per hour of each tier and the hours to a full 7-slot set of the newest tier at stages 1, 8, 15, 20, 30, 41 and 50.
- **FR-011**: On hard, the gear chance per kill MUST be scaled per stage so that a full hard run gives on average 1.5 times the gear items of a full normal run on the same stage, boss chests included (the same factor 012 uses for materials). The factor is derived from the stage's normal and hard wave tables and the chest gear chance (about 0.27× on stage 1 to about 0.29× on stages 41–50), not hand-set. Rarity on hard uses the same odds as normal on that stage.
- **FR-012**: The below-frontier factor (012, FR-005c) MUST stay on materials only. Gear rarity and gear drop chances follow only the stage played (and the difficulty).

**Material pacing (changes 012)**

- **FR-013**: The material budget (scrolls, Enhancement Stones, Purity Stones) MUST be defined per wave played: a per-wave budget on a stage curve, times the stage's wave count, for a full run. Per-kill chances are still derived from the budget and the stage's wave table (now including the regular enemies on boss waves and every boss chest), and boss chests stay part of the budget. Hard keeps 1.5 times the budget per run; the below-frontier factor and the scroll rank odds stay as in 012. At full factor, materials per hour MUST NOT drop when a player moves from a stage to the next one (in particular 10→11, 20→21, 30→31, 40→41).
- **FR-014**: The budget curve MUST be fitted to two anchors: (a) a new player's first Low scroll arrives after about 45 minutes of stage-1 play on average; (b) at the stage-5 frontier a common item reaches +10 in about 9 days and +15 in about 75 days (012's FR-005d target, unchanged), with 50% wins on the frontier and 1 hour of play a day. The pacing model's wave length grows with the stage: 22 s on stage 1, +0.2 s per stage, capped at 30 s (from stage 41).
- **FR-015**: The pacing simulation MUST check three reference frontiers, each with the band's newest tier there (FR-009) and that rarity's scroll rank: stage 5, a common item with Low scrolls (+10 ≈ 9 days, +15 ≈ 75 days); stage 20, a rare item with Medium scrolls (+15 ≈ 89 days); stage 50, an epic item with High scrolls (+15 ≈ 75 days). A legendary item with Highest scrolls at stage 50 (about 150 days to +15) is reported as information, not a target.

**Determinism and server**

- **FR-016**: Every gear drop and chest MUST still be decided by the server from the run's seed with the same shared rules the game uses, so the game and the server agree. An elite drop still draws rarity, then base; a regular kill draws its new rarity number after the base, so regular and elite bases are unchanged for the same seed. A boss chest always draws its gear chance, then a base and a rarity (used only on a gear hit), then gold, diamonds and materials in today's order, so its number of draws does not depend on the hit; because it no longer draws an item count or extra items, its gold, diamonds and materials for a given seed may differ from before (accepted: player data may be erased, FR-019). Each extra boss chest in a wave is its own claim, rolled from the run's seed and the chest's index like any chest.
- **FR-017**: The server's plausibility limits MUST follow the new structure: stage wave counts, the per-stage enemy count scaling, regular enemies on boss waves, several bosses (and chests) per boss wave, and the hard gear chance. The server MUST refuse more chests in a wave than that wave has bosses, and MUST refuse a chest claim whose index is at least the number of bosses in the run's waves up to and including the claim's wave (the chest index counts boss deaths in order, so a higher index cannot be real).
- **FR-018**: The stage selection MUST show all 50 stages usably on a phone in portrait: each stage's name, wave count, lock state and the below-frontier factor (as 012 shows it today); the player's highest unlocked stage is easy to reach without scrolling through all locked stages.

**Data and documents**

- **FR-019**: Items already owned keep their rarity, level, options and stats; nothing is re-rolled (an existing legendary keeps the stats it was made with under FR-021's old multiplier). No migration of player state is needed: the developer is the only player, and all player data (accounts, heroes, items, runs, unlocked stages) MAY be erased when this feature ships.
- **FR-020**: `docs/vision.md` MUST be updated: §3 and §4.4 (50 stages, wave and boss structure, per-stage scaling, rarity bands), §4.2 (the pacing anchors and reference frontiers), §4.3 if the stone budget wording changes with FR-013, the rarity multipliers wherever the document names them (FR-021), and the decision log.
- **FR-021**: An item of tier T at +15 MUST be stronger than an item of tier T+1 with the same base at +8, for every pair of neighbouring tiers (by the stat multipliers; after the 0.01 rounding of stats, a few tiny stats such as critChance 0.04 can tie, never reverse). The legendary stat multiplier changes from 3.0 to 2.85 (common 1.0, uncommon 1.25, rare 1.6, epic 2.1 unchanged); with +10% per level, tier T+1 then passes tier T's +15 at about +9 to +11 (common → uncommon ties at +10).
- **FR-022**: The browser tests need a chest that always holds gear. A **test-only switch** MUST give this: in a development test run only, a chest opened in a wave without a boss (which only the developer chest command can create) always holds gear. Neither the switch nor developer chests MAY ever be available to a real player or usable to cheat: the developer commands MUST NOT exist in the production game build, the production server MUST refuse development test runs and MUST NOT offer its development routes, and the server MUST refuse, in any normal run, a chest in a wave without a boss (FR-017), so a modified game client gains nothing.

- **FR-023**: Touching an enemy MUST hurt the hero. When the hero's body overlaps a living regular enemy, elite or boss, the hero takes that enemy's damage (with the stage and wave scaling), then cannot take touch damage again for 0.4 s (one touch window shared by enemies and bosses; 0.4 s is today's boss-contact window, so boss touch is not weakened). Frozen enemies and the victory collection deal no touch damage, as today. The regular enemies' axe-swing hit keeps its own rule (frames 3–6 of the swing, once per swing, its own cooldown) but the swing is twice as fast: the swing loop takes 0.5 s instead of 1 s. The hero never takes less damage than before this change; in the frame a swing lands while the bodies overlap, both hits apply.
- **FR-024**: Every auto-aimed attack (the basic attack's projectile and lightning strategies and the weapons from skill cards) MUST aim at the closest living enemy or boss in range at the moment it fires. Bosses and elites get no priority over closer enemies. Attacks that are not aimed at a target (melee cleave in the facing direction, areas, the Mage's blink) are unchanged.

### Key Entities

- **Stage**: number 1–50, theme (name and background), tier, wave count, unlock rule (previous stage cleared), boss count per boss wave, per-stage enemy scaling (strength, count, speed).
- **Wave**: number, enemy count and mix, elite flag, boss count (0 for regular waves); on boss waves, regular enemies plus bosses.
- **Enemy type start table**: for each enemy type, the first stage it can appear on.
- **Rarity bands**: an entry stage per rarity; per stage the newest tier and its share; per source the rule that turns them into odds (kills, elites, chests), plus the legendary share from stage 41 and the chest gear chance per boss wave.
- **Material budget**: per-wave budget per material kind on a stage curve; per-kill chances derived from it and the stage's waves.
- **Boss chest claim**: one per boss, identified within its wave, granted once.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The stage selection lists 50 stages; a fresh player can unlock stage N+1 only by clearing stage N; wave counts are 10/15/20/25/30 by block of 10 stages.
- **SC-002**: For every source and every stage 1–50 (and stages beyond, for later), the rarity odds follow FR-009/FR-010: no rarity below its entry stage, sum to 1, never below 0, regular ≤ elite ≤ chest on average (ties allowed), the same draw never gives a lower rarity on a higher stage, and a later boss wave's chest gear chance is at least an earlier one's. Items per hour per tier and hours to a full 7-slot set of the newest tier are reported, not asserted. For every neighbouring tier pair, +15 of the lower tier beats +8 of the higher (FR-021).
- **SC-003**: The pacing simulation (FR-014's wave length) gives, within ±15%: stage 5 common +10 ≈ 9 days and +15 ≈ 75 days; stage 20 rare +15 ≈ 89 days; stage 50 epic +15 ≈ 75 days; and a first Low scroll on stage 1 after about 45 minutes (±15%).
- **SC-004**: At full factor, materials per hour on stage N+1 are at least those on stage N for every N from 1 to 49.
- **SC-005**: For the same seed, every regular kill's and elite's item base is identical before and after this feature; boss chests draw their gear chance, base and rarity, then gold, diamonds and materials in today's order, with a fixed number of draws whether or not the gear chance hits; existing golden-value tests change only in values this feature changes on purpose (with the reason stated).
- **SC-006**: A full hard run gives on average 1.5 times the gear items of a full normal run on the same stage, chests included (±10% in simulation, every stage 1–50), and no boss wave has more than 5 bosses. A chest claim with an index above the run's possible boss deaths is refused.
- **SC-008**: In play, the hero loses HP when walking through a group of enemies, at most once per 0.4 s from touch; with a boss and a regular enemy in range, auto-aimed attacks hit whichever is closer.
- **SC-007**: Timed by the user in Phase D after FR-023 and FR-024 (including whether phones keep a good frame rate with 500 enemies alive, and whether the limit can rise): stage 1, 10, 11 and 20 runs are playable and each feels harder than the one before; the per-stage scaling values are retuned if not, toward a player leaving a rarity band when that tier's gear is around +8 to +10.

## Assumptions

- Run length for pacing: 22 s per wave on stage 1 (the user's 012 measurement), growing 0.2 s per stage to a 30 s cap (user, 2026-10-25), 50% wins on the frontier, 1 hour of play a day; the lost-run model of 012's pacing test is reused.
- Gold, diamond and hero XP rules are unchanged (they scale with the wave, not the stage). Shorter stages 2–5 lower gold per hour on stage 5 (roughly from 166,000 to 27,000 per hour of wins) and diamonds from bosses about by half; both stay far from limiting upgrades, so scrolls remain the pacing bottleneck. This is accepted, not tuned in this feature.
- Normal (non-boss) chests and dev chests follow the boss chest rule (gear chance, then one item of the stage's newest tier); the plan confirms what sources exist.
- The per-stage scaling values of FR-006 are starting points; Phase D timing may retune them without changing this spec.
- Stage-based class affinity, new enemy types and behaviours (feature 014), a daily replay limit, and leaderboards for the new stages are out of scope. Passive points and hero XP keep today's rules here; chest items with drop options, 1 passive point per hero level-up, per-hero points and a rising hero XP curve are the next feature.
- The constitution needs no change: no new stamina-like system, all random outcomes stay server-decided from the run's seed (Principles II, VIII, IX).
