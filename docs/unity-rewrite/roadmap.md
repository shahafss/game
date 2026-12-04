# Unity rewrite: order of work

Status: **draft for approval** (2026-11-11), revised after review 1 and after the user's second round of answers. Design decisions are in `architecture.md`;
section numbers in brackets point there. "Brief NN" and "area NN" mean `briefs/NN-*.md` and `inventory/NN-*.md`.

## How to read this

- **Milestones** M0 to M6 go from an empty project to a released game. M7 lists what is designed in now and built after parity.
- Each milestone is split into **features**, each sized for one Spec Kit feature, in the order they are built. `F12` is a stable id used across the documents (a letter marks a feature split after review, such as `F22a` and `F22b`); Spec Kit will number its own folders.
- **Depends on** lists what must be finished first. Features in the same milestone are done in order unless noted.
- Each milestone ends with a **check against the Phaser game** [10.5] and, from M1 on, with a **catch-up** for browser features that landed meanwhile.
- **Server and this-repo work items** (S0 to S9) are defined in [13]. They are done in the `survivor-game` repository with its own process, at the point this roadmap names.
- **All three platforms from the start:** from F1 on, every feature's final gate includes a build for iOS, Android and Windows, and every UI feature delivers portrait and landscape layouts and touch, keyboard-and-mouse and controller input. Nothing platform-wide is left for the end; M5 holds only what is specific to one platform's services.
- Device checks use the iPhone 11 (the oldest supported phone), the iPhone 13, the Windows desktop, and the borrowed Android phone when it is available.
- **Dev tools grow with the game:** each feature adds the dev commands and overlay readouts for what it builds (the constitution requires it), so tests and checks can drive it.

## Before any feature

### Step 0: follow-up spike run

**Done, cut short by the user (2026-11-11):** 60 fps at 3,000 enemies on the iPhone 13; the other devices are assumed
fine. The defaults taken are in [11.6]. Check 1's performance gate is now the first measurement on the iPhone 11 and
Android, so a bad result there means rework in the drawing code.

Not a Spec Kit feature. It reuses `~/Desktop/Projects/survivor-unity-spike` and is described exactly in [11.6]:
3,000 enemies, 3× art, timing readouts for CPU and GPU, a render-scale switch, the second drawing backend, fixed
steps with interpolation, and a 15-minute soak; measured on the iPhone 11, iPhone 13, the Android phone and the
Windows desktop. Budget two to three days.

- **Settles:** one drawing backend or two (D18), the render scale and default quality per device (D16, [8.6]), whether the Burst fallback is needed [11.2].
- **Exit:** the results are added to `spike-results.md`, the three ⚑ spike marks in `architecture.md` are resolved, and the user approves any change. If 60 fps at 3,000 enemies on the iPhone 11 is out of reach, work stops here for a decision.
- It measures the crowd only. The rest of the frame budget [11.2] stays an estimate until Checks 1 and 2.

### Step 1: repository bootstrap

Not a Spec Kit feature either, because Spec Kit does not exist there yet. Create the `survivor-unity` repository,
install Spec Kit, ratify the constitution from `constitution-draft.md` with `/speckit-constitution`, add `CLAUDE.md`
from `claude-md-draft.md`, and copy `architecture.md` and `roadmap.md` into its `docs/`. After this, F1 can be specified.

### In this repo, starting now

**S0c:** the delta log (`inventory/12-changes-since-inventory.md`) and the habit of adding to it at each browser
feature's final gate, because browser features keep landing.

---

## M0. Foundations: an empty project that builds to a phone and to a Steam build

Goal: a new repository whose empty game builds, installs and runs on an iPhone, an Android phone and a Windows PC,
with tests, CI, the rules pipeline, the art pipeline and the UI base in place.

