# 11 — Settled decisions (features 001 to 031)

## Overview

This file lists every behaviour the user deliberately decided, tuned or accepted across the 31 Spec Kit features (`specs/001-*` to `specs/031-*`). That covers clarification answers, Phase B gate answers, play-test tuning, revisions and "keep it like this" calls. A Unity port must reproduce these values exactly. Where a later feature reversed an earlier decision, both are recorded, and the **Status** says which one stands today. The code is the reference for today's behaviour. Where the code and a decision disagree, the gap is listed under Oddities.

Each entry gives the decision, the exact value, the spec source as `alias:line` and the code location as `path:line`. The other area files describe the systems themselves in full. This file only pins the decided values and points to where they live:

- run loop: 01-run-loop
- hero and combat: 02-hero-combat
- enemies: 03-enemies
- loot and items: 04-loot-items
- stages and visuals: 05-stages-visuals
- in-run UI: 06-in-run-ui
- lobby UI: 07-meta-ui
- server: 08-server-contract
- saves: 09-state-persistence
- pools and caps: 10-performance-limits

**Source aliases** (line numbers refer to the file as of 2026-11-10):

| Alias | File |
|---|---|
| `Snnn:L` | `specs/nnn-*/spec.md` line L (for example `S013:153` = `specs/013-stages-gear-rarity/spec.md:153`) |
| `Tnnn:L` | `specs/nnn-*/tasks.md` line L |
| `Pnnn:L` | `specs/nnn-*/plan.md` line L |
| `Rnnn:L` | `specs/nnn-*/research.md` line L |
| `V:L` | `docs/vision.md` line L |

Status words: **Stands** (in force today), **Reversed by NNN** (no longer in force), **Changed by NNN** (in force with a later value), **Infra** (project or tooling decision, no gameplay effect for the port).

## Behaviours

### 001 Re-baseline and bug fixes

1. **Special-skill cooldown is 5,000 ms for all three heroes.** `S001:204`, reconfirmed by 027 (`S027:17`, `S027:142`). Code: `src/data/heroes.config.ts:79`, `:92`, `:104`. Stands.
2. **The cooldown runs only during active play.** It is frozen while paused, while a level-up offer is open and after the run ended. For Void Blink the rule is "hold, then count": the cooldown is consumed when targeting opens, held full while aiming, and counts down from the moment the blink fires. `S001:135`, `S001:186`. Code: `src/game/systems/SpecialSkillSystem.ts:163-183`, `src/game/systems/SkillCooldown.ts`. Stands.
3. **The HUD shows the cooldown the game reports and keeps no timer of its own.** `S001:136`. Code: `src/game/systems/SpecialSkillSystem.ts:157-158`. Stands.
4. **Every new, restarted or resumed run starts with the special skill ready.** The cooldown is never saved. `S001:137`, `S001:205`. Code: `src/game/scenes/RunScene.ts:787`. Stands.  **Changed by 038:** a resume restores the saved remaining cooldown (the full cooldown while a Void Blink target is held); a new or restarted run still starts ready.
5. **Void Blink targeting lasts at most 2,000 ms of play time.** It was first 3 s and was shortened after the user's test on 2026-10-11. `S001:139`, `S001:193`. Code: `src/data/specialSkills.config.ts:25`, `src/game/systems/skills/VoidBlink.ts:243-245`. Stands (kept by 027, `S027:151`).
6. **The targeting window counts real (unslowed) time while the game runs and freezes while paused.** `S001:194`. Code: `src/game/systems/skills/VoidBlink.ts:231-243`. Stands.
7. **The automatic blink lands at a random spot in the visible view at least 200 px from the hero.** When no such spot exists, it lands anywhere inside the view and the world bounds. HUD areas are not excluded. `S001:139`, `S001:195-198`. Code: `src/data/specialSkills.config.ts:27` (200 px), `:29` (24 px view margin), `src/game/util/pickAutoBlinkTarget.ts`. Stands.
8. **The aiming circle shrinks steadily from full size to 25% over the 2 s window.** `S001:139`, `S001:199`. Code: `src/data/specialSkills.config.ts:33` (radius 52 px), `:35` (0.25), `src/game/systems/skills/VoidBlink.ts:301`. Stands.
9. **Stat-card balance table:** Sharper Strikes +3 ATK ×3, Swift Feet +45 move speed ×3, Iron Skin +25 HP/+2 DEF ×3, Rapid Fire ×1.25 attack speed ×1, Critical Eye +5 points ×3, Deadly Strikes +0.4× ×3, Prismatic Surge +5 ATK/+50 HP ×1. `S001:148-158`. **Reversed by 028** (cards removed or re-valued, `S028:213`, `S028:239-247`).
10. **Base character stats:** ATK 10, max HP 100, DEF 0, move speed 220, attack speed 1.0, crit chance 5%, crit damage 1.5×. The pickup radius of 80 comes from 005. `S001:148`. Code: `src/types/character.ts:24-33`. Stands.
11. **Restart keeps the run's weapon, including for resumed runs.** `S001:130`. Since 007 a restart starts a new server run with the account's equipped weapon. The two agree because only one device can change gear during a run (`S007:53`). Code: `src/game/scenes/RunScene.ts:184-192`. Stands.
12. **Developer UI (Blacksmith grant buttons, in-run DEV stats panel) appears only in development builds.** `S001:143-144`. The DEV STATS panel was **removed entirely by 031** (`S031:143`). The grant part stands.
13. **Test hooks (grant XP for a level-up, read the cooldown) exist only in DEV builds.** The user decided DEV-only on 2026-10-10. `S001:125-126`, `S001:138`, `T001:118`. Code: `src/game/scenes/RunScene.ts:995`. Stands.

### 002 CI merge gates (Infra)

14. **Pull requests into `dev` and `master` run the checks, but merging is not enforced** (private repo, user decision 2026-10-11). `S002:106`. Infra.
15. **Node 22 is pinned once for CI and Netlify.** `S002:99`, `S002:133`. Infra.
16. **Only `master` deploys, to https://gem-survivor.netlify.app/. The full check set must finish within 15 minutes.** `S002:98`, `S002:108`. Infra.

### 003 Hero level stats

17. **Levels start at 1, and level 1 gives no bonus.** `S003:30-31`, `S003:173`. Code: `src/data/heroes.config.ts:142-152`. Stands.
18. **The level cap is 50.** XP keeps accumulating past it, and the XP bar shows "MAX". `S003:27`, `S003:187-188`. Code: `src/data/heroes.config.ts:28`, `:133-139`. Stands.
19. **One level per 1,000 XP (level 50 at 49,000 XP).** `S003:161-163`. **Reversed by 014** (rising curve).
20. **Per-level gains:**
    - Warrior: +8 HP, +0.5 DEF.
    - Mage: +2 HP, +1 ATK, +1% crit, +0.05 crit damage.
    - Archer: +2 HP, +3 move speed, +0.05 attack speed.

    `S003:167-171`. Code: `src/data/heroes.config.ts:75`, `:88`, `:100`. Stands. See Oddities: DEF has no effect.
21. **The level bonus is a flat addition on top of the base, archetype, gear and passive stats.** It never multiplies them. `S003:175`. Code: `src/data/characterStats.rules.ts:34-35`, `:56-57`. Stands.
22. **The carousel cards show no stat chips** (user decision after testing, 2026-10-12). Stats live in the Character tab only. `S003:38-41`, `S003:182-184`, `T003:141`. Code: `src/components/meta/HeroSelectCarousel.tsx`. Stands.
23. **The results screen shows one "Level up!" message with the final level when the level changed.** `S003:197-199`. Stands.
24. **Hero XP sources: 50 per wave survived, +500 for a victory.** `S003:13-14`, `S003:231`. **Reversed by 015** (XP per stage minute, victory doubles it).

### 004 Bridge cleanup

25. **Gear changes only in the lobby, never during a run.** `S004:40`, `S004:169`. Stands.
26. **The engine never writes persistent progress. Every run outcome goes through one meta-side module.** `S004:41`, `S004:159`. Changed by 007 (the server owns all state; the principle holds).
27. **Surrender from the resume dialog grants saved gold and wave × 50 XP, with no victory bonus and no highest-wave update.** `S004:164`. **Reversed by 015** (time-based XP, no waves).

### 005 Run loot fixes

28. **Unopened chests are saved and restored at their position, including a chest mid-open.** `S005:124-127`. Stands (see 09-state-persistence).
29. **The hero's position is restored on resume**, clamped to the map, falling back to the map centre if invalid. **The camera snaps to the hero on resume** (user request). `S005:128`, `T005:204`. Code: `src/game/scenes/RunScene.ts:708-723`. Stands.
30. **On victory every chest opens in place and all ground gear is pulled to the hero regardless of distance.** `S005:137-138`. Code: `src/game/systems/VictoryCollector.ts`. Stands.
31. **The victory result screen appears no later than 3 s of play time after victory** (raised from 2 s so chests can spill). `S005:139`, `S005:201`. Code: `src/data/loot.config.ts:17` (pull target 900 ms), `:20` (force-credit at 2,500 ms). Stands.
32. **During the victory collection:**
    - nothing spawns or acts;
    - the hero takes no damage;
    - no new level-up offer appears;
    - XP gems are cleared without offers.

    `S005:110`, `S005:114`, `S005:140`. Code: `src/game/scenes/RunScene.ts:1553`. Stands.
