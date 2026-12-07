# Unity rewrite inventory: index

An inventory of everything the current game (browser client, `dev` at `5d6c15c`, 2026-11-10) does, so the Unity
version can match it. Each area file was written from the code by one agent, then re-checked against the code by a
second, fresh agent that fixed every mismatch in place. Code always wins over comments and specs; where they disagree,
the area file records it under Oddities.

Stack as found: Phaser **4.0.0** (not 3; engine behaviour was checked against `node_modules/phaser`), Vue 3.5 TSX,
Vite 8, TypeScript 6, Capacitor 8 (Preferences storage, haptics). The server is NestJS 11 + Drizzle + Postgres and
stays as it is; `server/src/shared/` is a generated copy of `src/data` and `src/types`
(`server/scripts/sync-shared.mjs`), so the server runs the same rule files as the client.

## Area files

- [01-run-loop.md](01-run-loop.md): RunScene lifecycle and frame loop, pause/resume, heartbeat snapshots, run randomness (sfc32), the Vue start/resume/surrender/end flow, reconnect, and all 49 bridge events with payloads, senders and handlers.
- [02-hero-combat.md](02-hero-combat.md): the 3 heroes, basic attacks, 6 active skills and their level 5 forms, 3 special skills, level-up and fallback cards, the boss skill chest, the passive tree, stats, crit and defence, XP and hero levels, the balance model.
- [03-enemies.md](03-enemies.md): stage clock and boss minutes, the spawn stream, featured types, timed events and their shapes, stat scaling, crowd squeezing and the keep-out ring, the 5 special types and bolts, mini-bosses, bosses and the arena, steering around obstacles.
- [04-loot-items.md](04-loot-items.md): the item model and 21-entry catalog, rarity, kill drops, chests, ground drops, loot claims, run rewards, equipment slots and the class lock, item options, upgrades to +15, enhancement, materials and ranked scrolls.
- [05-stages-visuals.md](05-stages-visuals.md): the 50 stages, 5 stage looks, layout and obstacles, ambient particles, edge torches, the hero rig and art, effect and skill art, item art, the card sheet, asset loading, the art build scripts and size budgets.
- [06-in-run-ui.md](06-in-run-ui.md): HUD, joystick and keyboard, level-up and chest cards, pause, run result, reconnecting overlay, ground tooltip, dev panels and the performance overlay.
- [07-meta-ui.md](07-meta-ui.md): every lobby screen, dialog and notice with its actions and states, the navigation map with z-indexes, the shared action layer and the design tokens.
- [08-server-contract.md](08-server-contract.md): the 26 client calls and the server-only routes, auth and sessions, the device key and "run active elsewhere", the 37 error codes, retry and timeout rules, and what the server enforces versus the client.
- [09-state-persistence.md](09-state-persistence.md): who owns what across all 23 composables, the 7 storage keys, and the shapes of the player state, the active-run record and the mid-run snapshot.
- [10-performance-limits.md](10-performance-limits.md): engine and renderer config, frame time, the 30 pools, caps, culling, throttles, snapshot caps, run start and teardown cost, and the build.
- [11-settled-decisions.md](11-settled-decisions.md): 324 decisions from features 001–031 (55 later reversed or superseded), each with its spec source and where the code holds it today. Spec paths use short aliases (legend at the top of the file).
- [12-changes-since-inventory.md](12-changes-since-inventory.md): the delta log. One entry per browser feature merged after `5d6c15c`, with what changed, which area files it affects, and whether the rules pack changed.

Every area file has the same sections: Overview, Behaviours (each with `file:line`), Formulas and constants, Data,
Inputs and outputs, Timings and order, Edge cases, Oddities, Files covered.

## Rules the port must keep across areas

- **Same random numbers as the server.** Loot, spawns and drops come from named sfc32 streams seeded by the server's run seed, and the server re-derives and checks them. The port must reproduce sfc32 bit for bit (01 F19–F20), the order of draws (for example, elites draw nothing on death: 01 behaviour 44), and the key order of the item catalog and the option table (04).
- **Same limits as the server.** The server checks claims and end reports against `src/data/runLimits.ts` and the spawn, timeline and stage rules (04, 08). Changing a schedule, timeline or stat table changes what the server accepts.
- **A device key that survives restarts.** A missing or changed `X-Device-Key` counts as another device and blocks the player's own run (08).

## Decide before the rewrite

These are the oddities that change behaviour a player can see, or the rules the port has to pick. The pointers give the area file and its oddity number.

**Status (2026-11-10):** the user has decided all 17 items, each for the Unity version (the Phaser game stays as it is). Where a decision says only "fix", the exact rule or formula is for the planning phase.