| Id | Feature | What it delivers | Depends on |
|---|---|---|---|
| F1 | Project skeleton | The Unity project created from code (`tools/setup`), all assemblies with the reference table and the boundary test, `Bootstrap` and the one scene, build profiles and `tools/build` for iOS, Android, Windows and macOS (shell and PowerShell wrappers), `tools/verify`, the formatter and analyzers chosen and proven to work with Unity's compiler (banned-API and culture rules), the MCP bridge embedded as editor-only with its build check, Git LFS. | Steps 0 and 1 |
| F2 | CI | Pull-request checks, the nightly three-target matrix, shader and player-contents checks [10.3, 10.4], size tracking, caches, on self-hosted runners on the user's Mac and Windows PC (the user's choice). | F1 |
| F3 | Rules pack and parity harness | **S0** in this repo (export script, golden vectors from pure functions, tokens and texts, `logicHash`, CI check). In Unity: `tools/pull-rules-pack`, `Game.Data`, `JsMath`, sfc32, `deriveSeed`, the named run streams, `Parity.Tests`, `Deltas.md`. First vectors: RNG and seeds. | F1 |
| F4 | Performance overlay and device loop | The dev overlay (fps, 1% low, per-system ms, CPU and GPU frame ms, counts, thermal state, Low Power Mode, memory), `tools/install`, the scripted device-check procedure, the cold-start measurement. | F1 |
| F5 | Art pipeline | **S0b** in this repo (the art-drop output with frame sizes in its manifest). In Unity: `tools/pull-art-drop`, the import rules, the atlas builder with budgets, the art catalog, baked procedural textures (the full list in [9]), the licence gate (#16), placeholders for pending art. Also the list of **new art** to source: icons that replace emoji, controller glyphs, two fonts. | F1 |
| F6 | UI foundation | UI Toolkit panel and scaling rules, the `portrait` and `landscape` classes switching live, safe areas, design tokens as generated USS variables, the two fonts, the text table, the number formatter, device-based button hints, a Settings stub, and **proofs of the risky parts** [6.1]: spatial controller navigation on a grid and on a tree, the cooldown pie, the clipped light sweep, gradient text, backdrop blur, grayscale and the brightness flash, each with its fallback decided. | F1, F5 |

**Check 0 (not against Phaser):** the empty game installs and runs on the iPhone 11, the Android phone and the
Windows PC from the command line; CI is green on all three targets; parity tests for sfc32 and seeds pass; the UI
proof screen works with touch, mouse, keyboard and controller in both layouts.

---

## M1. The field: a hero in a stage, surrounded

Goal: walk a hero through any of the 50 stages while the real spawn schedule runs, with events, special enemy types
and bosses. Nothing can be killed yet except through dev commands.

| Id | Feature | What it delivers | Depends on | Oddity decisions |
|---|---|---|---|---|
| F7 | Simulation core and run host | Fixed 60 Hz steps, the four clocks and the time scale, dev speed as extra steps, state arrays with stable slots, the command queue, event buffer and `HudState`, pause reasons including `appInactive` and the sleep-gap rule, the dying step mode, run start and reset without loading anything, dev commands, the 90% pool warning, the no-allocation test, **the sectioned save format with its header and the save/load round-trip test** [4.8], and the determinism probe [8.4]. | F3 | **#2** (no slowdown on 60 Hz; one step for everything) |
| F8 | View core | The camera and the view rule (896 tall, width by shape, bars, width fixed during a run), native resolution and render scale, the batch renderer with the backend(s) Step 0 chose, interpolation, ground and edge, the fixed layer order. | F5, F7 | **#10** |
| F9 | Input | The action set, the floating joystick, keyboard, controller, summing inputs, the joystick only in an unpaused run, input reset on pause transitions, Android back. | F6, F7 | **#14** (joystick only in a run; keyboard and joystick combine) |
| F10 | Hero | Movement, facing, world clamp; the rig port (tables, maths with golden poses, the nine parts, look mapping, held weapon, still pose); Idle, Walk, Died; the run's hero aura and the weapon and armor outline glow (the shared glow shader). | F8, F9 | |
| F11 | Stages | The 50 stages and 5 looks, seeded prop and obstacle layouts (golden vectors for all 50), obstacle collision and push-out, props, shadows, ambient particles, torches, vignette, tiers, scenery on the game clock. | F8, F10 | **#2** (scenery follows the game clock) |
| F12 | Enemies I | Stage clock, spawn stream (sequence vectors from **S0d**), featured types, stat scaling, the pooled enemy with walk and attack states, crowd separation and the keep-out ring, steering, obstacle resolve, contact and swing damage reaching the hero (raw, before DEF), corpses. | F11 | **#6** (death clip always finishes), **#13** (the 220 px push keeps spawns inside the map) |
| F13 | Enemies II | The timeline and its events (rush, ring, swarm, mini-boss), the five special types, shaman bolts, bomber blasts, shield arcs, the split queue. | F12 | **#13** (rush lines and swarms inside the map) |
| F14 | Bosses and arena | Boss start and kill sequences, boss chase and touch damage, the arena circle, obstacle fade, the boss clock states, victory after boss 3 (the collect phase arrives with loot in F26b). | F13 | |

**Check 1 (areas 03, 05 world parts, 10; 01 frame order):**
- Inventory walk of area 03 and the stage and scenery parts of 05.
- Golden vectors: timeline, featured types, the first 2,000 stream spawns per seed, enemy stats, layouts for 50 stages.
- Side by side: enemy counts at 1, 5, 10 and 14 minutes on stages 1, 25 and 50, with the browser window sized to the Unity view; boss start times; a recorded walk through the same stage for obstacle positions. Expected differences are written down first [10.5].
- **Performance gate:** 3,000 enemies on the iPhone 11 at 60 fps with the frame budget table [11.2] filled in from the overlay; a 15-minute soak; the same on the Android phone and the PC.
- Save and load round-trip at 10 points of a scripted run.

**Catch-up C1:** delta-log entries that touch what M0 and M1 built.

---

## M2. Combat: a full run without the server

Goal: a complete 15-minute run with every attack, skill, level-up and boss, started from a dev menu with a local seed
and a fixed test loadout. No account, no loot, no resume from disk.

| Id | Feature | What it delivers | Depends on | Oddity decisions |
|---|---|---|---|---|
| F15 | Combat core | The damage and crit formulas, the query grid and hit tests, enemy damage and death, kill hooks, the hero's damage intake through `Mitigate`, hurt and touch windows, death, damage numbers, lifesteal and freeze, the combat stats readout, and the balance model ported with the Unity deltas [2.2]. | F14 | **#1** (DEF; the formula is approved in this feature's spec), **#12** (crit capped at 50%) |
| F16 | Basic attacks | Bow, staff, sword and fist with their art (arrow, beam and halo, slash), the weapon swing on the game clock, cooldowns. | F15 | **#12** (bow and staff fire as soon as a target is in range), **#2** (swing and slash on one clock) |
| F17 | XP and level-ups | XP gems, the run level curve, level-up offers (sequence vectors from **S0d**) and the fallback cards, in-run passives, the boss skill chest and its upgrades, several level-ups queued. | F15 | **#12** (XP carries over; the Focus floor is left as it is) |
| F18 | Active skills A | Fireball and Meteor Strike, Shuriken with splits, Twin Fang, with their pools and art. | F17 | |
| F19 | Active skills B | Toxic Pool with blooms, Wind Boomerang and Typhoon, Golden Ward and Divine Halo, the Mega pairing. | F18 | |
| F20 | Special skills | Titan's Cleave, Arrow Storm, Void Blink with tap, click and right-stick aiming (the aiming touch does not start the joystick), the special cooldown. | F16 | **#2** (Blink's slowdown ends with it and covers bosses), **#12** (Cleave knockback kept: one step) |
| F21 | In-run HUD and screens | HUD, the level-up and chest screens with their motion, the pause overlay, the Mega flash, in both layouts and all inputs; one owner that closes run screens when a run ends; the small-quirk fixes of [6.4] that concern these screens. | F6, F17, F20 | **#14** (run screens close on any run end) |
| F21b | Dev panel | The dev controls screen (time jumps, speed, spawning, invulnerable, kill hero, obstacle outlines) and the combat panel (time to kill, kills and damage per minute), in development builds only. | F21 | |

