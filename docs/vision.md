# Gem Survivor — Vision & Architecture

**Status**: Draft, agreed in discussion on 2026-10-14. Not final: open questions are listed in section 10.

**Purpose**: The north star for the beta. Spec Kit features are scoped from this document; when a feature changes a decision here, this document is updated with it.

## 1. Pitch

A survivor-like action game in the spirit of **Survivor!.io**, crossed with the gear and economy depth of **MU Online**. Runs are short, fast survivor-style fights. Between runs the player builds three heroes, chases rare loot, pushes gear to +15, competes on stage leaderboards, and trades with other players. Later, they team up against co-op bosses and fight each other in PvP.

## 2. Design pillars

1. **The run is the core.** Every system feeds back into short, readable survivor-style runs.
2. **Three heroes, built in parallel.** Mage, Archer and Warrior each have stages and gear they shine in, so building all three pays off.
3. **RNG loot worth chasing.** Rare drops, rare upgrade materials and random enhancement rolls are the long-term draw. Players who don't pay can earn premium currency by finding and selling rare loot.
4. **Not pay-to-win.** Money buys convenience, cosmetics and other players' loot, never exclusive combat power. Leaderboards, events and PvP stay fair.
5. **Respect the player's time.** No daily login rewards, no energy or stamina, no battle pass. Timed events are fine.
6. **Fair because the server decides.** Anything that can be traded, ranked or bought is owned and checked by the server.
7. **Cross-platform.** Web, Android and iOS with one account and the same progress everywhere. Consoles may come much later.

## 3. Where we are today (2026-11-01)

- One-player survivor runs in Phaser: 50 stages (feature 013; five themes from Sunlit Meadow to Dark Crypt, repeated with tier numerals) with difficulties, a 15-minute timed stage with three bosses (feature 015), and resuming a run in progress.
- Enemy variety and combat balance (feature 016): five new enemy types (swarmer, shaman, bomber, shieldbearer, splitter) placed on stages by rule, enemy HP refit to a time-to-kill target for a hero geared for the stage, and DEV-only tools to spawn, force and measure types (see 4.4 and 4.4a). The other roster types come in a later feature.
- Hero art (feature 017, 2026-11-01): the heroes use CraftPix chibi art (Armored Knight, Archer and Shaman packs as gear looks, one character per rarity), in a 3/4 view facing right and mirrored when moving left, with a gear look per slot. With no armor the Warrior shows the Barbarian Warrior body and arms (Archer, Barbarian and Mage pack 661390), the Archer shows Archer 3's and the Mage its own; each hero keeps its own head and face from that pack or the Magician pack (781165), and faces never change with the helmet (a closed visor, the Templar helmet, hides it). The weapon is the game's own item picture held in the right hand, and the arm stays still in Idle and Walk. The same art draws the run hero and the Character screen and carousel, and a dying hero shows 1.5 s before the result screen. All committed hero assets stay under 1 MB.
- Three heroes (Warrior, Archer, Mage), each with a special skill, levels 1–50 and its own passive skill tree.
- Gear has 7 slots (weapon, armor, helmet, gloves, boots, amulet, ring) and 21 items (feature 008), 5 rarities that drop by stage (feature 013, reworked in feature 026, see 4.4), and upgrades to +15. The inventory is shared by all heroes.
- Chest and gear drops (feature 026, 2026-11-04): every mini-boss and boss chest holds gold, diamonds and 1 to 3 drops, and drop 1 is always a gear piece. Gear rarity follows unlock bands and source ladders, dropped gear can come upgraded (+1 to +5), and mini-boss chests are a real material source. Details in 4.4, with the material changes in 4.2 and 4.3.
- Currencies are gold and diamonds. Passive points are no currency: each hero has its own, one per level gained (feature 014, see 4.1).
- Accounts (feature 006): guest and email/password accounts, sessions, email verification and account deletion, on a NestJS + Postgres server on Railway.
- Server-owned player state (feature 007): the server is the only source of truth for currencies, inventory, gear, upgrades, hero levels and unlocked stages. The game sends actions and shows the state the server returns; the server starts every rewarded run and grants its rewards. Every device gets a guest account, and the device keeps only a display cache, settings, auth state and a run in progress (see 6.1 and 6.2).
- The game requires a connection; there is no offline play. Without one the game says a connection is needed, and a solo run in progress pauses until it returns. The constitution was amended to match (Principle II, v2.0.0, 2026-10-15).
- New player tutorial (feature 044, 2026-12): a guide (Pip, the animated CraftPix "Flying Monster - 01" creature) welcomes a new account on its first lobby view. It tours the Battle tab (currencies, the hero carousel with a hero pick, the stage card, the tab bar), then START BATTLE is the only working control until one run has ended. After that run the guide says welcome back, asks for the Character tab and ends the first tutorial with a Character tour (gear slots, ATK and HP, stats, inventory, equip and unequip). Skip (a separate button, with a question) is on every line, and "Replay tutorial" is on the Account screen; it also makes the side tours due again. One-time side tours start in the lobby: the Skills tour when the selected hero has an unspent skill point, and the Blacksmith tour when the player owns an upgrade material (Skills first, one tour per lobby visit). Progress and finished tours are stored per account on the server. Planned later slices: in-battle tips and a tour of the Shop tab.

## 4. Game design

### 4.1 Heroes and gear

- **Weapons and armor are class-locked** (feature 031, 2026-11-09): the Warrior wears swords and Plate armor, the Mage staves and Cloth, the Archer bows and Leather. Amulets and rings are classless. The inventory stays shared between the heroes. There is no set bonus; the hero–weapon synergy feature 031 planned now exists as the in-run basic-attack card (feature 040, below), which grants those effects gradually.
- Gear slots: **helmet, gloves and boots** shipped in feature 008, for 7 slots in total. Armor-like gear (armor, helmet, gloves, boots) comes in three themes: plate (Warrior), leather (Archer) and cloth (Mage). Amulets and rings are classless. The class set bonus of feature 009 was removed by feature 031.
- Heroes keep their own levels, skill trees and loadouts. The inventory stays shared.
- **Hero levels and XP** (feature 014, 2026-10-26). A hero's level 1 to 50 comes from its own XP. Each level costs more XP than the one before. Anchors at frontier play: level 10 after about 40 min, level 25 after about 12 h, level 50 after about 60 h (about 2 months at 1 h a day). XP per run follows the minutes of stage time played (about 155 XP per minute, feature 015), so XP per hour is the same on every stage and the curve alone sets the pace; a victory doubles the run's XP.
- **Replays give less XP per hero.** The factor uses the material rule's numbers (full XP on the hero's highest cleared stage and the 2 below it, x0.75 per stage further down, floor 10%), measured from that **hero's own** highest cleared stage. Stage unlocks stay per player and shared by all heroes; the hero's cleared stage only sets the XP factor. The stage card lists the three heroes, marks which cleared the stage and shows each one's XP percentage.
- **Passive points per hero.** A hero has one passive point per level gained (level 50 = 49 points); points are derived from level and spent ranks, not stored, and a point spent on one hero is never shared. The run result shows "+N passive points" when levels were gained.
- **The ranked passive tree.** Every node has ranks (each rank costs 1 point); a node opens when its parent is at max rank. The tree is a root (Vitality, 4 ranks), then three exclusive branches (Might, Guard, Swiftness) of three 5-rank nodes each, each ending in an exclusive fork of two specializations of three 10-rank nodes. Taking a node on one side of a fork locks the other side for that hero. Every full path is 4 + 15 + 30 = 49 points, so a level-50 hero fills one chosen path: 28 nodes, 6 builds. A tree reset is not part of feature 014.

### 4.2 Upgrades (+0 to +15)

Approved on 2026-10-19 (feature 010, ladder B, "steep, reachable"). Costs are per attempt; the level-drop chance applies only after a failed roll.