33. **Auto-collection happens only on victory.** On death or surrender, ground loot and loot still in flight are not granted. `S005:136`, `S005:166`. Stands.
34. **The pickup radius is the hero's Pickup Radius stat, base 80** (Q2 = A). `S005:164`. Code: `src/types/character.ts:32`. Stands.
35. **Gear drops inside the pickup radius are pulled to the hero like XP gems.** `S005:161`. Code: `src/data/loot.config.ts:2` (320 px/s), `:5` (collected at 18 px). Stands.
36. **Chests are never pulled.** A chest opens in place when the hero is in range and spills its items 40–80 px away. `S005:162`. Code: `src/data/loot.config.ts:8-14` (40 px, 80 px, 350 ms flight). Stands.
37. **Spilled items that land inside the pickup radius are pulled at once.** `S005:163`. **Reversed by 025** (spills rest 1,000 ms first).
38. **Any pending save is written immediately when the page is hidden or closed.** `S005:153`. Code: `src/composables/useRunSync.ts:1308`. Stands.
39. **The items and level-up skills collected this run are listed on the pause, resume and result screens**, across reloads, each exactly once. `S005:144-149`. Stands.
40. **A locked stage cannot be started.** The start button is disabled, and a run always starts on the stage shown. `S005:170-172`. Stands (with 007's server-selected stage).
41. **The result modal's item grid scrolls inside the modal, so the title is never pushed off screen** (user bug report). `T005:205`. Code: `src/components/game/RunResultModal.tsx`. Stands.

### 006 Backend and auth

42. **Passwords are 8 to 128 characters.** `S006:215` (the spec sets only the 8 minimum; the 128 maximum is a code value). Code: `server/src/auth/password-reset.service.ts:22-23`. Stands.
43. **Emails are unique, compared case-insensitively and trimmed.** `S006:214`. Stands (server).
44. **A verification link lasts 24 h and works once; a reset link lasts 1 h and works once.** `S006:220`, `S006:222`. Code: `server/src/auth/email-tokens.service.ts:14-15`. Stands.
45. **Email sessions end after 14 days unused or 90 days after sign-in. Guest sessions never expire on a schedule.** `S006:9`, `S006:227`. Code: `server/src/auth/sessions.service.ts:15-16`, `:63`. Stands.
46. **While the account screen shows an unverified email, the game re-checks about every 3,000 ms and stops after 10 minutes.** It also re-checks at once on visibility or focus (user decision 2026-10-14). `S006:221`. Code: `src/components/meta/AccountView.tsx:29-30`, `src/composables/useAuth.ts:235`. Stands.
47. **Account creation, guest creation, upgrade, verification resend and reset requests are rate-limited.** `S006:198`. Code: `server/src/auth/auth.controller.ts:58`, `:79`, `:96`, `:127`, `:153` (10 per 3,600,000 ms each). Sign-in is limited too: the login route allows 20 per 900,000 ms (`:103`; added in verification). Stands.
48. **Refresh tokens rotate.** Reusing a replaced token ends the session everywhere. A replacement lost on a bad network, or two tabs refreshing together, must not end it. `S006:249`. Stands (server).
49. **Offline play, "Play without account" and the first-launch welcome screen.** `S006:9`, `S006:203-204`. **Reversed by 007** (always online, automatic guest).

### 007 Server-owned state

50. **The game is always online; nothing is playable offline. A solo run pauses while the connection is lost.** `S007:11`, `V:337`. Stands.
51. **A guest account is created automatically on first launch and whenever the device has no account.** `S007:17`, `S007:236`. Stands.
52. **Guest creation is limited to 10 per hour per IP**, with a retry message. A 429 waits for the player's Retry. `S007:21`, `S007:49`. Code: `server/src/auth/auth.controller.ts:153`. Stands.
53. **A random per-install key decides which device may continue a run. It is never used for identity.** `S007:22`. Stands.
54. **If the end report can't be sent, the results screen shows "Saving your results…" and retries.** After 15,000 ms it falls back to the lobby with "Your last run will be saved when the connection is back." and keeps sending in the background. `S007:23`, `S007:226`. Code: `src/composables/useRunSync.ts:63`. Stands.
55. **The client gives up on a claim or end report after 3 consecutive internal errors.** `S007:37`. Code: `src/composables/useRunSync.ts:67`. Stands.
56. **Player state carries a server version; the client applies a state only if its version is newer.** `S007:28`. Stands.
57. **The lobby shows the stage the server has selected.** A newly unlocked stage is auto-selected. The old "jump to the highest unlocked stage" behaviour was dropped. `S007:29`. Stands.
58. **Items granted by an active run are greyed out and locked (no equip, upgrade or dismantle) on every device until the run ends.** `S007:33`, `S007:218`. Stands.
59. **When the connection is lost in the lobby, actions (Start run included) are refused locally with "Connection required".** The lobby stays. `S007:38-39`, `S007:232`. Stands.
60. **When an email session ends, the game offers "Sign in again" or "Continue as a new guest".** When a guest session ends, it shows "This guest account can't be restored. Its progress is lost." with only "Continue as a new guest". `S007:40`, `S007:43`. Stands.
61. **An access token the server rejects is refreshed once before the session is ended.** `S007:44`. Code: `src/api/http.ts`. Stands.
62. **The currency bar always shows gold and diamonds, including at 0.** `S007:46`. Stands.
63. **The health probe runs only after a reachability failure (no answer, timeout, 502–504).** It waits 3,000 ms first and backs off to 30,000 ms. It pauses while hidden and checks at once when the page becomes visible. `S007:48`, `S007:50-51`. Code: `src/composables/useHealthProbeLoop.ts:4-5`. Stands.
64. **One active device per run** (superseding the earlier "abandon from here and start" answer). Other devices show a view-only lobby with a "Run in progress on another device" notice and "Abandon run". `S007:18`, `S007:54`, `S007:223`. Stands.
65. **While the lobby is visible it refreshes every 15,000 ms**, plus on appear and focus. `S007:55`, `S007:224`. Code: `src/composables/useLobbyRefresh.ts:17`. Stands.
66. **While view-only, the hero and stage carousels browse freely and silently, ignore selection outcomes, and snap back when the lobby becomes usable.** `S007:56`, `S007:66-67`. Code: `src/components/meta/StageCarousel.tsx:163-166`, `src/components/meta/HeroSelectCarousel.tsx:139-186`. Stands.
67. **A boss chest's whole contents are granted when it opens; the spill is display only.** `S007:19`, `S007:217`. Stands.
68. **Fresh start: progress stored only on the device is never moved into an account.** A notice is shown, and the old data is deleted when the player dismisses it. `S007:27`, `S007:252`. Stands (one-time).
69. **A guest with progress gets one dismissible reminder after their first victory** (with "Add email" opening the form directly), plus the notice on the account screen. `S007:41`, `S007:238`. Stands.

### 008 Gear slots

70. **Seven gear slots:** weapon, armor, helmet, gloves, boots, amulet, ring. `S008:126`. Code: `src/types/item.ts` (`EQUIP_SLOTS`). Stands.
71. **Three bases per slot, 21 in all.** The old Vest of Dexterity is the leather armor. Armor-like bases come in plate (health and defence), leather (movement and attack speed) and cloth (attack and crit) with the same budget. `S008:20-23`, `S008:129-133`. Code: `src/data/items.catalog.ts:3-145`. Stands.
72. **Helmet, gloves and boots have about half the stat budget of an armor, amulet or ring piece.** `S008:17`, `S008:133`. Code: `src/data/items.catalog.ts`. Stands.
73. **Every catalog base is equally likely, so each slot gets 1/7 of gear drops.** `S008:18`, `S008:23`, `S008:135`. Code: `src/data/loot.rules.ts:66`. Stands.
74. **Helmets, gloves and boots go under the existing "Armor" filter.** `S008:19`, `S008:139`. **Reversed by 012** (Gear and Materials tabs).
75. **Any hero can equip any helmet, gloves or boots.** `S008:127`. **Reversed by 031** (class lock).
76. **Hero–weapon synergies change only how the attack behaves, never a stat.** Warrior + sword: +30% sword hit radius, 140 → 182 px, replacing +20% attack speed. Archer + bow: +1 pierce. Mage + staff: +1 bolt. `S008:27`, `S008:143`, `T008:151`. **Reversed by 031** (all synergies dropped).
77. **The Character screen fits all 7 slots on a 390×844 portrait screen.** `S008:138`. Stands.

### 009 Class set bonuses

78. **Set bonus:** 2 own-class pieces among weapon, armor, helmet, gloves and boots give +10%, 4 give +20%, 5 give +30% on those pieces' stats; only the highest tier applies. `S009:17-19`, `S009:81`. **Reversed by 031** (`S031:16`, `S031:139`). Code: `src/data/characterStats.rules.ts:17` (comment: no set bonus).
79. **Set line "Plate Set 2/5 ⓘ"** with a "Gear stats bonus" tooltip (Phase D feedback, replacing "+10% (4 pieces: +20%)"). `S009:25`, `S009:85`. **Reversed by 031.**
80. **The gold ★ own-class marker is kept** (Phase D). `S009:26`. **Reversed by 031.**

### 010 Upgrades to +15

81. **The item level cap is +15.** `S010:118`. Code: `src/types/item.ts:48`. Stands.
82. **Ladder B upgrade table**, per attempt:

    | Target | Success | Gold | Diamonds | Level-drop chance on failure |
    |---|---|---|---|---|
    | +1 | 100% | 70 | – | – |
    | +2 | 100% | 100 | – | – |
    | +3 | 100% | 180 | – | – |
    | +4 | 90% | 280 | – | – |
    | +5 | 80% | 420 | – | – |
    | +6 | 70% | 560 | 2 | – |
    | +7 | 60% | 700 | 4 | – |
    | +8 | 55% | 910 | 6 | 15% |
    | +9 | 50% | 1,120 | 8 | 20% |
    | +10 | 45% | 1,400 | 11 | 25% |
    | +11 | 40% | 1,750 | 14 | 30% |
    | +12 | 35% | 2,100 | 18 | 35% |
    | +13 | 30% | 2,450 | 21 | 40% |
    | +14 | 25% | 2,800 | 28 | 45% |
    | +15 | 20% | 3,500 | 35 | 50% |

    `S010:121-137`. Code: `src/data/upgrade.config.ts:18-118`. Stands (the scroll column changed by 012).
83. **A failure drops exactly one level, and only on targets +8 to +15** (with the table's chance). An upgrade never destroys or unequips the item. `S010:140-141`. Stands.
84. **Rare scrolls for +11 to +15: 1, 1, 2, 2, 3 per attempt.** `S010:133-137`. **Reversed by 012.**
85. **Rare scroll sources:**
    - wave-20 boss chest: 30%;
    - wave-30 boss chest: 60%;
    - dismantling an item at +8 or higher, or a legendary: 25%.

    `S010:18`, `S010:145-146`. The dismantle part was **reversed by 011**; the boss chances were **reversed by 012** (stage budget).
86. **Item stats scale +10% of base per level (+15 = 2.5×).** `S010:182`. Code: `src/data/characterStats.rules.ts:15`, `:18-26`. Stands.
87. **Upgrade glow:** none at +5 or below, then 10 distinct steps from +6 to +15. `S010:19`, `S010:152`. Code: `src/styles/tokens.ts:195-196`, `:245`. Stands.
88. **On the hero, only the equipped weapon and armor glow**, along their own outline, in the run and on the Character screen (Phase D, 2026-10-20). Helmet, gloves, boots and jewelry never glow on the hero. The richer MU-style glow was deferred (`V:345`). `S010:24-26`, `S010:152`. Code: `src/game/entities/Player.ts:411`. Stands.
89. **Hero aura:** shown when all 5 class slots are at +11 or higher. Its step is the lowest of the five levels (5 steps). `S010:20`, `S010:156`. Code: `src/data/heroAura.rules.ts:7`, `:14`, `src/styles/tokens.ts:322`. Stands.

### 011 Enhancement stones

90. **12 equal-weight options:**

    | Option | Value range | Cap (all gear) |
    |---|---|---|
    | Attack | +4–10% | 30% |
    | Max HP | +4–10% | 30% |
    | Defense | +4–10% | 30% |
    | Attack speed | +2–6% | 20% |
    | Move speed | +2–5% | 15% |
    | Pickup radius | +5–15% | 40% |
    | Crit chance | +1–3 points | 10 points |
    | Crit damage | +5–15 points | 50 points |
    | Lifesteal | 0.5–1.5% (0.1 steps) | 5% |
    | Freeze | 2–5% | 15% |
    | More gold | +5–15% | 40% |
    | Skill cooldown | −3–8% | −25% |

    `S011:28`, `S011:166-181`. Code: `src/data/itemOptions.config.ts:21-99`. Stands.
91. **An item rolls 1, 2 or 3 options at 65/27/8%.** `S011:28`, `S011:166`. Code: `src/data/itemOptions.config.ts:104`. Stands.
92. **Freeze lasts 1,500 ms.** A new hit refreshes it to 1.5 s from that hit; bosses are immune. `S011:200`. Code: `src/data/itemOptions.config.ts:110`, `src/game/entities/Enemy.ts:586`. Stands.
93. **An item that already has options must be reset before a stone can be applied.** `S011:184`. Changed by 014 (only stone options block).
94. **The Purity Stone drops at 1/5 of the Enhancement Stone's chance and has no dismantle source.** `S011:29`, `S011:189`. Code: `src/data/materialDrops.config.ts:28`. Stands.
95. **Stone pacing:** about 0.05 per full stage-1 run and 0.5 per stage-5 run, growing +2% per wave and +5% per stage (the Phase B gate picked the targets over +4%/+25%). `S011:30`, `S011:32`, `S011:193`. **Reversed by 012** (budget model), then changed by 013, 015 and 026.
96. **Dismantling never gives Enhancement Stones, Purity Stones or scrolls.** `S011:33`, `S011:226`. Stands.
97. **Options survive every upgrade outcome, don't scale with level, move with the item and are lost on dismantle.** `S011:201`. Stands.
98. **Blacksmith layout:**
    - an Upgrade | Enhance switch over one inventory grid;
    - no Equip buttons on the anvil (equip from the item tooltip);
    - the ⭐ tab is renamed "Skills";
    - "upgrade" means +level only.

    `S011:31`, `S011:217-218`. Stands.
99. **"More gold" counts for run gold only.** `S011:28`, `S011:183`. Stands.
100. **Jewelry never takes stones; enhanceable slots are weapon, armor, helmet, gloves and boots.** `S011:163`. Code: `src/data/itemOptions.config.ts:107`. Stands.

### 012 Ranked scrolls

101. **Four scroll ranks tied to rarity:** Low for common and uncommon, Medium for rare, High for epic, Highest for legendary. `S012:115`. Code: `src/data/materials.config.ts:85-91`. Stands.
102. **Every upgrade costs scrolls of the item's rank:** 1 for +1 to +5, 2 for +6 to +10, 3 for +11 to +15. `S012:20`, `S012:117`. Code: `src/data/upgrade.config.ts:19-117` (`scrolls`). Stands.
103. **Materials stack 5 per tile.** Gains fill the partial stack first; spending takes from it first. `S012:22`, `S012:137`. Code: `src/data/materials.config.ts:94`. Stands.
104. **Gear | Materials tabs replace the inventory filters.** Materials are ordered scrolls Low → Highest, then Enhancement, then Purity. `S012:22`, `S012:138`. Code: `src/components/meta/InventoryGrid.tsx`. Stands.
105. **The old scroll and stone balances are reset to zero** (only the developer played). `S012:23`, `S012:144`. One-time.
106. **Each stage has a material budget; boss-chest scrolls count inside it** (Phase B redo answer A). `S012:29`, `S012:36`, `S012:127`. Code: `src/data/materialDrops.config.ts:21-74`. Changed by 015 (per minute) and 026 (stones halved).
107. **Scroll rank odds depend on the stage and level off**, replacing the flat 50/30/15/5 roll (`S012:19`). `S012:30`, `S012:128`. Code: `src/data/materialDrops.config.ts:77-93`. Stands.
108. **Below-frontier factor:** full drops on the highest unlocked stage and the 2 below it, ×0.75 per stage further down, floor 10%. `S012:34`, `S012:129`. Code: `src/data/materialDrops.config.ts:96-102`. Stands.
109. **Pacing target:** at 22 s per wave (measured by the user), +10 in about 9 days and +15 in about 75 days, ±15%. This replaced 2 weeks / 3 months; the budget was kept. `S012:37`, `S012:130`, `T012:187`. Stands as a target (re-expressed per minute by 015).
110. **No daily replay limit.** `S012:33`. Stands.

### 013 50 stages and gear rarity

111. **50 stages from one rule**, named from 5 themes with tier numerals. `S013:21`, `S013:148`. Code: `src/data/stages.config.ts:9`, `:100`. Stands.
112. **Waves 10/15/20/25/30 per block of 10 stages; boss waves only on round waves.** `S013:149`, `S013:151`. **Reversed by 015** (timer).
113. **Stage 1 is open, and each stage unlocks when the one before it is cleared (won).** `S013:150`. Code: `src/data/stages.rules.ts:11`. Stands.
114. **Several bosses per boss wave on late stages, hard at most 5.** `S013:152`. **Reversed by 015** (one boss per boss minute).
115. **Per-stage scaling:**
    - HP and damage ×1.06 per stage;
    - enemy count +4% per stage, capped at ×2.5;
    - speed +0.5% per stage, capped at +20%.

    `S013:153`. The HP part was **reversed by 014** (×1.0372, `P014:15`; the spec says about ×1.037) and then by 016 (band rule). Damage, count and speed stand. Code: `src/data/enemies.config.ts:54`, `:56`, `:107`, `:109`, `:111`.
116. **No enemy is ever skipped: it waits for room.** The cap is the same on every device, 500 at first. `S013:45`, `S013:153`. Code: `src/data/crowd.config.ts:6`. The cap was changed by 015 to 3,000.
117. **Rarity entry stages:** uncommon 8, rare 15, epic 30, legendary 41; the newest tier's share runs 10% → 90%. `S013:37`, `S013:159`. **Reversed by 026** for drops; kept as the enemy-HP balance tiers (`src/data/enemies.config.ts:65-70`).
118. **A boss chest holds at most one gear item: 25% at the first boss, +25 points per later boss.** `S013:38`, `S013:168`. **Reversed by 026.**
119. **A full hard run gives 1.5× a normal run's gear.** `S013:23`, `S013:169`. Code: `src/data/loot.rules.ts:64`. Stands (026 keeps it).
120. **The below-frontier factor applies to materials only, never to gear.** `S013:24`, `S013:170`. Stands (026 keeps it).
121. **Rarity stat multipliers:** common 1.0, uncommon 1.25, rare 1.6, epic 2.1, legendary 2.85 (was 3.0), so a +15 item beats the next tier at +8. `S013:39`, `S013:188`. Code: `src/data/rarity.config.ts:10-14`. Stands.
122. **Drop odds never depend on the player's owned or equipped items.** `S013:37`, `S013:158`. Stands.
123. **Touch damage** (play-test 2026-10-26): overlapping any enemy or boss deals that enemy's damage, then a 400 ms window during which touch can't hurt again. `S013:51`, `S013:191`. Code: `src/game/util/touchDamage.ts:4`. Stands (extended by 015 T038).
124. **The enemy axe swing is twice as fast.** The loop goes from 1 s to 0.5 s (10 frames at 20 fps); damage frames are 3–6, so the first hit lands 0.15 s in. `S013:52`, `S013:191`. Code: `src/game/entities/Enemy.ts:53-55`. Stands.
125. **Every auto-aimed attack targets the nearest living enemy or boss; bosses get no priority.** `S013:53`, `S013:192`. Code: `src/game/util/math.ts:71`. Stands.
126. **A test-only switch makes the developer chest always hold gear.** `S013:44`, `S013:189`. **Reversed by 026** (removed).
127. **The server refuses a chest claim whose index reaches the number of bosses so far.** `S013:33`, `S013:181`. Stands (see 08-server-contract).

### 014 Drop options, hero XP, passive points

128. **Drop options:** 3% per boss-chest gear piece, enhanceable slots only; kills and elites never roll them. `S014:15`, `S014:114-115`. Code: `src/data/itemOptions.config.ts:101`. Stands (026 rolls it per chest piece).
129. **Two option groups on one item:** permanent drop options (0–3) and stone options (0–3), with no option repeated across them. `S014:117-118`. Stands.
130. **A stone may be applied when the item has no stone options. Purity removes stone options only and is refused when there are none.** `S014:119`. Stands.
131. **Per-hero option caps apply to drop and stone options together.** `S014:120`. Stands.
132. **Rising hero XP curve:** level 10 in about 40 min, level 25 in about 12 h, level 50 in about 60 h of frontier play. `S014:16`, `S014:125`. Code: `src/data/heroes.config.ts:37-67`. Stands.
133. **Replay XP factor per hero:** measured from the hero's own highest cleared stage. Full XP there, on the 2 stages below it and above it, then ×0.75 per stage, floor 10%. `S014:17`, `S014:126`. Code: `src/data/heroes.config.ts:171-180`. Stands.
134. **The stage card lists all three heroes** with a cleared mark and each hero's XP percentage. `S014:18`, `S014:126`. Stands.
135. **One passive point per hero level, per hero, derived and not stored; runs grant no points.** `S014:127`. Code: `src/data/passiveSkills.rules.ts:28`. Stands.
136. **Ranked tree with exclusive forks:** 28 nodes, 49 points per full path (4 + 15 + 30), no reset. `S014:19`, `S014:21`, `S014:128`, `V:44`. Code: `src/data/passiveSkills.config.ts:6-13`. Stands.
137. **Balance target: 3 hits on a stage-1 grunt and 6 at stage 20** (mean of the three classes). `S014:20-21`, `S014:132`. **Reversed by 016** (time-to-kill target).
138. **The melee swing follows the exact angle of the last movement** (play-test). Standing still keeps the last direction; a new run faces right. `T014:166`. Code: `src/game/entities/Player.ts:341`. Stands.
139. **The sword's hit area shrank from 140 px / 130° to 90 px / 90°** (play-test); the fist is unchanged. `T014:166`. Code: `src/data/basicAttack.config.ts:44`, `:47`. Stands.
140. **A sword hit slides the enemy 24 px over 120 ms of game time.** Bosses are never pushed, elites are pushed, the fist pushes 0. `T014:167`. Code: `src/data/basicAttack.config.ts:31`, `:33`, `:48`, `src/game/entities/Enemy.ts:556-566`. Stands.
141. **Movement keys reset on contextmenu, window blur and the page hiding**, and the right-click menu is suppressed over the canvas during a run (user bug report). `T014:168`. Code: `src/game/input/InputAdapter.ts:33`, `:39`, `:65`. Stands.

### 015 Timed stages

142. **Every stage lasts 15:00 of stage time** (one rule of the stage number). `S015:15`, `S015:163`. Code: `src/data/stages.config.ts:12`, `:53`. Stands.
143. **Stage time stops during boss fights, the pause menu, the level-up choice and disconnects.** `S015:164`. Stands.
144. **Bosses come at 05:00, 10:00 and 15:00** (one third, two thirds, end). `S015:177`. Code: `src/data/stages.config.ts:14`, `:64`. Stands.
145. **At a boss minute:**
    - the timer pauses;
    - every regular enemy, elite and mini-boss vanishes with no gold, XP, kill or drop;
    - enemy projectiles are cleared;
    - a 400 px arena closes around the hero.

    `S015:178`, `V:358`. Code: `src/game/scenes/RunScene.ts:1717-1721`, `src/data/arena.rules.ts:5`. Stands.
146. **Victory requires 15:00 reached and all 3 bosses killed.** `S015:181`, `S015:216`. Code: `src/data/stageClock.rules.ts:51`. Stands.
147. **Exactly one boss per boss minute.** On hard the boss has ×2.0 HP and ×1.5 damage. `S015:182`, `P015:40`. Code: `src/data/enemies.config.ts:250`, `:252`. Stands.
148. **Hard is a denser crowd: ×2.5 spawn rate, same per-enemy strength.** Materials stay ×1.5 per run. `S015:16`, `S015:184`. Code: `src/data/spawnSchedule.rules.ts:23`. Stands.
149. **Enemy HP and damage rise ×3.5 from 00:00 to 15:00, the same on every stage.** `S015:18`, `S015:171`. **Changed by 016** to ×6.9. Code: `src/data/enemies.config.ts:244`.
150. **Kill gold rises about ×2 over the stage.** `S015:173`. Code: `src/data/enemies.config.ts:248` (1.08^9 ≈ 1.999). Stands.
151. **The spawn stream starts at 1.2 enemies/s and rises linearly ×3 to 3.6/s at 15:00** (stage 1, normal). `P015:35-36`. Code: `src/data/spawnSchedule.rules.ts:19`, `:21`. Stands.
152. **Enemy mix over time:** grunts only until 01:00, runners from 01:00, brutes from 03:00, casters from 06:00. `P015:37`. Code: `src/data/spawnSchedule.rules.ts:71-95`. Stands; the caster part was **reversed by 016** (Shaman).
153. **The "elite every 5th wave" rule is removed.** Elites appear only as mini-bosses: every 90 s on stage 1 down to every 60 s on stage 50. `S015:172`, `S015:190`. Code: `src/data/timeline.rules.ts:27-28`, `:54`. Stands.
154. **No event or mini-boss fires during a boss fight or in the 20 s before a boss minute.** `S015:190-191`. Code: `src/data/timeline.rules.ts:23`. Stands.
155. **The mini-boss small chest holds less gold and diamonds than a boss chest, a chance of a material, and gear at the 5% elite chance.** `S015:17`, `S015:192`. The gear part was **reversed by 026** (always gear).
156. **Timeline events are rush, ring, swarm burst and mini-boss, generated by a rule from the stage.** `S015:189`. Code: `src/data/timeline.rules.ts:44-51`. Stands.
157. **Crowd spacing constant 0.35** (play-test range 0.25–0.5). `S015:197`, `R015:220`. Code: `src/data/crowd.config.ts:24`. Stands.
158. **Separation is bounded: at most 10 neighbours per enemy** (packed-crowd frame drop). `S015:200`, `T015:589`. Code: `src/data/crowd.config.ts:49`. Stands.
159. **The "blocked enemies hold their place" rule ships switched off** (back rows froze). `S015:201`, `T015:591`. Code: `src/data/crowd.config.ts:56`. Stands (off).
160. **Enemy cap: 500 → 1,500 (provisional) → 3,000**, after 1,500 held 60 fps on the user's phone. `S015:202`, `T015:575`, `R015:219`. Code: `src/data/crowd.config.ts:6`. Stands.
161. **The gem pool is 2× the cap; when it is full, a gem's XP still reaches the hero.** `S015:203`. Code: `src/data/crowd.config.ts:9`. Stands.
162. **Enemies never overlap the hero**, who is an immovable body. **Damage by distance** (user decision 2026-10-29): an attacker in its attack state hits without body overlap, sharing the touch window. `T015:577-578`. Code: `src/data/crowd.config.ts:85-97`. Stands.
163. **Full-width XP bar that flashes once before the level-up choice.** `S015:207`. Stands.
164. **A boss warning shows from 10,000 ms before each boss minute.** `S015:208`. Code: `src/data/stageClock.rules.ts:9`. Stands.
165. **Kill and gold counters are sent to the HUD at most 10 times a second.** Vanished enemies never count. `S015:209`. Code: `src/game/scenes/RunScene.ts:161` (100 ms), `:264`. Stands.
166. **XP gems have three colours by value:** green below 3 XP, blue from 3, gold from 5. `S015:210`. Code: `src/data/xpGems.rules.ts:6`, `:8`. Stands.
167. **The resume snapshot keeps up to 2,000 regular enemies, nearest first.** Bosses and mini-bosses are always kept. `S015:19`, `S015:223`. Code: `src/data/crowd.config.ts:115` (gems: `:117`, 500). Stands.
168. **Hero XP is granted per minute of stage time; a victory doubles it.** `S015:229`. Code: `src/data/heroes.config.ts:34` (154.6 XP/min), `:164-165`. Stands.
169. **Boss chest k rolls like the old wave-10k chest (gear 25/50/75%).** `P015:39`. **Reversed by 026.**
170. **Wave-era snapshots are discarded, not converted.** `S015:225`. One-time.
171. **The stage carousel shows 3 dots** (previous, current, next). `T015:580`. Code: `src/components/meta/StageCarousel.tsx:14`. Stands.
172. **Start Battle stays fully visible and at least 44 px on 375×667 and 390×844 screens.** `T015:579`. Stands.

### 016 Enemy types and balance

173. **Five new types with start stages:** Swarmer 3, Shaman 6, Bomber 9, Shieldbearer 13, Splitter 16. `S016:190`. Code: `src/data/enemies.config.ts:114-123`. Stands.
174. **The caster is replaced by the Shaman; no Shaman appears before stage 6.** `S016:164`. Stands.
175. **At most 3 featured types per stage.** A debuting type takes one slot and the rest rotate from index (stage mod count). `S016:15`, `S016:191-192`. Code: `src/data/enemyTypes.config.ts:54`, `src/data/featuredTypes.rules.ts:49`. Stands.
176. **Entry minute = max(2, 6 − (stage − startStage)).** The first stream spawn at or after that minute is guaranteed to be the type. `S016:27`, `S016:194`. Code: `src/data/enemyTypes.config.ts:55-56`, `src/data/featuredTypes.rules.ts:87`. Stands.
177. **Swarmers come in groups of 8–12**, are faster than runners, and have a quarter of a grunt's HP; needing two hits is fine. `S016:29`, `S016:166`. Code: `src/data/enemyTypes.config.ts:47-48`. Stands.
178. **Shaman:**
    - keeps about 260 px from the hero (backs away inside 200 px);
    - fires a bolt every 2,500 ms within 320 px;
    - bolts fly at 160 px/s and live 3,000 ms (raised from 1.5 s so they reach 480 px).

    `S016:26`, `S016:167`. Code: `src/data/enemyTypes.config.ts:8-17`. Stands.
179. **A chasing Shaman gets the separation push; a retreating one does not.** `T016:104`. Code: `src/data/enemyBehaviour.rules.ts:56`. Stands.
180. **Bomber:** stops within 60 px, flashes 800 ms, then blasts 80 px, hurting heroes only. A Bomber that explodes gives no reward and no kill. A Bomber has no swing and no contact damage, and one killed before its blast gives its reward (added in verification; the Shaman also does no touch damage). `S016:168`, `S016:203`. Code: `src/data/enemyTypes.config.ts:23-25`, `src/data/enemies.config.ts:152-153` (`melee: false`), `src/game/scenes/RunScene.ts:1602-1603`. Stands.
181. **Shieldbearer:** turns at 90°/s and blocks projectiles within ±60° of its facing, piercing ones included. Melee, lightning and area damage hit from any side. `S016:169`. Code: `src/data/enemyTypes.config.ts:32`, `:34`. Stands.
182. **Splitter:** splits into 3 faster copies with 30% HP; copies never split, and copies over the cap are dropped. `S016:170`. Code: `src/data/enemyTypes.config.ts:37-38`. Stands.
183. **The Splitter's own death gives nothing.** Its XP and gold are split over the 3 copies (remainder on the last), and each copy rolls drops at chance / 3. `S016:201`. Stands.
184. **The enemy bolt pool holds 200; a Shaman with no free bolt skips its shot.** `S016:207`. Code: `src/data/enemyTypes.config.ts:19`. Stands.
185. **Balance target:** the band-geared hero kills the stage's grunt at 00:00 in 2.5 s ±20% (class mean) on every stage. The reference hero wears a full set of the band's newest rarity at +0, at the level the model gives with an 80% win rate. `S016:22`, `S016:28`, `S016:214`. Code: `src/data/combatBalance.rules.ts`. Stands.
186. **One time rise of ×6.9 for both HP and damage.** `S016:37`. Code: `src/data/enemies.config.ts:244`. Stands.
187. **A mini-boss has 50% of the normal boss HP at the same stage and minute** (replaces ×10 grunt HP). `S016:40`. Code: `src/data/enemies.config.ts:211`. Stands.
188. **Boss 2 and boss 3 fights of about 86 s and 164 s are accepted, to be tuned later.** `S016:38`. Stands (open).
189. **Enemy HP rule:** base × multiplier × band step × band growth^(stages into the balance tier) × 6.9^(stage fraction), with boss HP ×0.0945 on top. `V:359`. Code: `src/data/enemies.config.ts:91-104`, `:167-173`, `:199`, `:205`. Stands (multiplier changed by 031).

### 017 Hero art

190. **Art source:** CraftPix chibi packs Armored Knight 789901 (Warrior), Archer 341176, Shaman 444508 (Mage), plus 661390 and 781165 for bare bodies and heads. These replaced the 4-Direction packs. `S017:47`, `S017:82`, `S017:225-227`. Stands.
191. **One 3/4 view facing right, mirrored for left** with a horizontal dead zone. Moving vertically or standing still keeps the facing, and a new hero faces right. `S017:240`. Stands.
192. **Look per slot:** the theme picks the pack (plate → Armored Knight, leather → Archer, cloth → Shaman). The rarity picks the character: common and uncommon → 1st, rare → 2nd, epic and legendary → 3rd. `S017:48`, `S017:241`. Code: `src/heroArt/looks.ts`. Stands.
193. **Base looks:** Warrior Medieval Knight, Archer Archer 1, Mage Shaman 3. `S017:49`, `S017:261`. Stands.
194. **No armor shows a bare body:** Warrior Barbarian Warrior, Archer Archer 3, Mage Shaman 3. `S017:56`. Stands.
195. **The face comes from the hero's own head character, never the helmet's**; the closed Templar helmet hides it. Heads with no helmet: Barbarian Warrior, Archer Guy, Magician 2. `S017:81-82`. Stands.
196. **Weapons are the game's `dex_sword` / `dex_bow` / `dex_staff` art held in the hand, chosen by weapon type only, always the topmost layer.** `S017:23`, `S017:35`, `S017:43`, `S017:260`. Stands.
197. **Attack motions:** the sword rotates about the handle, the bow pops forward, the staff scales up slightly. All share one timing value, synced to the release or slash. `S017:37`, `S017:57`, `S017:67`. Stands.
198. **Weapon placement:**
    - the staff (60 px) has its bottom on the feet line;
    - the bow is raised, 42 px, turned upright, with about 82% palm cover accepted (the code measures 77.7%; see Oddities).

    `S017:63`, `S017:73-74`, `S017:80`. Code: `src/data/heroArt.config.ts:61`, `:71`, `:84`. Stands.
199. **The weapon hand stays still while walking and at idle; the attack always plays.** `S017:66`, `S017:75`. Stands.
200. **The weapon glow is drawn above every hero part; the armor outline sits below the head.** `S017:64`. Stands.
201. **On death:** the world stops, Dying plays once (about 500 ms) and its end pose is held. The result screen appears 1,500 ms after the death. `S017:68`, `S017:286`. Code: `src/data/heroArt.config.ts:124`. Stands.
202. **The hero is about 48 px tall, with a 13 px hitbox centred at both facings.** `S017:55`, `S017:264`. Code: `scripts/hero-art/config.ts:215`, `src/data/crowd.config.ts:87`. Stands.
203. **No rarity tint on the hero art.** `S017:266`. Stands.
204. **The lobby idle is smooth** (in-between poses), a little faster than half speed, and blinks every few seconds. The carousel shows a still, uncropped hero facing right, weapon included. `S017:26-27`, `S017:58`, `S017:65`, `S017:278`, `S017:281`. Stands.
205. **Hero assets are WebP at quality 90, under a 1 MB total.** `S017:15`, `S017:292`. Stands.
206. **The Archer 1 Died@0.67 frame-comparison miss is accepted.** `S017:86`. Stands (known miss).

### 018 Mage lightning art

207. **The beam starts at the staff's crystal point, stored per weapon image.** `S018:15`. Stands.
208. **Impact halo alphas raised** (halo too faint at the play-test): outer 0.45 → 0.8, core 0.7 → 1. `T018:118`. Code: `src/data/effectArt.config.ts:32-33`. Stands.

### 019 Archer arrow art

209. **Arrow art (pack 341176 `Arrow.png`)**, turned to its flight, in its own colours. Every arrow, crit or not, is 36 px long. `S019:20`, `S019:118-120`, `T019:43`. Code: `src/data/effectArt.config.ts:50`. Stands.
210. **The arrow hitbox is exactly the drawn arrow** (length and width); a pierced enemy is hit once per arrow. `S019:15`, `S019:21`, `S019:137`. Code: `src/data/arrowHitbox.rules.ts`. Stands.
211. **Arrow Storm arrows keep starting from the hero.** `S019:127`. **Reversed by 027** (they fire from the orbiting bow).
212. **Hit spark** (pack 538115 `PNG/9`, 8 frames at 30 fps ≈ 267 ms) sprays along the flight. **Its size was halved from 80 to 40 px** at the play-test. `S019:16`, `S019:131`, `T019:106`. Code: `src/data/effectArt.config.ts:53`, `:56`. Stands.
213. **When the spark pool is full the spark is skipped; damage still lands.** `S019:142`. Stands.

### 020 Stage art (meadow)

214. **The meadow edge is drawn beyond the field.** Only the camera bounds grow; the playable area is unchanged. `S020:15`. Stands.
215. **No tall props; walk-over props are at most 24 px tall.** `S020:16`, `S020:20`. Stands.
216. **Props per stage: 420 → 210 → 50, the same in every tier.** `S020:26-27`, `S020:34`. Code: `src/data/stageLooks.config.ts:226` (also `:280`, `:324`, `:367`, `:417`). Stands.
217. **Tiers shift the colour mood clearly (tint and vignette) and add no extra pollen.** `S020:28`, `S020:35`. Stands.
218. **Pollen is world-anchored and as faint as the first version; the vignette is screen-anchored** (user option A). `S020:29`, `S020:35`. Code: `src/data/stageLooks.config.ts:84`. Stands.

### 021 Meadow obstacles

219. **Obstacles are only short, box-like pieces** (rock pile, boulders, barrel, stumps), always drawn under every actor. `S021:17`. Stands.
220. **Rocks, stumps and barrels always block.** Walk-over props keep only plants, mushrooms and mud. Obstacles cast a stronger shadow. `S021:18`. Code: `src/data/stageLooks.config.ts:59`. Stands.
221. **Obstacles inside a closing boss arena fade out and stop blocking, and come back when it opens.** `S021:19`. Stands.
222. **Obstacles block every projectile (Q4).** `S021:20`. **Reversed in the same feature** after the T020 play-test: nothing is blocked and there is no impact effect. `S021:24`, `S021:147`. The reversal stands.
223. **Enemies steer around obstacles**, sliding along the edge toward the side nearer the hero, with no pathfinding. `S021:25`. Code: `src/data/obstacleCollision.rules.ts`. Stands.

### 022 Stage looks

224. **Ambient particles per look** (Q1 = B): autumn leaves fall and sway, jungle fireflies drift and pulse, frost snow falls, crypt dust hangs and drifts. The meadow pollen is unchanged, and the count is the same per tier. `S022:21`, `S022:114`. Stands.
225. **The crypt edge is a stone wall with lit torches on all four walls** (Q2 = B). The torches are the only animated scenery and are decoration only. `S022:22`, `S022:27`, `S022:115`. Code: `src/game/systems/EdgeTorches.ts`. Stands.

### 023 Warrior sword art

226. **The sword attack draws a Fire Slash** (pack 837255): 12 frames at 40 fps (about 300 ms), in its own colours, the same on a crit. It is fitted to the hit wedge and mirrored with the facing. `S023:9`, `S023:23-27`, `T023:45`. Code: `src/data/effectArt.config.ts:78-102`. Stands.
227. **The by-eye fit was accepted with no tuning** on the Warrior at 117 px reach, at build scale 0.5. `T023:87`, `T023:89`. Stands; see Oddities (reach is now 90 px).
228. **The punch looks as it did before.** `S023:28`. Stands.

### 024 Admin panel

229. **Admins are an allowlist of account ids in the server's environment.** `S024:17`. Stands.
230. **The admin panel is a hidden screen inside the game, shown only to admins.** `S024:18`. Stands.
231. **A removal larger than the balance is refused as a whole.** `S024:19`. Stands.
232. **Admins change only items and currencies** (no XP, unlocks or equipping). `S024:20`. Stands.
233. **A granted item has kind, rarity, level 0–15 and copies, with no options.** `S024:21`. Stands.

### 025 Item art

234. **One gear icon per rarity rank: 12 armor-like bases × 3 = 36 icons.** Gloves built from bare hands are accepted. `S025:15-16`. Stands.
235. **The weapon pictures are kept, recorded as "source unknown, to be replaced".** `S025:18`. Stands; see Oddities.
236. **Icon sources:**
    - jewelry, pack 991553: rings 6/10/11, amulets 21/27/32;
    - gems, pack 668473: Enhancement 16, Purity 27;
    - scrolls: one picture (435936 `shadow/10.png`) tinted per rank.

    `S025:35-37`. Stands.
237. **Stone auras: Enhancement Stone light blue, Purity Stone lilac.** `S025:22`. Stands.
238. **Ground loot is drawn at about 28 px**, keeps the gentle float, and has a live, unpulsing rarity aura. **Aura scale 4 and strength 4 were tuned at the play-test.** `S025:27-29`, `S025:38`, `T025:103`. Code: `src/data/groundLoot.config.ts:4`, `:16`, `:19`. Stands.
239. **Ground tooltip:**
    - shows the name only (plus "+N" since 026);
    - the run doesn't pause;
    - it closes on pickup;
    - there are no tooltips on touch screens;
    - a click while Void Blink aims goes to the blink.

    `S025:23`, `S025:25-26`, `S025:39-40`. Code: `src/data/groundLoot.config.ts:28`, `:31`, `src/game/systems/GroundTooltipSystem.ts`. Stands.
240. **A scroll's rank is shown on the ground, fixed when it spawns.** `S025:21`. Stands.
241. **Chest stones and scrolls spill out like items.** `S025:30`. Stands.
242. **Chest spills rest on the ground** and cannot be picked up (radius or magnet) for 1,000 ms of game time. The victory pull and `collectAllNow` take them at once; restored spills are pickable at once. `S025:44`, `S025:47`, `T025:108`, `T025:112`. Code: `src/data/groundLoot.config.ts:37`. Stands.
243. **The "every chest has at least one drop" fallback (T032) was reverted**; the chest redesign became feature 026. `S025:48`, `T025:113-114`. Stands (reverted).
244. **The results screen and the admin lists keep text and emoji (no pictures).** `S025:34`. Stands.
245. **Live aura frame cost:** a drop of up to about 10 fps with about 10 drops on screen is accepted, with no fallback. `S025:38`. Stands.

### 026 Chest and gear drop redesign

246. **Rarity bands are stage unlocks:** stages 1–14 have newest Uncommon (Common, Uncommon), 15–29 add Rare, 30+ add Epic. Only unlocked tiers drop, except the early tier. `S026:19`, `S026:138`. Code: `src/data/gearRarity.config.ts:13-16`. Stands.
247. **Early tier in boss chests:** Rare on stages 10–14 and Epic on 25–29, at 2/4/6/8/10% of pieces. `S026:20`, `S026:139`. Code: `src/data/gearRarity.config.ts:29-42`. Stands.
248. **Newest-tier share across its band:**
    - kill 10% → 60%;
    - mini chest +15 points (25 → 75);
    - boss chest +30 points (40 → 90).

    Each older tier gets half the share of the tier above. `S026:21`, `S026:139`. Code: `src/data/gearRarity.config.ts:20`, `:23`, `:26`, `:57`. Stands.
249. **Legendary on stages 41–50 (held beyond):** mini chest 0.05% → 0.2%, boss chest 0.5% → 2%; kills never drop it. `S026:22`, `S026:140`. Code: `src/data/gearRarity.config.ts:45-54`. Stands.
250. **Upgraded drops:** a piece comes upgraded at 30% (kill), 50% (mini chest) or 80% (boss chest), at +1..+5 with weights 16/8/4/2/1. It is identical to a player-upgraded item except it has no invested diamonds. The user kept this knowing it gives about 19 upgraded pieces per run. `S026:23`, `S026:159`. Code: `src/data/gearRarity.config.ts:60`, `:63`. Stands.
251. **Chest drop counts** (1 / 2 / 3 drops):

    | Chest | 1 drop | 2 drops | 3 drops |
    |---|---|---|---|
    | Mini | 70% | 22% | 8% |
    | Boss 1 | 50% | 35% | 15% |
    | Boss 2 | 30% | 45% | 25% |
    | Boss 3 | 15% | 45% | 40% |

    `S026:24`, `S026:147-152`. Code: `src/data/loot.config.ts:26-40`. Stands.
252. **Drop 1 is always gear. Drops 2–3 are gear or one material, repeats allowed.** `S026:24`, `S026:154`. Stands.
253. **Each chest gear piece rolls its own 3% drop-options chance.** `S026:24`, `S026:155`. Stands.
254. **Material pacing:**
    - the scroll pace per run is kept;
    - the Enhancement Stone budget is halved;
    - Purity is a fifth of the stones;
    - mini chests take a bigger share (slot weights 1,200 mini / 1,500 boss).

    `S026:25`, `S026:163`, `V:364`. Code: `src/data/materialDrops.config.ts:21-74`. Stands.
255. **Kills keep the 1% gear chance on normal.** `S026:26`, `S026:167`. Code: `src/data/loot.rules.ts:55`. Stands.
256. **Hard: chests are identical to normal**; the kill gear factor is derived so that a hard run gives 1.5× gear (about 0.61 → about 0.75). `S026:27`, `S026:167`. Code: `src/data/loot.rules.ts:64`, `:119-137`. Stands.
257. **Replays cut materials only.** A chest slot whose material is cut stays empty; it never turns into gear. `S026:28`, `S026:33`, `S026:163`. Stands.
258. **Enemy HP keeps the old balance-tier table** (Common 1–7, Uncommon 8–14, Rare 15–29, Epic 30–50), separate from the drop bands. `S026:32`, `S026:178`. Code: `src/data/enemies.config.ts:65-70`. Stands.
259. **The test-only chest-gear switch is removed.** `S026:174`. Stands.
260. **The ground tooltip shows "+N" after the name for upgraded drops.** `S026:175`. Stands.

### 027 Special skills rework

261. **Damage:** Titan's Cleave 12 × atk, Void Blink 10 × atk, Arrow Storm 4 × atk per arrow. `S027:14`, `S027:137`. Code: `src/data/specialSkills.config.ts:8`, `:10`, `:12`. Stands.
262. **Crits:** Cleave and Blink roll once per target; each Storm arrow rolls once when fired and that result applies to every target it pierces. `S027:138`. Stands.
263. **Radii: Cleave 220 px, Blink blast 200 px.** `S027:139`. Code: `src/data/specialSkills.config.ts:14`, `:16`. Stands.
264. **Cleave and Blink hit bosses, which are never knocked back.** The Cleave knocks regular enemies back at 500 px/s. `S027:15`, `S027:140`. Code: `src/data/specialSkills.config.ts:18`. Stands.
265. **Cooldowns stay 5 s.** The item-option cooldown reduction applies; Focus does not (028). `S027:17`, `S027:142`, `S028:251`. Stands.
266. **Every skill hit shows a damage number.** The label pool grew from 40 to 100; when it is full the number is skipped. `S027:146-147`. Code: `src/game/systems/DamageNumberSystem.ts:4`. Stands.
267. **The world runs at 0.2× while Blink aims.** `S027:151`. Code: `src/data/specialSkills.config.ts:23`. Stands.
268. **The Blink charge shows only lightning bolts and the shrinking circle**; the dome and core were removed at the play-test. `S027:32`, `S027:153-154`. Stands.
269. **The Blink circle is cyan (was purple); the departure flash keeps the purple.** `S027:25`, `S027:32`, `S027:155`. Code: `src/data/specialSkills.config.ts:36-41`. Stands.
270. **The charge art plays at real speed while the world is slowed and freezes when paused.** `S027:156`. Stands.
271. **The landing plays Explosion_5 forward; Explosion_6 is kept as an easy configuration swap.** `S027:157`. Code: `src/data/specialSkills.config.ts:55`. Stands.
272. **Landing shield** (play-test rounds 2–3): 2,000 ms of full invulnerability after every blink. It loops the Mana Recovery animation, fades over the last 300 ms, and draws on the ground layer at depth −73. `S027:38`, `S027:158`, `T027:316`. Code: `src/data/specialSkills.config.ts:169-187`. Stands.
273. **Arrow Storm:**
    - no 360° volleys;
    - the Throwing clip plays and the bow on the hero hides;
    - the spinning `dex_bow` orbits 3 turns in 2,400 ms at a fixed 50 px (was 70 → 170 → 70 px), centred on the hero, then returns.

    `S027:33`, `S027:162-164`. Code: `src/data/specialSkills.config.ts:64-86`. Stands.
274. **Storm arrows:** 16 per orbit (48 in all), fired from the bow straight out, pierce 2, 400 px/s (basic arrow 540), range 1,600 ms. `S027:165`. Code: `src/data/specialSkills.config.ts:78-84`. Stands.
275. **The spinning bow hits for 8 × atk within 35 px**, once per enemy per orbit (at most 3 per cast), and pushes no one. `S027:33`, `S027:168`. Code: `src/data/specialSkills.config.ts:88`, `:90`. Stands.
276. **While the bow is out the Archer moves but makes no basic attacks.** `S027:26`, `S027:167`. Stands.
277. **Titan's Cleave:** the pack's Jump Start and Jump Loop clips, a 55 px apex over 600 ms (400 ms rising), a 250 ms screen shake, cracks, a dust ring and two spike rings; the old drawn ring is gone. It was accepted as built. `S027:27`, `S027:31`, `S027:172-175`. Code: `src/data/specialSkills.config.ts:99-119`. Stands.

### 028 In-run skills rework

278. **6 active and 6 passive slots, 5 levels per skill.** An active's level 5 (Mega) is offered only when its paired passive is owned. `S028:207-209`. Code: `src/data/skills.catalog.ts:12-14`. Stands.
279. **Each level-up offers 3 cards with no repeats and no rerolls.** `S028:210`. Code: `src/data/skills.catalog.ts:15`. Stands.
280. **Fallback cards:** heal 30% of max HP, or gold of round(40 × gold time scale × (1 + gold bonus)). The server caps over-limit gold. `S028:28`, `S028:211-212`, `P028:27`. Code: `src/data/fallbackCards.config.ts:6`, `:8`. Stands.
281. **Removed cards:** Prismatic Surge, Arcane Orb, Sharper Strikes, Rapid Fire, Iron Skin. `S028:213`. Stands.
282. **Actives, paired passives and Megas:**
    - Twin Fang / Swift Feet / Blade Fury;
    - Fireball / Might / Meteor Strike;
    - Shuriken / Critical Eye / Storm Star;
    - Toxic Pool / Deadly Strikes / Venom Bloom;
    - Wind Boomerang / Haste / Typhoon;
    - Golden Ward / Vitality / Divine Halo.

    `S028:220-227`. Code: `src/data/skills.catalog.ts:19`, `src/data/activeSkills.config.ts`. Stands.
283. **Passive values per level:**
    - Might: +6% attack;
    - Haste: +5% basic-attack speed only;
    - Swift Feet: +6% move speed;
    - Vitality: +10% max HP, healing the HP gained;
    - Critical Eye: +3 points crit;
    - Deadly Strikes: +0.2× crit damage;
    - Focus: −6% active cooldowns.

    `S028:239-247`. Code: `src/data/skills.catalog.ts:176`, `:189`, `:202`, `:215`, `:228`, `:241`, `:254`. Stands.
284. **Percentage passives add up and are applied once to the permanent stat** (order-independent). `S028:249`. Code: `src/data/runStats.rules.ts`. Stands.
285. **Active cooldowns don't depend on attack speed; only Focus shortens them.** Focus never touches the special skill. `S028:231`, `S028:250-251`. Stands.
286. **The Magnet passive was removed** at the Phase B gate. `S028:29`. Stands.
287. **Run level XP = round((30 + 15 × (level − 1)) × stage XP scale).** `S028:256`, `P028:22`. Code: `src/data/runLevel.rules.ts:12`, `:14`, `:19-22`, `:69`. Stands.
288. **Pace:** first level-up about 30 s in, 17–20 level-ups per 15-minute run, on every stage. `S028:257`. Stands.
289. **Skill chests drop from the 05:00 and 10:00 bosses only.** Each applies all 3 upgrades at once on one screen. `S028:27`, `S028:261-262`. Code: `src/data/skillChest.config.ts:4`, `src/data/skills.catalog.ts:17`. Stands.
290. **The chest screen pauses the run and never shows together with a level-up.** Its upgrades apply exactly once across save and resume. `S028:263`. Stands.
291. **Balance tolerance:** the time to kill at 06:00, 09:00 and 12:00 may be up to 5% shorter than at 03:00. `S028:30`, `S028:280`. Stands.
292. **What you see is what hits: art size equals hit size.** `S028:39`. Stands.
293. **Golden Ward:**
    - levels 1–4: 2/3/4/5 magenta sparks at 1.6/1.9/2.2/2.5 rad/s;
    - Divine Halo: a black-purple ring of 36 orbs drawn 18 px, plus 3 sparks at 3.0 rad/s that also hit;
    - the band hits every 250 ms;
    - no knockback ever.

    `S028:65`, `S028:74-78`. Code: `src/data/activeSkills.config.ts:408-452`. Stands.
294. **Art revisions 1–3:**
    - Fireball about 3× larger with the `flame2` burst;
    - Meteor head-first and 2× larger;
    - Typhoon replaces the crescents at level 5 (about 1.5 s each, about 2 out at once);
    - Venom Bloom pools 2× wide, black-purple with green;
    - Storm Star red;
    - Toxic Pool at half size;
    - daggers and crescents +50%.

    `S028:36-57`, `S028:64`. Code: `src/data/skillArt.config.ts`, `src/data/activeSkills.config.ts:324`, `:341`, `:391`. Stands.
295. **A passive card names the active it pairs with** (Focus names none). `S028:41`, `S028:284`. Stands.

### 029 Fast run start

296. **Pools start small and grow:** 128 enemies, 256 gems and 128 projectiles at first, growing in chunks of 32 up to unchanged caps of 3,000 / 6,000 / 3,000. `S029:106`, `T029:53`, `T029:57`. Code: `src/data/crowd.config.ts:6-19`. Stands.
297. **Start Battle shows a loading state and never sends a second start.** `S029:109`. Stands.
298. **Return to Camp shows no indicator when it meets the 0.5 s target.** `S029:110`. Stands.
299. **Browsers may cache the CORS preflight for 600 s.** `S029:111`, `T029:95`. Code: `server/src/configure-app.ts:60`. Stands.
300. **Targets: the lobby within 0.5 s of Return to Camp, and the first fight frame within 0.5 s of client work.** Both passed on the iPhone on 2026-11-08. `S029:123-124`, `T029:93`. Stands.
301. **Every run starts on a clean battlefield.** `S029:105`. Stands.

### 030 Level-up card look

302. **Layout:** title plate "Level up", a build strip (6 active | 6 passive), 3 tall portrait cards side by side, and the hint "Choose Your Power" (wording kept by the user). `S030:143`, `S030:149`. Code: `src/components/game/LevelUpModal.tsx:244`. Stands.
303. **The chest screen is titled "Skill chest" with a Continue button.** Its cards are not tappable, and each card's new pip pops left to right. `S030:144`, `S030:174`. Code: `src/components/game/levelUp/levelUpMotion.ts:16-20` (pop 260 ms, 160 ms stagger, 250 ms exit). Stands.
304. **Plate colours:**
    - dark bronze plates with gold text (Revision 1 pick, over iron and weathered stone);
    - the Mega plate is bright gold;
    - the fallback plate is stone.

    `S030:191`, `S030:262`. Code: `src/styles/tokens.ts:34`. Stands.
305. **The title plate has a circling gold glint about every 4 s** (Revision 1 pick); it stays still with reduced motion. `S030:190`, `S030:262`. Code: `src/components/game/levelUp/levelUpMotion.ts:27`. Stands.
306. **Revision 2 card header:** the name banner spans the full width flush with the card's top, and the "New" tag sits on the icon frame's top-left corner. `S030:156`, `S030:158`. Stands.
307. **The pair socket shows the paired skill's icon** (gold ring when owned, grey when not) with no visible text. `S030:159`. Stands.
308. **"Mega needs <passive>" with a lock appears on a level-4 active offer whose pair is missing.** `S030:160`. Stands.
309. **Cards are at least 96×200 px on a 360 px screen; the hover lift eases over 150 ms.** `S030:161`. Code: `src/components/game/levelUp/levelUpMotion.ts:25`. Stands.
310. **Entry:** after the 250 ms XP flash, the cards rise staggered by 90 ms and finish within 700 ms. `S030:179`. Code: `src/components/game/LevelUpModal.tsx:28`, `src/components/game/levelUp/levelUpMotion.ts:8-10`. Stands.
311. **The first tap locks the pick, and the run resumes within 700 ms.** `S030:180`. Code: `src/components/game/levelUp/levelUpMotion.ts:14` (450 ms). Stands.
312. **Mega card:** a gold header with "<active> evolves", all pips lit, and a light band sweeping every few seconds. `S030:165`. Code: `src/components/game/levelUp/levelUpMotion.ts:22` (3,200 ms). Stands.
313. **Pause and Run in Progress screens list acquired skills as icon buttons at least 44 px.** A Mega shows the word "Mega" (the user's pick over "M"). `S030:192-193`, `S030:262`. Stands.
314. **The icon tooltip floats under the tapped row**, closes by itself after 1,000 ms, fades out over 150 ms, and the icon shows no selected border (Revisions 2–3). `S030:194`. Code: `src/components/game/acquiredSkills/AcquiredSkillIcons.tsx:13`, `:16`. Stands.
315. **An acquired skill's level is the number of times it was taken, capped at 5; non-skill keys are skipped.** `S030:135`, `S030:196`. Stands.

### 031 Class-locked equipment

316. **Class lock:**
    - Warrior: sword and Plate;
    - Mage: staff and Cloth;
    - Archer: bow and Leather;
    - amulets and rings are classless.

    `S031:19`, `S031:129`. Code: `src/data/equipment.rules.ts:54`, `src/data/items.catalog.ts:148-183`. Stands.
317. **One shared rule decides equipping on the server and in the lobby.** The server returns the error `ITEM_WRONG_CLASS`; the lobby says "Only the <Hero> can wear this." and rolls back. `S031:130-132`. Code: `src/types/api.ts:104`, `src/composables/usePlayerActions.ts:119-122`. Stands.
318. **Picker and tooltip:** the slot picker lists only wearable items (plus the worn one). The grid shows everything; a wrong-class item's tooltip shows "Can be equipped by <Hero> only" in warning red instead of Equip. `S031:17`, `S031:20`, `S031:133`. Code: `src/data/equipment.rules.ts:64`. Stands.
319. **Weapons get a class line such as "Sword · Warrior weapon".** `S031:18`, `S031:134`. Stands.
320. **Unequipping is never class-checked.** Wrong-class items equipped before 031 stay usable, with no migration. `S031:136-137`. Stands.
321. **Hero–weapon synergies are removed and their effects dropped.** `S031:15`, `S031:138`. Stands.
322. **The set bonus and the ★ marker are removed.** `S031:16`, `S031:139`. Code: `src/data/characterStats.rules.ts:17`. Stands.
323. **The enemy HP multiplier is re-fit from 24.08 to 19.45** (stage-1 grunt 233 HP, grunt time to kill 2.18–2.83 s). `S031:24`, `S031:142`, `V:367`. Code: `src/data/enemies.config.ts:199`. Stands.
324. **The DEV STATS panel and the in-run Skill Bar are removed from the HUD.** `S031:25`, `S031:143-144`. Stands.

### Reversed and superseded decisions (summary)

| # | Earlier decision | Reversed or changed by | Today |
|---|---|---|---|
| 1 | 001 stat-card table (#9) | 028 FR-006/FR-013 | 7 passives at 6/5/6/10/3/0.2×/6% per level |
| 2 | 001 DEV stats panel in dev builds (#12) | 031 FR-014 | panel removed |
| 3 | 003 1,000 XP per level (#19) | 014 FR-009 | fitted rising curve |
| 4 | 003 50 XP per wave + 500 per win (#24) | 015 FR-043 | 154.6 XP per stage minute, ×2 on a win |
| 5 | 004 surrender = wave × 50 XP (#27) | 015 | XP per minute, no victory doubling |
| 6 | 005 spills pulled the moment they land (#37) | 025 play-test | 1,000 ms rest first |
| 7 | 006 offline play, welcome screen, "Play without account" (#49) | 007 FR-019 | always online, automatic guest |
| 8 | 007 "abandon the other device's run and start here" | 007 (2026-10-18), FR-014b | view-only lobby + Abandon run |
| 9 | 008 Armor filter for the new slots (#74) | 012 FR-010 | Gear / Materials tabs |
| 10 | 008 any hero equips any gear (#75) | 031 FR-002 | class lock |
| 11 | 008 synergies (sword 140 → 182 px, +1 pierce, +1 bolt) (#76) | 031 FR-009 | none |
| 12 | 009 set bonus 10/20/30% (#78) | 031 FR-010 | none |
| 13 | 009 set line text "+10% (4 pieces: +20%)" | 009 Phase D, then 031 | removed |
| 14 | 009 ★ match marker (#80) | 031 FR-010 | removed |
| 15 | 010 scrolls 1, 1, 2, 2, 3 at +11..+15 (#84) | 012 FR-003 | 1/2/3 ranked scrolls from +1 |
| 16 | 010 dismantle scroll 25% (#85) | 011 FR-019a | no materials from dismantling |
| 17 | 010 boss chest scroll 30% / 60% (#85) | 012 Phase B redo | stage material budget |
| 18 | 011 stone curve +2%/wave, +5%/stage (#95) | 012 FR-005a | budget model (per minute since 015) |
| 19 | 011 stone refused on any optioned item (#93) | 014 FR-006 | refused only with stone options |
| 20 | 012 flat rank roll 50/30/15/5 | 012 (2026-10-22) | stage rank odds |
| 21 | 012 pacing 2 weeks / 3 months | 012 Phase D | 9 / 75 days at 22 s per wave |
| 22 | 013 rarity curve | 013 (2026-10-25) | bands, then 026 unlocks |
| 23 | 013 entry stages 8/15/30/41 for drops (#117) | 026 FR-002 | 1–14 / 15–29 / 30+ (old table kept for enemy HP) |
| 24 | 013 boss chest ≤1 gear at 25/50/75% (#118) | 026 FR-006/FR-007 | 1–3 drops, drop 1 always gear |
| 25 | 013 waves 10/15/20/25/30 (#112) | 015 FR-001/FR-002 | 15:00 timer |
| 26 | 013 multiple bosses, hard ≤5 (#114) | 015 FR-015 | one boss per boss minute |
| 27 | 013 HP ×1.06 per stage (#115) | 014 FR-013 (×1.0372), then 016 band rule | band rule (#189) |
| 28 | 013 cap 500 (#116) | 015 FR-028 | 3,000 |
| 29 | 013 test-only chest switch (#126) | 026 FR-015 | removed |
| 30 | 014 3/6 hits balance target (#137) | 016 FR-024 | 2.5 s ±20% time to kill |
| 31 | sword 140 px / 130° (the base 008 built on) | 014 Phase D (#139) | 90 px / 90° |
| 32 | 015 time rise ×3.5 (#149) | 016 T023 | ×6.9 |
| 33 | 015 casters from 06:00 (#152) | 016 FR-002 | Shaman (stage 6+) |
| 34 | 015 mini chest gear 5% (#155) | 026 FR-007 | always at least 1 gear |
| 35 | 015 boss chests 25/50/75% (#169) | 026 | drop-count table (#251) |
| 36 | 015 hold rule (FR-027a) | 015 Phase D | switched off |
| 37 | 015 cap 1,500 (provisional) | 015 Phase D | 3,000 |
| 38 | 016 elite = ×10 grunt HP | 016 T034 | 50% of boss HP |
| 39 | 017 4-Direction packs, Front-only view | 017 Phase C | chibi 3/4 view |
| 40 | 017 lobby idle at half speed | 017 T056 check | smooth, a little faster |
| 41 | 018 halo alphas 0.45 / 0.7 | 018 play-test | 0.8 / 1 |
| 42 | 019 spark 80 px | 019 play-test | 40 px |
| 43 | 019 Storm arrows start at the hero (#211) | 027 FR-019 | start at the orbiting bow |
| 44 | 020 props 420 → 210 | 020 Phase D | 50 |
| 45 | 020 stones and stumps as walk-over props | 021 Q2 | blocking obstacles |
| 46 | 021 obstacles block projectiles (#222) | 021 after T020 | nothing blocked |
| 47 | 025 tap tooltips on mobile | 025 (2026-11-04) | no touch tooltips |
| 48 | 025 chest fallback drop (T032) | 025 T033 | reverted; replaced by 026 |
| 49 | 027 purple Blink circle | 027 play-test | cyan |
| 50 | 027 Blink dome + backwards core | 027 play-test | removed |
| 51 | 027 widening orbit 70 → 170 → 70 px | 027 play-test | fixed 50 px |
| 52 | 028 Golden Ward Water Ball orbs; gold Divine Halo | 028 revisions 3–4 | magenta sparks; black-purple ring |
| 53 | 028 Magnet passive | 028 Phase B gate | removed |
| 54 | 028 Cyclone Mega | 028 revision 2 | Typhoon |
| 55 | 016 HP multiplier 24.08 | 031 FR-013 | 19.45 |

## Formulas and constants

The exact formulas behind the decided numbers, as the code computes them today:

- **Hero level from XP** (014): `xpToNextLevel(L) = 100 + 10 × round(10.05 × L^2.76 × e^(−L/18) / 10)` for L = 1..49. The cumulative table `HERO_XP_TABLE[L]` has `[1] = 0`, and the level is the highest L whose table value is ≤ XP, capped at 50. `src/data/heroes.config.ts:38-67`, `:126-131`.
- **Hero XP for a run** (015): `round(154.6 × stageTimeMs / 60,000) × (victory ? 2 : 1)`. `src/data/heroes.config.ts:164-165`. The server then applies the replay factor and rounds again: `round(heroXpForRun × xpFactor)` (`server/src/runs/runs.service.ts:324`; added in verification).
- **Replay XP factor** (014): it is 1 when the hero cleared nothing. Otherwise it is `max(0.1, 0.75^max(0, heroHighestCleared − stage − 2))`. `src/data/heroes.config.ts:171-180`.
- **Hero level bonus** (003): `round((min(50, max(1, L)) − 1) × growth × 100) / 100` per stat. `src/data/heroes.config.ts:142-152`.
- **Item stat at level** (010): `round(base × (1 + 0.1 × level) × 100) / 100`, where the base already includes the rarity multiplier 1.0 / 1.25 / 1.6 / 2.1 / 2.85, applied once when the item is made and itself rounded to 0.01 (`src/data/itemFactory.ts:17-24`; added in verification). `src/data/characterStats.rules.ts:15-26`, `src/data/rarity.config.ts:10-14`.
- **Material and below-frontier factor** (012): `max(0.1, 0.75^max(0, highestUnlocked − stage − 2))`. `src/data/materialDrops.config.ts:96-102` (constants), `src/data/materialDrops.rules.ts:343-350` (the function).
- **Spawn rate** (015): `1.2 × min(2.5, 1 + 0.04 × (stage − 1)) × (hard ? 2.5 : 1) × (1 + 2 × t / 900,000)` enemies/s. `src/data/spawnSchedule.rules.ts:40-48`, `src/data/enemies.config.ts:163-164`.
- **Enemy stats** (016/031): with f = stage fraction (0..1):
  - `hp = round(baseHp × 6.9^f × BAND_HP_STEP[tier] × BAND_HP_GROWTH[tier]^(stage − tierEntry))`, with `baseHp = round(oldHp × 19.45)`;
  - `damage = round(baseDmg × 6.9^f × 1.06^(stage − 1))`;
  - `speed = round(baseSpeed × 1.05^(9f) × min(1.2, 1 + 0.005 × (stage − 1)))`;
  - boss HP = `round(boss.hp × 6.9^f × stageHpScale × 0.0945)`; the elite gets 50% of that;
  - on hard, the boss has ×2.0 HP and ×1.5 damage.

  `src/data/enemies.config.ts:167-173`, `:268-311`.
- **Kill-gold time scale** (015): `1.08^(9f)` (×1.999 at 15:00). `src/data/enemies.config.ts:259-260`.
- **Mini-boss interval** (015): `round(90 − 30 × (stage − 1) / 49)` s. `src/data/timeline.rules.ts:54-59`.
- **Featured type entry minute** (016): `max(2, 6 − (stage − startStage))`. `src/data/enemyTypes.config.ts:55-56`.
- **Run level XP** (028): `round((30 + 15 × (L − 1)) × stageXpScale(stage, difficulty))`. `src/data/runLevel.rules.ts:19-22`, `:69`.
- **Passives** (028): `final = permanent × (1 + Σ card %)` for percentage passives; crit chance and crit damage add flat amounts. `src/data/runStats.rules.ts`.
- **Drop upgrade level** (026): P(upgraded) = 0.3 / 0.5 / 0.8, then weights 16/8/4/2/1 over 31 for +1..+5. `src/data/gearRarity.config.ts:60-63`.
- **Fallback gold** (028): `goldForKill(40, stage, t, goldBonus)`. The heal restores 0.3 × max HP. `src/data/fallbackCards.config.ts:6-8`.
- **Special skill damage** (027): Cleave 12 × atk, Blink 10 × atk, Storm 4 × atk per arrow, Storm bow 8 × atk. A crit multiplies by the hero's crit damage. `src/data/specialSkills.config.ts:8-12`, `:88`.
- **Touch window** 400 ms (`src/game/util/touchDamage.ts:4`). **Enemy swing** 500 ms with damage frames 3–6 (`src/game/entities/Enemy.ts:53-55`). **Freeze** 1,500 ms (`src/data/itemOptions.config.ts:110`).
- **Network timings:**
  - lobby refresh 15,000 ms;
  - end-report window 15,000 ms;
  - claim wait 3,000 ms;
  - ping 15,000 ms;
  - health probe 3,000 → 30,000 ms;
  - verification poll 3,000 ms for up to 600,000 ms;
  - give up after 3 internal errors;
  - preflight cache 600 s;
  - end-report retry every 2,000 ms inside its window, and the in-run reconnect probe at 2,000 / 4,000 / 8,000 / 15,000 ms, the last repeating (`src/composables/useRunSync.ts:65`, `:73`; added in verification).

  Code: `src/composables/useLobbyRefresh.ts:17`, `src/composables/useRunSync.ts:61-71`, `src/composables/useHealthProbeLoop.ts:4-5`, `src/components/meta/AccountView.tsx:29-30`, `server/src/configure-app.ts:60`.

## Data

Every big table is in a dedicated config file that the port should convert directly (see 04-loot-items and 03-enemies for the field-level description):

- `src/data/upgrade.config.ts` holds `UPGRADE_STEPS`: 15 rows `{ targetLevel 1..15, successChance 0..1, gold int, diamonds int, scrolls 1|2|3, levelDropChance 0..0.5 }`.
- `src/data/itemOptions.config.ts` holds `ITEM_OPTIONS`: 12 rows `{ kind, group "stat"|"effect", min, max, step, cap, label }`, plus `OPTION_COUNT_CHANCES [0.65, 0.27, 0.08]` and `DROP_OPTION_CHANCE 0.03`.
- `src/data/items.catalog.ts` holds `ITEM_CATALOG`: 21 bases `{ baseId, displayName, slot, weaponType?, theme?, baseStats }`, 3 per slot, plus the theme → hero and weapon type → hero maps.
- `src/data/gearRarity.config.ts` holds the drop bands (3), early tiers (2), share ramps, legendary shares, the older-tier ratio 0.5, and the upgrade chances and weights.
- `src/data/loot.config.ts` holds the chest drop-count odds (mini plus 3 boss rows) and the victory and spill timings.
- `src/data/materialDrops.config.ts` holds the per-minute budget on stage 1, curve gain 15 and levelling 38.75, the hard ×1.5, archetype weights, chest slot weights 1,200 / 1,500, the scroll rank odds at stage 1 and their limit, and the below-frontier constants.
- `src/data/enemies.config.ts` holds `ENEMY_ARCHETYPE_STATS`: 11 archetypes `{ hp, damage, moveSpeed, xpValue, goldValue }`, plus the band HP tables, start stages and time rises.
- `src/data/enemyTypes.config.ts` holds the behaviour constants of the 5 special types.
- `src/data/skills.catalog.ts` and `src/data/activeSkills.config.ts` hold 6 actives × 5 levels (cooldown ms, damage multiplier, counts, radii) and 7 passives `{ perLevel, pairKey }`.
- `src/data/passiveSkills.config.ts` holds the 28-node ranked tree `{ id, name, description, effectPerRank, maxRank 4|5|10, parent, branch, tier, icon, pos }` (there is no fork field; forks are the children of one parent).
- `src/data/heroes.config.ts` holds 3 heroes `{ baseStats, levelGrowth, specialSkill { cooldownMs 5000 } }` and the XP-curve constants.
- `src/data/specialSkills.config.ts` holds all of 027's tuning values (damage, radii, timings, depths, tints).
- `src/data/stageLooks.config.ts` holds 5 looks × tiers `{ propCount 50, particle style, tints, obstacles }`.
- `src/styles/tokens.ts` holds `GLOW_STEPS` (10 steps, +6..+15) and `AURA_STEPS` (5 steps, +11..+15).

## Inputs and outputs

None of its own: this area records decisions, not a system. The events and calls behind each decision are in the area files named in the Overview (the PhaserBridge table is in 01-run-loop, and the server calls and refusal codes such as `ITEM_WRONG_CLASS` are in 08-server-contract).

## Timings and order

Decided orders and timings, in the order they happen:

- **Run start:** the special skill is ready; the hero faces right; pools start small (128/256/128) and grow by 32; the Start Battle loading state stays on until the run starts.  **Changed by 038:** a resume now restores the special skill's remaining cooldown, the active skills' cast progress, each regular enemy's spawn-time strength and the exact drop positions (01 O7, 03 #10, 04 #4); projectiles, enemy states and active effects are still not saved.
- **Level-up:** the XP bar fills and flashes once for 250 ms. The title and strip fade in over 200 ms, and the cards rise over 420 ms staggered by 90 ms (all within 700 ms). The first tap locks the pick, and the run resumes 450 ms later (decided at most 700 ms).
- **Skill chest:** it never opens while a level-up offer is open, and the second screen waits for the first to close. Pips pop 260 ms each, 160 ms apart, left to right. Continue fades out over 250 ms.
- **Boss minute:** the warning shows from 10,000 ms before; at the minute the clock pauses, regular enemies vanish with no reward, projectiles clear and the 400 px arena closes. When the boss dies: chest, then the wall drops, then the clock resumes from the boss minute. No mini-boss or event fires in the 20,000 ms before a boss minute.
- **Void Blink:** targeting opens and the cooldown is consumed and held. The world runs at 0.2× while the charge art plays at real speed. At a tap, or at 2,000 ms of play time, the Mage blinks; damage lands; the cooldown starts counting down; and the shield runs 2,000 ms, fading over its last 300 ms.
- **Arrow Storm:** the Throwing clip releases at 200 ms. The bow flies out over 150 ms, orbits 2,400 ms (3 turns, 16 arrows per turn) and returns over 200 ms. Basic attacks are off from the release until the bow is back.
- **Titan's Cleave:** a 600 ms jump (400 ms rising); damage lands on landing, followed by a 250 ms shake.
- **Chest open:** all contents are granted at once on the server. The spill flies 350 ms to land 40–80 px away and rests 1,000 ms before it can be picked up.
- **Victory:** every chest opens and all ground gear is pulled (target 900 ms). Remaining loot is force-credited at 2,500 ms, and the result screen shows within 3 s of play time.
- **Death:** the world stops at once, Dying plays for about 500 ms, and the result screen appears at 1,500 ms.
- **End report:** "Saving your results…" retries until 15,000 ms, then falls back to the lobby and keeps sending.
- **Enemy swing:** a 500 ms loop with damage on frames 3–6. **Touch:** 400 ms window. **Sword knockback:** 120 ms, during which the enemy neither chases nor attacks.

## Edge cases

- A Void Blink auto-target with no spot 200 px away (world edge or small view) lands anywhere inside the view and world bounds (`S001:198`).
- Pausing during Blink targeting freezes the 2 s window (`S001:104`).
- A Restart request while a level-up offer is open can't happen, because the pause menu can't open then (`S001:100`).
- A hero at level 50 keeps saving XP but gets no more bonus or points (`S003:141`, `S014:59`).
- A level-up offer triggered in the frame victory fires is answered first; no new offer can appear once collection has started (`S005:110`).
- Loot in flight at death or surrender is not granted (`S005:166`).
- Restored chest spills can be picked up at once (no rest) (`T025:112`).
- A Splitter copy over the enemy cap is dropped, and a Bomber that explodes is not a kill (`S016:170`, `S016:203`).
- A mini-boss never has more HP than the boss at the same minute (50% rule) (`S016:39-40`).
- A replay chest slot whose material is cut stays empty and never turns into gear (`S026:33`).
- A wrong-class item worn before 031 stays worn and usable and can be unequipped (`S031:137`).
- When fewer than 3 skills can be offered, fallback heal and gold cards fill the offer; a chest that can't level 3 skills fills with fallback rewards (`S028:211`, `S028:262`).
- A key repeated more than 5 times in the acquired list counts as level 5; unknown keys show no icon (`S030:135`).
- Two tabs refreshing tokens at the same moment must not trigger theft detection (`S006:249`).

## Oddities

1. **Defense does nothing.** `Player.takeDamage` subtracts the raw amount (`src/game/entities/Player.ts:346-347`), and `RunScene` passes touch, swing, bolt and blast damage straight through ("like touch and swing damage it skips the defense", `src/game/scenes/RunScene.ts:1546-1561`). Yet several decided values raise DEF:
   - Warrior archetype +5 DEF (`src/data/heroes.config.ts:74`);
   - Warrior level growth +0.5 DEF per level (`:75`, decision #20);
   - Plate gear leaning to defence (#71; for example `src/data/items.catalog.ts:49`, `:63`);
   - the "Defense +4–10%" item option (`src/data/itemOptions.config.ts:24`);
   - the four DEF nodes of the Guard branch and its Juggernaut and Warden forks: Iron Skin, Endurance, Bulwark, Fortress (`src/data/passiveSkills.config.ts:154-219`).

   Feature 028 noted it (`S028:17`) but only removed the in-run card. The port must decide whether to keep DEF inert or give it a formula.
2. **The sword slash was fitted by eye at 117 px, but the sword now reaches 90 px.** 023 accepted the slash on the Warrior at 117 px (90 × 1.3 synergy) (`T023:89`). 031 then dropped the synergy, so the reach is 90 px (`src/data/basicAttack.config.ts:44`). The slash scales to the range (`src/data/swordSlash.rules.ts:23-24`), so it now draws 23% smaller and was never re-checked by eye.
3. **Accepted known issue (007):** a device whose run was abandoned from another device returns to the lobby without the "This run was ended on another device." message (`S007:70`). Story 5 AC 3 is not met.
4. **Two band tables live side by side.** Enemy HP and the balance reference hero use 1/8/15/30 (`src/data/enemies.config.ts:65-70`). Drops use 1–14 / 15–29 / 30+ (`src/data/gearRarity.config.ts:13-16`). This is deliberate (`S026:178`), but it means the 2.5 s target is measured with a hero wearing a tier (for example uncommon on stage 8) that drops differently from the reference.
5. **The hold rule is shipped off but kept.** `HOLD_ENABLED = false` with its constants and logic still present (`src/data/crowd.config.ts:56-81`). This is dead code by design (`S015:201`).
6. **Arrow Storm keeps a widening-orbit formula with equal ends.** `STORM_ORBIT_MIN_PX` = `STORM_ORBIT_MAX_PX` = 50 (`src/data/specialSkills.config.ts:72`, `:74`), and `src/data/specialSkills.rules.ts:84-86` still interpolates between them.
7. **Gold gems don't mean bosses.** The gem tiers (blue from 3 XP, gold from 5 XP; `src/data/xpGems.rules.ts:6-8`) give Shieldbearers (XP 5, `src/data/enemies.config.ts:222`) gold gems, like mini-bosses and bosses. Spec 015's default was "mini-boss and boss gold" (`S015:210`). (Corrected in verification: Splitters also have XP 5 (`:223`), but a Splitter's own death spawns no gem; its copies carry 1, 1 and 3 XP, so green, green and blue gems; `src/game/scenes/RunScene.ts:1664-1670`, `src/data/enemyBehaviour.rules.ts:155-158`.)
8. **016's type table is stale.** It lists HP 22/147/117/367/293 (`S016:177-183`), while the code stores old-scale bases × 19.45 (for example Swarmer `round(3 × 19.45)` = 58; `src/data/enemies.config.ts:219-223`). The spec values were starting values at the older multiplier, so the code is today's truth.
9. **Licence gaps flagged by the user:**
   - the held weapon pictures `dex_*.png` have an unknown source and may be unlicensed (`S025:18`);
   - Lior's Fantasy RPG Icons (Twin Fang and Blade Fury daggers) has an unconfirmed licence (`S028:269`, `P028:173-174`).

   Both must be resolved before release; the port should not copy them blindly.
10. **Two frame-rate checks were never measured.** 019's check was skipped by the user (`T019:97`), and 023's was accepted by feel with no averages recorded (`T023:87`).
11. **Pickup radius is "useless" for the Magnet card but still offered elsewhere.** 028 removed the Magnet passive as useless because XP gems home from any distance (`S028:29`). The "Pickup radius +5–15%" item option (`src/data/itemOptions.config.ts:38-41`) and the Magnetism tree node (`src/data/passiveSkills.config.ts:267`) still offer the same stat. It only affects gear, chests and materials.
12. **"Iron Skin" names two things.** The removed in-run card's name lives on as a passive tree node (`src/data/passiveSkills.config.ts:155`), which gives only DEF (Oddity 1).
13. **The victory force-credit happens earlier than the decided cap.** It fires at 2,500 ms (`src/data/loot.config.ts:20`) while the decided ceiling is 3 s of play time (`S005:139`). This complies; the 500 ms margin is not in the spec itself but in 005's research (`R005:144-146`, chosen to keep the result screen within 3 s) and data model (`specs/005-run-loot-fixes/data-model.md:109`). The victory pull also has a speed rule: `max(320, distance_px / 0.9)` px/s, so every drop arrives within 900 ms (`R005:140-141`, `src/game/systems/GearDropSystem.ts:685-688`; added in verification).
14. **Boss 2 and boss 3 fights were never tuned.** About 86 s and 164 s for the reference hero without cards were "accepted; tune in Phase D" (`S016:38`). No later spec retunes them, so the decision is still open.
15. **005's pickup base of 80 was never retuned.** The spec says 80 "can be retuned after manual testing" (`S005:164`); it was not. It is still 80 (`src/types/character.ts:32`).
16. **One class's drops are mostly unwearable for that hero.** Every base is still equally likely (#73), but since 031 two thirds of weapon and armor-like drops can't be worn by any one hero. This is deliberate (`S031:171`, inventory shared), but it changes the effective gear pace per hero compared with the 013/026 pacing models, which predate the lock.
17. **The bow covers less of the palm than decided** (added in verification). 017 accepted "the best cover reachable at 42 px, about 82%" (`S017:74`, `T017:326`). The shipped placement covers 77.7% of the Archer's hand, and the test floor is that measured value (`src/data/heroArt.config.ts:48-52`, `tests/unit/heroArt/weaponPlacement.spec.ts:250-251`). The code also says full cover needs about 74 px, where the spec says about 76 px.

## Files covered

- specs/001-rebaseline-bugfixes/spec.md
- specs/001-rebaseline-bugfixes/tasks.md
- specs/002-ci-merge-gates/spec.md
- specs/003-hero-level-stats/spec.md
- specs/003-hero-level-stats/tasks.md
- specs/004-bridge-cleanup/spec.md
- specs/005-run-loot-fixes/spec.md
- specs/005-run-loot-fixes/tasks.md
- specs/006-backend-auth/spec.md
- specs/007-server-owned-state/spec.md
- specs/008-gear-slots/spec.md
- specs/008-gear-slots/tasks.md
- specs/009-class-bonuses/spec.md
- specs/009-class-bonuses/tasks.md
- specs/010-upgrades-plus-15/spec.md
- specs/010-upgrades-plus-15/tasks.md
- specs/011-enhancement-stones/spec.md
- specs/012-ranked-scrolls/spec.md
- specs/012-ranked-scrolls/tasks.md
- specs/013-stages-gear-rarity/spec.md
- specs/013-stages-gear-rarity/tasks.md
- specs/014-drop-options-hero-xp/spec.md
- specs/014-drop-options-hero-xp/tasks.md
- specs/015-timed-stages/spec.md
- specs/015-timed-stages/tasks.md
- specs/015-timed-stages/plan.md
- specs/015-timed-stages/research.md
- specs/016-enemy-types-balance/spec.md
- specs/016-enemy-types-balance/tasks.md
- specs/017-hero-art/spec.md
- specs/018-mage-lightning-art/spec.md
- specs/018-mage-lightning-art/tasks.md
- specs/019-archer-arrow-art/spec.md
- specs/019-archer-arrow-art/tasks.md
- specs/020-stage-art/spec.md
- specs/021-meadow-obstacles/spec.md
- specs/022-stage-looks/spec.md
- specs/023-warrior-sword-art/spec.md
- specs/023-warrior-sword-art/tasks.md
- specs/024-admin-panel/spec.md
- specs/024-admin-panel/tasks.md
- specs/025-item-art/spec.md
- specs/025-item-art/tasks.md
- specs/026-chest-loot-redesign/spec.md
- specs/027-special-skills-rework/spec.md
- specs/027-special-skills-rework/tasks.md
- specs/028-in-run-skills-rework/spec.md
- specs/028-in-run-skills-rework/plan.md
- specs/029-fast-run-start/spec.md
- specs/029-fast-run-start/tasks.md
- specs/030-levelup-card-look/spec.md
- specs/030-levelup-card-look/tasks.md
- specs/030-levelup-card-look/research.md
- specs/031-class-locked-equipment/spec.md
- docs/vision.md
- src/types/character.ts
- src/types/item.ts
- src/types/api.ts
- src/data/heroes.config.ts
- src/data/characterStats.rules.ts
- src/data/specialSkills.config.ts
- src/data/specialSkills.rules.ts
- src/data/basicAttack.config.ts
- src/data/crowd.config.ts
- src/data/world.config.ts
- src/data/arena.rules.ts
- src/data/loot.config.ts
- src/data/loot.rules.ts
- src/data/itemOptions.config.ts
- src/data/upgrade.config.ts
- src/data/rarity.config.ts
- src/data/materials.config.ts
- src/data/materialDrops.config.ts
- src/data/gearRarity.config.ts
- src/data/items.catalog.ts
- src/data/equipment.rules.ts
- src/data/stages.config.ts
- src/data/stages.rules.ts
- src/data/stageClock.rules.ts
- src/data/spawnSchedule.rules.ts
- src/data/timeline.rules.ts
- src/data/xpGems.rules.ts
- src/data/enemies.config.ts
- src/data/enemyTypes.config.ts
- src/data/featuredTypes.rules.ts
- src/data/enemyBehaviour.rules.ts
- src/data/combatBalance.rules.ts
- src/data/skills.catalog.ts
- src/data/activeSkills.config.ts
- src/data/runLevel.rules.ts
- src/data/runStats.rules.ts
- src/data/skillChest.config.ts
- src/data/fallbackCards.config.ts
- src/data/passiveSkills.config.ts
- src/data/passiveSkills.rules.ts
- src/data/heroAura.rules.ts
- src/data/effectArt.config.ts
- src/data/swordSlash.rules.ts
- src/data/arrowHitbox.rules.ts
- src/data/groundLoot.config.ts
- src/data/stageLooks.config.ts
- src/data/obstacleCollision.rules.ts
- src/data/heroArt.config.ts
- src/data/rewards.rules.ts
- src/data/playerMessages.ts
- src/styles/tokens.ts
- src/game/scenes/RunScene.ts
- src/game/entities/Player.ts
- src/game/entities/Enemy.ts
- src/game/input/InputAdapter.ts
- src/game/util/touchDamage.ts
- src/game/util/math.ts
- src/game/util/pickAutoBlinkTarget.ts
- src/game/systems/SpecialSkillSystem.ts
- src/game/systems/SkillCooldown.ts
- src/game/systems/skills/VoidBlink.ts
- src/game/systems/VictoryCollector.ts
- src/game/systems/DamageNumberSystem.ts
- src/game/systems/SwordSlashSystem.ts
- src/game/systems/GroundTooltipSystem.ts
- src/game/systems/EdgeTorches.ts
- src/heroArt/looks.ts
- src/components/game/LevelUpModal.tsx
- src/components/game/RunResultModal.tsx
- src/components/game/levelUp/levelUpMotion.ts
- src/components/game/acquiredSkills/AcquiredSkillIcons.tsx
- src/components/meta/AccountView.tsx
- src/components/meta/StageCarousel.tsx
- src/components/meta/HeroSelectCarousel.tsx
- src/components/meta/InventoryGrid.tsx
- src/composables/useAuth.ts
- src/composables/useRunSync.ts
- src/composables/useLobbyRefresh.ts
- src/composables/useHealthProbeLoop.ts
- src/composables/usePlayerActions.ts
- src/api/http.ts
- scripts/hero-art/config.ts
- server/src/configure-app.ts
- server/src/auth/auth.controller.ts
- server/src/auth/sessions.service.ts
- server/src/auth/email-tokens.service.ts
- server/src/auth/password-reset.service.ts