**Check 2 (areas 02, 06):**
- Inventory walk of areas 02 and 06.
- Golden vectors: offers and chest rolls per seed, the run level curve, stat assembly.
- Side by side with a fixed loadout per hero (DEF 0, crit under 50%) on stages 1 and 25: time to kill by enemy type, kills and damage per minute, level reached at 5 and 10 minutes, each skill at levels 1 and 5. Expected differences from decisions #2 and #12 are written down first.
- The frame budget table completed with combat running.
- The user plays one run per hero on the iPhone and one with a controller on the PC.
- Tuning items from decision **#17** are noted here (slash fit, bow hold) and settled in F38.

**Catch-up C2:** delta-log entries that touch what M0 to M2 built. The browser game's next planned feature (basic-attack upgrade cards) is expected here.

---

## M3. The server: accounts, real runs, loot, save and resume

Goal: the game signs in, starts real runs on the server, claims loot, reports results, and survives being closed.

| Id | Feature | What it delivers | Depends on | Oddity decisions |
|---|---|---|---|---|
| F22a | Network core | The transport, DTOs for all 26 calls with the IL2CPP round-trip test, error codes, per-caller retry rules, the client headers, online status and health probes, the integration-test setup against a local server. **S2** (version check and hot-table download) is specified here. | F3 | **#11** (dev runs and retry rules kept) |
| F22b | Secure storage and device key | `ISecureStore` on iOS, Android and Windows (and checked under Proton), the token store, the device key with its no-backup rules, pending logouts. | F22a | |
| F23 | Accounts and session | Guest creation, email flows, refresh, session ended, account switch order, the Account screen, the connection-required and session-ended screens, delete account. | F6, F22b | **#15** (the unreachable account screens are removed) |
| F24 | Player state and actions | The state copy with the version gate and epoch, the action layer (optimistic, single-flight, retry), lobby refresh, the view-only state, and a minimal Home (pick hero, stage and difficulty; Start). | F23 | |
| F25 | Run sync | Start with the server's loadout and `xpFactor`, ping, end report, abandon, restart, "run active elsewhere", reconnect during a run, the reconnecting overlay, the result screen with its neutral "Saving" state. | F21, F24 | **#3**, **#4** (the pause menu's Surrender reports `surrender`), **#5** (the result shows the server's outcome) |
| F26a | Loot rules | The port of the loot rules with their golden vectors: rarity, gear rolls, options, material drops and the budget fit, chests, run limits, kill gold. Sequence vectors from **S0d**. | F3 | **#9** (drop design kept) |
| F26b | Loot in the run | Kill drops in the exact draw order, ground drops and magnet, the ground label (mouse), boss and mini chests, the claim pump, the loot ledger, the victory collect step mode, the pause menu's loot lists, the dev loot showcase. | F25, F26a | **#8** (chest gear recorded at open; a full ground credits the drop) |
| F27 | Resume and lifecycle | The run record file and its save schedule, the Resume dialog (from the header), `ending` records, a pending offer resuming paused, the unreadable-save path, background, focus loss, sleep and quit handling, the single-instance lock on PC. Every simulation feature since F7 already extended the save. | F26b | **#7**, **#3** (loadout saved with the run), **#4** (the Resume dialog's Surrender reports `surrender`) |

