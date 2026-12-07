# Review 1 of the Unity rewrite plan

Reviewer: independent, no stake in the drafts. Date: 2026-11-11. Status: **complete**.

Drafts reviewed: `architecture.md`, `roadmap.md`, `constitution-draft.md`, `claude-md-draft.md`.

Checked against:
- `inventory/00-index.md`, including the 17 decisions.
- All eleven area files: Behaviours, Timings and order, Edge cases and Oddities.
- The eleven briefs and `spike-results.md`.
- The current `.specify/memory/constitution.md`, `CLAUDE.md` and `docs/vision.md`.
- The code, where a doubt needed settling: `StageDirector.ts`, `GearDropSystem.ts`, `upgrade.config.ts`, `sessions.service.ts`, `api.ts`, `ItemTile.tsx`.

References:
- "A01 b44" means area file 01, behaviour 44. "O" is an oddity and "E" an edge case.
- "arch 4.8" means `architecture.md` section 4.8. "rm F27" means roadmap feature F27.

Counts: **2 Critical, 31 Warning, 25 Note**.

---

## Critical

### C1. The run save breaks on almost every update, and "Collect" cannot build its end report

- **Where:**
  - arch 4.8 (D25): "After an app update that changed the save format: the run cannot be continued … Collect".
  - rm F27, which builds the save in M3 after F7–F26.
  - A01 b77: the resume dialog's Surrender sends `stageTimeMs`, `bossesKilled` and `killGold = snapshot.collectedGold`.
  - A01 E6 and A09 edge 6: today old snapshots still load.
- **What is wrong:**
  - The save is the simulation's arrays as an opaque, versioned binary blob. Almost every simulation feature will change that layout, and phones install updates in the background.
  - Each such release therefore ends every run in progress as a forced surrender: no best time and lower hero XP.
  - The "Collect" fallback cannot work as specified. The values its end report needs (`stageTimeMs`, `bossesKilled`, `killGold`) are only inside the unreadable blob. So is what the Resume dialog shows (stats, skills, items).
  - The save is only designed in F27, after 20 simulation features have each added state. F27 then has to retrofit all of it.
- **Fix, before F7 fixes the state layout:**
  1. Make the save format tolerant. Tag each section with an id and a length, skip unknown sections, give missing ones defaults, and add a migration hook per version.
  2. Give the run record a small header that is readable separately from the blob and written with every save. It holds: stage, difficulty, `stageTimeMs`, `bossesKilled`, `killGold`, kills, run level, owned skill keys and the loot ledger. The Resume dialog and "Collect" read only this header.
  3. Make F7 own a save/load round-trip test that every later simulation feature must extend. F27 is left with the record file, the save schedule, the Resume dialog and lifecycle handling.

### C2. Answer 6 ("paid gems are the existing diamonds") breaks the fair-economy rules and the vision, and the draft constitution hides the conflict

- **Where:**
  - arch 0 answer 6, arch 8.1 and work item S6.
  - Current constitution VIII: "Real money and premium currency MUST NOT buy: combat power that counts in competition …; upgrade materials; or diamonds or gold from the game".
  - `docs/vision.md`: "No: … diamonds or gold bought from the game … Gems reach gold and diamonds only through other players", plus the decision-log entry of 2026-10-14.
  - `src/data/upgrade.config.ts`: upgrades from +6 cost diamonds.
  - arch D31: leaderboards are planned.
  - constitution-draft IX keeps one line of VIII, yet its mapping table calls VIII "Unchanged".
- **What is wrong:**
  - If bought diamonds pay for upgrade attempts, money buys combat power on the planned leaderboards.
  - S6 is built in this repository under the current constitution, which forbids this. So S6 is either blocked or built against a rule the user never changed.
  - The Unity draft drops the rule silently, so the conflict would never come up in a review.
- **Fix:**
  1. Put the conflict to the user before S6 and F43 are specified.
  2. If answer 6 stands, amend constitution VIII and `docs/vision.md` first (with `/speckit-constitution`).
  3. Carry the amended VIII into the Unity draft word for word.

---

## Warning

### Run, clocks and simulation