1. **Defence does nothing.** The Warrior base and growth, plate gear, the Defense item option and the four DEF nodes of the passive tree all add DEF, but no damage path reads it. Keep it inert, or define a formula (02 #1, 03 #4, 11 #1, #12).
   - **Decision:** DEF must reduce the damage the hero takes. The formula is to be designed.
2. **One clock for everything.** Several timing behaviours disagree:
   - **Frame clamp.** `fps.target: 120` makes Phaser clamp frames to 8.333 ms for 120 frames after start, focus or visibility changes, and the whole time the window is unfocused. That is half speed on 60 Hz screens (01 O2, 10 #2–#3).
   - **Physics rate.** Physics steps at a fixed 60 Hz while every other system ticks once per frame (01 O3).
   - **Void Blink.** It slows projectiles already in flight permanently, and doesn't slow bosses (02 #3–#4).
   - **Tweens.** Tweens ignore the Blink slowdown, so the sword finishes at full speed while its slash plays slowed (05 #2).
   - **Scenery.** It freezes while the hero dies (05 #3).
   - **Decision:** fix the first three:
     - No slowdown on 60 Hz screens.
     - Physics and the other systems advance on the same step.
     - Void Blink's slowdown ends when the Blink does and applies to bosses too.

     Tweens and scenery weren't asked about; they follow whatever clock policy planning picks.
3. **Which loadout is authoritative.** The client ignores the server's start `loadout` and `xpFactor`, while the server uses its own copy for its gold caps. A resumed run mixes today's gear with the saved weapon. The loadout is re-pushed to Phaser every 3 s (01 O5–O6, 08 #5, 09 #1, #5). Done in the browser game by feature 038.
   - **How rare the mismatch is:** in today's UI the two copies differ only in rare cases. One is Start pressed while an equip is still on its way to the server. The other is gear changed by an admin during an active run, which the player then resumes. Players can't change gear between a reload and Resume, because the resume dialog covers the lobby, tab bar included (`src/components/meta/ResumeRunModal.tsx:148-150`, `src/components/meta/NavigationShell.tsx:132-139`, `:150`).
   - **Decision:** the server's copy is the truth. Unity plays each run with the loadout (and `xpFactor`) the server returns at start, and saves it with the run so a resume uses the same one.
4. **The two Surrender buttons differ.** The pause menu's Surrender is reported as a death, which can update the best time; the resume dialog's Surrender is reported as a surrender, which never does. The two also write different ledger rows (01 O1, 09 #4).
   - **Decision:** fix. Both Surrender buttons report the same outcome. `surrender`, which matches the label, is the natural one; confirm it in planning.
   - **Revised 2026-11-15 (feature 033):** a surrender counts exactly like a death on the server; only the result badge differs.
5. **The result screen shows "Victory" for a run the server turned into a death** (06 #1).
   - **Decision:** fix. The result screen shows the server's outcome.
6. **Dying enemies are recycled mid-death.** A new spawn can take an enemy during its 1,000 ms death clip and cut it short (03 #1, 10 #1).
   - **Decision:** fix. An enemy returns to the pool only after its death animation ends.
7. **A reload changes the run.** It re-arms the special skill and drops cooldowns, projectiles and enemy states. Restored enemies are re-scaled to the save time, and restored drops get a fresh ±12 px scatter (01 O7, 03 #10, 04 #4). Done in the browser game by feature 038.
   - **Decision:** fix. A resume brings the run back as it was, starting with the special skill's cooldown. Planning decides how much of the rest to save: skill cooldowns, enemy states, projectiles, the re-scaling and the drop scatter.
8. **Loot you own but never saw.** The server grants a chest's gear when the chest opens, but the game records it only on pickup. When the 60-slot ground pool is full, kill drops are lost after their claim indices have advanced (04 #1, 04 edge cases, 10 behaviour 30).
   - **Decision:** fix both parts. What the player owns and what the game shows must match, and a drop is never lost, including when the ground is full.
   - **Revised 2026-11-17 (feature 037):** chest loot is owned only once the hero picks it up, piece by piece; chest gold and diamonds spill as pickups too. Unpicked chest loot at a death is not owned. A drop with no room on a full ground is credited at once.
9. **Drop design.**
   - Hard mode gives 0.659877× to 0.757762× normal's gear per kill (04 #7).
   - Kill drops ignore the hero's class, so most weapon and armor drops can't be worn by the current hero (04 #10, 11 #16).
   - **Decision:** keep both as they are. The class part is intentional: it lets the player farm gear for their other heroes.
10. **Render size.** There is no device-pixel-ratio handling, and the visible part of the field depends on the viewport, so a phone sees far less than a desktop. Unity has to pick a render resolution and a fixed view size (10 #6).
    - **Decision:** draw sharp on every device, at the screen's full resolution where performance allows. Keep the view size tied to the screen: a larger screen sees more of the field, as today.
11. **Dev builds versus production.**
    - DEV builds start every run with `dev: true`, which skips all anti-cheat caps (08 #1).
    - Retry and timeout rules differ per caller (08 #3).
    - Unknown routes answer `INTERNAL`, which run sync retries (08 #4).
    - **Decision:** keep as it is.
12. **Combat rule quirks.**
    - XP above the level-up threshold is thrown away.
    - Crit chance has no cap.
    - The Focus floor of 0.5 can't be reached.
    - The bow and staff burn their cooldown when no enemy is in range.
    - Titan's Cleave knockback lasts one physics step.

    (02 #2, #5–#8)

    - **Decision:**
      - XP above the threshold carries over to the next level.
      - Crit chance is capped at 50%. This is a new balance value: today it has no cap, and spec 028 notes the Mage reaching 100% around stage 30.
      - **Changed by 036:** nothing compensates the cap: crit damage is unchanged and the Mage hits less hard (user decision 2026-11-16, feature 036). The browser game now applies the cap and Defense too.
      - The bow and staff shoot as soon as an enemy comes in range.
      - The Cleave knockback stays as it is.
      - The Focus floor was not raised; it is harmless.
13. **Enemies can spawn outside the world** near an edge and walk in (03 #12).
    - **Decision:** fix. Enemies always spawn inside the map.
14. **In-run UI quirks.**
    - The joystick is live in the lobby.
    - The keyboard replaces joystick input instead of adding to it.
    - The pause and level-up screens can outlive their run.

    (06 #2–#4)

    - **Decision:** fix all three. The joystick works only during a run, keyboard and joystick input combine, and run screens close when the run ends for any reason.
15. **Lobby quirks.**
    - One account-wide best time shows on every stage card.
    - The no-account Account screen can't be reached.
    - Stat units differ between screens.
    - Some text is stale ("Coming in M11", the delete-account warning, raw ids in Blacksmith banners).

    (07 #1–#5, #7)

    - **Decision:** fix. Each stage card shows that stage's own best time. Note: the server stored only one best time per account (`server/src/runs/runs.service.ts:327-329`), so this needed a server change. Done in the browser game by feature 035.
16. **Licences.** The held weapon art (`dex_*.png`) has an unknown source, and the licence for Lior's dagger icons (Twin Fang, Blade Fury) is unconfirmed. Clear both before copying them (11 #9).
    - **Decision:** the user will ask the asset owner for a licence, or switch to a different asset pack.
17. **Tuning never finished.**
    - The sword slash was fitted at 117 px, but the sword now reaches 90 px.
    - The boss 2 and 3 fights (about 86 s and 164 s) were left "to tune later".
    - The bow covers 77.7% of the palm against the decided 82%.

    (11 #2, #14, #17)

    - **Decision:** re-check all three during Unity play-testing, not now.

## Verification pass

One fresh agent per area file re-checked every formula and constant, and every other number, citation, data shape and
oddity it could reach, against the code (and, for 11, the specs). It fixed mismatches in place. A claim is one value,
unit, formula, count, `file:line` citation or oddity checked. The checked counts are the verifiers' own estimates
(they counted table cells and values individually). The other counts are exact.

| Area | Claims checked | Corrected | Citation-only fixes | Unverifiable | Added | Oddities struck / corrected in place |
|---|---|---|---|---|---|---|
| 01 Run loop | ~930 | 16 | 6 | 0 | 1 | 0 / 1 (O1) |
| 02 Hero and combat | ~900 | 5 | 1 | 1 | 2 | 0 / 3 (#11, #13, #19) |
| 03 Enemies | ~1,250 | 3 | 1 | 0 | 2 | 0 / 1 (#4); new #17 |
| 04 Loot and items | ~722 | 14 | 5 | 1 | 2 | 0 / 4 (#7, #13, #15, #17) |
| 05 Stages and visuals | ~1,000 | 17 | 13 | 3 | 2 | 0 / 0 |
| 06 In-run UI | ~1,250 | 6 | 6 | 2 | 3 | 0 / 1 (#19) |
| 07 Meta UI | ~1,400 | 7 | 2 | 0 | 1 | 0 / 1 (#21) |
| 08 Server contract | ~900 | 16 | 0 | 1 | 1 | 0 / 3 (#3, #4, #12) |
| 09 State and persistence | ~700 | 8 | 2 | 0 | 0 | 0 / 0 (#3 confirmed by a test script) |
| 10 Performance and limits | ~790 | 12 | 29 | 3 | 5 | 1 (#5) / 1 (#1) |
| 11 Settled decisions | ~1,260 | 10 | 11 | ~90 | 7 | 0 / 3 (#1, #7, #13); new #17 |
| **Total** | **~11,100** | **114** | **76** | **~101** | **26** | **1 / 18** |

Notes on the counts:
- **Recomputed, not only read.** The verifiers recomputed the derived tables from the code's own functions and re-measured the asset sizes on disk: the hero XP table for levels 1–50, enemy and boss stats on stages 1 and 50, the stage 1 timeline, featured types, rarity odds and hard-mode gear factors.
- **Kinds of corrections.** Most were statements that were wrong or incomplete, not wrong numbers. In 08 no hard number was wrong. 10's biggest fix: a full drop pool loses all four drop kinds alike, not just gear.
- **Unverifiable items.** Most are browser or device behaviour (iOS Safari tap delivery, `performance.memory`, iPhone timings from the 029 research), raw art packs outside the repo, or, in 11, about 90 decisions with no code location that were checked against the specs only.

## Coverage map

297 files: every .ts/.tsx under src/ (283) and every controller and DTO under server/src (14; server/src/shared/ is a generated copy of src/data and src/types and is not listed). An area appears for a file when that area file's "Files covered" section lists it (areas in number order; a file shared by several areas is documented in each from that area's angle).

### src (root)

| File | Covered by |
|---|---|
| `src/App.tsx` | 01 Run loop, 07 Meta UI |
| `src/main.ts` | 01 Run loop |
| `src/vite-env.d.ts` | 09 State and persistence |

### src/api/

| File | Covered by |
|---|---|
| `src/api/admin.ts` | 07 Meta UI, 08 Server contract |
| `src/api/auth.ts` | 08 Server contract |
| `src/api/client.ts` | 08 Server contract |
| `src/api/errorDetails.ts` | 08 Server contract |
| `src/api/http.ts` | 08 Server contract, 11 Settled decisions |
| `src/api/player.ts` | 08 Server contract |
| `src/api/runs.ts` | 01 Run loop, 08 Server contract |
| `src/api/tokenSet.ts` | 08 Server contract, 09 State and persistence |
| `src/api/uuid.ts` | 08 Server contract, 09 State and persistence |

### src/assets/

| File | Covered by |
|---|---|
| `src/assets/cardIcons/index.ts` | 05 Stages and visuals, 06 In-run UI |
| `src/assets/cardIcons/layout.ts` | 05 Stages and visuals, 06 In-run UI |
| `src/assets/items/index.ts` | 05 Stages and visuals |

### src/components/

| File | Covered by |
|---|---|
| `src/components/game/Battlefield.tsx` | 01 Run loop, 06 In-run UI |
| `src/components/game/DevCombatPanel.tsx` | 06 In-run UI |
| `src/components/game/DevControls.tsx` | 06 In-run UI |
| `src/components/game/GameCanvas.tsx` | 01 Run loop, 06 In-run UI, 10 Performance and limits |
| `src/components/game/GroundTooltip.tsx` | 06 In-run UI |
| `src/components/game/HudLayer.tsx` | 06 In-run UI |
| `src/components/game/JoystickOverlay.tsx` | 06 In-run UI |
| `src/components/game/LevelUpModal.tsx` | 06 In-run UI, 11 Settled decisions |
| `src/components/game/PauseOverlay.tsx` | 06 In-run UI |
| `src/components/game/PerformanceOverlay.tsx` | 06 In-run UI, 10 Performance and limits |
| `src/components/game/ReconnectingOverlay.tsx` | 06 In-run UI |
| `src/components/game/RunItemsList.tsx` | 06 In-run UI |
| `src/components/game/RunMaterialsList.tsx` | 06 In-run UI |
| `src/components/game/RunResultModal.tsx` | 06 In-run UI, 11 Settled decisions |
| `src/components/game/acquiredSkills/AcquiredSkillIcons.tsx` | 06 In-run UI, 11 Settled decisions |
| `src/components/game/acquiredSkills/acquiredSkills.ts` | 06 In-run UI |
| `src/components/game/itemNameWithLevel.ts` | 06 In-run UI |
| `src/components/game/levelUp/BuildStrip.tsx` | 06 In-run UI |
| `src/components/game/levelUp/OfferCard.tsx` | 06 In-run UI |
| `src/components/game/levelUp/cardFace.ts` | 06 In-run UI |
| `src/components/game/levelUp/cardIcon.ts` | 06 In-run UI |
| `src/components/game/levelUp/levelUpMotion.ts` | 06 In-run UI, 11 Settled decisions |
| `src/components/game/materialChip.ts` | 06 In-run UI |
| `src/components/meta/AccountButton.tsx` | 07 Meta UI |
| `src/components/meta/AccountCredentialsForm.tsx` | 07 Meta UI |
| `src/components/meta/AccountView.tsx` | 07 Meta UI, 11 Settled decisions |
| `src/components/meta/AdminChangeForm.tsx` | 07 Meta UI |
| `src/components/meta/AdminHistoryList.tsx` | 07 Meta UI |
| `src/components/meta/AdminView.tsx` | 07 Meta UI |
| `src/components/meta/AuthError.tsx` | 07 Meta UI |
| `src/components/meta/BlacksmithView.tsx` | 07 Meta UI |
| `src/components/meta/CharacterStatsPanel.tsx` | 07 Meta UI |
| `src/components/meta/CharacterView.tsx` | 07 Meta UI |
| `src/components/meta/ConfirmDialog.tsx` | 07 Meta UI |
| `src/components/meta/ConnectionRequiredScreen.tsx` | 07 Meta UI |
| `src/components/meta/CurrencyBar.tsx` | 07 Meta UI |
| `src/components/meta/EnhanceAnvil.tsx` | 07 Meta UI |
| `src/components/meta/ForgotPasswordForm.tsx` | 07 Meta UI |
| `src/components/meta/FreshStartNotice.tsx` | 07 Meta UI, 09 State and persistence |
| `src/components/meta/GuestReminder.tsx` | 07 Meta UI |
| `src/components/meta/HeroEnvironment.tsx` | 07 Meta UI |
| `src/components/meta/HeroPortrait.tsx` | 05 Stages and visuals, 07 Meta UI |
| `src/components/meta/HeroRigCanvas.tsx` | 05 Stages and visuals, 07 Meta UI |
| `src/components/meta/HeroSelectCarousel.tsx` | 07 Meta UI, 11 Settled decisions |
| `src/components/meta/HomeView.tsx` | 07 Meta UI |
| `src/components/meta/InventoryGrid.tsx` | 07 Meta UI, 11 Settled decisions |
| `src/components/meta/ItemCard.tsx` | 07 Meta UI |
| `src/components/meta/ItemOptionsList.tsx` | 07 Meta UI |
| `src/components/meta/ItemTile.tsx` | 07 Meta UI |
| `src/components/meta/ItemTooltip.tsx` | 07 Meta UI |
| `src/components/meta/MaterialTile.tsx` | 07 Meta UI |
| `src/components/meta/MaterialTooltip.tsx` | 07 Meta UI |
| `src/components/meta/NavigationShell.tsx` | 07 Meta UI |
| `src/components/meta/PaperDollView.tsx` | 07 Meta UI |
| `src/components/meta/PlayerActionNotice.tsx` | 07 Meta UI |
| `src/components/meta/ResumeRunModal.tsx` | 07 Meta UI |
| `src/components/meta/RunActiveElsewhereDialog.tsx` | 07 Meta UI |
| `src/components/meta/RunElsewhereNotice.tsx` | 07 Meta UI |
| `src/components/meta/SessionEndedScreen.tsx` | 07 Meta UI |
| `src/components/meta/ShopView.tsx` | 07 Meta UI |
| `src/components/meta/SkillTreeView.tsx` | 07 Meta UI |
| `src/components/meta/StageCard.tsx` | 07 Meta UI |
| `src/components/meta/StageCarousel.tsx` | 07 Meta UI, 11 Settled decisions |
| `src/components/meta/StageJumpBar.tsx` (removed by 042 Revision 1; replaced by `stageCarouselMotion.ts` and `StagePickerModal.tsx`) | 07 Meta UI |
| `src/components/meta/TransferConfirmModal.tsx` | 07 Meta UI |
| `src/components/meta/UpgradeAnvil.tsx` | 07 Meta UI |
| `src/components/meta/adminStyles.ts` | 07 Meta UI |
| `src/components/meta/authFormStyles.ts` | 07 Meta UI |
| `src/components/meta/gearThemeLine.ts` | 04 Loot and items, 07 Meta UI |
| `src/components/meta/heroCanvasDraw.ts` | 05 Stages and visuals, 07 Meta UI |
| `src/components/meta/itemImage.ts` | 07 Meta UI |
| `src/components/shared/Button.tsx` | 07 Meta UI |

### src/composables/

| File | Covered by |
|---|---|
| `src/composables/useAdmin.ts` | 07 Meta UI, 08 Server contract, 09 State and persistence |
| `src/composables/useAuth.ts` | 07 Meta UI, 08 Server contract, 09 State and persistence, 11 Settled decisions |
| `src/composables/useBridge.ts` | 01 Run loop, 06 In-run UI, 09 State and persistence |
| `src/composables/useCharacterStats.ts` | 02 Hero and combat, 07 Meta UI, 09 State and persistence |
| `src/composables/useConnection.ts` | 07 Meta UI, 08 Server contract, 09 State and persistence |
| `src/composables/useDevTools.ts` | 06 In-run UI, 07 Meta UI, 08 Server contract, 09 State and persistence |
| `src/composables/useEnhancement.ts` | 07 Meta UI, 09 State and persistence |
| `src/composables/useEquipWithTransfer.ts` | 04 Loot and items, 07 Meta UI, 09 State and persistence |
| `src/composables/useEquippedWeapon.ts` | 02 Hero and combat, 09 State and persistence |
| `src/composables/useGameState.ts` | 09 State and persistence |
| `src/composables/useGameplaySync.ts` | 01 Run loop, 09 State and persistence |
| `src/composables/useHealthProbeLoop.ts` | 07 Meta UI, 08 Server contract, 09 State and persistence, 11 Settled decisions |
| `src/composables/useHeroArt.ts` | 05 Stages and visuals, 07 Meta UI, 09 State and persistence |
| `src/composables/useInventory.ts` | 07 Meta UI, 09 State and persistence |
| `src/composables/useJoystick.ts` | 06 In-run UI, 09 State and persistence |
| `src/composables/useLobbyRefresh.ts` | 07 Meta UI, 09 State and persistence, 11 Settled decisions |
| `src/composables/usePassiveSkillTree.ts` | 02 Hero and combat, 07 Meta UI, 09 State and persistence |
| `src/composables/usePersistence.ts` | 09 State and persistence |
| `src/composables/usePlayerActions.ts` | 07 Meta UI, 08 Server contract, 09 State and persistence, 11 Settled decisions |
| `src/composables/useRunSession.ts` | 01 Run loop, 07 Meta UI, 09 State and persistence |
| `src/composables/useRunSync.ts` | 01 Run loop, 08 Server contract, 09 State and persistence, 11 Settled decisions |
| `src/composables/useStageManager.ts` | 07 Meta UI, 09 State and persistence |
| `src/composables/useUpgrade.ts` | 04 Loot and items, 07 Meta UI, 09 State and persistence |

### src/data/

| File | Covered by |
|---|---|
| `src/data/activeSkills.config.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/data/activeSkills.rules.ts` | 02 Hero and combat |
| `src/data/admin.config.ts` | 07 Meta UI, 08 Server contract |
| `src/data/adminMessages.ts` | 07 Meta UI |
| `src/data/arena.rules.ts` | 03 Enemies, 11 Settled decisions |
| `src/data/arrowHitbox.rules.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/data/authMessages.ts` | 07 Meta UI, 08 Server contract |
| `src/data/authValidation.ts` | 07 Meta UI, 08 Server contract |
| `src/data/basicAttack.config.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/data/characterStats.rules.ts` | 02 Hero and combat, 04 Loot and items, 11 Settled decisions |
| `src/data/combatBalance.rules.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/data/crowd.config.ts` | 03 Enemies, 10 Performance and limits, 11 Settled decisions |
| `src/data/crowdSeparation.rules.ts` | 03 Enemies |
| `src/data/effectArt.config.ts` | 05 Stages and visuals, 11 Settled decisions |
| `src/data/enemies.config.ts` | 03 Enemies, 11 Settled decisions |
| `src/data/enemyBehaviour.rules.ts` | 03 Enemies, 11 Settled decisions |
| `src/data/enemyBolts.rules.ts` | 03 Enemies |
| `src/data/enemyTypes.config.ts` | 03 Enemies, 11 Settled decisions |
| `src/data/equipment.rules.ts` | 04 Loot and items, 09 State and persistence, 11 Settled decisions |
| `src/data/eventShapes.rules.ts` | 03 Enemies |
| `src/data/fallbackCards.config.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/data/featuredTypes.rules.ts` | 03 Enemies, 11 Settled decisions |
| `src/data/gearRarity.config.ts` | 04 Loot and items, 11 Settled decisions |
| `src/data/gearRarity.rules.ts` | 04 Loot and items |
| `src/data/groundLoot.config.ts` | 04 Loot and items, 11 Settled decisions |
| `src/data/heroArt.config.ts` | 05 Stages and visuals, 11 Settled decisions |
| `src/data/heroAura.rules.ts` | 02 Hero and combat, 05 Stages and visuals, 11 Settled decisions |
| `src/data/heroes.config.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/data/itemFactory.ts` | 04 Loot and items |
| `src/data/itemOptions.config.ts` | 04 Loot and items, 11 Settled decisions |
| `src/data/itemOptions.rules.ts` | 04 Loot and items |
| `src/data/items.catalog.ts` | 04 Loot and items, 11 Settled decisions |
| `src/data/loot.config.ts` | 04 Loot and items, 11 Settled decisions |
| `src/data/loot.rules.ts` | 04 Loot and items, 11 Settled decisions |
| `src/data/lootShowcase.rules.ts` | 04 Loot and items, 06 In-run UI |
| `src/data/materialDrops.config.ts` | 04 Loot and items, 11 Settled decisions |
| `src/data/materialDrops.rules.ts` | 04 Loot and items |
| `src/data/materials.config.ts` | 04 Loot and items, 11 Settled decisions |
| `src/data/materials.rules.ts` | 04 Loot and items |
| `src/data/obstacleCollision.rules.ts` | 03 Enemies, 05 Stages and visuals, 11 Settled decisions |
| `src/data/obstacleLayout.rules.ts` | 05 Stages and visuals |
| `src/data/pacing.config.ts` | 03 Enemies |
| `src/data/passiveSkills.config.ts` | 02 Hero and combat, 07 Meta UI, 11 Settled decisions |
| `src/data/passiveSkills.rules.ts` | 02 Hero and combat, 07 Meta UI, 11 Settled decisions |
| `src/data/playerMessages.ts` | 07 Meta UI, 11 Settled decisions |
| `src/data/rarity.config.ts` | 04 Loot and items, 11 Settled decisions |
| `src/data/rewards.rules.ts` | 04 Loot and items, 11 Settled decisions |
| `src/data/rng.ts` | 01 Run loop, 05 Stages and visuals |
| `src/data/runLevel.rules.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/data/runLimits.ts` | 04 Loot and items, 08 Server contract |
| `src/data/runMessages.ts` | 01 Run loop |
| `src/data/runRandom.ts` | 01 Run loop |
| `src/data/runStats.rules.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/data/skillArt.config.ts` | 05 Stages and visuals |
| `src/data/skillChest.config.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/data/skillOffers.rules.ts` | 02 Hero and combat |
| `src/data/skills.catalog.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/data/spawnSchedule.rules.ts` | 03 Enemies, 11 Settled decisions |
| `src/data/spawnView.rules.ts` | 03 Enemies |
| `src/data/specialSkills.config.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/data/specialSkills.rules.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/data/stageClock.rules.ts` | 03 Enemies, 11 Settled decisions |
| `src/data/stageLayout.rules.ts` | 05 Stages and visuals |
| `src/data/stageLooks.config.ts` | 05 Stages and visuals, 11 Settled decisions |
| `src/data/stages.config.ts` | 05 Stages and visuals, 11 Settled decisions |
| `src/data/stages.rules.ts` | 05 Stages and visuals, 11 Settled decisions |
| `src/data/swordSlash.rules.ts` | 02 Hero and combat, 05 Stages and visuals, 11 Settled decisions |
| `src/data/timeline.rules.ts` | 03 Enemies, 11 Settled decisions |
| `src/data/upgrade.config.ts` | 04 Loot and items, 11 Settled decisions |
| `src/data/upgrade.rules.ts` | 04 Loot and items |
| `src/data/world.config.ts` | 01 Run loop, 05 Stages and visuals, 11 Settled decisions |
| `src/data/xpGems.rules.ts` | 02 Hero and combat, 11 Settled decisions |

### src/game/

| File | Covered by |
|---|---|
| `src/game/PhaserBridge.ts` | 01 Run loop, 10 Performance and limits |
| `src/game/effects/effectAssets.ts` | 05 Stages and visuals |
| `src/game/effects/skillAssets.ts` | 05 Stages and visuals |
| `src/game/entities/Boss.ts` | 03 Enemies |
| `src/game/entities/Chest.ts` | 04 Loot and items |
| `src/game/entities/Enemy.ts` | 03 Enemies, 11 Settled decisions |
| `src/game/entities/GearDrop.ts` | 04 Loot and items |
| `src/game/entities/HitListener.ts` | 02 Hero and combat |
| `src/game/entities/Player.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/game/entities/Projectile.ts` | 02 Hero and combat |
| `src/game/entities/XpGem.ts` | 02 Hero and combat |
| `src/game/entities/player/HeroItemGlow.ts` | 05 Stages and visuals |
| `src/game/entities/player/HeroRig.ts` | 05 Stages and visuals |
| `src/game/entities/player/WeaponSwing.ts` | 05 Stages and visuals |
| `src/game/entities/playerAppearance.ts` | 05 Stages and visuals |
| `src/game/input/InputAdapter.ts` | 06 In-run UI, 11 Settled decisions |
| `src/game/pools/EnemyPool.ts` | 03 Enemies, 10 Performance and limits |
| `src/game/pools/ObjectPool.ts` | 03 Enemies, 10 Performance and limits |
| `src/game/pools/ProjectilePool.ts` | 10 Performance and limits |
| `src/game/pools/ShieldArcPool.ts` | 03 Enemies, 10 Performance and limits |
| `src/game/pools/XpGemPool.ts` | 10 Performance and limits |
| `src/game/scenes/RunScene.ts` | 01 Run loop, 11 Settled decisions |
| `src/game/stageArt/stageArtAssets.ts` | 05 Stages and visuals |
| `src/game/systems/ActiveSkillSystem.ts` | 02 Hero and combat |
| `src/game/systems/AmbientParticles.ts` | 05 Stages and visuals |
| `src/game/systems/ArenaSystem.ts` | 03 Enemies |
| `src/game/systems/BasicAttackSystem.ts` | 02 Hero and combat |
| `src/game/systems/BossDirector.ts` | 03 Enemies, 04 Loot and items |
| `src/game/systems/DamageNumberSystem.ts` | 02 Hero and combat, 10 Performance and limits, 11 Settled decisions |
| `src/game/systems/DevCombatStats.ts` | 06 In-run UI |
| `src/game/systems/DevTimings.ts` | 10 Performance and limits |
| `src/game/systems/EdgeTorches.ts` | 05 Stages and visuals, 11 Settled decisions |
| `src/game/systems/EnemyAbilitySystem.ts` | 03 Enemies |
| `src/game/systems/EnemyBoltSystem.ts` | 03 Enemies |
| `src/game/systems/GearDropSystem.ts` | 04 Loot and items |
| `src/game/systems/GroundTooltipSystem.ts` | 04 Loot and items, 06 In-run UI, 11 Settled decisions |
| `src/game/systems/HitEffects.ts` | 02 Hero and combat, 05 Stages and visuals |
| `src/game/systems/HitSparkSystem.ts` | 05 Stages and visuals |
| `src/game/systems/LevelUpDirector.ts` | 02 Hero and combat |
| `src/game/systems/LightningEffectSystem.ts` | 05 Stages and visuals |
| `src/game/systems/PauseReasons.ts` | 01 Run loop, 06 In-run UI |
| `src/game/systems/RunLootLedger.ts` | 01 Run loop, 04 Loot and items |
| `src/game/systems/SkillChestSystem.ts` | 02 Hero and combat |
| `src/game/systems/SkillCooldown.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/game/systems/SpecialSkillSystem.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/game/systems/StageDirector.ts` | 03 Enemies |
| `src/game/systems/StageLookSystem.ts` | 05 Stages and visuals |
| `src/game/systems/StageObstacles.ts` | 05 Stages and visuals |
| `src/game/systems/SwordSlashSystem.ts` | 05 Stages and visuals, 11 Settled decisions |
| `src/game/systems/VictoryCollector.ts` | 01 Run loop, 04 Loot and items, 11 Settled decisions |
| `src/game/systems/XpSystem.ts` | 02 Hero and combat |
| `src/game/systems/actives/Fireball.ts` | 02 Hero and combat |
| `src/game/systems/actives/GoldenWard.ts` | 02 Hero and combat |
| `src/game/systems/actives/Shuriken.ts` | 02 Hero and combat |
| `src/game/systems/actives/ToxicPool.ts` | 02 Hero and combat |
| `src/game/systems/actives/TwinFang.ts` | 02 Hero and combat |
| `src/game/systems/actives/WindBoomerang.ts` | 02 Hero and combat |
| `src/game/systems/actives/activeHelpers.ts` | 02 Hero and combat |
| `src/game/systems/attacks/AttackStrategy.ts` | 02 Hero and combat |
| `src/game/systems/attacks/HitscanLightning.ts` | 02 Hero and combat |
| `src/game/systems/attacks/MeleeCleave.ts` | 02 Hero and combat |
| `src/game/systems/attacks/ProjectileAttack.ts` | 02 Hero and combat |
| `src/game/systems/skills/ArrowStorm.ts` | 02 Hero and combat |
| `src/game/systems/skills/SkillRunner.ts` | 02 Hero and combat |
| `src/game/systems/skills/TitansCleave.ts` | 02 Hero and combat |
| `src/game/systems/skills/VoidBlink.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/game/systems/skills/skillHits.ts` | 02 Hero and combat |
| `src/game/util/buildHeartbeatSnapshot.ts` | 01 Run loop, 09 State and persistence |
| `src/game/util/buildRunRandom.ts` | 01 Run loop |
| `src/game/util/buildRunRandomWiring.ts` | 01 Run loop, 04 Loot and items |
| `src/game/util/buildRunRewards.ts` | 01 Run loop, 04 Loot and items |
| `src/game/util/createLootCollectedHandler.ts` | 01 Run loop, 04 Loot and items |
| `src/game/util/groundPick.ts` | 04 Loot and items, 06 In-run UI |
| `src/game/util/hydrateRunLoot.ts` | 01 Run loop, 04 Loot and items |
| `src/game/util/math.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/game/util/pickAutoBlinkTarget.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/game/util/resolveResumePosition.ts` | 01 Run loop |
| `src/game/util/spawnDebugGearDrop.ts` | 04 Loot and items |
| `src/game/util/touchDamage.ts` | 02 Hero and combat, 03 Enemies, 11 Settled decisions |

### src/heroArt/

| File | Covered by |
|---|---|
| `src/heroArt/assets.ts` | 05 Stages and visuals |
| `src/heroArt/compose.ts` | 05 Stages and visuals |
| `src/heroArt/frames.ts` | 05 Stages and visuals |
| `src/heroArt/looks.ts` | 05 Stages and visuals, 11 Settled decisions |

### src/itemArt/

| File | Covered by |
|---|---|
| `src/itemArt/art.ts` | 04 Loot and items, 05 Stages and visuals |
| `src/itemArt/aura.ts` | 04 Loot and items, 05 Stages and visuals |

### src/styles/

| File | Covered by |
|---|---|
| `src/styles/tokens.ts` | 07 Meta UI, 11 Settled decisions |

### src/types/

| File | Covered by |
|---|---|
| `src/types/admin.ts` | 07 Meta UI, 08 Server contract |
| `src/types/api.ts` | 08 Server contract, 11 Settled decisions |
| `src/types/auth.ts` | 08 Server contract, 09 State and persistence |
| `src/types/character.ts` | 02 Hero and combat, 11 Settled decisions |
| `src/types/currency.ts` | 04 Loot and items |
| `src/types/events.ts` | 01 Run loop |
| `src/types/heroArt.ts` | 05 Stages and visuals |
| `src/types/ids.ts` | 09 State and persistence |
| `src/types/item.ts` | 04 Loot and items, 11 Settled decisions |
| `src/types/itemArt.ts` | 04 Loot and items, 05 Stages and visuals |
| `src/types/material.ts` | 04 Loot and items |
| `src/types/save.ts` | 01 Run loop, 09 State and persistence |
| `src/types/skills.ts` | 02 Hero and combat |
| `src/types/stageLooks.ts` | 05 Stages and visuals |
| `src/types/stages.ts` | 05 Stages and visuals |

### server/src (controllers and DTOs)

| File | Covered by |
|---|---|
| `server/src/admin/admin.controller.ts` | 08 Server contract |
| `server/src/admin/admin.dto.ts` | 08 Server contract |
| `server/src/auth/auth.controller.ts` | 08 Server contract, 11 Settled decisions |
| `server/src/auth/dto/credentials.dto.ts` | 08 Server contract |
| `server/src/auth/dto/delete-account.dto.ts` | 08 Server contract |
| `server/src/auth/dto/password-reset-request.dto.ts` | 08 Server contract |
| `server/src/auth/pages.controller.ts` | 08 Server contract |
| `server/src/dev/dev.controller.ts` | 08 Server contract |
| `server/src/dev/dev.dto.ts` | 08 Server contract |
| `server/src/health/health.controller.ts` | 08 Server contract |
| `server/src/player/dto/player-action.dto.ts` | 08 Server contract |
| `server/src/player/player.controller.ts` | 08 Server contract |
| `server/src/runs/dto/run.dto.ts` | 08 Server contract |
| `server/src/runs/runs.controller.ts` | 08 Server contract |

### Unmapped files

None.