**Check 3 (areas 01, 04, 08, 09):**
- Inventory walk of the four areas.
- Golden vectors: loot rolls, chests, material drops, run limits.
- Against a real local server: three full runs per hero with every claim accepted and no review flag; an end report capped correctly; a forced victory that the server turns into a death shows as a death.
- A resume matrix: kill the app at 10 points in a run (mid-fight, during a level-up, in a boss fight, during a Blink, with drops in flight, during the end report) and compare the state before and after. Then load a save made by the previous milestone's build.
- Two devices on one account: the view-only lobby, Abandon, and the playing device's notice.
- Lifecycle: background and return on the iPhone and Android; focus loss and sleep on the PC.

**Catch-up C3.**

---

## M4. The lobby

Goal: every lobby screen, in both layouts, on all inputs. The small-quirk fixes of [6.4] land in the feature that
builds each screen.

| Id | Feature | What it delivers | Depends on | Oddity decisions |
|---|---|---|---|---|
| F24b | Lobby rules port | The rules the lobby shows, with golden vectors: stats with their four contributions, item scaling and options, item power, the hero XP table and `xpFactor`, material and XP percentages per stage, scroll odds, upgrade and enhancement previews, equip checks, passive-tree checks. | F3, F24 | **#12** (crit shown capped), **#15** (one unit for attack speed and crit damage) |
| F28 | Lobby shell | The layer order, tab bar and side rail, navigation and back handling, notice scopes, toasts, the run-elsewhere banner, the guest reminder, hero environment backgrounds, hero themes as data. | F24 | |
| F29 | Home | The hero carousel with lobby portraits, the stage carousel (no jump chips), the stage card, the start flow and its error lines. **S1** (best time per stage) is built in this repo first. | F28, F24b | **#15** (each stage card shows its own best time) |
| F30a | Character: hero and gear | The paper doll, the animated lobby rig in a RenderTexture, item art and glow, the slot picker, equip, unequip and transfer. | F28, F10, F24b | |
| F30b | Character: stats and inventory | The stats panel, the inventory grid, item and material tooltips with comparison. | F30a | **#15** (stat units) |
| F31 | Blacksmith | Upgrade, dismantle, enhance, reset, the anvil views, banners, previews; DEV grant buttons in development builds. | F30b | **#15** (no raw ids in banners) |
| F32 | Skills | The passive tree, node states, the detail panel, rank-up with the fork confirmation. | F28, F24b | |
| F33 | Shop, Settings and texts | The Shop placeholder, the full Settings screen, "Update required", a pass over every text against the text table and decision #15's stale texts. | F28 | **#15** (stale texts) |