**W1. Dev speed is placed on the wrong clock**
- **Where:** arch 4.2 ("The dev speed control multiplies the same time scale"). Compare A01 F1–F2 and b34.
- **What:**
  - Today dev speed scales `simDelta`. That also drives the special cooldown, the hurt cooldown and the touch window, which the plan puts on "raw run time".
  - Under the plan, ×4 would leave those at ×1 and make every step four times longer. That brings tunnelling and separation at a 4× step.
- **Fix:**
  - Dev speed runs N fixed steps per frame (N = 1, 2, 4), and the 3-step cap is raised by N in dev builds.
  - The time scale is kept for the Void Blink only.

**W2. The dying phase and the victory-collect phase are missing from the step order**
- **Where:** arch 4.1 lists only the main step. A01 b35–36, b48–50, E9–E11; A05 Timings 5.
- **What:** Today these are two reduced step variants:
  - **Dying:** the Died clip plays on raw time, enemies freeze on their frame, only effects advance, then the run pauses.
  - **Collect:** runs on raw time with no enemies, projectiles, XP, attacks, clock or death check, and the hero cannot be hurt.

  D20 says scenery keeps moving while the hero dies, but nothing says what enemies, bolts, damage numbers and the HUD do then.
- **Fix:** Define both step modes in 4.1, and name them in rm F7 (dying) and rm F26 (collect).

**W3. The 150 ms unpaused window before a re-shown offer is not addressed**
- **Where:** A01 O10; brief 01 open point 2.
- **Fix:** State in arch 4.8 that a resumed run with a pending offer or chest starts paused with that screen open. Record it in `Deltas.md`.

**W4. The balance model is not ported**
- **Where:** A02 b93 (`combatBalance.rules.ts`); brief 11 "#1 … then re-fit the balance".
- **What:** Decisions #1 (DEF) and #12 (crit cap, XP carry-over, bow and staff waiting for a target) apply to Unity only. The TypeScript model no longer describes the Unity game, and F38's tuning has no tool.
- **Fix:** Port the model into `Game.Rules` with the deltas, in F15. Alternatively, add a Unity-side balance report before F38.

**W5. Swap-remove pools contradict "separation kept exactly"**
- **Where:**
  - arch 4.3: "Each pool keeps an alive count and swap-removes".
  - arch 4.5: "the spike's line-by-line port … Kept exactly, because it defines how the crowd feels".
  - A03 b56–57 and b109: cells are filled head-first in pool order, odd indexes scan in reverse, and `acquire` takes the lowest free index.
- **What:**
  - Swap-remove reorders the survivors on every death and appends new spawns at the end. Which neighbours the 24- and 10-neighbour caps cut changes, and an enemy's parity can flip mid-life.
  - Nearest-target ties, the order of area hits and the order of kills change too, so does which kill uses which `dropChance` draw. The server is not affected; parity is.
- **Fix:** Pick one:
  - Keep stable slot indexes, with a free list that returns the lowest free slot, plus a dense list of alive indexes for iteration.
  - Record "crowd order differs" in `Deltas.md` and drop "kept exactly".

### Rules, data and parity

**W6. `Deltas.md` covers rules only, and several "as today" items are quiet changes**
- **Where:** arch 2.6 puts the file in `Game/Rules`. arch 10.5 would then report the following visible changes as bugs:
  - frame blending in the run (3.4);
  - one glow shader for run and lobby (3.4);
  - the corpse layer (D24);
  - 48 particles scaled by view area (D14);
  - view animation on the game clock (D20);
  - the minimum text size raised from 7 px (6.2);
  - saved rest timers on restored chest spills. A11 #242 says restored spills can be picked up at once.
- **Fix:** One `Deltas.md` at the repository root, with "rules" and "presentation" sections. Each entry names its decision or plan section.

