# Unity rewrite: architecture plan

Status: **draft for approval** (2026-11-11). No code and no Unity project exist yet.

Inputs: `inventory/00-index.md` (with the 17 oddity decisions), the eleven area briefs in `briefs/`, `spike-results.md`,
and the user's answers of 2026-11-11 (section 0). The order of work is in `roadmap.md`. The working rules are in
`constitution-draft.md` and `claude-md-draft.md`.

Marks used in this file:

- **⚑ user**: depends on an answer the user has not given yet (listed in section 15).
- **⚑ spike**: depends on the follow-up spike run (section 11.6).
- **⚑ verify**: a Unity capability I believe exists but that must be proven in the named feature before work builds on it.

"Game px" below means the unit the Phaser game uses for positions and sizes (1 world px). The Unity version keeps it:
1 Unity unit = 1 game px, as in the spike.

---

## 0. Answers this plan is built on

| # | Question | Answer |
|---|---|---|
| 1 | Where the Unity project lives | A new repository of its own (working name `survivor-unity`). This repo keeps the server and the browser game. |
| 2 | Platforms and order | iPhone first, then Android, then Steam, a few weeks apart. All three are built and tested from the first milestone. Steam: Windows and Steam Deck (the Deck runs the Windows build). A Mac version on Steam may follow. The whole game is playable with a controller. |
| 3 | Oldest devices | iPhone 11; a mid-range Android phone from about 2020; a Windows PC. Tablets are supported. **Owned for testing:** iPhone 11, iPhone 13, a Windows desktop (16 GB), an Android phone borrowed when needed. No Steam Deck and no low-end laptop. |
| 4 | Screen shape on PC | Landscape, full screen or a window of any shape. A bigger screen sees more up to a limit. Two leaderboards per stage: "Phone and tablet" and "PC" (changed in the second round to a split by view width, D15). |
| 5 | Accounts | One account and one progress everywhere. Steam signs in with the Steam account. One active run per account; a run stays on the device it started on. A run cannot be continued on another device (confirmed in the second round); the design leaves room to add it. |
| 6 | Purchases | One gem balance on the server, shared by all platforms. **Corrected after review:** my up-front recommendation to make paid gems the existing diamonds contradicted `docs/vision.md` (5.2 to 5.4) and constitution principle VIII, which say gems are a separate premium currency and that money must never buy diamonds, gold, upgrade materials or combat power. The plan follows the vision: **gems are a third currency** (confirmed in the second round). |
| 7 | Browser version | It stays online **and keeps getting new features until the Unity game launches**, because it is the easy way to get feedback from friends. |
| 8 | Admin panel | Not rebuilt in Unity. It stays a web page. |
| 9 | Ads and tracking | Not decided. Rewarded ads are possible. Analytics matter (future investors). Both are designed as slots and built later. |
| 10 | Names | The game's name is not final. The publisher name is "Shahaf". Store ids must not contain the game's name. |
| 11 | Languages | English only at launch, built so languages can be added. |

**Second round, after review 1** (2026-11-11):

| # | Question | Answer |
|---|---|---|
| 1 | What paid gems are | A third currency, as the vision says. They never become diamonds or gold and never pay for upgrades. |
| 2 | Continue a run on another device | No. The other device shows "a run is active on another device". |
| 3 | How much each screen shows | By the screen's shape (the table in 3.1). A 4K monitor is sharper, not wider-seeing. |
| 4 | Leaderboards | Two boards split by view width: "narrow" (every phone) and "wide" (tablets and PC). This changes `docs/vision.md` 4.6, which says one board per stage; updating the vision is a work item (section 13). |
| 5 | Dying enemies | The slot is reused at once; the death animation plays on as a picture (D24). |
| 6 | Small UI oddities | Fix as proposed (6.4), the cooldown circle starting at 12 o'clock included. **Also fix them in the browser game** (work item S10). |
| 7 | Ground item names without a mouse | Left as it is: a recorded exception. |
| 8 | Steam player with an existing email account | After a warning, the account Steam made is deleted and Steam opens the email account. |
| 9 | DEF | The shape `raw × K / (K + def)` is approved; numbers are tuned in F15 with a table of real gear. |
| 10 | Sound | Its own milestone after parity and before the Steam release. The phone releases may go first without it. |
| 11 | Rewarded ads | Decided later, with the gems feature. The slot stays. |
| 12 | Analytics | Mixpanel (free at this scale), behind `IAnalytics`. On before the first outside testers. |
| 13 | Where builds and tests run | On the user's own Mac and Windows PC (self-hosted runners). |
| 14 | Store accounts | None exist. Open each as late as possible (section 12). |
| 15 | Store id | `com.shahaf.sg`. |
| 16 | Steam Deck, weak PC | Borrow a Deck before the Steam release; publish an estimated minimum PC and correct it from reports. |
| 17 | Pause on browser features | Yes: during the last milestone the browser game gets only fixes and changes that do not touch rules. |

Two consequences of answer 7 run through the whole plan:

- **The rules stay maintained in TypeScript** until launch, because the browser game and the server keep changing them (section 2).
- **The inventory goes stale.** Every browser feature merged after the inventory commit (`5d6c15c`) has to be recorded and ported (section 10.5 and the roadmap's catch-up features).

---

## 1. Project layout

### 1.1 Repository and engine

- **D1. New repository `survivor-unity`.** It has its own Spec Kit setup, constitution, `CLAUDE.md`, and CI. Large binary files (art) are stored with Git LFS.
- **D2. Unity 6 (the 6000.5 line the spike used), URP with the 2D renderer, IL2CPP for every release build, linear colour, the Input System package only.** The exact editor version is pinned in `ProjectSettings/ProjectVersion.txt` and in CI. It is upgraded only as its own task.
- **D3. Everything is built from code and text.** No hand-set Inspector values, as in the spike. Project settings, the URP asset, quality levels, build profiles, materials, the scene and the atlases are produced by editor scripts that run in batch mode. UI layouts are UXML and USS text files.

### 1.2 Folders

```
survivor-unity/
  Assets/
    Game/
      Rules/        pure C#   rules and data tables shared in meaning with the server
      Data/         pure C#   reads the rules pack's JSON into the Rules tables
      Sim/          pure C#   the run simulation
      Contracts/    pure C#   commands, events, HUD state, service interfaces
      Meta/         pure C#   account, player state, lobby actions, run sync
      Net/          Unity     HTTP transport, JSON
      Platform/     Unity     secure storage, lifecycle, stores, Steam, haptics; native plugins
      View/         Unity     drawing the run: batches, hero rig, effects, camera
      UI/           Unity     UI Toolkit: lobby screens and in-run HUD (UXML, USS, presenters)
      App/          Unity     Bootstrap, composition root, the run host (frame loop)
      Dev/          Unity     dev panel, performance overlay (development builds only)
    Editor/         editor    project setup, builders, atlas builder, importers, checks
    Tests/
      EditMode/     Rules.Tests, Sim.Tests, Meta.Tests, Boundary.Tests, Parity.Tests
      PlayMode/     seam tests: view, UI, input, lifecycle
    Data/RulesPack/ data tables and golden vectors exported from this repo (section 2)
    Art/Baked/      PNG frames and manifests from the art build (section 9), LFS
    Art/Generated/  atlases and catalog built by the editor script, LFS
    Scenes/Main.unity   one object: Bootstrap
    Plugins/iOS, Plugins/Android   small native plugins
  Packages/         manifest.json, plus the embedded MCP bridge (editor only)
  tools/            verify, build, pull-rules-pack, pull-art-drop
  Deltas.md         every intended difference from the browser game (section 2.6)
  .specify/, CLAUDE.md, specs/, docs/
```

The `tools/` commands are thin wrappers, each provided as a shell script (Mac, Linux) and a PowerShell script
(the Windows PC, where the Windows build is made). The work itself is in editor scripts called with `-executeMethod`,
so both wrappers stay a few lines long.

### 1.3 Assemblies and who may reference whom

Each folder under `Assets/Game` is one assembly (asmdef). "Pure C#" assemblies set `noEngineReferences: true`, so they
cannot use any Unity type and run in edit-mode tests without a scene.

| Assembly | May reference | Notes |
|---|---|---|
| `Game.Rules` | nothing | Tables (as plain types), formulas, sfc32, seed derivation. It does not parse JSON. |
| `Game.Data` | `Rules`, the Newtonsoft DLL | Reads the rules pack's JSON and builds the `Rules` tables. Pure C#: a precompiled DLL is not an engine reference. |
| `Game.Contracts` | `Rules` | Command and event structs, `HudState`, the read-only run view (`IRunStateReader`), the server's DTO classes (plain classes, no serializer attributes), interfaces (`IHttpTransport`, `ISecureStore`, `IClock`, `IStore`, `IAnalytics`, `IAds`, `IAchievements`, `ICrashReporter`, `ILifecycle`). |
| `Game.Sim` | `Rules`, `Contracts` | No Unity, no I/O, no wall clock. |
| `Game.Meta` | `Rules`, `Contracts` | No Unity. Talks to the outside world only through interfaces. |
| `Game.Net` | `Meta`, `Contracts`, the Newtonsoft DLL | UnityWebRequest and JSON. |
| `Game.Platform` | `Contracts` | One implementation per platform, chosen at start. |
| `Game.View` | `Sim` (read only), `Rules`, `Contracts` | Never changes simulation state. An asmdef cannot enforce "read only", so the view is handed only `IRunStateReader`, which exposes read-only spans and no methods that change anything. |
| `Game.UI` | `Contracts`, `Meta`, `Rules` | Never references `Sim` or `View`. |
| `Game.App` | all of the above | The only place that wires things together. |
| `Game.Dev` | all | Compiled only with the `DEV_TOOLS` define. |
| `Game.Editor` | all | Editor platform only. |
| Test assemblies | what they test | `Integration.Tests` is the only test assembly that references `Game.Net` (it needs the real transport). |

- **D4. The boundaries are enforced twice:** by the asmdef reference lists (a forbidden reference does not compile) and by a `Boundary.Tests` edit-mode test that reads the compiled assemblies and fails on any reference not in the table above.
- **D5. The MCP bridge is editor-only.** The spike found that `com.coplaydev.unity-mcp` ships a runtime assembly into the player. In the real project the package is embedded under `Packages/` at a pinned version with its runtime asmdef limited to the Editor platform. A build check (section 10.4) fails if any assembly whose name starts with `MCPForUnity` is in a player build.

### 1.4 Scene approach

- **D6. One scene, one object, built from code.** `Main.unity` holds `Bootstrap`. Its `Awake` builds the camera, the UI document, the services and the run host. Its `Update` drives one fixed order (section 4.1). There are no other MonoBehaviours with their own `Update`.
- **D7. Lobby and run are states, not scenes.** The run's objects (hero rig, batch renderers, effect pools) are created once at boot and reused. Starting a run resets the simulation's arrays; it does not load or unload anything. This replaces the Phaser "restart the scene and rebuild 12,000 objects" cost that feature 029 fought. The simulation does not run in the lobby.

### 1.5 One codebase, three targets

- **D8. Platform differences live in three places only:** `Game.Platform` implementations, layout classes in the UI (section 6), and quality settings (section 8.6). Game rules, the simulation and the view never branch on the platform.
- Build profiles (iOS, Android, Windows, plus macOS for local desktop testing) are created by the editor's `ProjectSetup`. Scripting defines: `STEAM` on the Steam build, `DEV_TOOLS` on development builds.
- Windows IL2CPP builds cannot be made on a Mac. They are made by CI on a Windows runner, or on the user's Windows PC. A Windows Mono build can be made on the Mac for a quick check; it is never shipped.

---

## 2. Game rules: plain C#, consistent with the server

### 2.1 What "rules" covers

`Game.Rules` holds everything that today lives in `src/data/*.rules.ts` and `*.config.ts`: stats, items, options,
upgrades, loot rolls, material drops, rarity, heroes, skills, the passive tree, the run level curve, the stage clock,
the spawn schedule, the timeline and event shapes, featured types, enemy stats, crowd separation, arena geometry,
obstacle layout and collision, stage looks, run limits, sfc32 and seed derivation.

`Game.Sim` holds the run itself: state arrays and the systems that step them (section 4).

Both are pure C#, so they run in edit-mode tests in well under a second, and could later run in a plain .NET process
on a server (the current constitution's principle IX, XI in the Unity draft: replays, co-op).

### 2.2 Where data and logic are maintained

- **D9. Data tables stay in TypeScript and are exported to JSON. Logic is ported to C# by hand and checked with golden vectors.**

How it works:

1. A new script in this repo (`scripts/export-rules-pack.mjs`, a work item in the roadmap) imports the TypeScript data modules and writes a **rules pack**:
   - `data/*.json`: every table (catalog, option table, upgrade table, heroes, skills, passive nodes, enemy archetypes, stage looks, pacing, drop config, run limits constants, messages).
   - `golden/*.json`: inputs and expected outputs produced by calling the real TypeScript rule functions (section 2.4).
   - `manifest.json`: the source commit, a content hash of the data (`dataHash`), a `logicVersion`, and a `logicHash` computed over the TypeScript source files whose functions are ported. This repo's CI fails when `logicHash` changes without a `logicVersion` bump, so a rule change cannot slip through as "data only". Unity's parity tests fail when the vendored `logicHash` differs from the one the C# port records as "ported".
2. The pack is committed in this repo under `rules-pack/`. This repo's CI regenerates it and fails when the committed copy is out of date. So every rule or data change shows up as a diff in `rules-pack/`.
3. The Unity repo vendors a copy under `Assets/Data/RulesPack/`, pulled by `tools/pull-rules-pack` from a pinned commit. Unity's parity tests run against it.
4. At boot `Game.Data` parses the JSON into immutable C# tables.

Where each kind of TypeScript source goes. The browser game keeps changing all of these, so each needs one home:

| Source in this repo | Home in Unity | How it gets there |
|---|---|---|
| `src/data/*.config.ts`, the catalogs, `world.config` (every tuning table, shared with the server or not) | `Game.Rules` tables | Rules pack `data/` |
| `src/data/*.rules.ts`, `rng.ts`, `runRandom.ts`, `runLimits.ts`, `itemFactory.ts`, `src/game/util/touchDamage.ts` and `math.ts` (logic) | `Game.Rules`, ported by hand | Golden vectors in the rules pack |
| The draw order held in engine-side systems (`StageDirector`, `GearDropSystem`, `BossDirector`, `LevelUpDirector`) | `Game.Sim`, ported by hand | Sequence vectors from a headless harness (section 2.4) |
| `effectArt.config`, `skillArt.config`, `heroArt.config`, `src/heroArt/*`, `src/itemArt/*`, the card-sheet layout, and every frame size a rule reads (layout pieces, the arrow hitbox) | The art catalog | The art drop's manifest (section 9), which records each frame's size in game px. Layout rules and hit rules read sizes from the manifest, never from a texture. |
| `src/styles/tokens.ts` (colours, spacing, type scale, glow and aura steps) | USS variables and a small table | Rules pack `tokens.json`; an editor step generates the USS file |
| `authMessages`, `playerMessages`, `runMessages` (player-facing texts) | The text table | Rules pack `text/`; Unity-only strings are added beside them |
| `combatBalance.rules.ts` (the balance model, used by tests) | `Game.Rules` tests | Ported with the Unity deltas in F15, so tuning has a tool |
| `admin.config`, `adminMessages`, `lootShowcase.rules` (admin and dev) | Not ported (admin), or `Game.Dev` (showcase) | — |

Values that exist only in Unity (the DEF constant `K`, the 50% crit cap, the view sizes, the quality table, input
sizes) live in `Assets/Data/Unity/*.json`, are loaded the same way, and are listed in `Deltas.md` when they change
behaviour.

Rules of the export:

- **Order is explicit.** Any table whose order matters (the item catalog, the option table, look pieces, materials) is exported as an array, never as an object whose key order would be an accident. C# keeps arrays; no dictionary iteration decides a roll.
- **Finite tables are exported, not recomputed.** Where TypeScript computes a table with `pow`, `exp` or `log` over a finite set of inputs (the hero XP table, rarity odds per stage and difficulty, the material budget fit, per-stage scale factors), the export writes the finished table and C# reads it. JavaScript and C# maths libraries can differ in the last bit; a table cannot.
- **Continuous formulas are ported.** Enemy stats at a fractional stage time and similar formulas are computed in C# with `double`, in the evaluation order the inventory records, and checked against golden vectors. Where the server never checks the exact value (it checks counts and caps, not enemy HP), the test allows a tolerance of one unit in the last place before rounding.

Alternatives considered:

| Alternative | Why not |
|---|---|
| Move the data to Unity (C# or ScriptableObjects) and generate TypeScript | The browser game and the server keep changing the rules in TypeScript until launch (answer 7). Two sources of truth for at least a year. |
| Transpile the TypeScript rules to C# | No transpiler handles this code reliably, and number semantics (rounding, 32-bit shifts) would still need the same tests. |
| Run the TypeScript rules inside Unity (embedded JS engine) | Slow on IL2CPP, a large dependency, and the simulation's hot loops need arrays, not a bridge. |
| Hand-port data as well as logic | Twenty-plus tables copied by hand drift silently; JSON export makes drift impossible for data. |

After launch this is revisited once: if the browser game retires, TypeScript is still the server's language, so the
export stays. Nothing in the design has to change.

### 2.3 Number rules for the C# port

- `double` for every rule that the TypeScript computes with numbers; `float` only inside the simulation for positions and velocities.
- `JsMath.Round(x)` = `Math.Floor(x + 0.5)`. C#'s `Math.Round` rounds halves to even and is banned in `Game.Rules` (an analyzer rule). `round2`, `round6` and the 10-decimal thresholds are built on `JsMath.Round`.
- sfc32 uses `uint` arithmetic with explicit unchecked shifts; the output is `(uint) / 4294967296.0` exactly as in TypeScript.
- `floor(draw × n)` picks are done in `double`.

### 2.4 Golden vectors

The export writes vectors for at least:

- sfc32: the first 1,000 outputs for 20 seeds; `deriveSeed` for every label form used (`gear:k`, `scroll:k`, `chest:i`, `miniChest:i`, the eight named run streams, the layout labels).
- Loot: for 20 run seeds, the first 500 kills' draws and results (gear, stone, purity, scroll), 20 boss chests and 20 mini chests, on 5 stages × 2 difficulties.
- Spawns: for 5 seeds × 5 stages × 2 difficulties, the full timeline, the featured types, and the first 2,000 stream spawns (time, archetype, group size) from a scripted fixed-view run of the spawn rules.
- Run limits: every limit function sampled every 10 s over a stage, on 5 stages × 2 difficulties.
- Stats: `computeCharacterStats` for 200 generated loadouts; item scaling for every base × rarity × level; the hero XP table; `xpFactor`.
- Layouts: obstacle and prop layouts for all 50 stages.
- Lobby rules: upgrade costs and chances, enhancement previews, equip checks, passive tree checks.

`Parity.Tests` loads them and compares. A failing parity test blocks every task (section 10.2).

**Where the vectors come from.** Pure functions in `src/data` are called directly by the export script. But the
order of draws for spawns, kill drops, chests and level-up offers lives in engine-side systems that import Phaser
(`StageDirector`, `GearDropSystem`, `BossDirector`, `LevelUpDirector`), so "call the function" is not enough for
those. Work item S0d builds a **headless harness** in this repo: the real system classes run under the unit-test
runner with fakes for the pool, the camera view and the hero, driven by a script (a fixed view, a fixed kill order),
and their draws and results are recorded as sequence vectors. The alternative, moving the draw sequences into pure
`src/data` functions first, is a refactor of the live browser game that must not change a single draw; it is the
fallback if a system cannot be faked. S0d's own plan decides per system. Until a sequence has vectors, the C# port of
it is checked only by the inventory walk and by real claims against a local server (Check 3), which is weaker.

### 2.5 Keeping client and server in step at run time

- **D10. The client tells the server what it is.** Every request carries `X-Client-Platform`, `X-Client-Version` and `X-Rules` (`logicVersion` and `dataHash`). Server work item S2:
  - The server holds a minimum client version per platform and its own rules manifest. A client below the minimum, or with a different `logicVersion`, gets `CLIENT_OUTDATED`. The game then shows an "Update required" screen with a store link.
  - A client with the right `logicVersion` but an old `dataHash` downloads the current **hot tables** from the server (`GET /rules-pack/<dataHash>`), caches them, and uses them from the next run. So a balance change (a number in a table) reaches installed games without a store release.
  - **Only numbers are hot.** A downloaded table must have exactly the keys, order and lengths of the copy the build shipped with; the client checks this and refuses the download otherwise. A new item, option kind, skill, look piece or enemy type needs art, text or code the installed game lacks, so it is never hot: it requires a `logicVersion` bump, a client release and a bump of the minimum version. The export marks each table as hot or not.
  - The browser client sends nothing and is not checked, as today.
- Until S2 is built (it is scheduled before the first external test build), the vendored pack is the only source, and the project's parity tests are the guard.

### 2.6 Rules that differ from the browser game on purpose

The oddity decisions change behaviour in the Unity version only. Every intended difference is kept in one file,
`Deltas.md` at the repository root, with the decision or plan section behind it, the rule, and the tests that pin it.
Parity checks (section 10.5) read that file so they do not report an intended difference as a bug. Combat is simulated
on the client, so these deltas do not touch the server except where section 13 says so.

The file has two parts:

- **Rules:** the 17 oddity decisions as applied in this plan.
- **Presentation and behaviour changed by this plan,** each of which a player or a parity check could notice:
  - hero animation frames are blended in the run (3.4);
  - one glow shader for the run and the lobby (3.4);
  - corpses are a separate layer and an enemy's slot is reused at once (D24);
  - ambient particles scale with the view's area (D14);
  - weapon swing, aura, glow and scenery run on the game clock (D20);
  - the smallest text is larger than today's 7 px (6.2);
  - a resumed run keeps the rest timers of chest spills, where today they can be picked up at once (4.8);
  - a resumed run with a pending level-up or chest starts paused on that screen, without today's 150 ms of play first (4.8);
  - the view sizes of section 3.1;
  - the enemy order inside the crowd is kept, but hit and kill order within one step may differ where the browser game's order came from its physics engine (4.5).

- **D11. Defence (#1).** One function `Mitigate(rawDamage, def)` in `Game.Rules`, called by every path that damages the hero (touch, axe swing, bolt, blast). Proposed form: `taken = max(1, round(raw × K / (K + def)))` with `K = 100` as a data value. Examples with K = 100: a level-1 Warrior with no gear (DEF 5) takes 5% less; a level-50 Warrior with no gear (DEF 29.5) takes 23% less; DEF 100 halves damage. It never reaches zero damage and needs no cap. The Blink shield still bypasses damage entirely. The user approved this shape; K and the examples with real gear are settled in the combat feature's spec (roadmap F15).
- **D12. Crit cap (#12).** The 50% cap is applied where the crit roll is made and where the lobby shows the stat. The shared stat rule and the server's loadout stay uncapped, because the browser game shares them. **Changed by 036:** the browser game now caps the crit chance at the roll too (`CRIT_CHANCE_CAP` in `heroCombat.config.ts`), so it is no longer an uncapped difference. Nothing compensates the cap: crit damage is unchanged and the Mage hits less hard (user decision 2026-11-16, feature 036).

---

## 3. Drawing

### 3.1 View size and resolution (decision #10, answer 4)

- **D13. The view is always 896 game px tall. Its width follows the shape of the screen or window, from 384 px (a 9:21 shape) to 1,593 px (16:9).**
  - An iPhone (9:19.5) sees about 414 × 896, close to the browser game on that phone. A tablet (3:4) sees 672 × 896. A 16:9 monitor sees 1,593 × 896, whatever its resolution: a 4K monitor is sharper, not wider-seeing.
  - Wider than 16:9 (ultrawide): the view stays 16:9 with the stage's ground colour as side bars. Taller than 9:21: bars at top and bottom. The in-run HUD is laid out inside the play area, not over the bars; lobby screens use the full window with centred content.
  - Phones are locked to portrait. **Tablets and PC windows can have any shape and can change it while the game runs**; the layout class and the view follow (section 6.2). Tablets are not locked because current iPadOS and Android versions let players resize and rotate apps on large screens regardless of what the app asks for. **⚑ verify** in F35 and F40; the Android manifest declares the app as a game.
  - "A larger screen sees more" (decision #10) is applied **by the screen's shape, not its pixel count**. This reading differs from the browser game on big screens; the user confirmed it with this table in front of them:

    | Screen | Browser game today (game px) | This plan (game px) |
    |---|---|---|
    | iPhone 11 | 414 × 896 | 414 × 896 |
    | iPhone 13 | 390 × 844 | 414 × 896 |
    | iPad, portrait | about 820 × 1,180 | about 620 × 896 |
    | iPad, landscape | about 1,180 × 820 | about 1,290 × 896 |
    | Steam Deck | 1,280 × 800 | 1,434 × 896 |
    | 1080p monitor, full screen | about 1,920 × 950 | 1,593 × 896 |
    | 4K monitor at 100% scaling | wider than the whole 3,000 px field | 1,593 × 896 |

    Without a cap, a 4K monitor would show the entire field and the hero would be a speck; the cap at 16:9 also keeps PC players equal to each other.
- **D14. Spawning, the crowd grid, culling and particles stay tied to the view**, as today (briefs 03 and 10). At the widest view the separation grid is about 60 × 37 cells, far under its 256-cell limit. The 48 ambient particles become "48 per 414 × 896 of view area", so a wide view is not sparse.
- **D15. Leaderboard class: by view width.** Two boards per stage: **"narrow"** (a view up to 504 game px wide, which is every phone) and **"wide"** (tablets and PC). The client reports its view width at run start (server work item S4), and the view's width is fixed for the length of a run, so resizing a window or turning a tablet mid-run cannot widen it.
  - This replaces the first answer ("Phone and tablet" / "PC"): a tablet sees 50% more width than a phone upright and three times more sideways, so it belongs with PC. The user chose this in the second round.
  - `docs/vision.md` 4.6 says one board per stage (with an all-time and a seasonal view). The split is a change to the vision, to be written there when leaderboards are specified (section 13).
- **D16. Render at the screen's native resolution**, with a render scale per quality level (section 8.6) for devices that cannot hold 60 fps at native. At 3× density a 3,000-enemy crowd overdraws the screen several times, which the browser game never paid for because it rendered at one third resolution. This is the main thing the follow-up spike measures. **⚑ spike.**
- World art is baked at 3 screen px per game px, which covers a phone at 2,532 px tall (2.8 px per game px) and a 4K monitor (2.4). Atlases carry mipmaps so lower quality levels can drop one level.

### 3.2 Crowd, gems, projectiles, bolts, drops, damage numbers

- **D17. One batch renderer, no GameObject per entity.** Each frame the view copies the visible entities from the simulation's arrays into a per-atlas instance buffer (position, size, frame, tint, flash, alpha) and issues one draw per atlas and layer. This is the spike's method B.
  - Per-enemy effects (hit flash, freeze tint, shield arc, death clip frame) are fields in the instance data.
  - Draw order inside a layer is buffer order (pool order), as the browser game's flat depth already is. Nothing sorts by y (brief 05).
  - Damage numbers are digit sprites from a small digit atlas, drawn by the same renderer. No text objects.
  - Ground drops and their glow are instanced too; the glow is a pre-baked halo sprite tinted by rarity, not a per-object filter.
- **D18. Two backends behind one interface.** Method B reads a structured buffer in the vertex shader. That works on Metal, Vulkan and Direct3D 11. On Android devices that fall back to OpenGL ES it may not. So `ISpriteBatch` has:
  - `InstancedBatch` (method B), and
  - `MeshBatch`: a CPU-built quad mesh uploaded each frame (four vertices per sprite), which works on every graphics API. It is one mesh per layer, each with 32-bit indices, because the worst case is well over 16,000 sprites: 3,000 enemies, 4,096 corpses, 6,000 gems, 3,000 projectiles, plus bolts, arcs and digits.
  The follow-up spike measures both. If `MeshBatch` is within 1 ms of `InstancedBatch` at 3,000 enemies on the iPhone 11, it becomes the only backend and the other is deleted. **⚑ spike.**
- **D19. Interpolation.** The simulation steps at 60 Hz (section 4.1). The view draws each entity between its previous and current position, so motion is smooth on 120 and 144 Hz monitors and after a slow frame.

### 3.3 Hero, bosses, effects

- **Hero:** section 3.4.
- **Bosses:** at most one alive. A normal SpriteRenderer under a pooled GameObject.
- **Effects** (beam, halo, blood, slash, fire arrow, skill art, arena ring, shield arcs, blast rings): fixed pools with today's caps (brief 10 table), each a pooled SpriteRenderer or a batch entry. A full pool skips the picture, never the gameplay effect (settled decision). Kill and boss-death particle bursts get a cap (they have none today).
- **Scenery:** the ground is one tiled quad, the edge four strips, props one static mesh built at run start, obstacles a static batch with a fade value for the arena. Fixed layers back to front exactly as in brief 05's depth table.
- **D20. View animation follows the game clock** (section 4.2): weapon swing, slash, aura, glow, scenery, particles. So the sword and its slash stay together during Void Blink, and scenery keeps moving while the hero dies (decision #2, the two parts left to planning).

### 3.4 The hero's bone rig

- **D21. Keep the baked rig tables and port the rig maths; do not re-author the rig in Unity's animation tools.**
  - The art build already bakes each hero's Spriter rig into `HeroRigFile` v3 JSON (per clip, per frame, per slot: position, angle, scale, alpha, draw order, face index) plus `parts.json` (placement of each of the 12 characters' 9 parts).
  - `Game.Rules` gets a port of the shared rig maths (compose a bone with its slot placement, sort by baked order, the still pose for the weapon arm). It is pure C# and is tested against golden poses exported from the TypeScript.
  - `Game.View.HeroRig` owns 9 part sprites, the armor-glow copies and the weapon sprite, and sets their transforms and order each frame from the maths. Frames are blended (the lobby does this today; the run gets it too, which looks smoother at no real cost).
  - Gear changes parts exactly as today: a look mapping picks the character for each slot.
- **Lobby:** the same `HeroRig`, drawn by a second camera into a RenderTexture that a UI element shows (the Character screen's animated hero, the carousel's still portraits). One renderer for run and lobby replaces today's two.
- **Item glow:** one outline shader for the run and the lobby (today they differ). Its strength steps are data (the planned MU-style glow, roadmap backlog).

Alternatives considered:

| Alternative | Why not |
|---|---|
| Re-author in Unity 2D Animation (bones, sprite skins) | Hand work per hero and per look in the editor, against "everything from code". The look swap (12 characters × 9 slots) and the per-frame draw order have no direct equivalent. |
| A Spriter runtime for Unity | A third-party runtime of uncertain upkeep; the bake already removed the need. |
| Pre-render the hero to sprite sheets | 12 characters × looks × clips × facings is far too many frames, and gear changes would need a re-bake. |

---

## 4. The run

### 4.1 Frame and step order (decision #2)

- **D22. The simulation advances in fixed steps of 1/60 s. Everything in the run advances on that step: movement, hits, timers, spawns.** There is no separate physics rate and no engine physics at all.

Each frame, `RunHost` (in `Game.App`) does, in order:

1. Read input into one `InputFrame` (section 5).
2. Add the real frame time (clamped to 100 ms) to an accumulator. While it holds a full step, and at most 3 times per frame: `Sim.Step(input)`.
3. Drain the simulation's events to the run sync (`Meta`) and the UI.
4. `View.Render(alpha)`: interpolate, fill batches, move the camera.
5. Update the HUD from `HudState`.

If a device cannot keep up, the game slows down instead of spiralling: time beyond 3 steps is dropped.
On a 60 Hz screen that is one step per frame; nothing runs at half speed (the browser game's 120-frame clamp was removed by 039).

One `Sim.Step`:

1. Apply queued commands (card pick, use special, pause, resume, dev commands). If any pause reason is set, stop here: no time passes.
2. Hero: move, push out of obstacles, clamp to the arena.
3. Enemies: build the grids; separation; per enemy: track, walk or attack, contact damage, ability step, timers; move; push out of obstacles.
4. Enemy bolts; queued splits spawn.
5. Projectiles: move, then hits against enemies and bosses through the grid.
6. Special skill; basic attack; active skills in pick order.
7. XP gems (a level-up sets a pause reason that takes effect at the next step); drops; chests.
8. Bosses; arena clamp; stage director (boss start, or the spawn stream and then timed events).
9. Hurt and touch windows; the death check; corpses (section 4.4).
10. Flush events. If a save is due, copy the state (section 4.7).

**Two reduced step modes**, as in the browser game (area 01, behaviours 35, 36 and 48 to 50):

- **Dying** (from the hero's death until the run ends): the hero's Died clip plays; enemies and bosses hold their position and frame; nothing moves, attacks, spawns or is collected; no clock but real time advances; bolts and projectiles are cleared; effects already playing, damage numbers, corpses and scenery finish on real time. The HUD stays up with HP at zero. The end report is sent at once; the result screen appears 1.5 s after the death, as today.
- **Victory collect** (after the last boss dies): no enemies, projectiles, attacks, XP, stage clock or death check, and the hero cannot be hurt. Chests open by themselves, every drop flies to the hero, gems give no XP, and anything left after 2.5 s is credited in one report. Then the run ends. It runs on raw run time.

This is the browser game's order (brief 01) with the physics step folded in. Limits that were "per frame" become
"per step", so they no longer depend on the device's frame rate: at most 5 scheduled spawn slots per step, at most one
bolt hit on the hero per step. The Cleave knockback (kept by decision #12) lasts exactly one step.

Alternative considered: one variable-length step per frame with a clamp. Rejected: behaviour would differ between
60 and 144 Hz screens, the "per frame" limits would stay device-dependent, tests would be less exact, and a later
server replay of a run (planned for leaderboards) needs fixed steps.

### 4.2 Clocks

| Clock | Advances | Used by |
|---|---|---|
| Real time | Always | Heartbeat saves, server pings, UI animation, retries. |
| Raw run time | 1/60 s per step | Special-skill cooldown, the Blink aim window, hurt and touch windows, damage numbers. |
| Game time | 1/60 s × time scale per step | Movement, enemies, bosses, projectiles, attacks, active skills, drops, view animation. |
| Stage time | Game time while the phase is "playing" | Spawns, events, boss minutes, enemy stat scaling. Frozen in boss fights. |

- **Void Blink (decision #2):** the time scale is one value on the simulation (0.2 while the Blink aims, 1 otherwise). Everything on game time slows, bosses included, and nothing is slowed after the Blink ends, because no velocity is ever multiplied.
- **The dev speed control does not touch the time scale.** At ×2 or ×4 the run host runs 2 or 4 full steps per frame (and the catch-up limit rises by the same factor in development builds). Every clock, the raw one included, speeds up together, as it does in the browser game, and step length never changes, so nothing tunnels.
- No clock runs while a pause reason is set.

### 4.3 State layout, pools and caps

- **D23. Simulation state is plain arrays (structure of arrays), allocated once at boot at their full caps.** Arrays are cheap, so the browser game's "grow in chunks" rule is not needed: there is nothing to build per object. No allocation happens during a run (a test enforces it, section 10.2).
- **Slots are stable, and a new entity takes the lowest free slot**, exactly as the browser game's pools do. Loops walk slots in index order up to the highest slot in use and skip dead ones (a flag check per slot; cheap over arrays). Swap-removing would be slightly faster but would reorder the survivors on every death, which changes which neighbours the separation limits cut, nearest-target ties, and the order of hits and kills; the crowd would no longer behave like the browser game's.
- Development builds warn once when a pool passes 90% of its cap, as today.

Caps, kept from the browser game unless marked:

| Pool | Cap | When full |
|---|---|---|
| Enemies alive | 3,000 on every device | A scheduled spawn is dropped and draws nothing, as today (see the note below). |
| Corpses (new) | 4,096 | The oldest corpse is removed early. Reaching this needs more than 4,000 kills inside one second. |
| XP gems | 6,000 | The XP is granted at once. |
| Projectiles | 3,000 | The shot is not fired. |
| Ground drops | 60 (a data value) | **Changed (#8, feature 037):** a drop with no room is credited at once (ledger and claim) and a pickup line names it (section 4.6). |
| Kill coin piles (new, feature 037 Revision 2) | 48, all built at run start | The pile's gold is counted at once; no pickup line. Coins take none of the 60 ground places. |
| Chests on the ground | 20 | Unchanged (feature 037, user decision 2026-11-17): a run has at most 3 boss chests and about 10 to 14 mini-boss chests, so 20 unopened chests cannot happen. |
| Bolts, shield arcs, split queue, effect pools | As in brief 10 | As today. |

Note on a full enemy pool: the settled decision says "no enemy is skipped, it waits for room", while the code drops the
spawn. Code wins (inventory rule), and the server's caps are counts of scheduled spawns, so dropping is safe. The
Unity version keeps the code's behaviour.

### 4.4 Dying enemies (decision #6)

- **D24. A killed enemy leaves the enemy pool at once and becomes a corpse.** A corpse is a view-only record (position, facing, type look, clip time) that plays the full 1,000 ms death clip and then disappears.
  - The death animation always finishes, which is what the decision asks for.
  - The enemy slot is free immediately, so the spawn stream draws exactly as it does today. Holding 3,000 slots hostage for a second each would change which spawns are dropped near the cap.
  - A boss start still clears corpses.
  - Decision #6's words are "returns to the pool only after its death animation ends". The user confirmed that this design, where the player never sees a death cut short, is what was meant.

### 4.5 Spatial lookup

- **The separation grid** is the spike's line-by-line port: 30 px cells over the view plus 96 px, at most 256 cells per axis, the fixed scan order, the 24-candidate and 10-neighbour limits. Kept exactly, because it defines how the crowd feels.
- **A query grid** (new): 64 px cells over the whole 3,000 × 3,000 field, rebuilt each step from the live enemies. Projectile hits, area skills, nearest-target picks, the Meteor search and the Toxic scan use it, so their cost follows the enemies nearby instead of all 3,000.
- **Obstacles:** the static 128 px grid and push-out rules from `Game.Rules`.
- Unity's physics is not used.

### 4.6 Stage director, bosses, arena, timed events, loot

These are ports of the rules in briefs 03 and 04. Points where the Unity version decides something:

- **Spawn draws** follow the recorded order exactly (brief 03); the `spawn` stream's state is part of the save.
- **Spawns always land inside the map (#13):** edge and ring spawns keep today's 48 px inset from the world's edge. The same clamp is added to the three places that lack it: rush lines, swarms, and the push that keeps a spawn 220 px from the hero. The server does not run these shapes.
- **Boss start and kill sequences** as recorded. Bosses stay as they are: straight chase, no obstacle collision.
- **Loot (#8), as built by feature 037 in the browser game:**
  - **Chest loot is owned when the hero picks it up, piece by piece.** Opening a chest grants and records nothing; it spills every piece on the ground: each gear piece, each stone or scroll unit, one gold pile and one diamond pile (when the chest has diamonds). A pickup writes that piece to the run's loot ledger and claims it; the server grants that piece only. Unpicked chest loot at a death or surrender is not owned; the victory collection credits it like other drops. This reverses the earlier plan ("written to the ledger when the chest opens").
  - **A chest's pieces are one ordered list shared by the game and the server** (`chestPieces`, and `rollChestByIdentity` re-rolls a chest from its run seed, kind, index, stage time, the material factor and the stage number): drops in roll order, then gold, then diamonds; a piece's number is its position (0..15). The claim names it.
  - **A drop with no room on a full ground is credited at once** (ledger and claim) and a pickup line names it (about 2 s, at most 4 lines). A kill takes all its drop indices before placing or crediting anything, so the claim order is the same whether or not the ground has room, and the server sees nothing unusual. Chest pieces refused by the full ground are credited the same way. The chest pool (20) stays as it is.
  - **A resume restores unpicked chest pieces as real pickups**, rebuilt from the saved identity (chest, piece, position) with the same re-roll.
  - **Kill gold arrives as coins (Revision 2 of feature 037):** a kill's gold (same amount) goes to a purse; every 10th gold-giving kill (a kill with gold 0 does not count) and every boss kill empties the purse into one coin pile at the kill (a mini-boss counts as a regular kill). The pile rests 1 s of game time, then homes to the hero at 420 px/s from any distance (no pickup radius, no claim, no tooltip), and the run's counted gold rises when it arrives. Piles live in their own pool of 48, all built at run start, never grown; they take none of the 60 ground places and are plain sprites with no glow. A full coin pool counts the gold at once with no pickup line. No random draw, so streams and indices are unchanged. A death or surrender reports only arrived gold (purse and piles are lost); a victory credits every pile and the purse exactly once, early finish included; a save counts piles and purse as collected gold and a resume starts with none. The server is unchanged: `killGold` is still reported once at the end and capped. The rules (`killCoins.rules.ts`: purse, pile every 10th kill, constants) port as plain C#.
  - So the pause menu's list, the result screen and the server always agree.
- **Loot rules stay class-blind and hard mode keeps its factor (#9).**
- **Victory collect** as today, on raw run time with the 2.5 s limit.

### 4.7 Pausing and the app's lifecycle

Pause reasons are a set, as today: `player`, `levelUp`, `skillChest`, `connection`, plus one new reason, `appInactive`.

| Event | Phone | PC |
|---|---|---|
| App goes to the background | Save now (synchronously), set `appInactive`, stop pings (the system suspends the app anyway). | — |
| App returns | Clear `appInactive` and show the pause menu, so the player restarts on their own. Refresh the session; if the server ended the run meanwhile, show the "run ended" result. | — |
| Window loses focus, or the Steam overlay opens | — | Save, set `appInactive`. On return, show the pause menu. A setting can turn "pause when the window loses focus" off; the overlay always pauses. Pings continue. |
| App quits or is killed | The last save (at most 3 s old, or exact if it went through the background) is offered at next launch. | Same; quit saves first. |
| The device sleeps with no event (a Steam Deck suspended, a laptop lid closed) | — | A gap of more than 1 s of real time between two frames sets `appInactive`, so the game is paused when the device wakes. The same rule is a safety net on phones. |

- A level-up or chest screen that was open stays open underneath.
- Every pause transition resets input, as today.
- **Run screens follow the run's lifecycle (#14):** one owner, the run host, closes the pause, level-up, chest and reconnecting screens whenever the run ends for any reason (end, restart failure, ended elsewhere, account switch).

### 4.8 Save and resume (decisions #7 and #3)

- **D25. The save is the whole simulation state.** Because the state is plain arrays, the save is those arrays written in a versioned binary format: hero, every enemy with its spawn-time stats and timers, bosses, projectiles, bolts, gems, drops with exact positions and rest timers, chests, skill and special cooldowns, active effects, queues, the clocks, every random stream's state, the counters and the loot ledger.
  - A resume therefore brings the run back as it was, with no re-scaling, no fresh scatter and no re-armed special skill. Only view-only things (particles, corpses, damage numbers) are not saved.
  - The 2,000-enemy and 500-gem limits of today's JSON snapshot go away. Typical size is tens of KB; the worst case is about 0.5 MB.
  - Cost: a memory copy at the end of a step (well under 0.5 ms), then the file write on a worker thread.
- **The save must survive app updates.** Phones update apps in the background, and nearly every simulation feature adds state, so a save that only the exact same build can read would end players' runs on most releases. Three rules prevent that:
  1. **The format is sectioned.** Each system writes its own section with an id, a version and a length. A reader skips sections it does not know, fills a missing section with that system's defaults, and each section has a migration hook from its previous version. Adding a field or a system does not break old saves.
  2. **A readable header is written with every save,** separate from the sections: stage, difficulty, stage time, bosses killed, kill gold, kills, run level, owned skill keys and the loot ledger. The Resume dialog shows only header data, and an end report can always be built from the header alone.
  3. **A save and load round-trip test is part of the simulation core (F7)** and every later simulation feature extends it: save mid-run, load, step both copies, compare. A second test loads saves recorded by earlier builds (kept in the repository from the first external build on).
- **The run record** is one file in the app's private data folder, replaced atomically (write a temp file, then rename). It holds: account id, run id, seed, material factor, **the loadout and `xpFactor` the server returned at start (#3)**, status (`running` or `ending`), pending claims, confirmed claim keys, the pending end report, the header, and the save.
- **When it is written:** at run start (awaited, before the first step), every 3 s of real time while the run clock runs, before each level-up offer and chest opening, on every pickup (before its claim is sent; pickups within 100 ms share one write), on pause, on background or focus loss, and at run end (before the end report is sent).
- **Resume** at launch: a `running` record with a save becomes the Resume dialog, which covers the lobby and its tabs as today. Continue calls the server's resume route and rebuilds the simulation from the save, using the saved loadout. An `ending` record only re-sends its claims and end report.
- A run saved while a level-up offer or a chest screen was pending resumes paused on that screen. (The browser game plays 150 ms first; that is not kept.)
- **If a save still cannot be read** (a migration is missing, or the file is damaged): the dialog offers only "Collect". The run ends as a surrender, built from the header, and keeps everything already claimed. This is the last resort, not the normal path after an update. Players' progress is never in this file, so nothing else is at risk.
- **The save stays on the device** (answer 5, option A). It is an opaque, versioned blob, so option B (continue on another device) would add an upload of that blob and nothing else on the client. The user chose not to build it.
- The record is excluded from iCloud and Android backups, and Steam Cloud is off, so a save can never appear on a second device behind the server's back.

---

## 5. Input

- **D26. One set of actions, many devices, through the Input System.**

| Action | Touch | Keyboard and mouse | Controller |
|---|---|---|---|
| Move | Floating joystick: any touch that does not start on a button; 128 px base, 36 px travel, 8 px dead zone, analog | WASD and arrows | Left stick, D-pad |
| Special skill | HUD button (works with a second finger) | Space | South button (A / Cross) |
| Blink target | Tap on the field | Left click on the field | Right stick moves a marker during the aim window, South confirms; the left stick keeps moving the hero |
| Pause / back | HUD button; Android back | Esc | Start |
| Menus | Tap | Click; Tab, arrows, Enter, Esc | D-pad or stick, South = confirm, East = back |
| Ground label | — (as today) | Click a drop | — |

- **Combining (#14):** each step, the move vector is the sum of the joystick, the keyboard and the controller stick, clamped to length 1. Keys give full speed; a partly pushed stick gives a slower hero, as today.
- **The joystick exists only during an unpaused run (#14).** Lobby touches never reach it.
- If no target is chosen during the Blink's aim window, the automatic target applies as today, on every device.
- On touch, the first new touch during the aim window is the Blink target and does not start or move the joystick. A finger already steering keeps steering.
- The last device used decides which button hints the UI shows (keyboard keys, controller glyphs, or none on touch). On Steam, every pad appears as an Xbox pad through Steam Input, so the right glyphs (PlayStation, Switch, Deck) come from Steam Input's own glyph lookup, not from the device name. **⚑ verify** in F34a.
- Android's back button: closes the top dialog, else pauses a run, else on Home asks to leave the app.
- No mouse steering and no key rebinding at launch. Steam Deck text entry (email, password) uses Steam's on-screen keyboard.
- **The one input gap:** the ground label stays mouse-only (a settled decision for touch; a controller has no pointer). It is a recorded exception to the "every input" rule, accepted by the user. Everything else works on all three input kinds.

---

## 6. UI

### 6.1 Toolkit

- **D27. UI Toolkit for the lobby and the in-run HUD.**
  - Layout is text (UXML, USS), which fits "everything from code" and reviews as a diff.
  - It has flex layout, scroll views, transitions, style variables (the design tokens map straight onto them), and focus handling for keyboard and controller.
  - **Controller navigation has to be written.** UI Toolkit moves focus to the next or previous element by default. The inventory grid, the paper doll, the skill tree and the carousels need "move to the nearest element in that direction". A small spatial-navigation helper is built and proven in F6 on a grid and on the tree. **⚑ verify.**
  - The HUD updates a handful of elements at most 10 times a second (as today); bars are set directly, with no binding layer.
- Effects the browser UI uses, and how each is covered:

| Effect | Plan |
|---|---|
| Linear and radial gradients, gradient text, glows, shadows | Baked gradient and glow sprites as backgrounds (9-slice), text shadow and outline styles. |
| The cooldown pie (conic gradient) | Drawn with the vector API in a custom element. |
| Light sweep clipped to a card, rounded clipping | `overflow: hidden` on a rounded element with a moving child. |
| Card rise, stagger, pick, pip pop, pulses | USS transitions driven from C#. |
| Backdrop blur (tab bar, overlays) | **⚑ verify** in roadmap F6. Fallback: a darker translucent panel, no blur. |
| Grayscale (locked tiles) and the brightness flash | **⚑ verify** in F6 whether the pinned version's UI filters cover them. Fallback: a grey tint and a white overlay that fades. |
| Sprite-sheet icons, item pictures, hero portraits | Sprites and RenderTextures as element backgrounds. |
| Emoji used as icons (tabs, slots, skill nodes) | Replaced by drawn icons. **New art is needed** (roadmap F5 lists them). |
| Fonts | Two bundled fonts with open licences (a body font and the serif title font). System fonts are not used, so text looks the same everywhere. |

- If F6 shows UI Toolkit cannot do something the game needs, the fallback is uGUI for that one screen, decided there. Not expected.
- Damage numbers and the ground label are drawn in the world by the view, not by the UI.

### 6.2 Layouts and scaling

- **D28. Two layout classes: `portrait` (the window is taller than wide) and `landscape`.** The root element gets the class; USS decides the rest. A PC window or a tablet that changes from wide to tall switches class live.
  - **Portrait:** today's layouts.
  - **Landscape lobby:** a side rail replaces the bottom tab bar; Home shows the hero and the stage side by side; Character shows the paper doll beside the inventory; the Blacksmith's two columns are the default; the skill tree shows whole.
  - **Landscape HUD:** HP and XP bars top-left and top-centre, the timer top-centre, pause top-right, the special button bottom-right; level-up cards in a row; the pause and result panels centred with a maximum width.
- **Scale:** the panel scales with the screen so that the UI's virtual height is 896 for phones, 1,100 for tablets and other wide portrait shapes, and 800 for landscape (1:1 on a Steam Deck). PC has a "UI size" setting (80 to 150%).
- **Text:** nothing below 12 virtual px in landscape (readable on a Deck) or 11 in portrait. Today's 7 px labels are raised.
- **Safe areas** are applied as padding on the root from the platform's safe-area rectangle (notches, home bar). Touch targets stay at least 44 virtual px.
- **Reduced motion:** a setting (default from the system where the platform reports it); entries become fades and loops stop, as today.
- **Text table:** every player-facing string lives in one table keyed by id, English only at launch (answer 11). No right-to-left or Asian layout work is planned.

### 6.3 Mouse, touch and controller

- Lobby item and material tooltips open on tap or click, as today, and also when a tile gets controller focus and the player presses South. Hover only highlights.
- Every screen has a defined focus order and a "back" action. This is a rule in the constitution, checked in each UI feature.
- Carousels: swipe on touch, wheel and arrows on PC, shoulder buttons on a controller.

### 6.4 Screens

All screens, dialogs and notices in briefs 06 and 07 are rebuilt, with these changes:

- **Not rebuilt:** the admin panel (answer 8), the Fresh start notice (it explained a one-time migration), multi-tab session handling, the unreachable no-account and Register screens (every player always has an account; "Add email" is the way to register) — this is how decision #15's "can't be reached" item is resolved.
- **Changed by decisions:** per-stage best time on each stage card (#15, server work item S1); one unit for attack speed and crit damage everywhere (#15); stale texts replaced (#15); the result screen's title and badge come from the server's outcome (#5); both Surrender buttons report `surrender` (#4).
- **New:** a Settings screen (graphics quality, frame-rate limit, UI size, reduced motion, pause on focus loss, account, version), "Update required", and the landscape layouts.
- **Kept:** the guest reminder (guests can lose their account with their device).
- The known issue from feature 007 (a device whose run was abandoned elsewhere returns to the lobby without the "ended on another device" message) is fixed as part of the run-screen owner in section 4.7.
- **The result screen** shows a neutral "Saving" badge until the server answers, because under decision #5 the title and badge are the server's to give. "Kills" stays the client's count; the server does not count kills.
- **The stage card's best time** is the one for the selected difficulty (S1 stores a time per stage and difficulty).
- **Hero themes, the carousel and the environment tables are data keyed by hero id.** The browser UI hard-codes "three heroes" in several places; the port does not.
- **Small UI quirks** recorded in areas 06 and 07 are decided now, so their screens are built once. The user approved them. They are built in F21 and F28 to F33, **and fixed in the browser game too** (work item S10), after which they are no longer differences between the two games:

  | Today | Proposed |
  |---|---|
  | The cooldown pie starts at 9 o'clock | Start at 12 |
  | The Mega flash is hidden behind the chest screen | Show it when the chest screen closes |
  | Restart has no busy state; the Resume dialog's buttons have none | Add busy states |
  | Surrender has no confirmation | Ask once |
  | Two currency bars on the Blacksmith tab | One |
  | The Frontier chip is never highlighted | Moot: the jump chips are gone (feature 042 Revision 1) |
  | Scroll odds use the selected stage, not the one being viewed | Use the viewed stage |
  | Jewelry glow differs between the picker and the tiles | Same glow |
  | A max-level item's anvil shows "Success: 0%" | Show "Max level" |
  | The upgrade and enhancement notices are never shown | Show them |
  | No button while results are saving | Keep (it resolves within 15 s) |

---

## 7. The seam between game and UI, and talking to the server

### 7.1 Replacing the Phaser and Vue bridge

- **D29. Three typed channels in `Game.Contracts` replace the 49 string events.**
  1. **Commands into the simulation:** small structs in a queue (`PickCard`, `UseSpecial`, `Pause`, `Resume`, `CloseChest`, `BlinkTarget`, dev commands). Applied at the start of the next step.
  2. **Events out of the simulation:** structs in a ring buffer, drained once per frame (`LevelUpOffered`, `ChestOpened`, `Mega`, `LootCollected`, `RunEnded`, `Paused`, `Resumed`, `InputReset`).
  3. **`HudState`:** one struct the run host fills each frame (HP, XP, level, clock, counters, cooldown). The HUD reads it and updates at most 10 times a second. This replaces every throttled HUD event.
- The simulation never calls the UI or the network. The UI never reads the simulation. `Game.App.RunHost` moves data between them. The asmdef table (section 1.3) makes any other path a compile error.
- Events are queued, not delivered inline, so no handler can re-enter the simulation mid-step. The ordering rules that relied on the old synchronous bus are restated as explicit sequences in the run host: "ledger, then save, then claim"; "stop the heartbeat, mark the record `ending`, save, then send"; "save the record, then start the first step".

### 7.2 Meta layer

`Game.Meta` is the port of the composables (brief 09), as plain classes with injected interfaces:

| Class | Role |
|---|---|
| `ApiClient` | Requests with the per-caller retry and timeout rules (decision #11: kept as they are). |
| `AuthService`, `TokenStore`, `DeviceKey` | Guest, email and Steam sign-in; refresh with one refresh at a time; session ended; pending logouts. |
| `PlayerStateStore` | The single copy of the server's player state; applies only newer versions; an account change bumps an epoch that drops late answers. |
| `PlayerActions` | Optimistic equip and selections with rollback; single-flight for the rest; one retry with the same request id. |
| `Connection`, `HealthProbe`, `LobbyRefresh` | Online status, backoff probes, the 15 s lobby refresh. |
| `RunSync` | Start, ping, claims pump, end, resume, abandon, restart, the run record, reconnect during a run. |

- UI screens bind to small observable view models in `Meta`. No reactive library.
- Asynchronous code uses `Task` on the main thread; only file writes use a worker thread.

### 7.3 Transport

- HTTPS through `UnityWebRequest` behind `IHttpTransport`. JSON through Newtonsoft with explicit DTO classes that mirror the server's shapes exactly (the server rejects unknown fields), and a `link.xml` so IL2CPP keeps them.
  - Newtonsoft works by reflection, which the house style otherwise bans in runtime code. It is the one named exception (constitution V), limited to `Game.Net` and `Game.Data`, and guarded by a test that round-trips every DTO and every rules-pack table **in an IL2CPP player build** (part of `tools/build-check`), since stripping problems do not show in the editor.
- **Culture:** every parse, every format that is stored or sent, and the save use the invariant culture. C# otherwise follows the device's language, and a German phone would write "0,5". Numbers shown to the player go through one formatter with a fixed culture until languages are added. An analyzer bans culture-less `Parse` and `ToString` on numbers in `Game.*`.
- Timeouts, retries, idempotency keys, the claim pump (6 in flight), the end-report schedule, error-code handling: as recorded in brief 08. Nothing is redesigned.
- **Online status:** the platform's reachability flag is only a hint. A request that fails with a network error, a timeout, or 502 to 504 marks the server unreachable; the `/health` probe clears it.
- Development builds send `dev: true` at run start (decision #11); store builds cannot (the code is behind `DEV_TOOLS`).

### 7.4 Accounts

- **Guest:** created automatically when there are no tokens, as today.
- **Email:** add email (guest upgrade), sign in, forgot password, resend verification, sign out, delete account. Email links open the server's own web pages in the browser, as today; the game re-checks when it returns to the foreground.
- **Steam (server work item S3):** at launch the Steam build asks Steam for a session ticket and sends it to a new route; the server verifies it with Steam and finds or creates the account linked to that Steam id. No guest is created on Steam, so a reinstall never loses progress.
  - To share progress with a phone: on Steam, "Add email" upgrades the Steam-linked account in place; the phone then signs in with that email.
  - If the player already has an email account from the phone: on Steam, "Sign in with email" warns that the new Steam progress will be replaced, then links the Steam id to the email account.
  - The server gets an identities table (account, provider, subject) so Apple, Google and others can be added later without another redesign. They are not built now. (If any third-party sign-in is ever offered on iPhone, Apple requires "Sign in with Apple" too.)
  - **The rest of the Steam account's life,** proposed here and fixed in S3 and F34a:
    - There is no "Sign out" on Steam. The game always uses the account linked to the Steam id.
    - "Sign in with email" links the Steam id to the email account. The account Steam had created is then deleted, as a guest's is today, after a clear warning. Its progress is lost, not merged (confirmed by the user).
    - "Delete account" on an account with no email asks the player to type a word instead of a password. It deletes the account and the link; the next launch creates a fresh account for that Steam id.
    - If Steam is not running or does not start, the Steam build shows "Steam is required" and exits. Development builds without Steam use the guest flow.
    - On a Steam Deck in Game Mode, email verification and password-reset pages open in Steam's overlay browser.
- **Where secrets live:** tokens and pending logouts in the iOS Keychain, Android Keystore-encrypted storage, and a DPAPI-encrypted file on Windows, behind `ISecureStore`. **⚑ verify** in F22b: the Android library to use (the usual Jetpack one is deprecated), and that DPAPI works under Proton on a Steam Deck (fallback there: a file readable only by the user).
- **The device key** is created once per install and kept in the same secure store, marked "this device only" on iOS. It is never backed up or synced: excluded from iCloud, Android Auto Backup and Steam Cloud. On iOS it normally survives a reinstall (Keychain items usually do, though Apple does not promise it), which is the right outcome: the same phone stays the same device. The design does not depend on it: a lost key only means the old run must be abandoned.

### 7.5 "Run active elsewhere", reconnect, errors, offline

- Unchanged from the browser game: the server compares the device key; another device sees a view-only lobby with Abandon; the playing device learns on its next ping, claim or end. With phone and Steam on one account this now happens to real players, so the dialog texts name the situation plainly.
- **PC: one instance only.** A second copy of the game on the same PC would share the device key and corrupt the run record. The Steam build takes a lock at start and a second copy exits with a message.
- **Phones suspend in the background**, so pings stop. The server ends a run after 24 hours without activity; a run resumed after that shows the server's result. Unchanged rule, now common in practice.
- **Offline:** there is no offline play (settled). The connection-required screen and its probes are kept.

---

## 8. Store and platform services

Designed now, built when the roadmap says. Each is an interface in `Game.Contracts` with a do-nothing implementation
until it is built, so no game code changes when it arrives.

### 8.1 Purchases (built later)

- **One rule: the server grants gems, never the client.**
- **Gems are a third currency, as `docs/vision.md` defines them** (5.2 to 5.4): bought with real money or earned by selling loot to other players; spent on cosmetics, inventory space and other players' loot. They never buy diamonds, gold, upgrade materials, upgrade odds or combat power that counts in competition (this repo's constitution principle VIII, carried into the Unity draft word for word as principle X). The architecture only needs a third balance in the player state and a purchase path; what gems buy is the vision's business.
- **iPhone and Android:** the platform's purchase flow (Unity's IAP package) returns a receipt; the client posts it to the server; the server verifies it with Apple or Google and credits the gems once per transaction id.
- **Steam:** the server starts the purchase through Steam's microtransaction service; the player approves it in the Steam overlay; the server finalises it and credits the gems. Steam requires its own payment system for purchases made in a Steam game.
- **Server work item S6:** the gem balance, purchase routes for the three stores, a ledger reason, and handling of refunds reported by each store. The vision also names a web card payment for the browser game; that is outside this plan.
- The Shop screen is the only UI. It lists products from the server's catalog with each store's own prices.
- Gems bought on one platform are spent on any (answer 6). None of the three stores forbids this today; each requires that purchases made inside its build use its own payment system, which this design does. Store rules are re-checked at release prep.

### 8.2 Rewarded ads (to be decided with the gems feature)

- A slot only: `IAds.ShowRewarded(placement)`. Rewards would be granted by the server after the ad network's server-to-server confirmation, never by the client.
- **Phones only.** Steam does not allow ads as part of a game's business model, so any rewarded-ad feature needs a different path on PC or does not exist there. This matters for economy design: a reward that only phone players can get breaks "one progress everywhere" fairness.
- Ads bring a consent screen and, on iPhone, the tracking prompt. The boot flow has a consent step that does nothing until an SDK needs it.

### 8.3 Analytics and crash reports

- **D30. An outside analytics service behind `IAnalytics`, with the server's own data as the base.** The user's choice: an outside service if a free one exists at this scale. Free ones do exist (checked 2026-11-11):

  | Service | Free allowance | Unity support | Also covers the browser game |
  |---|---|---|---|
  | Mixpanel | 1 million events a month | An official Unity SDK | Yes (JavaScript SDK) |
  | PostHog | 1 million events a month | A Unity SDK for iOS, Android, Windows, Mac; still in beta | Yes |
  | Unity Analytics | Up to 50,000 monthly players | Built for Unity: iOS, Android, desktop | No |
  | GameAnalytics | Free core features | A Unity SDK; desktop support not confirmed | Not checked |

  - **Plan: Mixpanel**, because one account can cover the browser game now and all three Unity platforms later, and investors know its reports. **⚑ verify** in F46 that its Unity SDK works in IL2CPP builds on iOS, Android and Windows; the fallback is PostHog, then Unity Analytics. The user chose Mixpanel.
  - A small typed list of events (session start, funnel steps, run start and end with stage and outcome, screen views, purchases), kept well under the free allowance: about 50 events per session.
  - `IAnalytics` keeps the vendor swappable. No event carries an email, a token or the device key.
  - Costs of an outside service: it must be declared in each store's privacy form, and players in the EU may have to be asked first. The consent step in the boot flow (section 8.2) is where that goes. No tracking prompt is needed on iPhone as long as no advertising id is collected.
  - The server already knows accounts, runs and economy movements, so retention, playtime, stage progress and spending can also be reported from its own database at no cost. The first-party events route (S7) is dropped unless the outside service proves a problem.
  - It is switched on before the first outside testers (F46 moves ahead of F36b).
- **Crash reports:** `ICrashReporter`. The service is chosen in the release-setup feature (F36b), which comes **before** the first outside testers, not at the first store release. Unity's own crash reporting is the first candidate; **⚑ verify** that it still exists under that name for the pinned version, else a third-party one.

### 8.4 Leaderboards (built later)

- **D31. Our own, on the server.** Per stage, per difficulty, per view class (section 3.1). Only server-started runs count, with the server's existing plausibility caps. Work item S5.
- Platform leaderboards (Game Center, Play Games, Steam) are not used: they cannot be shared across platforms or checked by our server.
- The fixed-step, engine-free simulation (sections 2 and 4) is a precondition for a later server replay of "seed plus inputs", **but it is not enough for a bit-exact one.** The simulation uses `float` positions; IL2CPP on ARM, on x64 and a .NET server can round a multiply-add differently, and maths functions come from each platform's library. So a replay check would have to be tolerant (compare outcomes within a margin), or the simulation would need deterministic maths, which is its own project. To know where we stand, F7 adds a **determinism probe**: the same seed and scripted inputs run for 60 s on each target and in the editor, and the state hashes are compared and recorded. It informs the leaderboard design; it is not a gate. Recording inputs is not built now.

### 8.5 Steam achievements, overlay, cloud saves

- **Achievements:** `IAchievements.Unlock(id)`, driven by facts in the server's player state (stages unlocked, hero levels). Steam first through Steamworks.NET; Game Center and Play Games can implement the same interface later.
- **Overlay:** works without extra code; the run pauses when it opens (section 4.7).
- **Cloud saves:** none. The server owns progress. Steam Cloud is off and nothing local is synced.

### 8.6 Graphics quality setting

Three levels, chosen automatically on first launch from the device, changeable in Settings:

| | Low | Medium | High |
|---|---|---|---|
| Render scale | 0.6 | 0.8 | 1.0 |
| Textures | half size | full | full |
| Drop glow, hero aura, item glow | outline only | on | on |
| Ambient particles, kill bursts | off | half | full |
| Frame-rate limit | 60 | 60 | 60; 120 or the display's rate on PC |

The exact values come out of the follow-up spike and the performance feature. **⚑ spike.** The enemy cap is not a
quality option: it is 3,000 on every device (settled decision), and lowering it would need the user's approval.

---

## 9. Art pipeline

- **D32. The existing Node art scripts stay the source of baked art and gain a second output for Unity.** The browser game keeps changing art until launch, so one pipeline with two outputs avoids two sets of baking rules.
  - Today's output (WebP atlases with Phaser JSON at 1× game px) is unchanged.
  - New output, an **art drop**: individual trimmed PNG frames at 3× game px, plus a JSON manifest per set (frame names, pivots, source sizes, the sizes that hit rules depend on, and a `licence` field). The rig files (`HeroRigFile` v3, `parts.json`) are copied as they are.
  - The raw packs stay outside both repos, as today.
- **In Unity:**
  - `tools/pull-art-drop` copies a drop into `Assets/Art/Baked/`.
  - An `AssetPostprocessor` sets import options by folder (no hand settings).
  - The editor's `AtlasBuilder` (as in the spike: deterministic, from code) packs atlases of at most 2,048 px with mipmaps and writes an `ArtCatalog` that the game loads.
  - **Procedural textures** are baked by the same script instead of being made at start-up. The browser game draws these in code, so they are in no art pack: the vignette, the obstacle shadow, the glow mask, the XP gem, the particle dot and leaf, the lightning halo, **the boss**, the shaman bolt, the blast ring, the block spark, the shield arc and the arena wall. Each is baked at three times the size it is drawn at (the boss is drawn far larger than a 40 px enemy), not at one generic size.
  - Compression: ASTC on iOS and Android, BC7 on PC, set per build profile.
- **Loading:** everything is in the build and loaded at boot. No Addressables, no downloads. The art is small (the browser game's whole set is about 2 MB compressed), and "stage art failed to load, so no collision" cannot happen any more; that fallback path is not ported.
- **Budgets** (replacing the WebP byte budgets):
  - Texture memory for a run on a phone: at most 160 MB. The orc sheets, 114 MiB decoded in the browser, come to about 15 MB as nine 3× atlases with ASTC.
  - Atlases: at most 2,048 px a side.
  - The atlas builder fails the build when a set exceeds its budget, as the scripts do today.
- **Licences (#16):** frames marked `licence: pending` (the `dex_*` weapons, Lior's dagger icons) are replaced by placeholders in the drop. A release build fails if any pending frame is present. Swapping art is a new drop, never a code change.
- **New art the port needs:** icons to replace emoji (tabs, equipment slots, skill nodes), controller button glyphs, two fonts, store icons and screenshots. Listed in roadmap F5 and release prep.

---

## 10. Testing and checks

### 10.1 Kinds of tests

| Kind | Where | What |
|---|---|---|
| Edit-mode | `Rules.Tests`, `Sim.Tests`, `Meta.Tests` | Rules, whole simulated runs (thousands of steps in milliseconds), the meta layer against a fake transport and fake clock. Most tests are here. |
| Parity | `Parity.Tests` | Golden vectors from the rules pack (section 2.4). |
| Boundary | `Boundary.Tests` | Assembly references, banned APIs in pure assemblies, no MCP assembly in a player. |
| Play-mode | `Tests/PlayMode` | Seams: the view draws what the simulation holds, UI screens open and navigate with each input kind, lifecycle events pause and save. |
| Server integration | `Meta.Tests`, tagged | The real meta layer against a local server with dev tools: sign-in, a full run with claims and an end report, resume, abandon. Replaces the Cypress end-to-end suite. |
| Device checks | scripted, on demand | Builds installed on the test devices; the performance overlay's numbers recorded. |

Dev commands (spawn a crowd, jump the clock, grant XP, kill the hero, set speed) are part of the command channel in
development builds, so tests drive a run the same way the dev panel does.

### 10.2 The "must pass before a task is done" command

`tools/verify` runs, in batch mode:

1. Compile all assemblies.
2. Edit-mode tests, including parity and boundary tests.
3. The no-allocation test: 600 steps of a 3,000-enemy run allocate zero bytes.
4. Play-mode tests.
5. The format and analyzer check.

- Target time: under 3 minutes on the Mac.
- Batch mode cannot run while the editor has the project open (spike problem 10). `tools/verify` detects the open editor and runs the **edit-mode** tests through the MCP bridge instead. It does not run play-mode tests that way: the spike showed Play Mode stalls unless Unity is the front app. With the editor open it stops and asks for the editor to be closed (or brought to the front) before the play-mode part.
- Play-mode tests that draw or read back a texture are tagged `NeedsGpu`. They run on the Mac and on a runner with a GPU, never on a headless Linux runner.
- A task that changes a shader or a material also runs `tools/build-check` (section 10.4).
- Server tasks keep this repo's `npm run verify:server`.

### 10.3 CI

- **Every pull request:** `tools/verify` (without the `NeedsGpu` tests on a headless runner); an Android build; the shader check.
- **Nightly, and on demand before a milestone check:** all three targets: iOS export plus an unsigned Xcode compile on a Mac, an Android app bundle, a Windows IL2CPP build on Windows, and the `NeedsGpu` tests. Build size is recorded per platform and a jump over 10% fails.
- **Rules pack check:** the vendored pack's manifest must match a commit of this repo; this repo's CI checks its own pack is current.
- Time budget: 15 minutes for a pull request, 45 minutes for the full matrix.
- **Where it runs, and what it costs** (decided by the user: their own machines). The project's whole budget is about $60 to 80 a month. On a private repository, hosted Mac and Windows runners are billed at several times the Linux rate, the full matrix on every merge would use thousands of billed minutes a month, and LFS downloads of the art count against a bandwidth quota. So the builds and tests run on **self-hosted runners on the user's Mac (tests, iOS, Android) and Windows PC (the Windows build)**, with the full matrix nightly, and Library and LFS caches. A machine that is switched off only delays its part. Hosted runners remain possible later without changing anything else; the tool is GitHub Actions either way.
- **Risk:** running Unity on hosted CI needs a licence activation that Unity has changed more than once for free licences. Self-hosted runners use the machine's own activation and avoid it.

### 10.4 Build checks from the spike

- **Shader errors:** C# compilation and edit-mode tests do not compile shaders for the target. `tools/build-check <target>` exports the target and fails if the log contains `Shader error`, even when Unity reports "Succeeded". It runs for iOS (Metal), Android (Vulkan and OpenGL ES) and Windows (Direct3D 11).
- **Xcode compile:** `xcodebuild` without signing proves the iOS export links.
- **Player contents:** no `MCPForUnity*` assembly, no `Game.Dev` assembly and no `licence: pending` art in a release build.

### 10.5 Checking each milestone against the Phaser game

One check per milestone (the roadmap says what each covers). Each check has four parts:

1. **Inventory walk.** One subagent per inventory area in the milestone's scope (Opus, as the project's local rules say) reads the area file's Behaviours, Formulas, Timings and Edge cases and marks each entry: matches, differs on purpose (it must be in `Deltas.md`), missing, or wrong. Missing and wrong entries become fix tasks.
2. **Golden vectors** for the milestone's rules all pass.
3. **Side by side.** The same stage and hero in the browser game and the Unity build, with the dev overlays' numbers compared: time to kill, kills and damage per minute, enemy counts at fixed times, drop counts over a fixed seed.
   - The Unity game differs on purpose (decisions #1, #2, #12, the view sizes; **changed by 036:** the browser game now caps the crit at the roll and applies Defense, so #1 and #12 are no longer differences), so raw numbers will not match. Each comparison is set up to cancel the deltas it can: a test loadout with DEF 0 and crit under 50%, a browser window sized to the Unity view (414 × 896), measurements taken after the browser game's start-up slowdown has passed, the same seed through a dev start. For the deltas that cannot be cancelled (bow and staff firing sooner, XP carry-over), each check's spec writes down the expected direction and size of the difference before measuring. A difference outside that is a finding.
4. **The user plays it** on the iPhone and the PC, with a short checklist.

**The delta log.** Because the browser game keeps changing (answer 7), this repo gets a file
`docs/unity-rewrite/inventory/12-changes-since-inventory.md`. Every browser feature merged after `5d6c15c` adds an
entry at its final gate: what changed, which area files it affects, and whether the rules pack changed.

- At each milestone boundary, the entries that touch areas Unity has **already built** become one catch-up feature (or several, if they are large), done before the next milestone starts. Entries for areas not built yet are simply part of what those areas' features port.
- So the backlog never grows past one milestone's worth, and the last sweep before the final check (F37) is small.
- The final check is the one place the project's rules allow the multi-agent deep review, which also hunts for differences the inventory never listed.

---

## 11. Performance

### 11.1 Targets

| | Target |
|---|---|
| iPhone 11, Low Power Mode on or off | 60 fps at 3,000 enemies; 1% low at least 50 fps. |
| Mid-range 2020 Android | 60 fps at 3,000 enemies on Medium quality. |
| The user's Windows desktop | 60 fps at any setting; 120 or 144 fps when the monitor has it. |
| Steam Deck | 60 fps at 1,280 × 800. Measured on a borrowed Deck before the Steam release (the user's answer). |
| Cold start to the lobby | Under 2 s on the iPhone 11 (the spike's first frame took about 1 s). |
| Start Battle to the first fight frame; Return to Camp to the lobby | Under 0.5 s of client time each, as feature 029 set. With no scene load and no pool building these should be a few frames. |

### 11.2 Frame budget at 3,000 enemies (iPhone 11, 16.7 ms)

The spike measured 0.93 ms for crowd and gems at 800 enemies on an iPhone 13. Scaled to 3,000 and to the slower
iPhone 11, the crowd is the largest item.

| System | Budget |
|---|---|
| Crowd: grids and separation | 4.5 ms |
| Enemy state, movement, obstacles | 1.0 ms |
| Projectiles and hits | 0.7 ms |
| Skills, bosses, director, gems, drops | 0.8 ms |
| View: interpolation and batch fill | 1.5 ms |
| UI | 1.0 ms |
| Engine overhead | 1.5 ms |
| **Main thread total** | **11.0 ms** (about two thirds of the frame) |
| GPU | 11 ms |

- **These are targets worked out from the spike, not measurements.** The spike measured only the crowd and gems, at 800. Step 0 measures the crowd at 3,000; the other rows stay estimates until Check 1 and Check 2 fill the table in from the real game.
- The one-third reserve is for heat: a phone that works flat out for 15 minutes throttles.
- **If the crowd is over budget:** a Burst-compiled copy of the separation pass in a Unity-side assembly, behind an interface, tested to give the same results as the pure C# one. It is not built unless measurements ask for it.
- **If the GPU is over budget:** the render scale (section 8.6).
- The enemy cap is not lowered without the user's approval.

### 11.3 Minimum PC

The published minimum (a 2018 laptop with built-in graphics) is an expectation, not a measurement: the only PC
available is a desktop. The 2D load is light for any desktop GPU. The Steam page's minimum is set after a build has
run on a weaker machine; until then it is an estimate, corrected from players' reports (the user's answer).

Frame budget on PC: the table in 11.2 is the budget for the minimum PC at 60 fps too (a 2018 laptop CPU is roughly
as fast per core as the iPhone 11's). On the user's desktop at 144 Hz a frame is 6.9 ms, and a frame that contains a
simulation step must fit: at most 3.5 ms simulation, 1 ms view, 0.5 ms UI, 1 ms engine. F36 replaces these estimates
with measurements and sets the published minimum.

### 11.4 Refresh rates

- Phones: 60 fps, also on 120 Hz screens, for battery and heat.
- PC: v-sync on by default; a frame-rate limit setting (60, 120, the display's rate, unlimited). The simulation stays at 60 steps per second and the view interpolates (section 3.2).
- The lobby renders at 60 fps and does not run the simulation.

### 11.5 Size

| Platform | Target download size |
|---|---|
| iPhone | Under 120 MB (the spike's empty build was 127 MB before thinning and stripping). |
| Android | Under 150 MB (Google Play's limit for the base install is 200 MB). |
| Steam | Under 500 MB. |

Managed code stripping on, symbols stripped from release builds, unused template packages removed (as the spike
recommends). Sizes are tracked by CI (section 10.3).

### 11.6 A follow-up spike run is needed first

**Outcome (2026-11-11): cut short by the user.** The extended spike held 60 fps with 3,000 enemies on the iPhone 13.
The user ended the spike there and chose to assume the other devices are fine. Not measured: the iPhone 11, Low Power
Mode at 3,000, the 15-minute heat run, Android, Windows, and the comparison of the two drawing methods. The three
marked decisions therefore start from these defaults, and **Check 1's performance gate (roadmap M1) is now the first
real measurement on the iPhone 11 and Android**:

- D18: both drawing backends are kept (instanced first, the CPU mesh as the fallback for Android on OpenGL ES).
- D16 and 8.6: render scale 1.0 on High as the default everywhere, with the lower levels available.
- 11.2: no Burst version of the crowd code unless Check 1 asks for it.

The original plan for the run is kept below for reference.

**Yes.** The first spike showed the engine is fast enough at 800 enemies on an iPhone 13. It did not measure the cap,
the oldest phone, the cost of drawing at full resolution, heat, Android, or Windows. Three decisions in this plan wait
on those numbers (D16, D18, the quality table). It reuses the spike project. Budget two to three days: it adds a second
drawing backend, fixed steps, a soak logger and 3× art, and makes Android and Windows builds of a project that has
only ever built for iOS.

What to build into the spike:

1. Count buttons 800, 1,500, 2,000 and 3,000.
2. Enemy art baked at 3× (120 px cells), so overdraw is realistic.
3. Readouts added to the overlay: separation ms, the rest of the simulation ms, batch-fill ms, CPU frame ms and GPU frame ms (from Unity's frame timing), so headroom is visible even with the 60 fps limit.
4. A render-scale button: 1.0, 0.8, 0.6.
5. A second drawing backend, the CPU-built mesh (D18), with a button to switch.
6. Fixed 60 Hz steps with interpolation, with a button to switch it off.
7. A 15-minute soak mode: 3,000 enemies, logging fps, 1% low, the timings and the thermal state every 30 s to a file.

What to measure:

| Device | Runs |
|---|---|
| iPhone 11 | Each count × both backends × each render scale, Low Power Mode off and on; the 15-minute soak at 3,000, twice (Low Power Mode off and on). |
| iPhone 13 | 3,000 × both backends at scale 1.0; one soak. |
| Borrowed Android | Does the instanced backend run at all on Vulkan and on OpenGL ES; 3,000 × both backends × scales; one soak. |
| Windows desktop | 3,000 × both backends at the monitor's resolution, with the frame limit off, to read real headroom. |

Decisions it settles: one backend or two (D18); the render scale per quality level and the default level per device
(D16, section 8.6); whether the Burst fallback is needed from the start (11.2); whether 60 fps at 3,000 on the
iPhone 11 is reachable at all. If it is not, the plan comes back to the user before milestone 1 starts.

---

## 12. Release basics that affect architecture

- **Ids:** bundle id and Android application id `com.shahaf.sg` (chosen by the user; it contains no part of the game's name and can never change). The product name shown to players is a build setting, changeable until each store's first submission. The Steam app id is given by Steamworks.
- **Accounts needed** (none exist yet, and the user wants each opened as late as possible; the latest workable moments are under "Lead times" below): Apple Developer Program (the spike used a free personal team, which cannot ship or use TestFlight), Google Play Console, Steamworks.
- **Signing:** iOS through automatic signing with an App Store Connect API key in CI secrets; Android with Play App Signing and an upload key kept outside the repo; Windows needs no signing for Steam.
- **Google Play:** a new personal developer account must run a closed test with at least 12 testers for 14 days before it may publish. This sets the earliest Android date and is planned in the roadmap.
- **Steam:** the store page must be public as "coming soon" for at least two weeks before release, and the build is reviewed.
- **Privacy:**
  - Data the game handles: email (optional), a device key, gameplay and purchase records, crash reports. No advertising id unless ads are added.
  - In-app account deletion exists already and both mobile stores require it.
  - A privacy policy page is needed for all three stores.
  - The consent step in the boot flow (section 8.2) is where a tracking prompt or a consent dialog would go.
- **Network:** HTTPS only, so no export-compliance paperwork beyond the standard exemption (declared in the iOS build's settings so each upload does not ask).
- **Store requirements that reach into the build,** each handled by the editor's build scripts and checked in F36b, F40 and F41:
  - iOS: a privacy manifest that declares the "required reason" system calls the game and its plugins use (the spike's plugin reads the process start time; Unity's preferences use the system defaults store).
  - Android: the current target API level (Google moves the deadline every year), 16 KB memory pages, edge-to-edge display with the safe areas of section 6.2, and the "game" app category.
  - Age ratings on all three stores.
- **Lead times.** Several store steps take weeks and cannot wait for the final check: Google's 14-day closed test, Steam's waiting period after the app fee and its two-week "coming soon" page, TestFlight's review for outside testers. The latest moment for each account: Apple's when the first outside iPhone tester is wanted (until then builds reach only the user's own phones, re-signed every 7 days, and friends keep testing in the browser); Google's about two months before the Android release; Steam's about two months before the Steam release. The roadmap therefore has a release-setup feature (F36b) inside M5 that creates the store entries, fixes the ids, starts the closed test, turns on crash reporting and puts S2 live. F40 to F42 only finish the releases.
- **Size:** section 11.5.

---

## 13. Server and this-repo work items

The server stays. Each change the plan needs is its own work item, done in this repo with its normal process. All are
additive, so the browser game keeps working.

| Id | Work item | Needed by | Notes |
|---|---|---|---|
| S0 | Rules pack export script (data tables, tokens, texts, hot-table marks, `logicHash`), golden vectors from pure functions, and the CI check (this repo, not the server) | Roadmap F3 | Section 2.2. |
| S0d | The headless harness for sequence vectors: spawns, kill drops, chests, level-up offers | F12 (spawns), F17 (offers), F26a (loot) | Section 2.4. Sized as its own feature in this repo; may be delivered per system. |
| S0b | Art scripts: the Unity art-drop output with frame sizes in its manifest (this repo) | F5 | Section 9. |
| S0c | The delta log, and a step at each browser feature's final gate to update it (this repo) | From now | Section 10.5. |
| S1 | Best time per stage (decision #15): stored per stage and difficulty, added to the player state as a map. The browser game moved to the map too (feature 035); the old single field is gone. | F29 | |
| S2 | Client version and rules headers, minimum-version check, `CLIENT_OUTDATED`, serving the hot tables by hash | Live before any outside tester gets a build (F36b) | Section 2.5. |
| S3 | Steam sign-in and the identities table; linking an email account; delete and no-sign-out rules for Steam accounts | F34a | Section 7.4. |
| S4 | Run start accepts the platform and view class and stores them on the run | With S5 at the latest | The server rejects unknown fields, so the field must exist before the client sends it. |
| S5 | Leaderboards | After parity | Section 8.4. |
| S6 | The gem currency, purchases for three stores, refunds | After parity | Section 8.1. Built under this repo's constitution principle VIII and the vision. |
| S7 | (Dropped unless needed) a first-party analytics events route | — | Section 8.3: an outside service is used instead; the server's own tables cover the rest. |
| S10 | Fix the ten small UI oddities of section 6.4 in the browser game (a normal browser feature in this repo) | Any time; ideally before Check 2 compares the in-run screens | The user asked for the browser game to get the same fixes. |
| S11 | Update `docs/vision.md` 4.6 for the two leaderboard classes | With S5 | Section 3.1, D15. |
| S8 | Admin panel as its own web page | When the browser game retires | Until then it stays where it is. |
| S9 | (Only if answer 5 becomes B) store and return the run save | — | Section 4.8. |

Not needed: any server change for decisions #3 (the client stores the loadout from the start answer), #5, #7, #12 (the server's level cap already assumes XP
carries over) and #13. Decision #4's server change (a surrender counts like a death) is done by browser feature 033. Decision #8's server change (a chest claim names one piece, `run_claims` keyed by piece) is done by browser feature 037; the Unity client sends the same claims.

---

## 14. Decisions log

Every decision, the alternatives considered, and why. "Depends" names what could still change it.

| Id | Decision | Alternatives considered | Why | Depends |
|---|---|---|---|---|
| D1 | New repository | A folder in this repo | Own rules, CI and LFS; this repo stays light. Cross-repo drift is handled by the rules pack and its checks. | Answer 1 (given) |
| D2 | Unity 6 (6000.5 line), URP 2D, IL2CPP, Input System | Built-in pipeline; Mono | What the spike proved; IL2CPP is required on iOS and faster elsewhere. | — |
| D3 | Everything from code and text | Hand-built scenes and prefabs | Reviewable, repeatable, works in batch mode and for AI-driven work (spike). | — |
| D4 | Boundaries by asmdef plus a test | Convention only | The browser project's bridge rule needed reviews to hold; here the compiler holds it. | — |
| D5 | MCP bridge embedded, editor-only, checked in builds | Use the package as shipped | The spike found its runtime assembly in the player. | — |
| D6 | One scene, one Bootstrap object | A scene per screen; many MonoBehaviours | One fixed update order; nothing hidden in the editor. | — |
| D7 | Lobby and run are states; objects reused | Scene load per run | Removes run start and teardown cost (feature 029). | — |
| D8 | Platform code only in `Platform`, UI layout classes and quality | `#if` throughout | Keeps rules and simulation identical everywhere. | — |
| D9 | Data exported from TypeScript to JSON; logic hand-ported with golden vectors | Data in Unity with generated TypeScript; transpiling; embedded JS; hand-copied data | The browser game and server keep changing rules in TypeScript until launch. | Answer 7 (given) |
| D10 | Version and rules headers; data tables downloadable | No check (today); a store release for every balance change | Two clients on one server; installed apps go stale. | S2 |
| D11 | DEF: `raw × K / (K + def)`, one function on every damage path | Flat subtraction; percentage with a cap | Never zero, no cap needed, works at every stage's damage scale. | Shape approved; numbers in F15's spec |
| D12 | Crit cap applied at the roll and in the lobby display | Cap inside the shared stat rule | The browser game shares that rule and stays uncapped. **Changed by 036:** the browser game now caps at the roll too; no compensation (crit damage unchanged; user decision 2026-11-16). | — |
| D13 | View 896 game px tall; width by shape, 384 to 1,593 | Fixed width; view tied to pixels or DPI; uncapped width | Matches the phone view today; a 4K monitor must not see the whole field; the cap keeps the PC board fair. | Answer 4 (given) |
| D14 | Spawns, grid, culling tied to the view | A fixed spawn distance on all devices | Decision #10; phones play as today. | Answer 4 (given) |
| D15 | Two leaderboard classes by view width: narrow (phones) and wide (tablets, PC); the view width is fixed for a run | One board (the vision's 4.6); classes by device (the first answer) | A wide view is easier, and a tablet's view is far wider than a phone's. | Decided by the user; the vision is to be updated |
| D16 | Native resolution with a render scale per quality level | Always native; always reduced | Decision #10 says sharp "where performance allows". | ⚑ spike |
| D17 | Batch renderer, no GameObject per entity | SpriteRenderer per entity | Spike recommendation; cost does not grow with a Transform per enemy. | — |
| D18 | Two backends (instanced, CPU mesh) behind one interface | Instanced only | Structured buffers in vertex shaders are not safe on OpenGL ES Android devices. | ⚑ spike (may become mesh only) |
| D19 | Interpolated drawing | Draw the latest step | Smooth at 120 and 144 Hz and after slow frames. | — |
| D20 | View animation on the game clock | Real time (tweens today) | Fixes the Blink sword and slash mismatch and the frozen scenery. | — |
| D21 | Port the baked rig tables and maths | Unity 2D Animation; a Spriter runtime; pre-rendered sheets | Keeps look swap and draw order; no hand work; one renderer for run and lobby. | — |
| D22 | Fixed 60 Hz steps for everything; no engine physics | Variable step with a clamp; Unity 2D physics | Decision #2; identical on all refresh rates; testable; replay-ready. | — |
| D23 | Arrays allocated once at full caps; stable slots, lowest free slot first | Chunked growth (today); swap-remove with dense arrays | Arrays cost nothing to "build". Stable slots keep the crowd's neighbour order, target ties and kill order as in the browser game. | — |
| D24 | Corpses as a separate view-only pool | Dying enemies hold their slot | The animation always finishes and the spawn sequence stays as today. | Confirmed by the user |
| D25 | The save is the whole simulation state, binary, in versioned sections with a readable header | Extend today's JSON snapshot field by field; one opaque blob per build | Decision #7 with no list to maintain; sections and migrations keep saves readable across updates. | — |
| D26 | One action set for touch, keyboard and mouse, controller; inputs summed | Per-platform input code; keyboard replaces joystick (today) | Decision #14; Steam Deck. | Answer 2 (given) |
| D27 | UI Toolkit for lobby and HUD | uGUI; a mix | Text layouts, style variables for tokens, focus navigation. | ⚑ verify (F6) |
| D28 | Two layout classes by window shape | Separate UIs per platform | A PC window can be tall; tablets may go landscape later. | — |
| D29 | Typed command queue, event buffer and `HudState` | A string event bus (today); direct calls | Compile-time contract; no re-entrancy; testable. | — |
| D30 | An outside analytics service (Mixpanel planned) behind `IAnalytics`; the server's data as the base | First-party events only; Unity Analytics (does not cover the browser game); PostHog (Unity SDK in beta) | The user wants a real tool if it is free; a free tier covers this scale many times over. | Chosen by the user; ⚑ verify in F46 |
| D31 | Our own leaderboards | Platform leaderboards | Cross-platform and checked by the server. | — |
| D32 | Art scripts gain a Unity output; Unity packs and compresses | Port the scripts to Unity importers; keep WebP | One baking pipeline while the browser game lives; Unity cannot read WebP. | Answer 7 (given) |
| — | Gems are a third currency, as the vision defines | Paid gems are diamonds (my withdrawn recommendation) | Constitution VIII and the vision forbid money buying diamonds or combat power. | Confirmed by the user |
| — | Dev speed runs extra steps per frame | Multiply the time scale | All clocks speed up together as today; step length never changes. | — |
| — | At most 3 catch-up steps per frame, then time is dropped | Unlimited catch-up; 1 step | A slow device slows down instead of spiralling; 3 covers a 20 fps dip. | — |
| — | A query grid of 64 px cells over the whole field, rebuilt each step | Reuse the separation grid; a tree; Unity physics queries | The separation grid covers only the view; a flat grid is the cheapest structure to rebuild. | — |
| — | Save every 3 s, on pickups, pause, background and end | Save only on pause and background | A crash or kill loses at most 3 s; claims are on disk before they are sent. | — |
| — | Pause when the window loses focus, on by default with a setting | Never pause; always pause | What PC players expect; some want it off. | — |
| — | Phones locked to portrait; tablets and PC windows free | Lock tablets too | Current tablet systems do not honour the lock. | ⚑ verify |
| — | JSON with Newtonsoft | `JsonUtility` (no dictionaries, no nulls); a source-generated serializer (not supported by Unity's compiler setup) | Handles the server's shapes as they are. Reflection is contained and tested on IL2CPP. | — |
| — | `UnityWebRequest` | `HttpClient` | Works the same on every Unity platform and with IL2CPP; platform proxies and TLS handled by the OS. | — |
| — | `Task` on the main thread in pure assemblies | Unity's `Awaitable`; coroutines | `Meta` cannot reference Unity types; `Task` is plain C#. | — |
| — | Steamworks.NET | Facepunch.Steamworks | A thin, complete wrapper that tracks the Steam SDK; no extra abstraction to learn. | — |
| — | Unity's IAP package for Apple and Google | Native StoreKit 2 and Play Billing plugins | One API for both stores; receipts are verified by our server either way. | Built later |
| — | Git LFS for art | Art in plain git; an external store | Keeps the repository clonable; standard tooling. | — |
| — | Self-hosted CI runners on the user's Mac and PC (GitHub Actions) | Hosted runners for everything; Unity's build service | Cost against a $60 to 80 monthly budget; no licence activation problem. | Decided by the user |
| — | Secure storage: Keychain, Keystore, DPAPI | Plain preferences; one encrypted file everywhere | Tokens are credentials; each platform has a proper store. | ⚑ verify |
| — | Art baked at 3× game px with mipmaps | 2× (blurry on phones); 4× (memory) | Covers 2.8 px per game px on phones and 2.4 on 4K. | — |
| — | ASTC on phones, BC7 on PC | Uncompressed; ETC2 | Quality per byte; supported by every target device in scope. | — |
| — | Two bundled fonts | System fonts | Same look and metrics on every platform. | — |
| — | No Addressables; all art in the build | Per-look downloads | The art is small. | — |
| — | No ECS/DOTS | Entities, Jobs and Burst throughout | Spike: plain arrays are fast enough; Burst only if measured. | ⚑ spike |
| — | Run save stays on the device | Save on the server | Answer 5, option A, confirmed in the second round. | — |
| — | Admin panel stays on the web | Rebuild in Unity | Answer 8. | — |
| — | Surrender reports `surrender` from both buttons | Report a death | The label says surrender; the server accepts it (decision #4, confirmed here). Revised 2026-11-15 (feature 033): the server counts a surrender exactly like a death, and only the result badge differs; the server change is done in the browser game. | — |
| — | Ground label stays mouse-only | Long-press on touch; focus on controller | A settled decision for touch; not reopened. | — |
| — | A full enemy pool drops the spawn | Queue it | The code's behaviour; the RNG sequence and server caps assume it. | — |

---

## 15. Open questions for the user

None. Seventeen questions were put to the user after review 1 and all are answered (section 0, second table).

Decisions that are deliberately left for later, each at the point named:

- The DEF numbers (the shape is approved): in the combat feature's spec (F15), with a table of real gear.
- Rewarded ads and what gems buy: with the gems feature (F43), under the vision and the economy rules.
- Whether a third-party analytics SDK works on all three platforms: proven in F46, with named fallbacks.
- Everything marked ⚑ spike: after Step 0.

---

## 16. Review 1: what was changed and what was not

One independent reviewer (`review-1.md`) checked the first drafts against the inventory, the briefs and the spike
results: 2 Critical, 31 Warning, 25 Note. Both Criticals and all Warnings were acted on; this section lists where the
fix differs from the reviewer's suggestion, or where nothing was changed.

**Fixed as suggested** (the sections now say so): the sectioned save with a readable header and a round-trip test
owned by F7 (C1); gems as a third currency and the economy rules carried into the constitution draft (C2); dev speed as
extra steps (W1); the dying and victory-collect step modes (W2); a pending offer resumes paused (W3); the balance model
ported in F15 (W4); stable pool slots (W5); one `Deltas.md` with a presentation part (W6); a home for every TypeScript
source (W7); `logicHash` (W8); hot tables only (W9); the constitution's dropped rules restored (W12); the Newtonsoft
exception (W13); the culture rule (W14); the allocation rule rewritten (W15); tablets free to rotate (W19); play-mode
test limits (W20); self-hosted CI by default (W21); the determinism wording and probe (W22); spatial navigation proof
(W23); an early release-setup feature (W24); the Steam account's life (W25); catch-up per milestone (W26); F22, F26,
F30 and F34 split (W27); a lobby rules feature (W28); aura and glow in F10 (W29); the ground label moved to F26b
(W30); the decisions log extended (W31); and Notes 1 to 3, 5, 6, 8 to 14, 16 to 20 and 23 to 25.

**Changed differently, or not changed:**

| Finding | What was done instead, and why |
|---|---|
| W10 (sequence vectors need more than pure functions) | The headless harness is the chosen route (work item S0d) and the browser refactor is the fallback, but S0d is not sized here: which systems can be faked is for its own plan. |
| W11 (side-by-side numbers differ on purpose) | No "compatibility switch" that turns the decisions off: it would mean building the old faults into the new game. Comparisons are set up to cancel what they can, and expected differences are written down first [10.5]. |
| W16 (small UI quirks decided too late) | Not left open: a proposed answer for each is in [6.4] and they are built with their screens. They still need the user's yes. |
| W17 (view size by shape, not size) | The reading is kept, with a table of real numbers in [3.1], and put to the user. |
| W18 (tablets on the phone board) | Answer 4 is kept as given. A fairer rule (boards by view width) is recommended in D15 and put to the user, not applied. |
| N4 (the corpse pool can fill) | Sized at 4,096 with "remove the oldest", not at twice the cap: filling it needs more than 4,000 kills in a second. |
| N7 (dev panel has no feature) | Added as F21b; the loot showcase goes with F26b and the DEV grant buttons with F31. |
| N15 (assembly table gaps) | Fixed, with one choice of mine: the server's DTO classes sit in `Game.Contracts` so that `Game.Meta` can use them without referencing `Game.Net`. |
| N21 (brief 04 wrong about lobby tooltips) | The brief was corrected; the plan was already right. |
| N22 (corpses and the wording of decision #6) | The design is kept and put to the user. |
| Result screen "Kills" (inventory items with no home) | Kept as the client's count; the server does not count kills. |
| Step 0's size (N12) | The estimate was raised to two to three days; its scope was not cut, because each item settles a marked decision. |