**Check 4 (area 07, and 09's lobby rules):**
- Inventory walk of area 07.
- Golden vectors of F24b.
- Side by side: the same account open in the browser game and the Unity build; every screen compared; every lobby action done once on each and the resulting server state compared.
- Every screen walked with a controller only, and with keyboard only, in landscape; by touch in portrait on the iPhone 11; and on a tablet-shaped window while it is rotated.

**Catch-up C4.**

---

## M5. All platforms, to parity

Goal: the Unity game matches the Phaser game, including what the browser game gained since the inventory, on
iPhone, Android and Steam.

| Id | Feature | What it delivers | Depends on | Oddity decisions |
|---|---|---|---|---|
| F34a | Steam accounts | Steamworks start-up and the "Steam is required" path, Steam sign-in, linking and the Steam account rules of [7.4] (**S3** built in this repo first), email pages in the overlay browser on a Deck, Steam's on-screen keyboard. | F23, F33 | |
| F34b | PC and Deck presentation | Overlay pause, window and display settings, v-sync and frame limit, controller glyphs through Steam Input, a 1,280 × 800 pass for the Deck, ultrawide bars, the achievements interface with no achievements yet. | F34a | |
| F35 | Android | Vulkan with the OpenGL ES fallback, device quality defaults, Keystore storage and backup exclusions verified, the app bundle, target API, 16 KB pages and edge-to-edge, the game category and free tablet shapes, the back-button pass, a range of screen shapes. | F33 | |
| F36 | Graphics quality and performance | The three quality levels wired to real settings, automatic default per device, the heat soak, memory, start-up and size budgets on every target, the PC frame budget and published minimum [11.3], fixes from the measurements. | F34b, F35 | |
| F46 | Analytics | The outside analytics service behind `IAnalytics` [8.3] (Mixpanel, the user's choice, proven in IL2CPP builds on all three platforms; fallback PostHog, then Unity Analytics), the event list, the consent step if needed, the stores' privacy answers. | F33 | |
| F36b | Release setup | **The store accounts are opened here and no earlier** (the user's wish; latest workable moments in [12]). Store entries on all three stores, the final ids and product name, signing in CI, the privacy manifest and store forms started, **Google's closed test started**, the Steam app fee paid and the "coming soon" page prepared, crash reporting chosen and on, **S2 live on the server**, a first build to outside testers (TestFlight, Play closed test, Steam playtest keys). | F36 | |
| F37 | Last catch-up | Delta-log entries since C4. From here to launch the browser game gets only fixes and changes that do not touch rules (agreed by the user). | F33 | |
| F38 | Tuning and clearance | The three re-checks of decision #17 in play-tests (slash fit against the 90 px reach, the boss 2 and 3 fight lengths, the bow's hold), using the ported balance model; the licence gate cleared or the art swapped (#16). | F37 | **#17**, **#16** |
| F39 | Final parity check | The full check on all three platforms. | F36b, F38, F46 | |

**Check 5, the final check (all areas):**
- Inventory walk of all eleven areas plus the delta log, on the finished game. This is the one check where the project's rules allow the deep multi-agent review, which also hunts for differences the inventory never listed.
- All golden vectors; `Deltas.md` reviewed entry by entry with the user.
- Side by side on every screen and one full run per hero per difficulty.
- The user plays on the iPhone 11, the Android phone and the PC (keyboard and mouse, then controller).
- Performance, heat, size and start-up targets [11] on every target.
- A release-configuration build of each target passes the player-contents checks.

---

## M6. Release, per store

In the order of answer 2. The slow store steps were started in F36b; these features finish each release. Sound comes after the phone releases and before Steam's (the user's answer).

| Id | Feature | What it delivers | Depends on |
|---|---|---|---|
| F40 | iPhone release | Privacy labels and the privacy policy page final, review notes (guest account, account deletion), App Review, release. | F39 |
| F41 | Android release | The data-safety form final, the closed test's 14 days complete, production release. | F39, F40 |
| F48 | Sound | Music and sound effects, a mixer, volume settings, mute when the app is in the background. New scope: the browser game has no sound, so there is nothing to match. Sized as one feature here; it may need splitting once the sound list exists. | F39 |
| F42 | Steam release | A borrowed Steam Deck pass, depots, the store page public as "coming soon" at least two weeks ahead, the build review, the Deck compatibility review, the minimum-spec statement, release. | F39, F34b, F48 |

---

## M7. Designed in now, built after parity

The order here is the user's to set, and some may move before M6 if the business model needs them at launch. Analytics (F46) and sound (F48) have already moved up: see M5 and M6.

| Id | Feature | Server work | Notes |
|---|---|---|---|
| F43 | Gems on three stores | S6 | [8.1]. A third currency, as the vision defines. The Shop screen gets real content. |
| F44 | Leaderboards | S4, S5, S11 | [8.4]. Two boards per stage and difficulty, split by view width: narrow (phones) and wide (tablets, PC). |
| F45 | Achievements | — | Steam first [8.5]. |
| F47 | Rewarded ads | new | Decided together with the gems feature; phones only [8.2]. |
| F49 | Visual polish | — | The MU-style item glow steps and other backlog items from this repo's roadmap. |
| — | Admin web page | S8 | When the browser game retires. |

---

## Where each oddity decision lands

| # | Decision | Feature(s) |
|---|---|---|
| 1 | DEF reduces damage | F15 |
| 2 | One clock: no 60 Hz slowdown; one step | F7 |
| 2 | Void Blink ends with the Blink and slows bosses | F20 |
| 2 | Tweens and scenery follow the game clock (planning's choice) | F16 (swing and slash), F10 (aura and glow), F11 (scenery) |
| 3 | The server's loadout and `xpFactor` are the truth, saved with the run | F25, F27 |
| 4 | Both Surrenders report `surrender` | F25 (pause menu), F27 (Resume dialog) |
| 5 | The result screen shows the server's outcome | F25 |
| 6 | Death animations always finish | F12 |
| 7 | A resume brings the run back as it was | F7 (the save itself), F27 (the record, the dialog, lifecycle) |
| 8 | Owned loot always shown; no drop lost | F26b |
| 9 | Drop design kept | F26a |
| 10 | Sharp on every device; a larger screen sees more | F8 |
| 11 | Dev builds and retry rules kept | F22a, F25 |
| 12 | XP carries over | F17 |
| 12 | Crit capped at 50% | F15 (the roll), F24b (the lobby's display) |
| 12 | Bow and staff fire when a target comes in range | F16 |
| 12 | Cleave knockback kept; Focus floor untouched | F20, F17 |
| 13 | Enemies always spawn inside the map | F12, F13 |
| 14 | Joystick only in a run; keyboard and joystick combine | F9 |
| 14 | Run screens close when the run ends | F21 |
| 15 | Per-stage best time | S1, F29 |
| 15 | Unreachable account screens; stat units; stale texts | F23, F24b and F30b, F31, F33 |
| 16 | Licences | F5 (gate and placeholders), F38 (cleared or swapped) |
| 17 | Tuning re-checks | F38 (data in F14, F16) |

## Server and this-repo work items, by when

| When | Item |
|---|---|
| Now | S0c delta log |
| With F3 | S0 rules pack export and golden vectors |
| With F5 | S0b art-drop output |
| Before F12, F17 and F26a (may be delivered per system) | S0d headless harness for sequence vectors |
| Specified in F22a, live by F36b | S2 version check and hot-table download |
| Before F29 | S1 best time per stage |
| Before F34a | S3 Steam sign-in and identities |
| Any time, ideally before Check 2 | S10 the small UI fixes in the browser game |
| M7 | S4, S5, S6, S8, S11 (the vision's leaderboard section) |
| Only if answer 5 becomes B | S9 |