| Target | Success | Gold | Diamonds | Scrolls (item's rank) | Level-drop chance on failure |
|---|---|---|---|---|---|
| +1 | 100% | 70 | – | 1 | – |
| +2 | 100% | 100 | – | 1 | – |
| +3 | 100% | 180 | – | 1 | – |
| +4 | 90% | 280 | – | 1 | – |
| +5 | 80% | 420 | – | 1 | – |
| +6 | 70% | 560 | 2 | 2 | – |
| +7 | 60% | 700 | 4 | 2 | – |
| +8 | 55% | 910 | 6 | 2 | 15% |
| +9 | 50% | 1,120 | 8 | 2 | 20% |
| +10 | 45% | 1,400 | 11 | 2 | 25% |
| +11 | 40% | 1,750 | 14 | 3 | 30% |
| +12 | 35% | 2,100 | 18 | 3 | 35% |
| +13 | 30% | 2,450 | 21 | 3 | 40% |
| +14 | 25% | 2,800 | 28 | 3 | 45% |
| +15 | 20% | 3,500 | 35 | 3 | 50% |

Failure always loses the materials. Up to +7 the level stays; from +8 it can drop 1 level. Every attempt now costs scrolls of the item's rank (feature 012: Low for common and uncommon items, Medium for rare, High for epic, Highest for legendary; 1 per attempt at +1 to +5, 2 at +6 to +10, 3 at +11 to +15). Expected totals from +0, including retries and drops: about 11,000 gold and 70 diamonds to +10; about 167,000 gold and 1,460 diamonds to +15; and about 5 scrolls to +5, 26 to +10 and 225 to +15. The source of truth is `specs/010-upgrades-plus-15/spec.md` (FR-002) for gold, diamonds and chances, and `specs/012-ranked-scrolls/spec.md` (FR-003) for scrolls.

- An item is **never destroyed** by an upgrade.
- The success chance is shown before every attempt.
- Gear starts to **glow from +6**, and the glow grows with each level: 10 steps (+6 to +15), each visibly stronger than the one below (feature 010). The equipped weapon and armor glow along their own outline on the hero, in the run and on the Character screen; helmet, gloves, boots, amulet and rings do not glow on the hero. Item tiles in the lobby keep their glowing frame.
- **Scrolls** come in four ranks tied to the rarity bands (Low, Medium, High, Highest) and drop only by chance, from kills, mini-boss chests and boss chests (feature 012; chest drops 2 and 3 can be a scroll since feature 026, and the run's scroll total per stage is unchanged). Feature 012 set a per-run stage budget (0.18 scrolls on stage 1, about 0.82 on stage 5, near 3.7 on far stages, R7); this is superseded by the budget below (per wave in feature 013, per minute of stage time since feature 015), which is the current one. Chests are part of the budget, not on top; hard gives 1.5x per run. The rank odds depend on the stage: stage 1 is 85 / 11 / 3.5 / 0.5% (Low / Medium / High / Highest) and moves toward a limit of 40 / 30 / 20 / 10% (R8). A stage far below the best unlocked one gives only part of the drops (the below-frontier factor, R17: full for the best stage and the two below it, then 75% per further stage down, floor 10%; shown on the stage card before the run). Feature 013 made the budget per wave played and feature 015 per minute of stage time (see below). Pacing target (013, FR-014, FR-015): the model's wave length is 22 s on stage 1, +0.2 s per stage, 30 s from stage 41; with 50% wins on the frontier and 1 hour of play a day, a common item on the stage-5 frontier (Low scrolls) reaches +10 in about 9 days and +15 in about 75 days (simulated: 9.3 and 79.6 days). The other reference frontiers: stage 20, a rare item with Medium scrolls, +15 in about 89 days (simulated 91.5); stage 50, an epic item with High scrolls, +15 in about 75 days (simulated 70.4). A legendary item with Highest scrolls on stage 50 is the long chase: about 150 days targeted, 142 simulated (information, not a target). Higher ranks are meant to come from later stages. (Dismantling used to give a 25% scroll chance; feature 011 removed it, see 4.3.)
- **Material budget per minute (feature 015, refit of feature 013's per-wave budget)**: a run's expected drops are a per-minute budget times a stage curve times the minutes of stage time played, chests included. On stage 1 the budget per minute is 0.03226 scrolls, 0.009855 Enhancement Stones and 0.001971 Purity Stones (the feature 015 budget was fitted so drops per hour of play stay within 5% of the per-wave model on stages 1, 5, 10, 20, 30, 40 and 50; feature 026 then halved the stones, kept the scroll budget, and set Purity to a fifth of the stones). The curve rises from 1 towards 16 (gain 15, levelling 38.75 on stage - 1), so materials per hour never drop when moving up a stage. A full 15-minute normal run on stage 1 gives about 0.48 scrolls (hard 1.5x). Anchor: a new player's first Low scroll comes after about 45 minutes of stage-1 play. Materials per hour never drop when moving up one stage. The rank odds and the below-frontier factor are unchanged.
- **Hero aura**: when all 5 class slots (weapon, armor, helmet, gloves and boots; amulet and rings never count) hold items at +11 or higher, the hero wears an aura. Its step is the lowest of those 5 pieces (5 steps, +11 to +15). It is visual only.
- Gems MUST NOT buy upgrade odds, protection from failure, or upgrade materials directly (see 5.3), because that is the classic pay-to-win hook.

### 4.3 Enhancement

Decided in feature 011 (2026-10-21).

- **Enhancement stones** add 1 to 3 random options to a weapon, armor, helmet, gloves or boots, like MU's excellent options. Amulets and rings can't be enhanced. One stone per enhancement. Stones are rare and **tradeable**.
- **Chances of the number of options**: 1 option 65%, 2 options 27%, 3 options 8%. No duplicates on one item.
- **The 12 options** (each equally likely; the range is what one option can roll, the cap is the most all of a hero's gear can give together):

| Option | Range | Cap |
|---|---|---|
| Attack % | 4–10 | 30 |
| Max HP % | 4–10 | 30 |
| Defense % | 4–10 | 30 |
| Attack speed % | 2–6 | 20 |
| Move speed % | 2–5 | 15 |
| Pickup radius % | 5–15 | 40 |
| Crit chance (points) | 1–3 | 10 |
| Crit damage (points) | 5–15 | 50 |
| Lifesteal (% of damage dealt) | 0.5–1.5 | 5 |
| Freeze on hit (% chance, 1.5 s, bosses immune) | 2–5 | 15 |
| More gold (% of run gold) | 5–15 | 40 |
| Skill cooldown (% shorter) | 3–8 | 25 |

- **Options stay with the item.** They don't scale with the +level, survive every upgrade attempt (success, failure, level drop), move with the item between heroes, and are lost when the item is dismantled. Dismantling gives no stone of either kind.
- **Reset needs a Purity Stone.** An enhanced item can't be enhanced again until it is reset; a reset removes all its options and costs 1 Purity Stone. Purity Stones drop 5 times less often than Enhancement Stones and have no dismantle source.
- **Drop curve**: a stone can drop from any enemy and from mini-boss and boss chests. Since feature 012 stones follow a stage-based budget (4.2); feature 026 halved it: about 0.15 stones per full 15-minute normal run on stage 1, 0.37 on stage 5 and 1.75 on stage 50 (per minute of stage time since feature 015), hard gives 1.5 times as many per run, and the per-kill chance is derived from the budget and the stage's spawn schedule (archetype weights grunt and runner 1, brute 3, swarmer 0.25, shaman, bomber, shieldbearer and splitter 3, splitter copy 1, kills of mini-bosses and bosses never roll per-kill materials; a chest drop 2 or 3 rolls a scroll, a stone, a Purity Stone or gear per slot, with slot weights 1200 per mini-boss chest drop and 1500 per boss chest drop, replacing the old per-chest weights elite 20 and boss chest 2000; features 016, 026). Purity Stones are one fifth of the stones (a fifth of the new total).
- **Drop options** (feature 014): every gear piece in a mini-boss or boss chest, when it is a weapon, armor, helmet, gloves or boots, comes with 1 to 3 drop options with a 3% chance (65/27/8% for the count, same 12 options and ranges as stones; amulets and rings never get them; each piece rolls on its own, so a chest can hold several; regular kills never roll them; feature 026 extended this from the boss chest's single gear item to every chest piece). Drop options are a second group on the item, apart from stone options: they are permanent, survive upgrades and a Purity Stone, and are listed in the dismantle confirmation. A stone's options never repeat a drop option's kind. Only stone options block another stone and are cleared by a Purity Stone (reset with only drop options is refused and costs nothing). Both groups count together against the per-hero caps, so one item can carry up to 6 options. The 3% chance is shown in the Enhance view.
- **Blacksmith**: one screen with an Upgrade | Enhance switch, one tap. Dismantling an item that has options asks for confirmation and lists the options that would be lost; an item without options dismantles in one tap (decided 2026-10-21).
- **Removed**: the 25% rare scroll chance when dismantling. Scrolls now come only from kills and chests (4.2, feature 012).
- **Names**: the lobby tab that held the skill tree is called "Skills"; the Blacksmith holds both anvils.

### 4.4 Stages, bosses and gear rarity

Decided in feature 013 (2026-10-23 to 2026-10-26). The gear rarity and chest rules below were reworked in feature 026 (2026-11-04).

**Stages**

- **50 stages** from one rule on the stage number: the five themes in order (Sunlit Meadow, Autumn Forest, Emerald Jungle, Frostpeak Pass, Dark Crypt), with a tier numeral for repeats (stage 6 = Sunlit Meadow II, stage 11 = Sunlit Meadow III).
- **Timed stage** (feature 015): every stage is 15:00 of stage time, with no waves. Enemies spawn on a schedule that rises with the clock and the stage number (feature 041): on stage 1 normal 0.7 a second for the first 30 s, 2.0 a second at 2:00 and about 3.17 a second at the end; the full-stage total is unchanged (2,160 on stage 1 normal; 21 by 0:30, 142 by 2:00), so kill gold and kill limits stay. The stage's count multiplier and the hard density multiply the rate as before.
- **Unlock** by clearing (winning) the stage before; stage 1 is open. The server decides it from the checked run result.
- **Bosses**: three per stage, at 05:00, 10:00 and 15:00 of stage time; the last one ends the stage in victory. When a boss appears, the regular enemies vanish, an arena (a circle of radius 400 px) closes around the hero and the stage clock pauses until the boss dies; the arena then opens and play continues. Every boss drops its own chest, and the bosses at 05:00 and 10:00 also drop a skill chest (feature 028) that upgrades three of the hero's skills at once; the last boss's victory ends the stage without one.
- **Timeline events**: rush (a pack of runners), ring (enemies around the hero), swarm (a large mixed group) at fixed points of each 5-minute segment, and a mini-boss (an elite with a small chest) every 90 s on stage 1 down to 60 s on stage 50, all generated by rule from the stage number. The first mini-boss comes at 3:00 on every stage (feature 041; it was at two thirds of the interval, 1:00 on stage 1), so stage 1 has 8 a run (3:00, 4:30, 6:00, 7:30, 9:00, 10:30, 12:00, 13:30). No event starts in the 20 s before a boss time.
- **Hard**: 2.5x the spawn density and a stronger boss (2x HP, 1.5x damage). Hard opens on a stage only after the player wins it on Normal (feature 042); the server keeps the list of Normal wins and refuses a Hard start or Hard selection on a stage not yet won (`HARD_LOCKED`).
- **Per-stage difficulty**: enemy damage x1.06 per stage (feature 014) and HP by the band rule (see Enemy toughness; feature 016), enemy count +4% per stage (up to x2.5), speed +0.5% per stage (up to +20%), on top of the growth over stage time (for regular enemies the growth is the six strength steps below, feature 041). Past the enemy cap (3,000 alive at once, raised after the Phase D phone play-test) the next spawn is skipped, so the field never grows beyond what a phone can draw.
- **Contact and aiming** (FR-023, FR-024): an enemy also hurts the hero by touching it (a 400 ms window between touch hits), not only with its swing; the axe swing is 2x faster (0.5 s per swing). The hero's attacks, skill-card weapons and lightning aim at the nearest target, a regular enemy or a boss alike, with no boss priority.
- **Enemy toughness** (feature 016, replaces feature 014's 3 / 6 hit target and 1.0372 growth). The target (feature 041, replaces feature 016's 2.5 s time to kill) is a **one-hit opening**: for the first 2:00 of every stage a hero geared for the stage kills a regular enemy (the grunt and the runner are checked) with one basic attack on every stage 1 to 50, and the level-1 hero with the starter weapon does too on stage 1. From 2:00 the grunt and the runner take at least 2 hits. Time to kill is still reported for the reference hero.
  - **Reference hero**: a full 7-slot set of the band's newest rarity at **+0**; the hero level the pacing model gives a player on first reaching the stage, where the hours on each earlier stage are the expected time to its first win at an **80% win rate** (only this level model uses 80%; material and gear pacing keep 50%); all of that level's passive points spent on the class's damage passives. The base hero (level 1, common +0 weapon) is reported, not a target (stage 1, feature 041: 0.33 s, one hit on a 19 HP opening grunt).
  - **HP rule**: HP scale of a stage = `BAND_HP_STEP[tier]` x `BAND_HP_GROWTH[tier]` ^ (stages into the band), tier = the newest rarity of the stage. Growth: common 1.0835, uncommon 1.011, rare 1.008, epic 1.0049. Step at the band's entry stage: common 1, uncommon 1.851, rare 2.565, epic 4.034 (HP never falls at an entry). Every archetype's base HP is x19.45 (`ENEMY_HP_MULTIPLIER`, re-fit from 24.08 by feature 031 after the class set bonus was removed; stage 1 grunt 233 HP). The common-band growth is above the plan's 1.02 to 1.03 estimate because the 80% level model lifts the hero from level 1 to about 7 between stage 1 and stage 2. Damage stays x1.06 per stage.
  - **Strength steps** (feature 041, regular enemies, i.e. every type except the boss and the elite): HP and damage are constant between six steps, multiplying the stage's start strength: 0:00 HP x0.08, damage x1; 2:00 x0.6 / x1.3; 5:00 x1.5 / x1.9; 7:30 x2.6 / x2.7; 10:00 x3.8 / x3.9; 12:30 x6.5 / x6.5 (`REGULAR_STRENGTH_STEPS`; step times are fractions of the stage length). The last step is within 10% of the old smooth end value. Opening damage is as before. A stage-1 grunt has 19 HP in the opening and 140 HP from 2:00. Crowd check (feature 041): in the first 30 s the reference hero's kills a second by basic attacks (attacks a second / hits to kill) must be at least the arrival rate, on stages 1, 10, 20, 30, 40 and 50 and for the no-gear hero on stage 1; the balance report lists arrivals and kill capacity per class and the hits per step.
  - **Over the stage (bosses and elites only since feature 041)**: HP and damage both rise x6.9 from 00:00 to 15:00 (`TIME_HP_DAMAGE_RISE`, user decision: one constant for both; end-of-stage damage is about 2x what feature 015 gave). 6.9 was the smallest 0.01 step for which the reference stat-card build (attack, attack speed, crit at 03:00, 06:00, 09:00, 12:00; basic attack only) never killed a grunt faster at 06:00, 09:00 or 12:00 than at 03:00; the margin was about 0.1% on stage 1. Feature 028 (FR-025) relaxed the check: the time to kill at 06:00, 09:00 and 12:00 may be up to 5% shorter than at 03:00 (it covers only the time to kill one grunt with the basic attack; later minutes stay harder overall because the timeline sends many more enemies). Any retune of HP, card values or the level model must rerun that check.
  - **Bosses and mini-bosses** (keep the smooth x6.9 rise, unchanged by feature 041): the boss has its own factor on top (`BOSS_HP_FACTOR` 0.0945) so boss 1 takes about 45 s for the geared hero (45 to 51 s over stages 1, 10, 20, 30, 40 and 50; no cards). Boss 2 and boss 3 take about 86 s and 164 s for the same hero without cards; accepted by the user, to be tuned in Phase D. A mini-boss (elite) has **50% of the boss HP** of the same stage and stage time (`ELITE_BOSS_HP_SHARE`, user decision), on every difficulty, so it never exceeds the boss.
  - Active skills are not modelled in the check; they are judged in play with the dev Performance overlay.
- **In-run skills and level** (feature 028): the set is 6 active skills (Twin Fang, Fireball, Shuriken, Toxic Pool, Wind Boomerang, Golden Ward), each with a paired passive that unlocks its level 5 Mega, and 7 passives (Might, Haste, Swift Feet, Vitality, Critical Eye, Deadly Strikes, Focus; Focus is unpaired). A run holds 6 active and 6 passive slots, every skill has 5 levels, and when nothing can be offered a level-up shows fallback cards (heal or gold). The run level curve (feature 041, was `30 + 15 x (level - 1)`) has two parts, scaled by the stage's expected XP: `6 + 8 x (level - 1)` XP to leave levels 1 to 6 (6, 14, 22, 30, 38, 46), then `46 + 27 x (level - 6)` from level 7 (`RUN_XP_STEP` 27). The first level-up comes at about 9 s on stage 1 (7 to 13 s over the stages), run level 6 or 7 by 2:00, and the final level stays about 20.
- **Basic-attack cards** (feature 040, 2026-11-22): each hero has one in-run card that upgrades its own basic attack: Warrior Cleave (Mega Trinity Slash), Archer Multishot (Mega Hunter's Volley), Mage Chain Lightning (Mega Void Storm). Level 1 is the plain basic attack, free and with no slot; levels 2 to 5 are offered as normal cards and take an active slot, and the level 5 Mega needs Haste like every other active (weight 15, epic). Cleave widens and lengthens the swing (reach at most x1.15, also at Trinity Slash), then slashes behind, then pushes more often, then the Mega "Trinity Slash" hits all around with three slashes; a hit pushes an enemy back a short fixed distance (24 px) by chance, 30% rising to 50% across the levels, and the plain sword at level 1 pushes at 30% too; bosses are never pushed; Multishot fires 2, then 3 arrows at different enemies, then pierces, then 5 golden piercing arrows (Hunter's Volley looks like a gold comet: solid gold arrows with a glow, a fading trail and sparkles); Revision 2 (2026-11-26): volley arrows leave in separate lanes 24 px apart, and side arrows without a target of their own are 16 degrees apart and turn toward their lane's side, so at launch no arrow without a target of its own crosses the volley (an arrow with its own target flies straight at it); Revision 3 (2026-11-29): every arrow of a shot with 2 or more arrows is locked on one of the shot's enemies: the arrows still leave in the fan, fly out for 100 ms, then curve onto their enemy and follow it (the nearest enemy takes the extra arrows, a lone boss takes every arrow, so the Archer hits bosses much harder; arrows whose enemy dies fly straight on; the golden trail follows the curve); Chain Lightning bounces to more enemies, then adds a second bolt, then 3 purple bolts (Void Storm has a dark-void look: violet lightning with a dark outline and a soft shadow); every Mage bolt follows the staff. Trinity Slash (Revision 2, 2026-11-26; was named Whirlwind) is three slashes at once around the hero with an Inferno look: red-black slashes with a hot core, gold ember sparks along each slash, and a soft dark-red shadow on the ground inside the ring; levels 1 to 4 keep the orange fire slash. Mega offer rule (all Megas, skill and basic-attack): once a Mega is unlocked, about 80% of level-ups offer one in the first slot and the other 20% offer no Mega; a Mega is always offered when Megas are the only real cards left. The Archer's bow is slower: 1600 ms base cooldown (was 1000) with x1.9 arrow damage (x2.0 failed the 2.0 s grunt time-to-kill floor), with or without the card.
- **Enemy types** (feature 016). Each special type has a first stage (swarmer 3, shaman 6, bomber 9, shieldbearer 13, splitter 16) and a different way to fight:
  - **Swarmer**: groups of 8 to 12 from one edge, fast, a quarter of a grunt's HP, no gold.
  - **Shaman**: stops at about 260 px (it chases beyond that, with the crowd separation push like every walker) and fires one slow bolt every 2.5 s at the hero's position; the bolt lives 3.0 s (480 px), so a moving hero dodges it. It backs away when the hero closes in, but can be cornered. At most 200 bolts alive.
  - **Bomber**: runs in, stops at about 60 px, flashes 0.8 s and explodes (80 px blast, hero only). Killed in the flash it gives its normal reward; an exploded bomber gives nothing.
  - **Shieldbearer**: stops projectiles that hit its 120 degree front arc (arrows and projectile cards); sword swings, staff lightning and area damage hurt it normally. It turns slowly, so a hero can get round it.
  - **Splitter**: bursts into 3 small fast copies with 30% of its HP each; the copies do not split and share the parent's XP and gold.
  - **Placement**: from stage 3 a stage features at most 3 special types besides grunt, runner and brute. A type debuting on a stage takes one slot; the other slots rotate over the unlocked types in start-stage order. A featured type enters the stream at **06:00 on its first stage and one minute earlier on each later stage, down to 02:00**; its first regular spawn after the entry minute is that type, then it joins the mix by weight.
  - Looks are placeholders (tints and sizes on the orc sprite) until the visual polish milestone. A later feature adds the remaining roster types and the focus rework.
- The stage selection shows all 50 stages in a swipeable carousel (no jump buttons); the picker opens on the selected stage, and a hard flick moves up to 10 stages at once.

**Gear rarity by stage**

- Rarity depends only on the stage played and the source (kill, mini-boss chest, boss chest), never on what the player owns. Every drop is an independent chance from the run's seed; nothing arrives on a schedule.
- **Unlock bands** (feature 026, replaces the entry stages of 013): stages 1-14 unlock common and uncommon (newest tier uncommon), 15-29 add rare, 30 and up add epic. Legendary is a separate chase from stage 41. No source drops a tier that is not unlocked, except the boss chest's early tier below.
- **Shares of the newest tier** rise linearly across the band (stages 1-14, 15-29, 30-50, held from 50): regular kill 10% to 60%, mini-boss chest +15 points (25% to 75%), boss chest +30 points (40% to 90%), each taken from what legendary and the early tier leave. The rest splits over the older unlocked tiers with each older tier at half the share of the tier above it (stage-50 kill: epic 60%, rare 22.9%, uncommon 11.4%, common 5.7%).
- **Boss chest early tier**: on stages 10-14 a boss chest holds rare at 2 / 4 / 6 / 8 / 10% of its pieces, and on stages 25-29 epic at the same steps, before the band unlocks it.
- **Legendary is unchanged**: from stage 41 to 50 a mini-boss chest piece is legendary 0.05% to 0.2% and a boss chest piece 0.5% to 2%; regular kills never drop it.
- **Chests**: every mini-boss and boss chest holds gold, diamonds and 1 to 3 drops, on every stage and difficulty. Drop 1 is always gear; drops 2 and 3 are each gear or one material (a scroll, an Enhancement Stone or a Purity Stone), rolled on their own. Drop counts (1 / 2 / 3 drops): mini-boss chest 70 / 22 / 8%; boss 1 50 / 35 / 15%; boss 2 30 / 45 / 25%; boss 3 15 / 45 / 40%. Gear in a chest rolls its own drop options (4.3).
- **Upgraded drops**: every gear piece from every source can drop already upgraded: 30% of kill pieces, 50% of mini-boss chest pieces and 80% of boss chest pieces come as +1 to +5, each level half as likely as the one below (about 52 / 26 / 13 / 6.5 / 3.2%). A dropped +N piece is the same as one the player upgraded to +N, without invested diamonds.
- **Hard** gives 1.5x a normal run's gear at the same rarity. Chests are identical to normal; the per-kill gear chance carries a per-stage factor derived from the chest rules (about 0.76 on stage 1 to 0.66 on stage 50).
- **Replays and the below-frontier factor** cut materials only. A chest's gear, rarity and upgrade levels never shrink; a chest slot whose material the cut removes stays empty (the chest has one drop fewer), it never turns into gear.
- **Enemy HP keeps the old tier table** (feature 026): enemy toughness and the reference hero of feature 016 (its 2.5 s target was replaced by the one-hit opening in feature 041) still use common 1-7, uncommon 8-14, rare 15-29, epic 30-50, separate from the new drop bands.
- **Stat multipliers**: common 1.0, uncommon 1.25, rare 1.6, epic 2.1, legendary 2.85 (was 3.0). Rule: an item at +15 is stronger than the next tier's item at +8 (a new tier passes the old one's +15 at about +9 to +11), so a new tier pays off once upgraded too.
- **Information, not targets** (frontier model, 1 hour of play on the stage, `tests/unit/data/gearScarcity.spec.ts`; feature 026): a full normal run gives about 43.5 gear pieces on stage 1 (was 26), 58 on stage 15 and 88.6 on stage 50 (was 70), of which about 36 to 43% are upgraded and about 0.6 to 1.0 are +5. Hours to a full 7-slot set of the newest tier: about 0.7 h of uncommon on stage 1, 0.25 h on stage 8, 0.6 h of rare on stage 15, 0.26 h on stage 20, 0.5 h of epic on stage 30, 0.15 h on stage 41, 0.10 h on stage 50. A legendary item takes about 10 h on stage 41 and 2.7 h on stage 50. Time in a band is set by stage difficulty (tuned in Phase D toward leaving a band when that tier's gear is around +8 to +10).

### 4.4a Class affinity

- Some stages are easier with a particular class (enemy types, layouts, boss mechanics), which pushes players to build all three heroes.
- Players may still use any hero on any stage.
- **Shieldbearer** (feature 016) leans to the Warrior and the Mage: the Archer's arrows and projectile cards are stopped from the front, while the sword swing and staff lightning always land. The Archer has to get round the side or back.

### 4.4b Healing pickups and the view

Decided in feature 043 (2026-12-04).

**Healing pickups**

- **Meat** heals 30% of max HP, the same share as the heal card (feature 028). **Elixir** heals to full.
- **Default schedule** (stage data, the same on every stage and on hard): a meat at 2:00, 4:00, 7:00, 9:00, 12:00 and 14:00 of stage time. Nothing drops before 2:00 and nothing in the 20 s before a boss. A stage may carry its own schedule of meat and elixir entries (a later feature).
- **Elixirs** drop from the 5:00 and 10:00 bosses, one each, next to the boss's chest (not on top of it). The last boss ends the stage and drops none. Regular enemies and mini-bosses drop no healing.
- **Where**: a meat lands anywhere on the map, off props, obstacles and other objects on the ground, at least 100 px from the hero; the spot comes from the run seed.
- **No pull**: the hero eats healing only by walking over it. The pickup radius and the magnet do not reach it. It never expires. It is eaten even at full HP (the heal is wasted).
- **At most 3 meats wait** on the ground; a meat that comes due while 3 wait is skipped, not delayed. Elixirs are never skipped.
- **Edge arrow** (Revision 3, 2026-12-05): a healing pickup outside the visible view shows a small arrow at the screen edge pointing from the hero towards it, with the pickup's own icon beside it on the inner side (orange arrow for meat, light blue for an elixir). The arrow slides along the edge as the hero moves, stays below the top HUD bar, and disappears the moment the pickup is in view or eaten. There is no pull and no minimap.
- **Victory**: healing left on the ground vanishes and is not pulled to the hero. Hard mode follows the same rules.
- **Resume**: the pickups on the ground and the schedule's progress are saved with the run's loot and come back after a resume.

**View rules (screen-fair combat)**

- Attacks that choose a target (basic attacks, aimed skills, chain lightning, Toxic Pool) choose only among enemies and bosses whose centre is inside the visible view. Area, orbiting and swing attacks and shots already in flight are unchanged.
- Every enemy the stage sends (stream, rush, ring, swarm, mini-boss) starts inside the view or up to 100 px beyond it, and at least 220 px from the hero. A swarmer group keeps its 40 px radius inside that. About one in four stream enemies starts on screen. The ring follows the view as an oval around the hero.
- The boss starts inside the view when its fight begins. The arena is unchanged. The number, timing and strength of enemies are unchanged.

### 4.5 Focus targeting

- Heroes auto-target the nearest enemy, as today. The player can also **focus** a specific target: tap it to focus, tap again to clear.
- A target can be any unit: enemies, bosses, and other players in PvP.

### 4.6 Leaderboards

- **One leaderboard per stage**, open to any hero, with the hero's class shown next to each score. A class filter on the board is a cheap optional extra.
- **Score**: how fast the stage was cleared and how much damage was taken. Damage counts as a **percentage of max HP**, so tank builds aren't penalized.
- Only server-checked runs are ranked (see 6.3). Pay-to-win guardrail: no bought combat advantage may count on a leaderboard (see 5.3).
- Each stage has **two boards**: an all-time board and a seasonal board. A season is the same scores filtered by date range, so seasons cost little to build and give events and new players something to aim for.
- Later option: **events with fixed loadouts** (everyone gets the same hero and gear), so skill rather than gear decides the winner.

### 4.7 Events

Timed events: new stages, modifiers, boss rushes, and leaderboard seasons. Events, not daily chores, are what bring players back.

### 4.8 Social and trading

- **Friends**, then **guilds**.
- **Trading**: direct trades first, then an **auction house** priced in gold, diamonds or gems.
- **Bound items**: each item definition has a flag saying whether it binds to the player when equipped. The default is that **legendary items bind when equipped**; tune it per item during beta. Unequipped items stay tradeable, so lucky drops can still be sold. Stones and scrolls are always tradeable.
- Guardrails:
  - an auction house fee, which removes currency and limits inflation,
  - trade limits for new accounts, against bots and gold farming,
  - a full trade log on the server.

### 4.9 Multiplayer

- **Co-op first**: 4–5 players against a very strong boss.
- **PvP later**, in teams of up to 4–5 players.
- With the expected player count (section 6.6), **asynchronous guild bosses come first**: one shared boss health pool, each member's runs chip away at it, and rewards depend on how much each member contributed. This works with few players online and doesn't wait on separating the run logic from Phaser.
- **Real-time co-op comes next**: matchmaking within a guild or friends list first, and each player gets their own loot rolls (no fighting over drops).
- PvP against other players' saved builds controlled by the AI is an option before real-time PvP.

## 5. Economy and monetization

### 5.1 Currencies

| Currency | Earned by | Used for |
|---|---|---|
| Gold | Runs | Upgrades, general costs, trading |
| Diamonds | Runs (rarer) | Upgrades +6 and up, trading |
| **Gems** (premium) | **Real money (about $1 per gem, sold in bundles)**, or selling loot to other players | Cosmetics, inventory space, buying from other players (temporary buffs on hold, see 5.3) |
| Materials (scrolls, stones) | Drops from kills, mini-boss chests and boss chests, by chance | Every upgrade (a scroll of the item's rank, four ranks tied to the rarity bands), enhancement (stones); stacks of 5 in the inventory's Materials tab; tradeable. Stones follow the same stage-based budget model (half the pre-026 budget since feature 026) |

### 5.2 Rules that never change

- **Gems can never be turned back into real money**, and nothing else can be cashed out either. Cashing out would make the game a gambling or financial service legally.
- All currency and item changes happen on the server and are logged.
- Odds for anything random are shown to the player.

### 5.3 What gems may buy

- **Yes**: cosmetics, inventory space, and items from other players (auction house or trades).
- **Temporary buffs**: **put aside**, to revisit later. Whatever is decided must not decide competition (pillar 4). Drop-rate buffs are the hard case, since more drops means more loot to sell for gems.
- **No**: upgrade odds or protection, upgrade materials, diamonds or gold bought from the game, combat power that counts in competition. Gems reach gold and diamonds only through other players (trades and the auction house).

### 5.4 Selling gems

- Mobile: Apple and Google in-app purchases (they keep 15–30%). Web: a card payment provider such as Stripe.
- Gems are tied to the account and work on every platform. App store rules still require gems to be purchasable in-app on mobile.
- Purchases are checked with the store on the server before gems are credited.

### 5.5 Known risk

Paying for gems and spending them on other players' loot is **pay-to-skip**. Diablo 3's real-money auction house showed this can make finding loot feel pointless. Bound items, auction fees and the rarity of the best items exist to protect the "find it yourself" loop. Tune them in beta.

## 6. Architecture

### 6.1 Always online, the server owns player state

- The game **requires a connection**. The server is the only source of truth for currencies, inventory, gear, upgrades, enhancement, hero levels and skills, unlocked stages, and leaderboard scores.
- The game sends **actions** (for example "upgrade item X", "equip Y", "run finished: stage, time, damage taken, drops"). The server validates each one, applies it, and returns the new state.
- The device keeps a **cache** for fast display only. It is never trusted.
- This replaces the earlier plan of syncing the whole save from the device (see section 9).

### 6.2 Runs

- A run plays on the device. The server starts it (stage, difficulty, hero, loadout, **random seed**) and receives the result at the end.
- Rewards are granted by the server, within limits it computes from the stage, the time played and the drop tables. A result outside those limits is refused.
- **Losing the connection during a solo run pauses the game** until the connection returns, then the run continues. Results are never held back on the device.
- Co-op, PvP and timed events don't pause. The match goes on without a disconnected player; whether and how they can rejoin is decided in each of those features.
- Nothing is playable offline: without a connection the game shows that one is needed.

### 6.3 Making runs checkable later

- New gameplay code should keep **game rules separate from Phaser's drawing** where it can, so the run logic can later run on the server.
- Runs record their seed and the player's inputs. Once the logic can run on the server, the server can **replay a leaderboard run** to verify it.
- Until then, leaderboard runs are checked for plausibility only.

### 6.4 Real-time multiplayer

- Co-op and PvP matches MUST be **run on the server** from the first version. One player's device acting as host is not allowed, because PvP can't trust any single player's device and a host-based co-op would need a rewrite for PvP.
- This needs the run logic separated from Phaser (6.3). It is the **biggest technical risk** in this plan, so do an early **spike** to estimate the effort before committing to dates.

### 6.5 Platforms

- Web (Netlify) now. Android and iOS through Capacitor (M17). Consoles maybe much later.
- One account and one server-owned state on every platform.

### 6.6 Hosting, scale and cost

- Expected scale: up to about **100 players in the first year**. Budget: **$60–80 per month**.
- At this scale, a server-owned economy plus real-time matches is expected to cost about $15–40 per month on Railway, so cost does not limit the architecture. Check before adding paid services (email volume, logging, analytics).
- A small player base means few players online at once. Prefer features that work with few concurrent players (section 4.9).

### 6.7 Security

- Server-side checks on every action, rate limits, and logs of trades and currency changes.
- New accounts can't trade until a minimum account age or level.
- Payment receipts are always checked on the server.
- **Moderation tools, required before the public test** (not needed for the friends beta):
  - an admin can freeze or ban an account and remove leaderboard entries,
  - an admin can look up an account's trade and currency history (feature 024 added currency and item corrections with a per-player history of admin changes; freezing, banning and leaderboard removal stay open),
  - the server automatically flags impossible results into a list for review.

  Admin-only server routes or a simple admin page are enough.
- The constitution's Principle VII applies to all of it.

## 7. Constitution changes (done)

All made with `/speckit-constitution` on 2026-10-15 (v2.0.0, then v2.1.0):

- **Principle II** is now **Server-Owned Player State**: the game requires a connection, the server owns player state and changes it only through validated actions, and the local save holds only a display cache, settings, auth state and a run in progress.
- **Principle VIII (Fair Economy)** covers the economy: no cash-out, a ledger for every currency and item change, odds shown, nothing that decides competition can be bought.
- **Principle IX (Server-Run Multiplayer & Portable Run Logic)** covers server-run multiplayer and new gameplay rules written as pure logic without Phaser (6.3).
- **Principle I (the bridge)** was reviewed in v2.1.0: the server may import values from the shared pure folders `src/types` and `src/data`, so it can apply the game's own rules.

## 8. Roadmap (proposed, order not final)

1. **Vision and constitution**: this document, then the constitution amendment.
2. **Server-owned player state** (replaces the current 007): server-owned inventory, currencies, gear and progress; an action API; runs started and checked by the server; the game requires a connection. **Everyone starts fresh**: progress stored only on devices is not moved into accounts.
3. **Single-player depth**: helmet, gloves and boots slots; class bonuses; upgrades to +15 with failure rules and rare materials; enhancement stones; stages that favor each class; focus targeting.
4. **Leaderboards** (per stage, plausibility-checked), then timed events. **Friends beta starts around here.**
5. **Social**: friends, guilds, direct trading, bound items.
6. **Gems and moderation**: the store, in-app and web purchases, the auction house with its guardrails, and the moderation tools (6.7). **Public test.**
7. **Multiplayer**: asynchronous guild bosses; separate run logic from Phaser (the spike is done early); real-time co-op bosses; then PvP.
8. **M17 mobile packaging** fits in parallel with steps 4–6.
9. **Visual polish** (one of the final milestones): hero art is done (feature 017, 2026-11-01), and so are the item icons in the inventory tiles and the ground loot art (feature 025, 2026-11-04). What remains: real art for enemies (for example the goblins in the chibi series' 3/4 view), more gear looks (more chibi characters from the series, recolours), plus a richer upgrade glow on the hero closer to MU Online. It builds up by level: the outline from +6, a soft halo from about +9, flowing energy over the item from about +11, and sparks at +14 and +15. All of it is made in code from the item's own art (Phaser filters, no extra glow assets), with a matching version on the Character screen (the outline and the knockout glow copy are already on the new hero art). Pair it with a low/high graphics setting (low keeps only the outline), and check the frame rate on the iPhone 11 again.

## 9. What happens to feature 007

- Feature 007 is **server-owned state** (`specs/007-server-owned-state/`), and it has shipped: the server owns player state and runs, every device gets a guest account, and there is no local save. The whole-save sync draft (`specs/007-cloud-sync/`, offline-first) is replaced; it stopped at clarification because it conflicts with section 6.1.
- Its answers carry over to roadmap step 2:
  - Q1 = always ask the player when two copies of progress conflict.
  - Q3 = signing out doesn't leave one account's progress on the device for another account.
- With the server owning state and everyone starting fresh, step 2 has no device-versus-account choice and no move of local saves into accounts.
- Resolved: 007 is server-owned state; the next feature takes the next number.

## 10. Open questions

1. **Temporary buffs for gems**: put aside on 2026-10-14. Decide before the gems feature (roadmap step 6): which buffs exist, and whether drop-rate buffs are allowed (5.3).

2. **Follow-up ticket, goblin and orc sheets** (from feature 017): shrink the enemy sprite sheets with the same build script as the hero art, then delete `src/assets/enemies/orcs/`. Not blocking; it belongs to the visual polish step (roadmap step 9).

Answered on 2026-10-14 and moved into the sections above: failure rules for +6 to +10, bound items, gems for diamonds or gold, offline play, losing the connection mid-run, existing device progress, co-op order, leaderboard seasons, moderation tools. Answered on 2026-10-19: exact upgrade numbers (4.2, feature 010).

## 11. Decision log

| Date | Decision |
|---|---|
| 2026-10-14 | The game is always online and the server owns all player state; offline play is dropped (needs a constitution amendment). |
| 2026-10-14 | A paid gem currency is planned (about $1 per gem); loot can be sold to other players for gems; gems never turn back into money. |
| 2026-10-14 | Gems buy cosmetics and inventory space (temporary buffs later put aside), but nothing that decides competition. |
| 2026-10-14 | No daily rewards, energy or battle pass; timed events are fine. |
| 2026-10-14 | Any hero can equip any gear, with class bonuses; new helmet, gloves and boots slots. |
| 2026-10-14 | Upgrades go to +15; items are never destroyed; at high levels a failure can drop the level by 1. |
| 2026-10-14 | Stones and scrolls are tradeable; some items bind when equipped. |
| 2026-10-14 | One leaderboard per stage, open to any hero; score = clear time + damage taken (as % of max HP). |
| 2026-10-14 | Co-op bosses come before PvP; both run on the server. |
| 2026-10-14 | Platforms: web, Android, iOS. Beta testers: friends first, then a public test. |
| 2026-10-14 | Scale is about 100 players in year 1, with a budget of $60–80/month. |
| 2026-10-14 | Upgrades: no level drop up to +7; from +8 a failure can drop the level by 1. Upgrading is meant to be hard. |
| 2026-10-14 | Binding is a per-item flag; by default legendary items bind when equipped. |
| 2026-10-14 | Gems never buy diamonds or gold from the game; only through other players. Gem buffs put aside. |
| 2026-10-14 | Nothing is playable offline. A solo run pauses when the connection drops; co-op, PvP and timed events don't pause. |
| 2026-10-14 | Everyone starts fresh in the beta; progress stored only on devices is not moved into accounts. |
| 2026-10-14 | Asynchronous guild bosses come before real-time co-op. |
| 2026-10-14 | Each stage has an all-time and a seasonal leaderboard. |
| 2026-10-14 | Moderation tools (ban or freeze, remove scores, trade history, automatic flags) are required before the public test. |
| 2026-10-19 | Class bonus is a set bonus over weapon, armor, helmet, gloves and boots: 2 own-class pieces +10%, 4 pieces +20%, 5 pieces +30% on those pieces' stats; amulets and rings classless; hero–weapon synergies unchanged (feature 009). |
| 2026-10-19 | Upgrades to +15 use ladder B (table in 4.2). Rare scrolls come only by chance (boss chests at waves 20/30, dismantling high gear). Gear glows per level from +6; a hero aura shows when all 5 class slots are +11 or higher (feature 010). |
| 2026-10-20 | The equipped weapon and armor glow along their own outline on the hero (run and Character screen) from +6, in their own level's step; other slots never glow on the hero (feature 010). |
| 2026-10-21 | Feature 010 keeps the plain outline. A richer, MU Online-like glow (halo, flowing energy, sparks by level, made in code) moves to the visual polish milestone (roadmap step 9). |
| 2026-10-21 | Enhancement (feature 011): 12 options with ranges and caps, 1/2/3 options at 65/27/8%, Purity Stone required to reset (drops 5x rarer, no dismantle source), drop curve with archetype multipliers, +2% per wave and +5% per stage (about 0.05 stones per normal stage-1 run, 0.5 on stage 5, hard about 5x). Options stay with the item. The dismantle rare scroll chance is removed. The skill tab is named "Skills". |
| 2026-10-21 | Dismantling an enhanced item asks for confirmation and lists the options lost; an item without options dismantles in one tap. |
| 2026-10-22 | Ranked scrolls (feature 012): four scroll ranks tied to the rarity bands, one scroll of the item's rank per attempt (1/2/3 by step, about 225 to +15), stacks of 5 in an inventory Materials tab, no scroll currency pill. Drops follow a stage-based budget (0.18 scrolls per normal stage-1 run, 0.82 on stage 5, boss chests inside it, hard 1.5x), rank odds by stage (85/11/3.5/0.5% moving to 40/30/20/10%) and a below-frontier factor; pacing target about 9 days to +10 and 75 days to +15 at 1 h a day on stage 5. Old scroll and stone balances are written off by the migration. |
| 2026-10-23 | Feature 013 design session: 50 stages from a formula (waves 10/15/20/25/30 per block of 10 stages); boss waves only on round waves with about half a wave of regular enemies; more than one boss on late stages (2 on stages 21-40, 3 on 41-50, at most 5 on hard); per-stage enemy HP/damage, count and speed scaling; a table of start stages for new enemy types (feature 014); the stage unlocks by clearing the one before; pacing anchors move to a per-wave material budget. |
| 2026-10-25 | Gear rarity by bands instead of a curve: entry stages uncommon 8, rare 15, epic 30, legendary 41; newest-tier share 10% to 90% per band; a boss chest holds at most one gear item (25% on the first boss wave, +25 points per later one) of the newest tier; the legendary stat multiplier goes from 3.0 to 2.85 so +15 beats the next tier's +8; hard's gear factor is set per stage (1.5x a normal run); the pacing model's wave length grows (22 s, +0.2 s per stage, 30 s from stage 41); the server refuses a chest claim whose index is at least the bosses so far. |
| 2026-10-26 | Gear sources may tie in rarity (a chest at least as rare as an elite); no enemy is skipped, with one 500-alive limit on every device; a test-only switch lets the developer chest always hold gear in development test runs, and neither it nor developer chests can reach a real player; passive points and hero XP rework moves to the next feature together with chest drop options. |
| 2026-10-26 | Combat tuning for the longer stages: enemies hurt by touch with a 400 ms window between touch hits, the axe swing is 2x faster (0.5 s per swing), and the hero aims at the nearest target (regular enemy or boss) with no boss priority. |
| 2026-10-26 | Drop options (feature 014): 3% of boss chest gear on weapon, armor, helmet, gloves and boots carries 1 to 3 permanent drop options in a group apart from stone options; a Purity Stone never removes them; stones skip their kinds; both groups share the per-hero caps (up to 6 options per item). |
| 2026-10-26 | Hero XP (feature 014): a rising cost per level, about 40 min to level 10, 12 h to level 25 and 60 h to level 50; XP per run scales with wave length so XP per hour is flat across stages, victory doubles it. |
| 2026-10-26 | Replay XP is cut per hero by the material rule's numbers (full on the hero's highest cleared stage and 2 below, x0.75 per stage, floor 10%), from the hero's own highest cleared stage; stage unlocks stay per player; the stage card shows each hero's XP percentage. |
| 2026-10-26 | Passive points are per hero, one per level gained (49 at level 50) and derived, not stored; the tree is ranked (28 nodes, ranks cost 1) with exclusive forks, 49 points per full path; no tree reset yet. Old progress is reset by a migration (sole player). |
| 2026-10-26 | Combat balance (feature 014): enemy HP x88/12, HP growth 1.0372 per stage, damage 1.06; a level-1 hero needs about 3 hits (class mean) on a stage-1 grunt and 6 on stage 20. New enemy types move to feature 016. |
| 2026-10-29 | Timed stages (feature 015): waves are replaced by a 15:00 stage clock with bosses at 05:00, 10:00 and 15:00 in a 400 px arena (clock paused during the fight), timeline events and mini-bosses, hard = 2.5x spawn density and a stronger boss, an enemy cap that skips spawns, boss chest gear chance 25/50/75% by boss, materials and hero XP per minute of stage time. New enemy types move to feature 016. |
| 2026-10-30 | Enemy toughness rule (feature 016): HP = base x24.08 x band step x band growth^(stages into the band) x 6.9^(stage fraction); boss x0.0945 on top; mini-boss = 50% of the boss HP. Damage rises with the same 6.9 over the stage (one constant for both, user decision). Replaces the 1.0372 per stage growth of feature 014. |
| 2026-10-30 | Combat balance target (feature 016): a hero geared for the stage (full 7-slot set of the band's newest rarity at +0, the pacing model's level at an 80% first-win rate, all passive points on damage) kills the stage's grunt at 00:00 in 2.5 s +/- 20% on every stage 1 to 50, and the reference stat-card build never kills a grunt faster at 06:00, 09:00 or 12:00 than at 03:00. The base hero's TTK is reported only. Boss 2 and 3 fights (about 86 s and 164 s without cards) are tuned in Phase D. |
| 2026-10-30 | Enemy types (feature 016): swarmer (stage 3), shaman (6), bomber (9), shieldbearer (13), splitter (16); at most 3 featured per stage, entering at 06:00 on the first stage and one minute earlier per stage down to 02:00. The caster is removed. Feature 017 holds the other roster types. |
| 2026-11-01 | Hero art (feature 017): the first prototype on the 4-Direction packs is replaced by CraftPix chibi packs, because their 3/4 view fits the game better (one view, mirrored, no per-direction art). Five packs: Armored Knight, Archer and Shaman as gear looks; Archer, Barbarian and Mage (661390) and Magician (781165) only for the bare Barbarian Warrior body and arms and each hero's own head and face (faces never change with the helmet; a closed visor, the Templar helmet, hides it). The CraftPix licence allows commercial use and changes but not sharing the raw packs or AI training, so the packs stay outside the repository and only baked output is committed: bone frames from the packs' Spriter rigs, per-image placements and two resized atlases, under a 1 MB budget. Theme picks the pack and rarity picks the character (1st, 2nd, 3rd). The game's own weapon PNGs are held in the right hand on top of the arm, which stays still in Idle and Walk; the item glow keeps its knockout copy of the armor; the hero hitbox no longer flips; the hero shows a Died clip for 1.5 s before the result screen. |
| 2026-11-04 | Item art (feature 025): every item has a picture in the inventory tiles and on the ground in runs. Armor, helmet, gloves and boots icons are built from the hero look the item gives (36, one per rarity rank); rings and amulets use six jewelry icons, stones two gem icons and the four scroll ranks one scroll icon tinted per rank (CraftPix packs outside the repository, only baked WebP committed under a size budget); weapons keep their pictures. Ground loot shows the dropped item at about 28 px with a thin, unpulsing rarity aura drawn live, a scroll's rank is fixed at spawn, boss and mini-boss chests spill their stones and scrolls on the ground, and a mouse click on a ground item shows a name-only tooltip without pausing the run (touch opens none). This completes the item-icon part of roadmap step 9. |
| 2026-11-04 | Chest and gear drop redesign (feature 026): unlock bands (uncommon 1, rare 15, epic 30, legendary chase from 41) with newest-tier shares kill 10 to 60%, mini-boss chest +15, boss chest +30 and each older tier at half the one above; boss chests hold an early rare (stages 10-14) and epic (25-29) at 2 to 10%; every mini-boss and boss chest holds 1 to 3 drops with drop 1 always gear and drops 2-3 gear or a material (slot weights 1200 mini, 1500 boss); every gear piece can drop at +1 to +5 (30 / 50 / 80% for kill / mini-boss chest / boss chest); every chest piece rolls 3% drop options, kills never; stones halved and Purity a fifth of stones, scrolls unchanged per run; the hard kill gear factor is derived (about 0.76 to 0.66) so hard stays 1.5x normal; replays cut materials only (an empty slot); enemy HP keeps the old tier table. |
| 2026-11-06 | In-run skills rework (feature 028): 6 active skills with paired passives and Megas, 7 passives, 6 + 6 slots, 5 levels each, fallback cards (heal, gold) when nothing can be offered, a skill chest from the bosses at 05:00 and 10:00 that upgrades three skills, and a run level curve of `30 + 15 x (level - 1)` scaled by the stage. The FR-025 grunt check allows the time to kill at 06:00, 09:00 and 12:00 to be up to 5% shorter than at 03:00. |
| 2026-11-09 | Weapons and armor class-locked; class set bonus, ★ marker and hero–weapon synergy removed (feature 031). |
| 2026-11-09 | Enemy HP multiplier re-fit from 24.08 to 19.45 (feature 031) after the set bonus was removed: grunt time to kill 2.18 to 2.83 s over stages 1 to 50, boss 1 about 45 to 51 s; stage 1 grunt 233 HP. |
| 2026-11-16 | Combat rules (feature 036): Defense K = 100 for every hit on the hero; crit chance capped at 50% with no compensation (the Mage's mean hit about −14% on stage 10 and −37% on stage 50; grunt time to kill still 2.19 to 2.83 s); one crit roll per enemy hit; XP carry-over; the bow and staff fire as soon as an enemy is in range. |
| 2026-11-22 | Basic-attack cards (feature 040): one card per hero (Cleave, Multishot, Chain Lightning) upgrades the basic attack, level 1 free, levels 2 to 5 in an active slot, Mega needs Haste, weight 15; the Archer's bow is 1600 ms with x1.9 damage (x2.0 failed the 2.0 s grunt floor); the hero–weapon synergy planned by feature 031 now exists. Revision 1 (2026-11-23, play test): Cleave reach at most x1.15 and push by chance (30% to 50%, plain sword included, bosses never pushed) so the Warrior stays beatable; every Mage bolt anchored to the staff; Void Storm dark-void look; Hunter's Volley gold comet look. Revision 2 (2026-11-26, play test): the Warrior Mega is renamed Trinity Slash with an Inferno + ember sparks look; volley arrows leave in lanes 24 px apart (side arrows 16 degrees apart); an unlocked Mega is offered about 80% of the time. Revision 3 (2026-11-29, play check): volley arrows leave in the fan, then lock on and curve onto the shot's enemies, the nearest taking the extra arrows; a lone boss takes every arrow. |
| 2026-12-02 | Opening balance (feature 041): regular enemies die to one basic attack for the first 2:00 and then harden in five steps (2:00, 5:00, 7:30, 10:00, 12:30); arrivals 0.7 a second for 30 s, 2.0 at 2:00, full-stage total unchanged; first mini-boss at 3:00; run level curve 6 + 8 a level to level 6, then 27 a level (first level-up about 9 s); a crowd check joins the balance model. Bosses and mini-bosses unchanged. Scripted phases, the warning banner and the big wave are the next feature. |
| 2026-12-03 | Lobby UI (feature 042): Hard opens per stage only after a Normal win (server `normalWonStages`, `HARD_LOCKED`); the lobby shows one selected-stage card that opens a full-screen stage picker (a drag-and-fling carousel (swipe travel past the carousel's edge counts 3x, so a desktop mouse swipe reaches 10 stages) with the neighbouring stages peeking, no jump chips, only ✕ and Select), START follows the selected stage; upright swipeable hero cards; tabs BLACKSMITH, CHARACTER, BATTLE, SKILLS, SHOP; gold and diamond icons in the header. |
| 2026-12-04 | Healing pickups and screen-fair combat (feature 043): meat (30% of max HP, the heal card's share) at 2:00, 4:00, 7:00, 9:00, 12:00 and 14:00 as stage data, an elixir (full heal) from the 5:00 and 10:00 bosses; nowhere before 2:00, lands anywhere on the map off objects, eaten by touch only (no pull, also at full HP), at most 3 meats waiting, gone on victory, hard the same. Attacks that choose a target pick only enemies inside the view; enemies start in view or up to 100 px off screen and at least 220 px from the hero; the ring follows the view; the boss starts in view. Revision 3 (2026-12-05): an off-screen healing pickup shows an edge arrow with its icon at the screen edge, gone once the pickup is in view or eaten. Enemy counts and strength unchanged. |
