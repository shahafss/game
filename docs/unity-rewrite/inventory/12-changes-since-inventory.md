# 12 — Changes since the inventory

## Overview

This file is the delta log of `docs/unity-rewrite/architecture.md` section 10.5. The inventory (files 01 to 11) describes the browser game as of `5d6c15c` (2026-11-10). Every browser feature merged after that commit adds one entry here, written at its final gate. Each entry says what changed, which area files it affects, and whether the rules pack changed.

At each Unity milestone boundary, the entries that touch areas Unity has already built become a catch-up feature. Entries for areas not built yet are part of what those areas' features port.

Entry numbers in the form "06 #6" point to the Oddities list of that area file.

## Entries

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
- 07 #16: the Frontier chip shows as active.
- 07 #17: scroll odds use the last stage shown in the Home carousel.
- 07 #19: the Resume dialog's buttons show a busy state.
- 07 Blacksmith layout below 54rem: the page scrolls, the inventory is frameless at the Character tab's tile size, and the item grid's 312 px box is the only inner scroller (not an oddity).
- Kept: 06 #12 (no button while results save).
- Rules pack: unchanged.