**W7. The rules pack's scope for non-rule TypeScript data is undefined**
- **Where:** arch 2.2.
- **What:**
  - The browser game also keeps changing `effectArt.config`, `skillArt.config`, `heroArt.config` (weapon placement, the slash fit of #17), `swordSlash.rules`, `arrowHitbox.rules`, `tokens.ts` (design tokens, glow and aura steps) and the message files.
  - Layouts read frame sizes from the built 1× props atlas (A05 b18), and the arrow hitbox is the drawn arrow (A11 #210, #292).
  - Nothing says whether these come through the rules pack, the art-drop manifest, or are copied by hand (as the USS tokens would be).
- **Fix:** Add a table to 2.2 that sends every `src/data`, `src/styles` and `src/heroArt` file to one of three homes: rules pack, art-drop manifest, or Unity-owned. Also say where Unity-only values live: DEF `K`, the 50% crit cap, view sizes, quality tables.

**W8. `logicVersion` is bumped by hand**
- **Where:** arch 2.2 step 1, arch 2.5.
- **What:** A change to a TypeScript rule file without a bump lets old clients download new data tables and silently roll differently from the server.
- **Fix:**
  - The export writes a `logicHash` over the source files whose functions are ported. This repository's CI fails when the hash changes without a `logicVersion` bump.
  - Unity's parity CI fails when the vendored `logicHash` differs from the one the port records.

**W9. Downloadable data tables (D10) are not limited to safe changes**
- **Where:** arch 2.5.
- **What:**
  - A new catalog entry, option kind, look piece or skill counts as "data", but it needs art, text or code paths the installed client lacks.
  - The parity tests ran only against the vendored pack.
- **Fix:** Split the pack in two:
  - "Hot" tables: numbers only, same keys and lengths as the vendored copy, checked on download.
  - Everything else: requires a `logicVersion` bump and a store release.

**W10. Golden vectors for spawns, kill drops, chests and offers cannot come from "the real TypeScript rule functions" alone**
- **Where:** arch 2.4 ("the first 2,000 stream spawns … from a scripted fixed-view run"; "the first 500 kills' draws"); rm F3 and S0.
- **What:** The draw order lives in engine-side systems, not in `src/data`:
  - `StageDirector.spawnOne`, `spawnDue` and `fireEvent` (A03 b14–15, b29). The file imports `phaserBridge` and the Phaser pool.
  - `GearDropSystem.tryDropFromEnemy` (A04 C). It imports `ObjectPool` and `GearDrop`.
  - The chest rolls in `BossDirector` and the offers in `LevelUpDirector`.
- **Fix:** Pick one and size S0 to match:
  - S0 builds a headless TypeScript harness with fakes for the pool, camera view and hero.
  - The draw sequences first move into pure `src/data` functions. That is a browser-repository refactor that must not change the sequences.

**W11. Side-by-side checks compare numbers the Unity game changes on purpose**
- **Where:** arch 10.5 part 3; rm Checks 1–2 (time to kill, kills and damage per minute, level at 5 and 10 minutes, enemy counts).
- **What:** These numbers move because of the decisions themselves:
  - #2: no half-speed windows;
  - #12: bow and staff fire as soon as a target is in range, the crit cap, XP carry-over;
  - #1: DEF;
  - D13/D14: the new view size and particle scaling.
- **Fix:** Either a dev "compat" switch that turns the deltas off for comparison runs, or a written expected difference per metric in each check.

### Working rules (constitution and CLAUDE.md drafts)

**W12. The constitution draft drops MUSTs of the current constitution**
- **Where:** the mapping table in constitution-draft says "Unchanged", but these are missing:
  - **III:** "Tests MUST NOT be weakened, skipped, or deleted to make a change pass".
  - **VII:** "No secrets or real credentials in the repository, in test fixtures, or in agent actions … agents never … handle real keys". This now matters for signing keys, App Store Connect API keys and Steamworks keys.
  - **II:**
    - random outcomes that change player state are decided on the server;
    - the server starts every rewarded run, and a result outside its limits is refused;
    - no whole-save upload.
  - **VIII:** everything beyond one line. See C2.
  - **Governance:** `docs/vision.md` as the product north star.
- **Fix:**
  - Carry these over word for word; they do not depend on the engine.
  - Replace "unchanged from this repo's constitution (principle VII there)" with the text itself. Agents in the new repository will not read this repository's file.

**W13. Constitution V bans reflection, but the chosen JSON library is reflection-based**
- **Where:** constitution-draft V; arch 7.3 (Newtonsoft and `link.xml`).
- **Fix:** Either allow Newtonsoft as the one exception (with `link.xml` and an IL2CPP round-trip test of every DTO), or pick a source-generated serializer.

**W14. There is no culture rule**
- **What:**
  - C# parses and formats numbers in the device's culture by default; a German or Turkish phone writes "0,5".
  - A07 O18 already shows locale-dependent formatting.
- **Fix:**
  - Add to constitution V: `CultureInfo.InvariantCulture` for every parse, every serialization and the save.
  - UI numbers go through one formatter with a fixed culture until languages are added.
  - An analyzer rule bans culture-less `Parse` and `ToString` in `Game.*`.

**W15. The UI allocation rule cannot be met as written**
- **Where:** constitution-draft VI ("View and UI code allocate nothing per frame in a run"); arch 6.1.
- **What:**
  - Setting `Label.text` allocates, and UI Toolkit allocates when it re-lays-out.
  - Only the simulation has a no-allocation test (arch 10.2).
- **Fix:** Rewrite the rule:
  - The simulation and the view allocate nothing per step or frame, enforced by a test.
  - The HUD allocates nothing on frames without a HUD update, uses cached digit strings for the timer and counters, and is measured by a profiler check at each milestone.
  - Turn on incremental GC.

**W16. The small UI decisions are deferred to F38, after their screens are built**
- **Where:** rm F38 ("the small undecided UI issues from briefs 06 and 07").
- **What:** A06 O6, O7, O12, O15–O17 and A07 O6, O8, O10, O13, O16, O17, O19 are screens built in F21 and F28–F33. Deciding them in F38 means rework.
- **Fix:** Ask the user now (see the questions) and land the answers in F21 and F28–F33.

### View, platforms and lifecycle

**W17. Decision #10 is applied by screen shape, not screen size**
- **Where:**
  - arch D13: "a 4K monitor is sharper, not wider-seeing"; a tablet sees 672 × 896.
  - 00-index #10: "a larger screen sees more of the field, as today".
  - Answer 4.
- **What:**
  - Today an iPad in portrait sees about 820 × 1,180, and a 1080p browser about 1,920 × 950. The plan gives them 672 × 896 and 1,593 × 896.
  - The plan's reading is defensible, but it reinterprets a user decision.
- **Fix:** Show the user the numbers for phone, iPad, Deck, 1080p and 4K, and record the answer.

**W18. Tablets play on the phone board with a much wider view**
- **Where:** arch D15's rationale ("A wide view is easier"); arch D13; brief 03 (side spawns are tied to the view).
- **What:** The plan's fairness argument covers only the PC board. A 3:4 tablet sees 62% more width than a phone on the same board.
- **Fix:** User question: cap the portrait view's width (for example 504 px, 9:16), or accept the advantage.

**W19. The portrait lock on tablets may not hold**
- **Where:** arch 3.1; arch 15 Q10.
- **What:**
  - iPadOS windowing lets players resize apps freely, and `UIRequiresFullScreen` (the opt-out) is deprecated.
  - Android 16 ignores orientation and resizability limits on large screens for apps targeting API 36, unless the app declares the game category.
- **Fix:**
  - Treat a tablet like a PC window; the live switch between the portrait and landscape classes already exists.
  - Set `android:appCategory="game"`.
  - Mark the claim ⚑ verify and test it in F35 and F40.

**W20. Play-mode tests cannot run where the plan runs them**
- **Where:**
  - arch 10.2: with the editor open, `tools/verify` runs the tests through the MCP bridge.
  - Spike problem 6: Play Mode only advanced while Unity was the front app.
  - arch 10.3: `tools/verify` on a Linux runner, which is normally `-nographics`.
- **What:** Through the bridge, play-mode tests stall in the background. On Linux, tests that render or read back a RenderTexture fail.
- **Fix:**
  - Tag the play-mode tests that need a GPU and run them only on the Mac or a GPU runner.
  - `tools/verify` refuses to run play-mode tests through the bridge and tells the user to close the editor. The alternative is a documented one-time setting: the editor's "No Throttling" interaction mode.

**W21. CI cost is not planned against the budget**
- **Where:**
  - arch 10.3: every PR runs Linux verify plus an Android build; every merge and nightly runs macOS (iOS export and Xcode compile) and Windows IL2CPP.
  - Product constraint: about $60–80 a month in total.
- **What:**
  - Hosted macOS and Windows minutes bill at a multiple of Linux minutes on private repositories.
  - The full matrix on every merge plus nightly comes to thousands of billed minutes a month.
  - LFS checkouts of the art use up the LFS bandwidth quota.
- **Fix:** Decide in F2, with numbers:
  - cache Library and LFS;
  - run the full matrix nightly only;
  - default to self-hosted runners on the user's Mac and PC, with hosted runners as a fallback.

**W22. Float determinism for replays is overstated**
- **Where:** arch D22 and 8.4 ("what a later server replay of seed plus inputs would need"); constitution IX.
- **What:**
  - `Game.Sim` uses `float` for positions.
  - IL2CPP compiles to C++, and clang may fuse multiply-adds into FMA on ARM64.
  - `MathF` functions come from each platform's math library, and the server would run .NET on x64.
  - Bit-exact replay across iPhone, Android, Windows and a server is therefore not guaranteed.
- **Fix:**
  - State that replay checks will be tolerant, or require deterministic math in `Game.Sim`.
  - Add a cross-platform determinism check: the same seed and inputs on each target and the editor, comparing state hashes. Run it in Step 0 or F7.

**W23. UI Toolkit controller navigation is sequential, not spatial**
- **Where:** arch D27, arch 6.3.
- **What:** By default UI Toolkit moves focus to the next or previous element. The inventory grid, paper doll, skill tree and carousels need directional 2D navigation, which has to be written.
- **Fix:** Add a spatial-navigation proof (a grid and the tree) to F6's risky-effect proofs, and mark D27 ⚑ verify.

**W24. Release lead times start after the final check**
- **Where:**
  - rm F41: "start it as early as M5", yet F41 depends on F39 and F40.
  - arch 2.5: S2 comes "before the first external test build", but the roadmap schedules S2 "live before F40".
  - arch 8.3: crash reporting is chosen only at F40.
- **What:**
  - Google's closed test needs Play Console set up, the final application id and a signed upload.
  - Steam needs a waiting period after the first app fee, plus the two-week "coming soon" page.
  - TestFlight's external testing needs beta review.
  - External testers arrive before crash reporting does.
- **Fix:** Add an early release-setup feature in M5 covering:
  - store accounts and final ids;
  - the Play closed test;
  - the Steamworks app and fee, and the coming-soon page;
  - crash reporting;
  - S2 live on the server.

  F40–F42 then only finish the releases.

**W25. The Steam account lifecycle is undefined**
- **Where:** arch 7.4 covers sign-in and two linking paths only.
- **What is missing:**
  - What "Sign out" does on Steam, where no guest is created.
  - What "Delete account" does for a Steam-only account with no password, and what the next launch then does.
  - What happens to the Steam-linked account's progress when it is linked to an email account (deleted, like a guest's today?).
  - What happens when Steam is not running or `SteamAPI_Init` fails.
- **Fix:** Specify these in S3 and F34. The progress question goes to the user.

### Roadmap order and sizing

**W26. F37's catch-up is unbounded**
- **Where:** rm F37 ("Every entry in the delta log … ported"); answer 7.
- **What:**
  - The browser game keeps getting features until launch. One Spec Kit feature cannot hold an unknown number of browser features.
  - It is also unclear who ports a browser change into an area Unity has already finished; the milestone checks only "read" the log.
- **Fix:** Each delta-log entry becomes a Unity catch-up feature at the next milestone boundary. F37 is left as the last sweep before the freeze.

**W27. Some features are too large for one Spec Kit feature**

| Feature | What it bundles | Suggested split |
|---|---|---|
| F22 | Transport, DTOs, retry rules, three-platform secure storage with native plugins, device key, online status, integration harness | F22a: transport, DTOs and harness. F22b: secure storage and device key |
| F26 | Loot rule port with golden vectors, material budget, kill drops, ground drops, chests, claim pump, ledger, victory collect, pause loot lists | F26a: rules port. F26b: in-run drops, chests and claims |
| F30 | Paper doll, RenderTexture rig, stats panel, grid, tooltips, slot picker, equip and transfer, item glow | Split in two |
| F34 | Steamworks, S3 sign-in and linking, overlay, window and display, frame limit, on-screen keyboard, glyphs, Deck pass, achievements interface | Split in two |

**W28. The lobby rules port has no feature**
- **Where:** Check 4's golden vectors; A07 "Game rules shown in the UI" (stats with contributions, item scaling and options, the hero XP table, `xpFactor`, material %, scroll odds, item power).
- **What:** No feature lists these in "What it delivers"; F29–F32 assume they exist.
- **Fix:** Add a "Lobby rules port" feature between F24 and F28.

**W29. The run's hero aura and item outline glow have no feature**
- **Where:** A02 b81–83; A05 P. F10 delivers the rig without them, and F30 only the lobby side.
- **Fix:** Name them in F10 or F16.

**W30. The ground label is built before ground drops exist**
- **Where:** rm F21 includes the ground label; drops arrive in F26.
- **Fix:** Move the ground label to F26.

**W31. The decisions log is missing decisions and alternatives the requirements ask for**
- **Where:** arch 14.
- **What:** These choices are made in the text but have no row with alternatives:
  - **Libraries and services:**
    - Newtonsoft (vs JsonUtility or a source-generated serializer);
    - `UnityWebRequest` (vs `HttpClient`);
    - main-thread `Task` (vs Unity 6 `Awaitable` or coroutines);
    - Steamworks.NET (vs Facepunch.Steamworks);
    - Unity IAP (vs native StoreKit 2 and Play Billing);
    - the CI provider (GameCI and GitHub Actions are implied but never named);
    - Git LFS.
  - **Platform and art:**
    - secure storage per platform;
    - the 3× bake scale;
    - ASTC and BC7;
    - bundled fonts;
    - the portrait lock.
  - **Run design:**
    - the 3-step catch-up cap;
    - the query grid;
    - swap-remove pools;
    - the save schedule;
    - pause-on-focus-loss on by default.
- **Fix:** Add a row for each.

---

## Note

N1. **The Void Blink tap and the floating joystick.** arch 5 does not say whether the aiming tap also starts the joystick (A02 edge: "A Blink tap is any pointerdown the canvas receives").
- Fix: in F20, during the aim window the first new touch is the target and does not start the joystick.

N2. **Controller Blink aim uses the left stick, which also moves the hero** (arch 5 table).
- Fix: aim with the right stick, or state that steering freezes while aiming.

N3. **The #13 clamp changes an existing inset.** arch 4.6 says "inset by the enemy's radius"; today edge and ring spawns use a fixed 48 px (A03 b30, b35–36).
- Fix: keep 48 px and add the clamp only to rush lines, swarms and the 220 px push-out.

N4. **The corpse pool can fill.** arch 4.3 says it "cannot fill", but a corpse lives 1,000 ms after its slot is freed, so kills within one second can exceed 3,000 at the cap.
- Fix: size it at twice the cap, or drop the oldest corpse. Either way, mention it against decision #6.

N5. **The list of procedural textures is incomplete** (arch 9). It misses the boss (48 px drawn at 2.5×), the bolt, the blast ring, the spark, the shield arc, the arena wall, the lightning halo, the leaf particle and the fallback tile (A03 b76, b80, b83, b92, b94; A05).
- Fix: bake each at three times the size it is drawn at (boss 360 px, elite 1.5 × 120 px), not at a generic "3× of 40 px".

N6. **The hero count is hard-coded in the browser UI** (A07 O14).
- Fix: one line in arch 6: hero theme, carousel and environment tables are data keyed by hero id.

N7. **The dev panel has no feature.** DevControls and DevCombatPanel, the loot showcase (`cmd:debug-spawn-loot`, the dev claim route) and the DEV grant buttons (A07 O24, A04 N, A06 I) are not named. F4 builds only the overlay; F7 only "dev commands".

N8. **A device that sleeps sends no focus or pause event** (Deck suspend, a laptop lid). arch 4.7 has no row for it, and the run resumes unpaused after the 100 ms clamp.
- Fix: any real-time gap over 1 s sets `appInactive`.

N9. **Release items missing from arch 12:**
- the Apple privacy manifest (required-reason APIs: the spike's plugin reads the process start time through `sysctl`, and PlayerPrefs uses UserDefaults);
- `ITSAppUsesNonExemptEncryption`;
- Android's 16 KB page size and edge-to-edge;
- target-API deadlines;
- age ratings (IARC).

N10. **Platform claims to mark ⚑ verify:**
- Keychain items survive an app delete (common behaviour, not documented by Apple);
- DPAPI under Proton on the Deck;
- "Unity's built-in crash reporting service" (this service has been renamed or retired before);
- a plugin for Android Keystore storage (the Jetpack `security-crypto` library is deprecated);
- controller glyphs on Steam, where Steam Input presents pads as Xbox pads (use Steam Input's glyph API).

N11. **`tools/*` must also run on Windows**, where the Windows IL2CPP build is made.
- Fix: write the tools in a cross-platform language, or ship `.ps1` versions.

N12. **Step 0's estimate of "about a day" is optimistic.** It adds a second drawing backend, fixed steps with interpolation, a soak logger, 3× art, and Android and Windows builds to an iOS-only spike. It also measures only the crowd and gems.
- Fix: budget 2–3 days. State that the 3,000-enemy budget in arch 11.2 stays an extrapolation until Check 1.

N13. **The roadmap needs a bootstrap step before F1.** The repository, Spec Kit and the ratified constitution must exist before F1 can be specified.

N14. **The minimum-PC frame budget is missing.** Requirement 11 asks for one; arch 11.3 gives none.
- Fix: add one, or state that F36 sets it after the measurement on a weaker PC.

N15. **Gaps in the assembly table** (arch 1.3):
- `Game.Rules` "references nothing", yet it must parse JSON. Newtonsoft is a precompiled DLL; say so.
- Where the DTOs live is not stated.
- The integration tests in `Meta.Tests` need the real transport from `Game.Net`.
- "The view never changes simulation state" needs a read-only interface; asmdefs cannot enforce it.

N16. **The result screen has no server outcome while it is "saving".** Under decision #5 the badge follows the server, so the saving phase needs a neutral badge (F25).

N17. **Best time per stage and difficulty (S1):** say which one the stage card shows. Suggested: the selected difficulty.

N18. **F6's proofs should include grayscale** (locked tiles) **and the brightness flash** (A06 "Effects"). Check whether the pinned version's UI Toolkit filters cover them.

N19. **The design reference has two paths:** constitution-draft says `docs/unity-rewrite/architecture.md`, claude-md-draft says `docs/architecture.md`. The CLAUDE.md draft also lacks:
- where agents find this repository's inventory and source (a sibling path);
- the environment variables of today's E2E (`RATE_LIMIT_PROFILE=test`, `STARTER_WEAPONS=0`, `NODE_ENV=development`, Postgres);
- the spike's iOS signing and `DEVELOPER_DIR` steps;
- the `.mcp.json` re-add step (spike problem 8);
- concrete timeouts;
- which formatter and analyzers are used. `dotnet format` needs generated `.csproj` files, and a banned-API analyzer must be checked to work in Unity's compiler.

N20. **Constitution III is weakened:** "every behaviour change starts with a failing test" became "where practical". Constitution V drops the subscribe/unsubscribe cleanup rule, although C# events and view models leak the same way.

N21. **Brief 04 is wrong; the plan is right.** Brief 04 says lobby item tooltips are mouse-only (feature 025). The code (`ItemTile.tsx`, `MaterialTile.tsx` `onClick`; A07 b66, b71) opens them on tap, as arch 6.3 says. Settled decision #239 covers only the ground label. No change needed; recorded so nobody "fixes" the plan to match the brief.

N22. **D24 (corpses) frees the enemy slot at once.** Decision #6 literally says "returns to the pool only after its death animation ends". The plan meets the intent and keeps the spawn sequence, but the user should confirm the reading (see the questions).

N23. **MeshBatch's ~12,000-sprite budget** (D18) does not count corpses (up to 3,000), bolts, arcs and digits. Plan for 32-bit indices, or split meshes per layer.

N24. **Ultrawide bars:** arch 3.1 adds bars beyond 16:9 but does not say whether the HUD and lobby span the full window or the 16:9 area.

N25. **Email links on a Steam Deck in Game Mode:** an external browser is awkward there. Use the Steam overlay's web page for verify and reset links (F34).

---

## Inventory items with no home

| Area | Item | Why it has no home |
|---|---|---|
| 01 | O10: the 150 ms unpaused window before a re-shown offer | Not handled anywhere (W3) |
| 01 | b35–36, b48–50: the dying-phase and victory-collect step variants | Not in arch 4.1 (W2) |
| 01, 10 | E21 and A10 edge 6: a device that sleeps without a focus event (Deck, laptop) | No lifecycle row (N8) |
| 02 | M, b93: the balance model | Not ported (W4) |
| 02, 05 | b81–83 and P: the run's hero aura and weapon and armor outline glow | No feature (W29) |
| 03 | b76, b80, b83, b92, b94: procedural boss, bolt, blast ring, spark, shield arc and arena wall textures | Not in the art plan (N5) |
| 04 | N: the loot showcase and the dev loot hooks (`cmd:debug-spawn-loot`, `claim-debug-item`) | No feature (N7) |
| 05 | b18, plus the arrow hitbox (A11 #210, #292): game-rule sizes read from 1× atlas frames | Neither the rules-pack export nor the art drop is named as their source (W7) |
| 06 | I: the DevControls and DevCombatPanel UI | Only "dev commands" and the overlay are named (N7) |
| 06 | O11 (brief 06 #5): "Kills" on the result is the client's count | Undecided |
| 06, 07 | A06 O6, O7, O12, O15–O17; A07 O6, O8, O10, O13, O16, O17, O19: small UI quirks | Parked in F38, after their screens are built (W16) |
| 07 | "Game rules shown in the UI": stats with contributions, item power, upgrade and enhance previews, scroll odds, material and XP % | No port feature (W28) |
| 07 | O14: hard-coded hero count | Not addressed (N6) |
| 07 | O24: DEV grant buttons in Blacksmith and Enhance | Undecided (N7) |
| 10 | J: the one-time pool warning at 90% of cap (DEV) | Not named in F4 or F7 |
| 11 | #242: restored chest spills can be picked up at once (the plan saves rest timers instead) | Unrecorded delta (W6) |

## Questions only the user can answer

1. **Economy (C2):** answer 6 makes bought diamonds pay for upgrades, which constitution VIII and `docs/vision.md` forbid. Amend both, or make paid gems a separate currency as the vision describes?
2. **View size (W17):** decision #10 is applied by screen shape, so a 4K monitor sees the same as a 1080p one, and an iPad sees less than in the browser today. Is that the intended reading of "a bigger screen sees more up to a limit"?
3. **Tablets on the phone board (W18):** they see about 62% more width than phones. Cap the portrait view's width, or accept the advantage?
4. **Tablet orientation (W19):** iPadOS and Android tablets may force free window shapes. Allow landscape on tablets at launch?
5. **Corpses (N22, decision #6):** the enemy's slot is reused at once while its corpse keeps playing the death clip. Does that meet "returns to the pool only after its death animation ends"?
6. **Ground label on controller:** controller players (Steam Deck) cannot see ground-drop names; the label is mouse-only. Accept this as a recorded exception to "every screen on every input"?
7. **Small UI quirks (W16), fix or keep:**
   - the cooldown pie starts at 9 o'clock;
   - the Mega flash is hidden behind the chest screen;
   - no button while results are saving;
   - Restart has no busy state, and Surrender no confirmation;
   - two currency bars on the Blacksmith tab;
   - the Frontier chip is never highlighted;
   - scroll odds use the selected stage, not the viewed one;
   - jewelry glow differs between picker and tiles;
   - the max-level anvil shows "Success: 0%";
   - Resume dialog buttons have no busy state;
   - the upgrade and enhancement notices are never shown.
8. **Result screen "Kills":** keep the client's count, or ask the server for one?
9. **Steam linking (W25):**
   - When a Steam account links to an existing email account, is the Steam account's progress deleted?
   - What should Sign out and Delete account do on Steam?
10. **CI (W21):** hosted runners (billed minutes) or self-hosted on your Mac and PC (they must be switched on)?
11. **Timing of analytics and crash reports:** have them before the first external test (Google's closed test in M5), rather than after parity?
12. **Bundle id:** `com.shahaf.survivor` contains "survivor", part of the current working name "Gem Survivor". Does that count as the game's name under answer 10? The id can never change.
