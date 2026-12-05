# 12 — Changes since the inventory

## Overview

This file is the delta log of `docs/unity-rewrite/architecture.md` section 10.5. The inventory (files 01 to 11) describes the browser game as of `5d6c15c` (2026-11-10). Every browser feature merged after that commit adds one entry here, written at its final gate. Each entry says what changed, which area files it affects, and whether the rules pack changed.

At each Unity milestone boundary, the entries that touch areas Unity has already built become a catch-up feature. Entries for areas not built yet are part of what those areas' features port.

Entry numbers in the form "06 #6" point to the Oddities list of that area file.

## Entries

### 043 Healing pickups and screen-fair combat

Affects: 01-run-loop, 02-hero-combat, 03-enemies, 04-loot-items, 09-state-persistence, 10-performance-limits.

- New healing pickups (feature 043): a meat heals 30% of max HP (`MEAT_HEAL_SHARE`, the heal card's share), an elixir heals to full. The default stage schedule is a meat at 2:00, 4:00, 7:00, 9:00, 12:00 and 14:00 (`DEFAULT_HEAL_SCHEDULE`, data per stage, 6 meats), nothing before 2:00 and nothing in the 20 s before a boss; the 5:00 and 10:00 bosses each drop one elixir 48 px left of the boss (the skill chest is 48 px right). A meat lands anywhere on the field (seeded by the run seed and the entry index, `pickHealSpot`: off props, obstacles and objects on the ground, at least 100 px from the hero). No pull and no pickup radius: the hero eats it by touching it (hero body + 12 px), also at full HP (wasted). At most 3 meats wait (a 4th due meat is skipped); elixirs are never skipped. Pickups never expire and vanish on victory. A fixed pool of 8 sprites from the loot atlas (new frames `meat` and `elixir`, 56 keys now).
- Saved with the run's loot (`LootSnapshot` gains `{ type: "heal", kind, x, y }`); the schedule cursor is rebuilt from the stage time on resume (`healCursorAt`) and after a dev jump (`healCursorAfterJump`). No server change.
- 02 #25, #19, #21, #36 (behaviour numbers of file 02): targets are chosen only inside the visible view (`isInView` on the camera's `worldView`).
- 03 #35, #91 and the `RING_RADIUS_PX` row: enemies start in the view or up to 100 px beyond it (`areaSpawnPoint`; 25% on screen), at least 220 px from the hero (a swarmer group keeps its 40 px radius clear); the ring is an oval around the hero following the view; rush and swarm points follow the same area; the boss starts inside the view shrunk by 48 px. Counts, timing and strength unchanged.
- Edge arrows (feature 043 Revision 3, 2026-12-05): a healing pickup outside the view shows a screen-fixed arrow at the screen edge pointing from the hero to it, with the pickup's loot atlas icon 26 px back towards the hero (`healArrowPlacement` in `healArrow.rules.ts`; constants `HEAL_ARROW_*` in `healing.config.ts`: margins 28 px at the sides and bottom and 120 px at the top to clear the HUD bar, arrow 18 px, icon 28 px). Arrow tint: meat 0xffa040, elixir 0x7fd8ff. Hidden in the frame the pickup is in view or eaten; shown in boss fights; pure screen-space maths, one arrow and one icon sprite per pickup slot (generated texture `heal-arrow`).
- Rules pack: new and changed pure rules (`healing.rules.ts`, `healPlacement.rules.ts`, `visibleView.rules.ts`, `spawnPoints.rules.ts`, `eventShapes.rules.ts`, `arena.rules.ts`, `basicAttackTargeting.rules.ts`) move into the Unity rules pack when those areas are built; no server rules changed.

### 039 One clock

Affects: 01-run-loop, 02-hero-combat, 05-stages-visuals, 10-performance-limits.

- 01 O2, 10 #2 (decision #2, part 1): no more half speed on 60 Hz screens after start, focus or visibility changes, or while the window is unfocused. A frame advances the game by the real time since the last frame, capped at 100 ms (no smoothing, `smoothStep: false`, no `fps.target`); time beyond the cap is dropped.
- 10 #3: frame-time comments name the 100 ms cap; the DEV overlay's frame time is the real, uncapped one, and its physics figure is the scene's own step (`DevTimings.recordPhysics`).
- 01 O3 (decision #2, part 2): the scene steps the physics world itself (Arcade `customUpdate`, `fixedStep: false`) on the same game time as every other system, in slices of at most 20 ms (one step on a 60 Hz frame); no new tunnelling at frame times up to the cap. Dev speed still speeds up every clock together. No fixed-step loop (user scope 2026-11-12; D22 stays Unity-only). The victory-collect frame steps the world too (`updateVictoryCollect(time, delta)`).
- 02 #3, #4 (decision #2, part 3): Void Blink's 0.2 time scale applies to everything on game time, bosses included, and no body velocity is changed, so nothing stays slowed after the Blink ends. `SpecialSkillSystem` reports the scale through its last constructor parameter `onTimeScaleChange`; the scene keeps it as `blinkScale`.
- 05 #2 (clock policy, architecture D20): the weapon swing, item glow pulse, hero aura and all scene tweens and sprite animations run on game time, so they slow with the Blink.
- 05 #3 (architecture 4.1): scenery keeps moving on real time while the hero dies. The dying phase lasts `max(Died clip, DEATH_SCREEN_DELAY_MS)` = 1.5 s (when the clip is longer than 0 ms; a death with no clip still pauses at once) instead of the 500 ms Died clip; the hero holds the end pose and enemies stay frozen, with no physics step.
- Planner defaults (from `plan.md`): (1) the scene clock (heartbeat, bow release, hit flash, 150 ms re-show) keeps the dev speed only and does not slow with the Blink; (2) all scene tweens follow game time (chest and drop pops, boss entry, arena wall fade, Cleave swing); (3) the death phase lasts until the result screen; (4) after a hitch over 100 ms, tweens and sprite clips catch up the full real time while the game drops what is over 100 ms; (5) only the physics is sliced (at most 20 ms), the other systems tick once per frame on the same total time; (6) the overlay's frame time is the real, uncapped time; (7) the dev speed now also reaches enemy sprite animations.
- Kept: corpses freeze during the hero's death; damage numbers and victory collection on raw time; no save change.
- Known, kept as is: the enemy and boss death-burst particle emitters (`RunScene.ts` death burst emitter, `BossDirector.ts` emitter) still run on Phaser's raw frame time, so they ignore the Void Blink and the dev speed; unchanged by 039, left for later.
- Rules pack: unchanged (`runClock.rules.ts` holds frame-time helpers, not server rules).

### 038 Server loadout and true resume

Affects: 01-run-loop, 02-hero-combat, 03-enemies (restore), 04-loot-items (restore), 08-server-contract, 09-state-persistence, 11-settled-decisions.

- 01 O5, 08 #5, 09 #5 (decision #3): a run plays with the loadout and keeps the `xpFactor` of the server's start answer; both are kept in the active-run record, and the loadout rides `cmd:start-run`. A start answer without a valid loadout is a start failure (the run does not start). The server run stays active, so the next Start gets `RUN_ACTIVE`. Gold amounts that use the gold bonus (kill gold, kill coins, chest gold piles) use the run loadout's bonus, so a chest gold pile shows what the server grants (closes the 037 gap). The `xpFactor` is stored only; the browser does not use it.
- 01 O13, 09 #1: the lobby stops sending `cmd:sync-loadout` to the game while a run is in progress; lobby gear changes do not change or redraw the running hero.
- 01 O6: a resume rebuilds the hero from the saved loadout (stats, effects, weapon, look) and restores the saved HP. Saved gear that no longer exists in the account is still used (user-confirmed 2026-11-19). A run saved before 038 has no loadout and resumes with the lobby's current gear.
- 01 O7 (decision #7, user scope 2026-11-12): the save keeps the special skill's cooldown as remaining ms (the full cooldown while the Mage's Void Blink target is held, so it resumes as a full cooldown counting down) and each active skill's progress toward its next cast; a resume restores them. Golden Ward has no cast cooldown, so nothing is saved for it. A save without these values reads as ready, as before.
- 03 #10: the save keeps each regular enemy's spawn-time strength (max HP, damage, move speed); a resume restores it with no re-scaling. Bosses save nothing new, because their strength depends only on the boss index. A save written before 038 keeps the old re-scaling.
- 04 #4: restored drops skip only the scatter and keep their exact saved position. The push out of rocks stays, and it does not move a point that is already pushed out.
- Kept: enemy states, projectiles and bolts in flight, active effects in progress, pending splits, the 150 ms before a pending offer (01 O10), chest spill rest timers.
- Server: unchanged. Rules pack: none (tables unchanged; the new pure resume helper `restoredEnemyStats` in `enemies.config.ts` is resume logic, not a server rule).

### 037 Loot

Affects: 01-run-loop, 03-enemies (kill gold), 04-loot-items, 06-in-run-ui (pickup line, gold badge), 08-server-contract (chest claims), 09-state-persistence (saved chest pieces), 10-performance-limits.

- 04 #1 (revised by the user 2026-11-17): chest loot is owned only once picked up. Opening a chest grants and records nothing; it spills every gear piece, stone and scroll unit, one gold pile and one diamond (when the chest has diamonds). Each pickup records that piece in the ledger and claims it; the server grants chest contents piece by piece, re-rolling the chest from its seed as today. Unpicked pieces at a death or surrender are not owned; the victory collection credits them like other drops; a resume restores them as real pickups. This reverses architecture 4.6's plan ("written to the ledger when the chest opens"); decision #8 carries a revision note.
- New ground drops: gold pile (CraftPix 100 RPG game icons `4.png`) and diamond (CraftPix RPG gems icons `3.png`), each carrying the chest's full amount. Kill gold changed in Revision 2 (see the kill coins note below).
- 04 edge cases and 10 behaviour 30: a regular kill's gear, stone, Purity Stone or scroll drop, or a chest piece, that the full 60-drop pool refuses is credited at once (ledger + claim) instead of being lost; a kill drop keeps its in-order index. The DEV next-drop hooks follow the same rule. Draw order, indices and chest contents are unchanged.
- 06 #87a (new): a short pickup line names each drop credited without a ground pickup; about 2 s, at most 4 lines.
- Kept (decision #9): class-blind kill drops and hard mode's gear factor.
- Not done (user decision 2026-11-17): the full 20-chest pool. A run has at most 3 boss chests and about 10 to 14 mini-boss chests, so 20 unopened chests can't happen.
- Rules pack: changed (`src/data/loot.rules.ts`). `chestPieces(roll)` lists a chest's pieces in a fixed order: each drop in roll order (a gear piece, or one material unit each), then the gold (when above 0), then the diamonds (when above 0). A piece's number is its position in that list (0..15). `rollChestByIdentity(seed, kind, index, stageTimeMs, materialFactor, stageNumber)` is the server's old chest re-roll moved into the shared rules; `BossDirector`, the server and the resume path all call it. The roll and its draw order are unchanged. Gold in the list is the raw roll value; the gold bonus is applied when it is granted or shown.
- Server contract (08): a chest or mini chest claim carries `piece` (integer 0..15, required for those two kinds, absent for the others). `run_claims` is keyed by (run, kind, claim_key, piece) (migration 0012); a repeat of the same piece answers its stored grant. A piece beyond `chestPieces(roll).length` is refused 409 `CLAIM_REFUSED` (rule `chest_piece_out_of_range`); a piece whose stage time differs from an already claimed piece of the same chest is refused (rule `chest_piece_time_mismatch`); both set a review flag on non-dev runs. One claim grants one piece: one item, one material unit, the gold with the gold bonus applied, or the diamonds. A whole-chest claim stored before 037 counts as piece 0 (accepted: the sole player's data may be wiped).
- A kill rolls all four draws (gear chance, stone, Purity Stone, scroll) and takes every index before placing or crediting any drop, so the order and the indices do not depend on whether the ground has room. The DEV next-drop hooks (regular, stone, scroll) advance their counter first and credit directly on a full ground.
- Bridge: `run:loot-collected` gets an optional `direct: true`, set only when loot was credited without a ground pickup (a refused kill drop or chest piece). A chest opening emits nothing. A chest piece pickup emits a claim `{kind, index, piece, stageTimeMs}` and its content.
- Kill coins (Revision 2, 2026-11-17; user request): kill gold no longer reaches the counter at the kill. Each kill's gold (same amount, gold bonus included) goes to a purse; every 10th gold-giving kill (a kill with gold 0, such as a swarmer, does not count) and every boss kill empties the purse into one coin pile dropped at the kill's position. A mini-boss counts as a regular kill. The pile is a plain sprite (the chest gold pile's picture at 0.7 scale, no glow); it rests 1 s of game time, then homes to the hero at 420 px/s from any distance (no pickup radius, no tooltip, no claim) and adds its gold to the run's counted gold within 18 px. No random draw, so streams and drop indices are unchanged.
- Kill coin pool (10): own pool of 48 piles, all built at scene create, never grows; piles take none of the 60 ground places. A full pool counts the gold at once, with no pickup line. Architecture 4.3 and 4.6 carry it.
- Run end (01, 04, 09): death and surrender report only the gold that has arrived (purse and piles still out are lost). Victory pulls every pile at once, waits for them before the early finish, and `finish()` credits all piles and the purse exactly once (also on the 2.5 s limit and the DEV trigger-victory path), so the final boss's gold counts. A save (heartbeat snapshot) writes `collectedGold = counted gold + gold in piles + purse`; a resume starts with an empty purse and no piles; a Surrender from the Resume dialog reports the saved `collectedGold`.
- HUD (06): the gold badge rises when a pile arrives, in jumps of about ten kills' gold; `kills` still moves at each kill. DEV panel: a "Spawn chest" button (`cmd:debug-spawn-loot {kind: "chest", dx: 120, dy: 0}`).
- Server (08): unchanged. `killGold` is still reported once at the end and capped by `maxKillGold`; counted gold is never more than earned gold.
- Rules pack: new `src/data/killCoins.rules.ts` (constants `KILL_COIN_PILE_EVERY` 10, `KILL_COIN_REST_MS` 1 000, `KILL_COIN_POOL_CAP` 48, `KILL_COIN_POOL_INITIAL` 48, `KILL_COIN_HOMING_SPEED` 420, `KILL_COIN_COLLECT_RADIUS` 18, `KILL_COIN_SCALE` 0.7; `KillCoinPurse {gold, kills}`, `createKillCoinPurse`, `addKillGold(purse, gold, isBoss)` returning the pile's gold or 0, `takePurse(purse)`). Plain C#-portable, no allocation.
- Saved state (09): the heartbeat snapshot saves an unpicked chest piece as `{type: "chestPiece", chestKind, chestIndex, piece, stageTimeMs, x, y}` and rebuilds its content on resume with `rollChestByIdentity`; the old `chest`-spill gear entries and `spilledMaterial` entries are now used only by the DEV showcase (`display` drops). Pending claims in the active-run record carry `piece` for chest kinds.

### 036 Combat rules

Affects: 02-hero-combat, 03-enemies (hero damage intake), 07-meta-ui (stats panel).

- 02 #1 and 03 #4: Defense reduces every hit on the hero (enemy touch, axe swing, boss touch, shaman bolt, bomber blast) through one pure rule, `taken = max(1, round(raw × K / (K + def)))` with `K = 100` as a data value (architecture D11). Blocked hits (Blink landing shield, DEV invulnerable, victory collection, closed touch window) deal nothing, as before. The DEV combat readout counts damage after Defense. The Character stats panel shows the damage reduction next to Defense ("−21% damage taken" at Defense 27). Behaviours 74–76 and the "Hero defence: none" formula line change accordingly.
- 02 #5: XP above the level's need, and XP collected after the trigger and before the pick, carries over to the next level; carried XP that fills the next level gives the next offer right after the pick, one at a time; a resume keeps it. The server's `maxRunLevelUpsBy` already counts every XP point, so no server change.
- 02 #2: crit chance is capped at 50% where crits are rolled (every basic attack, the six actives, the three specials) and where the lobby shows it (`CRIT_CHANCE_CAP` in `heroCombat.config.ts`, `critRollChance` in `heroCombat.rules.ts`). Crit damage is untouched and nothing compensates the cap: the Mage hits less hard (its mean hit is about −14% on stage 10 and −37% on stage 50; the balance model's Blink value at 10x went from about 1,683 to 1,440). User decision 2026-11-16. The Warrior's and the Archer's crit chance is already at or below 50%. The stats sent to the run and the server's loadout stay uncapped. The balance model (`combatBalance.rules.ts`) uses the same cap. The stats panel shows a capped crit chance with a "max" marker and the Defense reduction as "−X% damage taken" (Warrior −21% on stage 10 and −30% on stage 50, the Mage 0).
- 02 #1, #2 (new): the per-enemy crit roll. The sword, fists, staff chain, bow and Arrow Storm arrows now roll the crit once per target hit instead of once per attack; arrows roll at the hit, on the combat stream. The Storm arrows' rolls moved from the skills stream to the combat stream, and the Arrow Storm's `random` constructor parameter is gone. The projectile `crit` flag is gone: a projectile carries the damage before the crit, unrounded. `AttackStrategy.execute` returns a boolean (attacked or not). The six actives and the special area hits already rolled per target hit. User request 2026-11-16 (FR-025).
- 02 #8: the bow and staff keep a ready attack when no target is in range and fire on the first step one is; at most one attack is held. Sword, fists and the Arrow Storm hold are unchanged. The readiness rule is pure: `cooldownAfterAttempt` in the new `src/data/basicAttack.rules.ts`.
- Kept: 02 #6 (Focus floor) and #7 (Cleave knockback).
- Rules pack: changed. New files: `src/data/heroCombat.config.ts` (`DEFENSE_K`, `CRIT_CHANCE_CAP`), `src/data/heroCombat.rules.ts` (`damageTaken`, `damageTakenReduction`, `critRollChance`) and `src/data/basicAttack.rules.ts` (`cooldownAfterAttempt`). Changed: `runLevel.rules.ts` (`carriedXp`, `isLevelUpDue`) and `combatBalance.rules.ts` (the capped crit chance). The rules are damage taken, the crit cap, XP carry-over and basic-attack readiness.

### 035 Lobby fixes and best time per stage

Affects: 07-meta-ui, 08-server-contract, 09-state-persistence.

- 07 #1: each stage card shows its own best time for the selected difficulty. The player state has `bestStageTimes`, a map `stageId → { normal?, hard? }` (architecture S1), in place of the single account-wide `bestStageTimeMs`, which is gone from the server, the DTO and the client. Run end (death, surrender or victory) raises only the run's stage and difficulty entry with `withBestStageTime` (new time kept only when it is above the stored one; other stages and the other difficulty untouched). Migration `server/drizzle/0011_odd_overlord.sql` drops `best_stage_time_ms` and its check `player_states_best_stage_time_check` and adds `best_stage_times jsonb DEFAULT '{}'::jsonb NOT NULL`; there is no data step (old best times are dropped; data may be wiped). 08 behaviours 88 and the run-end formula, and the 09 state table, change accordingly. Each line that describes the old behaviour carries an inline "Changed by 035" note, or is rewritten in place: in 07 the tree lines, behaviours 25, 77, 82, 90, 102, 104, 106 and 111, the account screen lines, the stats and passive-text formula rows, the auth caller rows and oddities #1–#5 and #7; in 08 behaviours 25 and 88, the run-end formula, the `AuthAction` count, the client call table row for `register` and the sign-in switch order; in 09 the state table, snapshot and DTO lines are rewritten to `bestStageTimes`; the `gem-survivor.auth.v1` row carries a note.
- New pure modules: `src/data/bestStageTimes.rules.ts` (`bestStageTimeFor`, `withBestStageTime`; shared with the server), `src/data/statFormat.ts` (percent display of attack speed and crit damage) and `src/data/displayNames.ts` (item, slot and hero names for texts).
- 07 #2: the unreachable no-account parts of the Account screen (Continue as guest, Create account and its form, the expired and "not available" texts) and the Account button's cloud-off icon are removed, as in architecture 6.4 ("Not rebuilt"). The client's register path is gone too: `register` in `useAuth.ts` (with its helper `readOtherSession`), the `register` call in `src/api/auth.ts`, the "register" busy kind and the credentials form's register mode. The server's `POST /auth/register` stays. Sign out, delete and ended sessions behave as before.
- 07 #3: the Character stats panel shows attack speed and crit damage as percentages (total 125%, parts +25%), like item tooltips and cards; skill-tree node texts do too ("+5% Atk Spd", "+10% Crit Dmg").
- 07 #4: the delete-account question says all progress is deleted and a new guest follows.
- 07 #5: Blacksmith banners use item display names, slot names and hero names.
- 07 #7: the Shop says "Coming soon" with a line matching the vision (cosmetics and inventory space).
- Rules pack: changed (new `bestStageTimes.rules.ts`, shared with the server).

### 034 Spawns and dying enemies

Affects: 03-enemies, 10-performance-limits.

- 03 #12 and the edge case "Spawn points outside the world": every enemy starts at least 48 px inside the map. Rush lines, swarm clusters, splitter copies and the 220 px push-out of edge spawns get the same 48 px clamp as edge and ring spawns; the clamp is applied after the push-out, so it wins over the 220 px distance. Shape rules and the order of random draws are unchanged; the rush heading comes from the line middle after the clamp (equal to before when nothing was clamped). Behaviours 31, 33 and 35 change accordingly (36, swarmer groups, was already clamped).
- 03 #1, 10 #1 and 10 behaviour 28: a killed enemy frees its pool slot at once, as before, and its 1,000 ms death clip plays to the end as a separate view-only corpse (architecture D24). A new spawn can no longer cut a death short, and the stale `animationcomplete` listener (double release) is gone. Corpses have a fixed cap with "remove the oldest"; a boss start, the DEV trigger victory and run teardown remove them. Which spawns happen or are dropped near the 3,000 cap is unchanged. Behaviour 107 changes accordingly, and so do the other dying-enemy items: in 03 behaviours 85, 89, 108, 109 and 110 and the kill order; in 10 the pool release/vanish and pool update items. Corpses freeze with the scene during the hero's death phase, as dying enemies did; the Unity plan (architecture 4.1) lets them finish on real time. Corpse cap: 1,024 in the browser, 4,096 in the Unity plan (architecture section on pools). A bomber killed mid-priming-flash now falls in its base tint. A frozen enemy killed during its 80 ms hit flash now shows the remaining red flash (at most 80 ms) on its corpse; before, the freeze cleanup wiped it at once.
- Rules pack: changed (`eventShapes.rules.ts` clamps rush and swarm points; the edge spawn point moves from the stage director into the new pure `spawnPoints.rules.ts`). The spawn draw order and counts are unchanged.

### 033 Run end and run screens

Affects: 01-run-loop, 06-in-run-ui, 08-server-contract, 09-state-persistence.

- 01 O1 and 09 #4: both Surrender buttons report `surrender`, and the server treats a surrender exactly like a death (best stage time, rewards, items, a `run_end` ledger row; `run_surrender` is no longer written). Only the result badge differs.
- 08 (server contract): behaviour 76 and formula 34 no longer hold as written. The best stage time is "not on surrender", `bestStageTimeMs = surrender ? old : max(old, stageTimeMs)` and the `!surrender` ledger condition are gone: a surrender follows the death rules. The lines in `08-server-contract.md` are corrected.
- 06 #1: the result badge and title come from the server's outcome, with `⏳ SAVING` while saving and `🏳 SURRENDERED` for a surrender.
- 06 #2: the run screens (pause menu with its Surrender question, level-up, skill chest, "connection lost") close at any run end.
- 06 #3: the joystick works only in an unpaused run, not in the lobby or on pause screens.
- 06 #4: keyboard and joystick input are summed and clamped; opposite keys cancel.
- Bridge: `run:ended` carries `outcome` ("victory", "death" or "surrender") in place of `victory`, and there is a new `run:joystick-enabled { enabled }` event (a level, sent on every change and possibly twice).
- Rules pack: unchanged.

### 032 Small screen fixes

Affects: 06-in-run-ui, 07-meta-ui.

- 06 #6: the special skill's cooldown sweep starts at 12 o'clock and runs clockwise.
- 06 #7: the chest's Megas flash plays after the chest screen closes; queued flashes play in turn.
- 06 #16: Restart shows a busy state; Surrender asks once, and Escape closes that question instead of resuming. The outcome changed in feature 033.
- 07 #6: one currency bar on the Blacksmith tab.
- 07 #8: upgrade and enhancement notices are shown above the anvil buttons. The "Cannot Upgrade" and "Dismantle Failed" pop-ups and the Enhance red line no longer repeat a text the notice shows.
- 07 #10: jewelry glow in the picker.
- 07 #13: the "Max level" header.
- 07 #16: the Frontier chip shows as active. (Moot since 042 Revision 1: the jump chips were removed.)
- 07 #17: scroll odds use the last stage shown in the Home carousel.
- 07 #19: the Resume dialog's buttons show a busy state.
- 07 Blacksmith layout below 54rem: the page scrolls, the inventory is frameless at the Character tab's tile size, and the item grid's 312 px box is the only inner scroller (not an oddity).
- Kept: 06 #12 (no button while results save).
- Rules pack: unchanged.
