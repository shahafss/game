# Feature Specification: In-Run Skills Rework

**Feature Branch**: `028-in-run-skills-rework`

**Created**: 2026-11-05

**Status**: Approved by the user 2026-11-05 (Phase A gate)

**Input**: User description: "Feature 028: in-run level-up skills rework (actives, passives, pairing/Mega, level-up pace, boss skill chests, skills atlas)." The full design was agreed with the user in a pre-Phase A design talk on 2026-11-05; every point below comes from that talk.

## Context

Today a run offers 10 level-up cards: 3 weapon skills (Twin Fang, Arcane Orb, Shuriken; 4 levels, Mega at level 4) and 7 stat cards (1 to 3 levels). Problems found in the code:

- The weapon skills have no art (all three draw the same small golden dot with a tint), Shuriken does not ricochet (it pierces in a straight line), and Twin Fang's Mega hits a single target no harder than its level 3.
- Weapon-skill cooldowns are divided by the hero's attack speed, so the Archer fires them about 2.2 times as often as the Warrior or the Mage.
- Iron Skin's defense does nothing (defense is never read when damage is taken), and Critical Eye is worth nothing for the Mage from stage 30 (crit chance is already at 100% or more).
- Percentage cards multiply the running value, so the result depends on the order the cards were picked.
- Level-ups come too fast at the start (the first picks about every 10 s on stage 1, every 4 to 5 s on stage 30) and faster on later stages, which the user finds annoying. A 15-minute run reaches about level 22 to 26; the catalog runs out of cards and has no fallback.

This feature replaces the in-run skill set with 6 active skills and 7 passives, all with 5 levels, Survivor.io-style pairing for the Mega, a slower level-up pace that is the same on every stage, skill chests from the minute-5 and minute-10 bosses, and real art for every active skill.

## Clarifications

### Session 2026-11-05

- Q: Boss skill chest: does the player pick one of the 3 upgrades, or receive all 3? → A: All 3 apply at once, shown together on one screen.
- Q: Which fallback cards appear when nothing else can be offered? → A: A heal card and a gold card. Gold is player state, so the server's run gold limits must allow for the gold cards a run can get. (Plan note: the server caps over-limit kill gold rather than refusing the run; FR-005a and SC-008 say so.)
- Q (Phase B gate, 2026-11-06): Magnet only widens gear and chest pickup (XP gems already fly in from any distance); keep it? → A: No, it is useless: Magnet is removed. 7 passives; Focus is the only unpaired one.
- Q: FR-025 tolerance? → A: 5%. It covers only the time to kill one grunt with the basic attack; later minutes stay harder overall because the timeline sends many more enemies (unchanged by this feature).

### Session 2026-11-07 (play test, revision 1)

The user's first play test: the skills work but most look bad. Changes (the Megas get their own later round):

- Golden Ward is redone: energy orbs circle the hero and hurt only the enemies they touch, with no pushback. Orb count: 2 at level 1, then 3, 4 and 5. Divine Halo (level 5) becomes one complete ring of packed orbs in a gold colour that hurts the enemies it touches, no pushback. Orb art: pack 381552 `Water Ball/PNG`; the gold ring uses the same frames recoloured gold.
- New art: Shuriken uses a user-supplied AI image (Gemini); Toxic Pool uses a user-supplied AI image (Gemini) at half its size; Fireball flies with pack 381552 `Fire Spell/PNG` and explodes with pack 153715 `Flame/PNG`.
- Twin Fang daggers and Wind Boomerang crescents are drawn 50% larger.
- Q: When the art size changes, does the damage area change too? → A: Yes, both scale together (what you see is what hits): Toxic Pool and Venom Bloom radii halve; the dagger and crescent hit bodies grow 50%.
- Q: Divine Halo's look until the Mega round? → A: A ring of packed orbs, coloured yellow/gold to look more powerful.
- Passive cards show which active skill they are paired with.
- Meteor Strike keeps its current art and explosion until the Mega round.

### Session 2026-11-07 (play test, revision 2: the Megas)

The user's second play test. Changes:

- Fireball is drawn about 3 times larger (its hit body grows with it, the Session 2026-11-07 rule "what you see is what hits"). Its explosion uses pack 153715 `Fire Explosion/PNG` instead of `Flame`.
- Golden Ward: the orbit is centred on the hero's drawn centre (today it is centred on his feet-level body point, so he sits low in the ring); the orbs are 20% smaller (hit size too) and turn 20% slower.
- Meteor Strike: the meteor is drawn the right way round (head first; today the tail leads) and twice as large; its impact uses the same `Fire Explosion/PNG`.
- Wind Boomerang's Mega is renamed **Typhoon** (was Cyclone) and gets a new behaviour: typhoons are sent out from the hero in random directions, each lasting about 1.5 s and damaging every enemy around it, sent often enough that about two are out at any moment. Art: pack 821246 `Typhoon/PNG`.
- Storm Star (Shuriken's Mega) uses a red fire star, the user's Gemini image `Gemini_Generated_Image_evmk2devmk2devmk.jpeg`, for its throws and splits.
- Venom Bloom (Toxic Pool's Mega): its pools (cast pools and the pools left by dying enemies) are twice as large (hit area too) and drawn in a different look from the purple level 1–4 puddle.
- Divine Halo: 24 smaller gold orbs instead of 12, with the bright outline of each orb removed so the orbs read as one continuous ring.
- Q: Venom Bloom's look? → A: black-purple with a green glow (a darker, more saturated purple puddle with a green glow around it).
- Q: Does Typhoon replace the crescents or come on top of them? → A: It replaces them (level 5 sends only typhoons).
- Q: A separate fire tail behind the Storm Star? → A: No; the red fire star art only.
- Q: Plan gate this round? → A: Yes, stop at the plan gate.

### Session 2026-11-07 (play test, revision 3)

The user's third play test: most of revision 2 looks good. Changes:

- Fireball's hit explosion uses pack 460474 `flame2/png` (a round fire burst). The `Fire Explosion` frames stay for Meteor Strike's impact only.
- Divine Halo, designed with the user from animated previews: a thinner, denser ring of **36 orbs drawn 18 px**, recoloured **black-purple**, over a dark purple shade band, with **3 bright magenta sparks running around the ring** (short fading tails). The sparks and the band are look only. What you see is what hits: the hit band narrows with the thinner ring.
- Q: Lightning crackle or running sparks? → A: Running sparks (lightning was tried first and replaced).
- Q: Colours? → A: Black purple with magenta sparks (bright gold, purple, red, cyan and two-tone mixes were rejected as too bright).
- Q: Plan gate? → A: No, go straight on.

### Session 2026-11-08 (play test, revision 4: Golden Ward sparks)

The user's fourth round, designed with the user from animated previews:

- Golden Ward levels 1–4: the cyan Water Ball orbs are replaced by the **magenta running sparks** of the Divine Halo (same size and trail), 2, 3, 4 and 5 sparks at levels 1–4, turning **faster at every level**. What you see is what hits: the hit size shrinks to the spark's glow.
- Divine Halo (level 5): keeps its dark ring and band, and still shows **3 sparks**, now turning **faster than level 4's**; its sparks now **hit too**, on top of the band, which makes it stronger than level 4 without any pushback.
- Q: Knockback on the Divine Halo? → A: No. The band hits every 250 ms, so a push would keep every enemy off the hero and break the game. The halo is made stronger by its sparks hitting instead.
- Q: Spark speeds? → A: Set "S2 slow": 1.6, 1.9, 2.2, 2.5 rad/s at levels 1–4 and 3.0 for the halo's sparks (slower than the first proposals, which the user found too fast).
- Q: Damage? → A: Keep today's single-target damage per level: slower or faster sparks change the damage of one hit, not the damage per second.
- Q: Plan gate? → A: No, go straight on ("Agreed. Let's do it").

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Build a run from 6 active skills and their paired passives (Priority: P1)

During a run the player levels up and picks one of 3 cards. They can hold up to 6 active skills and up to 6 passives. Each skill levels from 1 to 5. An active skill's level 5 is its Mega form, with its own name, and it is offered only once the player owns that active's paired passive (at any level).

**Why this priority**: this is the core of the feature: the new skill set, the slots, the 5 levels and the pairing rule decide every run's build.

**Independent Test**: start a run with the dev XP grant, pick cards and check which cards are offered: no 7th active or 7th passive, no level above 5, no Mega until the pair is owned, and the Mega offered once it is.

**Acceptance Scenarios**:

1. **Given** a player who owns Twin Fang at level 4 and does not own Swift Feet, **When** they level up, **Then** no offer contains Blade Fury (Twin Fang's Mega).
2. **Given** a player who owns Twin Fang at level 4 and Swift Feet at level 1, **When** they level up, **Then** Blade Fury can be offered, and picking it turns Twin Fang into its Mega form.
3. **Given** a player who holds 6 active skills, **When** they level up, **Then** no offer contains an active skill they do not own.
4. **Given** a player who holds 6 passives, **When** they level up, **Then** no offer contains a passive they do not own.
5. **Given** a skill at level 5, **When** the player levels up, **Then** that skill is not offered again.
6. **Given** a player for whom no skill can be offered or levelled, **When** they level up, **Then** fallback cards are offered instead and the run continues.

---

### User Story 2 - Six distinct active skills with real art (Priority: P1)

Each active skill attacks in its own way and has its own art, so the player can tell them apart on screen and choose a playstyle.

**Why this priority**: the actives are what the player sees most; today they all look the same and two of them behave wrongly.

**Independent Test**: grant each active skill in a dev run, level it to 4 and to its Mega, and watch its behaviour and art against the descriptions below.

**Acceptance Scenarios**:

1. **Given** Twin Fang, **When** it fires, **Then** a fast fan of daggers flies at the nearest enemy, drawn with the dagger art.
2. **Given** Fireball, **When** a fireball hits its first enemy or reaches the end of its range, **Then** it explodes and damages every enemy in a radius, bosses included.
3. **Given** Meteor Strike (Fireball's Mega), **When** it fires, **Then** meteors fall at an angle onto the densest crowds, each with a growing shadow before it lands, and explode on impact.
4. **Given** Shuriken, **When** it hits an enemy, **Then** it bounces to the nearest enemy it has not hit yet, until its bounces run out.
5. **Given** Storm Star (Shuriken's Mega), **When** it fires, **Then** it bounces more times and splits on its last hit, drawn as a red fire star (revision 2).
6. **Given** Toxic Pool, **When** it fires, **Then** a poison cloud appears that damages enemies inside it over time.
7. **Given** Venom Bloom (Toxic Pool's Mega), **When** a poisoned enemy dies, **Then** a new pool appears where it died; Venom Bloom's pools (cast and bloom) are twice their revision-1 size and drawn black-purple with a green glow (revision 2).
8. **Given** Wind Boomerang, **When** it fires, **Then** a wind crescent flies out and comes back, hitting enemies on both passes.
9. **Given** Golden Ward, **When** it is active, **Then** magenta energy sparks with short fading tails (2 at level 1, one more per level up to 5 at level 4, turning faster every level) circle the hero's drawn centre and damage the enemies they touch, with no pushback; at level 5 (Divine Halo) one continuous black-purple ring of 36 packed orbs damages the enemies it touches, and its 3 sparks, turning faster than level 4's, hit what they touch too; no pushback. (Revised 2026-11-07 and 2026-11-08, revisions 1–4.)
10. **Given** Typhoon (Wind Boomerang's Mega), **When** it is active, **Then** typhoons leave the hero in random directions, each lasting about 1.5 s and damaging every enemy around it, with about two out at any moment; no crescents are thrown (revision 2).

---

### User Story 3 - Passives that always count and do not depend on pick order (Priority: P1)

Each passive improves one stat by a percentage (or a fixed amount for crit), at every level from 1 to 5. Percentages from cards add together and apply once to the hero's permanent stat, so the order of picks does not matter.

**Why this priority**: passives are half of every build and today two of them do nothing in some cases and the result depends on pick order.

**Independent Test**: pick passives in two different orders in dev runs (or in a unit test) and check that the final stats are the same; check that Vitality raises max HP and heals by the gain.

**Acceptance Scenarios**:

1. **Given** a hero with a permanent attack of 100 who picks Might twice (at +6% per level), **Then** their attack is 112, whatever else was picked and in whatever order.
2. **Given** a hero who picks Vitality, **Then** their max HP rises by the card's percentage and their current HP rises by the same amount.
3. **Given** a hero who picks Haste, **Then** their basic attack becomes faster and their active skills' cooldowns do not change.
4. **Given** a hero who picks Focus, **Then** every active skill's cooldown becomes shorter and the hero special skill's cooldown does not change.
5. **Given** a hero whose crit chance is already 100% or more, **Then** Critical Eye is still offered until level 5.

---

### User Story 4 - The same calm level-up pace on every stage (Priority: P2)

The first level-up comes about 30 s into a run, later ones further apart, and a 15-minute run gives about 17 to 20 picks, on every stage.

**Why this priority**: the user finds today's pace annoying; it also decides how many slots and Megas a run fills.

**Independent Test**: play (or simulate) the first minutes of stage 1 and stage 30 and compare the time of the first picks and the level reached at 15:00.

**Acceptance Scenarios**:

1. **Given** a new run on any stage, **When** the hero collects XP at a normal pace, **Then** the first level-up comes about 30 s in.
2. **Given** runs on stage 1 and stage 30 played the same way, **When** both reach 15:00, **Then** they reached about the same run level (17 to 20 picks in all).

---

### User Story 5 - Boss skill chests (Priority: P2)

The bosses at minutes 5 and 10 each drop a skill chest. Opening it applies 3 upgrades to skills the player already owns, all at once and without needing XP, and shows them together on one screen. A Mega can come from the chest if its pair is owned.

**Why this priority**: it rewards beating a boss with a burst of power and makes up for the slower level-up pace.

**Independent Test**: reach the minute-5 boss in a dev run, kill it, pick up the skill chest and check that owned skills were upgraded and nothing new was added.

**Acceptance Scenarios**:

1. **Given** the minute-5 or minute-10 boss dies, **Then** it drops a skill chest as well as its usual loot chest.
2. **Given** a player opens a skill chest, **Then** 3 different skills they already own each gain one level, following the same level and pairing rules as level-ups, and one screen shows the 3 upgrades before the run continues.
3. **Given** the minute-15 boss dies, **Then** it drops no skill chest.
4. **Given** fewer than 3 of the player's skills can be upgraded, **Then** the missing upgrades are replaced by fallback rewards (heal or gold).

---

### User Story 6 - Level-up cards show the new skills correctly (Priority: P3)

The existing level-up card keeps its look but shows the new data: 5 level pips for every skill (passives too), the Mega's own name, and a subtitle that fits every hero.

**Why this priority**: needed so the new skills read correctly; the card redesign itself is a later feature.

**Independent Test**: open level-up offers with each hero and check the pips, the Mega names and the subtitle.

**Acceptance Scenarios**:

1. **Given** any skill card, **Then** it shows 5 pips with the owned levels filled.
2. **Given** a Mega card, **Then** it shows the Mega's name (for example "Meteor Strike").
3. **Given** any hero, **Then** the offer's subtitle does not mention a specific class (today it says "warrior" for every hero).

---

### Edge Cases

- An active is at level 4 and its paired passive never comes up, or the passive slots are full of other passives: the active stays at level 4 for the rest of the run. Accepted by design.
- A level-up comes while a skill chest offer is open, or a skill chest is picked up during a level-up offer: offers are shown one after the other, never at the same time.
- A Fireball explosion or a Meteor lands on a boss: it deals its damage to the boss like any other enemy.
- Many Venom Bloom pools, Fireball explosions, Shuriken splits or Typhoons at once: they come from fixed pools; when a pool is full the new effect is skipped rather than allocated.
- A run saved before this feature is resumed with skill keys that no longer exist (Arcane Orb, Sharper Strikes, Prismatic Surge and the like): unknown keys are ignored; the run continues without them. Player data may be wiped during development, so no migration is made.
- A Wind Boomerang return path meets an obstacle or the boss arena wall: it flies on (projectiles ignore obstacles). Golden Ward no longer pushes (revised 2026-11-07).
- On harder difficulties with more bosses per boss phase, the phase drops one skill chest.

## Requirements *(mandatory)*

### Functional Requirements

**Structure**

- **FR-001**: A run MUST hold at most 6 active skills and at most 6 passives. Once a kind's slots are full, skills of that kind the player does not own MUST NOT be offered.
- **FR-002**: Every skill MUST have exactly 5 levels; an active skill's level 5 is its Mega form. Passives MUST be offered until level 5 whatever the hero's current stat (Critical Eye too).
- **FR-003**: Each active skill MUST have one paired passive (table in FR-008). An active's level 5 (its Mega) MUST be offered only when the player owns its paired passive at any level. Without it the active stays at level 4.
- **FR-004**: Each level-up MUST offer 3 cards, drawn without repeats from the skills that can be offered; there are no rerolls.
- **FR-005**: When fewer than 3 skills can be offered, the remaining cards MUST be fallback cards, so an offer is never empty and never smaller than 3 cards. There are two fallback cards: a heal (restores part of max HP) and a gold card (adds gold to the run's gold). They can be offered every time they are needed; their amounts are set in the plan.
- **FR-005a**: Gold from gold cards MUST count in the run's reported gold, and the server's run gold limit MUST allow for it: at most the gold of one gold card per level-up and per skill-chest upgrade the run could have had by its reported time. Gold above that limit is handled like any other over-limit kill gold today: the server caps it at the limit and records a violation.
- **FR-006**: Prismatic Surge, Arcane Orb, Sharper Strikes, Rapid Fire and Iron Skin MUST be removed from the catalog (Arcane Orb is replaced by Fireball; the three stat cards become Might, Haste and Vitality).
- **FR-007**: Every skill's text MUST describe what the next level gives, and the Mega card MUST carry the Mega's name.

**Active skills**

- **FR-008**: The game MUST offer these 6 active skills, each with its paired passive and its Mega name:

  | Active | Paired passive | Mega | Behaviour |
  |---|---|---|---|
  | Twin Fang | Swift Feet | Blade Fury | A fast fan of daggers at the nearest enemy. |
  | Fireball (replaces Arcane Orb) | Might | Meteor Strike | Explodes on its first hit or at the end of its range, damaging every enemy in a radius, bosses included. Mega: meteors fall at an angle onto the densest crowds, each with a growing shadow before it lands. |
  | Shuriken | Critical Eye | Storm Star | Ricochets to the nearest enemy it has not hit yet. Mega: more bounces, and it splits on its last hit; a red fire star. |
  | Toxic Pool | Deadly Strikes | Venom Bloom | A poison cloud that damages enemies inside it over time. Mega: poisoned enemies leave a new pool when they die; the Mega's pools are twice as large, black-purple with a green glow. |
  | Wind Boomerang | Haste | Typhoon (was Cyclone; revision 2) | A crescent that flies out and comes back, hitting on both passes. Mega: no crescents; typhoons leave the hero in random directions, each lives about 1.5 s and damages every enemy around it, about two out at any moment. |
  | Golden Ward | Vitality | Divine Halo | Magenta energy sparks circle the hero's drawn centre (2, 3, 4, 5 at levels 1–4, faster every level; revision 4) and damage the enemies they touch; no pushback. Mega: one continuous black-purple ring of 36 packed orbs (revision 3) that damages the enemies it touches, with 3 faster sparks that hit too (revision 4); no pushback. |

  Toxic Pool, Wind Boomerang and Golden Ward are working names and are kept.
- **FR-009**: An active skill's damage MUST be a multiple of the hero's attack, with one crit roll per enemy hit (using the hero's crit chance and crit damage).
- **FR-010**: Each active skill MUST have its own cooldown per level. The cooldown MUST NOT depend on the hero's attack speed; only Focus shortens it. Golden Ward (revised 2026-11-07) has no cooldown: its orbs hit on contact, and Focus instead makes the orbs (sparks since revision 4, the halo's included) turn faster and shortens Divine Halo's re-hit time.
- **FR-011**: Each level of an active skill MUST be stronger than the level before it, and the Mega MUST be clearly stronger than level 4 (including against a single target). Typhoon (revision 2) sends its typhoons in random directions, so its single-target check uses a target at the enemies' attack stop distance from the hero, averaged over the random direction (every typhoon starts on the hero), as Golden Ward's uses a target touching its orbit; the model is in data-model §5 "Revision 2".
- **FR-012**: Active skills MUST NOT allocate objects per cast or per frame; projectiles, explosions, pools, shadows and splits come from fixed-size pools.

**Passive skills**

- **FR-013**: The game MUST offer these 7 passives (starting values per level; the final numbers are set in the plan and its balance check):

  | Passive | Effect per level (starting value) | Paired with |
  |---|---|---|
  | Might (was Sharper Strikes) | +6% attack | Fireball |
  | Haste (was Rapid Fire) | +5% basic-attack speed only | Wind Boomerang |
  | Swift Feet | +6% move speed | Twin Fang |
  | Vitality (was Iron Skin) | +10% max HP, healing the HP gained | Golden Ward |
  | Critical Eye | +3% crit chance | Shuriken |
  | Deadly Strikes | +0.2× crit damage | Toxic Pool |
  | Focus (new) | −6% active-skill cooldown | — |

- **FR-014**: Percentage passives MUST add their percentages together and apply them once to the hero's permanent stat: `final = permanent × (1 + sum of the card percentages)`. The result MUST NOT depend on the order of the picks. Crit chance and crit damage cards add fixed amounts.
- **FR-015**: Haste MUST change only the basic attack's speed, never the active skills.
- **FR-016**: Focus MUST shorten every active skill's cooldown and MUST NOT change the hero special skill's cooldown.
- **FR-017**: Vitality MUST raise max HP and current HP by the same amount when picked.

**Level-up pace**

- **FR-018**: The XP needed for each run level MUST follow `30 + 15 × (level − 1)` at the reference spawn density, scaled by the stage's spawn density so that every stage levels at about the same speed. The curve's constants MUST live in the game's tuning data, not in gameplay code.
- **FR-019**: At a normal pace the first level-up MUST come about 30 s into a run and a full 15-minute run MUST give about 17 to 20 level-ups, on every stage.

**Boss skill chests**

- **FR-020**: The bosses of the minute-5 and minute-10 boss phases MUST each drop one skill chest in addition to their usual loot chest. The minute-15 boss MUST NOT drop one.
- **FR-021**: Opening a skill chest MUST apply one level to each of 3 different skills the player already owns, chosen at random from those that can level, following FR-002 and FR-003 (a Mega only if its pair is owned), with no XP needed; it MUST NOT add new skills. When fewer than 3 skills can level, fallback rewards (FR-005) fill the rest. The chest's random choices MUST come from the run's seed.
- **FR-022**: Opening a skill chest MUST pause the run and show the 3 upgrades on one screen until the player closes it. A skill chest screen and a level-up offer MUST never be shown at the same time; the second waits for the first to be closed. An opened chest's upgrades MUST survive a run being saved and resumed (they are applied once, never twice and never lost).

**Art and budget**

- **FR-023**: Active-skill art MUST live in a new second texture atlas for skills, with its own 512 KB budget, built by hand with the existing effect-art build script from the CraftPix packs and the user's images listed in FR-024. The existing effects atlas MUST stay unchanged.
- **FR-024**: The art sources MUST be:
  - Twin Fang: Lior's Fantasy RPG Icons Pack `256x256/Daggers/Dagger1.png`; Blade Fury: `Dagger6.png`; one frame each.
  - Fireball (revised 2026-11-07, revisions 1–3): pack 381552 `Water and Fire Magic` `Fire Spell/PNG` (8 frames) in flight; its explosion: pack 460474 `flame2/png` (frames 00–13; revision 3, replaces revision 2's `Fire Explosion`).
  - Meteor Strike (revision 2): pack 153715 `Meteor/PNG` (12 frames), turned head first; its impact: pack 153715 `Fire Explosion/PNG` (the meteor's impact only since revision 3; replaces pack 840730 `Explosion_1`). The meteor's shadow is drawn in code.
  - Shuriken (revised 2026-11-07): the user's Gemini image `Gemini_Generated_Image_2o9xlt2o9xlt2o9x.jpeg` (one frame, spinning). Its painted checkerboard background is cut out by the build.
  - Storm Star (revision 2): the user's Gemini image `Gemini_Generated_Image_evmk2devmk2devmk.jpeg` (a red fire star, one frame, spinning), checkerboard cut out by the build (centre hole included).
  - Toxic Pool (revised 2026-11-07): the user's Gemini image `Gemini_Generated_Image_rgjaxnrgjaxnrgja.jpeg` (one frame), checkerboard cut out by the build. Venom Bloom (revision 2): the same image recoloured black-purple with a green glow by the build.
  - Wind Boomerang: pack 837255 `Double Wind Slashes/PNG` (18 frames). Typhoon (revision 2): pack 821246 `Typhoon/PNG` (12 frames, looped).
  - Golden Ward (revised 2026-11-07 and 2026-11-08): levels 1–4 draw magenta sparks from the scene's soft glow texture (revision 4; Water Ball orbs before). Divine Halo uses pack 381552 `Water Ball/PNG` (12 frames) recoloured black-purple by the build (revision 3; gold in revisions 1–2), with each orb's bright outer rim removed by the build (revision 2). Its shade band and sparks are drawn from textures generated in code.

**Balance model**

- **FR-025**: The balance rules' reference card builds MUST be updated for the new cards. The existing check (feature 016, FR-025) gets a small tolerance: the mean time to kill a grunt at 06:00, 09:00 and 12:00 MAY be up to 5% shorter than the mean at 03:00, on every stage. Enemy HP, enemy damage and the basic attacks are not retuned by this feature.

**Level-up card**

- **FR-026**: The existing level-up card MUST show 5 level pips for every skill (passives too), the Mega's name on Mega cards, and a subtitle that does not name a class. A paired passive's card MUST name the active skill it is paired with (Focus, unpaired, shows none) (added 2026-11-07). The card's layout and look are otherwise unchanged (the redesign is a later feature).

### Key Entities

- **Active skill**: an attack the hero gains from a card; key, name, Mega name, paired passive, 5 levels of tuning (damage multiple of attack, cooldown, count, range, radius, bounces, duration and so on), its art.
- **Passive skill**: a stat bonus; key, name, stat, amount per level, 5 levels, optional paired active.
- **Run skill state**: the skills the player owns this run with their levels, split into active and passive slots; saved and restored with the run.
- **Skill offer**: 3 cards from a level-up; each card names a skill and its next level, or is a fallback card (heal or gold).
- **Skill chest**: a pickup dropped by the minute-5 and minute-10 bosses; opening it applies 3 upgrades of owned skills (or fallback rewards) at once.
- **Level curve**: the XP needed per run level and the stage's spawn-density scale.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On stages 1, 10, 30 and 50, the first level-up of a normally played run comes 25 to 35 s in, and a full 15-minute run gives 17 to 20 level-ups (by simulation of the XP model and a play test).
- **SC-002**: The run level reached at 15:00 differs by at most 2 levels between stage 1 and stage 50.
- **SC-003**: Picking the same passives in any order gives the same final stats (unit-tested).
- **SC-004**: All 6 active skills, their Megas and their art can be seen and told apart in a play test; the Archer's active skills fire no more often than the Warrior's or the Mage's.
- **SC-005**: The balance model meets FR-025 with the 5% tolerance on stages 1, 10, 20, 30, 40 and 50 for every class mean.
- **SC-006**: The new skills atlas stays within 512 KB and the effects atlas is byte-for-byte unchanged.
- **SC-007**: A play test on a mid-range phone with all 6 actives at their Megas holds the same frame rate as today's busiest late-game screen (no visible drop).
- **SC-008**: A run whose reported gold includes gold cards within FR-005a's limit keeps all of it on the server; one above it is capped at the limit (tested).

## Assumptions

- Starting values for the passives (FR-013) and all active-skill tuning are set in the plan and confirmed in play; the plan may change them within the agreed rules.
- The reference spawn density for the level curve is stage 1's; how a stage's density is measured is decided in the plan.
- Hero XP (meta progression) is time-based and is not changed by the new run level curve.
- The run level is not validated by the server, so the new curve and skill chests need no server change of their own. The only server change is the gold limit for gold cards (FR-005a), made in the shared run-limit rules the server already uses.
- The skill chest is opened like a loot chest (walking over it) and its offer pauses the run like a level-up offer.
- Player data may be wiped before beta, so old saved runs need no migration.
- The art packs are in `~/Downloads` on the user's machine; the atlas is built by hand and committed, as with the effects atlas.
- Out of scope: the level-up card redesign (later feature), enemy HP and damage, basic-attack tuning (combat-balance backlog), new enemy types, card icons beyond what the current card shows.
