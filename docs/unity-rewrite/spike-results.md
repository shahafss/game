# Unity spike: results

A small throwaway Unity project to check two things before the architecture plan: that a native iOS build
gets past the 30 fps WebKit cap in Low Power Mode, and how well the AI workflow (batch mode, editor scripts,
command-line tests, an MCP bridge to the editor) works for the port. It has no combat, menus, server or save
data.

Status: **done (2026-11-10).** Measured on an iPhone 13.

**Answer: yes.** With Low Power Mode on, the native build holds **60 fps at 800 enemies with either drawing
method** (1% low 55.6–56.2). The browser game is capped at 30 fps in the same mode. The recommendations
below are final for 800 enemies on this phone; see "Not covered" for what the numbers don't settle.

## What was built and how

| | |
|---|---|
| Project | `~/Desktop/Projects/survivor-unity-spike` (outside this repo; it has its own local `git init`, nothing committed) |
| Unity | 6000.5.0f1 (Unity Hub), iOS Build Support installed |
| Template | `com.unity.template.2d-cross-platform-2d-6.1.4` (Universal 2D: URP 17.5 + Renderer2D), created with `-createProject … -cloneFromTemplate` |
| Packages | The template's Unity packages (URP 17.5, Input System 1.19, uGUI 2.5, Test Framework 1.7, 2D packages), minus collab-proxy, visual scripting and multiplayer center. Third-party, with your OK: **MCP for Unity** `com.coplaydev.unity-mcp` from `https://github.com/CoplayDev/unity-mcp.git?path=/MCPForUnity#v10.0.0` (MIT); its Python server is `mcpforunityserver==10.0.0` from PyPI, run by `uvx`. It pulls in `com.unity.nuget.newtonsoft-json`. |
| Settings | Portrait, `Application.targetFrameRate = 60`, IL2CPP, Metal, iPhone only, splash off, HDR and MSAA off on the URP asset, Input System only, linear colour, bundle id `com.shahaf.survivorspike` |
| Xcode | 26.6 (installed during the session), used via `DEVELOPER_DIR`; `xcode-select` left on the Command Line Tools |

### Runtime (all built from code)

`Assets/Scenes/Main.unity` holds one object, `Bootstrap`. Its `Awake` creates the camera, ground, hero,
joystick, crowd, drawers and overlay. Its `Update` runs one fixed order: input → hero → camera → crowd →
gems → drawing. Plain C# classes, no other MonoBehaviours.

- **Coordinates.** 1 Unity unit = 1 game px. The simulation keeps Phaser's y-down; the drawers flip y.
  Orthographic camera fixed at **896 game px tall** (on an iPhone 11 that is about 414 × 896, close to the
  browser view; this is decision #10 in the inventory index).
- **Hero.** 220 px/s, clamped 13 px inside the 3000 × 3000 field, facing flips when |x| ≥ 20% of the input
  (`pickFacing`). 24-frame Medieval Knight walk at 30 fps (the rig's Walk clip is 800 ms), drawn about
  48 px tall (rig pxPerUnit 0.0836). The Spriter bone rig itself is not ported.
- **Joystick.** Floating, like `JoystickOverlay.tsx`: a touch anywhere off the buttons places a 128-unit
  base; the thumb travels up to 36 units; 8-unit dead zone; analog output. The left mouse button drives it
  in the editor. Canvas units match CSS px.
- **Enemies.** Arrays only (`EnemyCrowd`), up to 800. Three types on stage 1 at t = 0: grunt 70 px/s, mass 1;
  brute 55 px/s, mass 3; swarmer 160 px/s, scale 0.6, tint `#b5e61d`. The mix is 60/20/20. One orc sheet,
  as in the game: 40 px from a 480 px frame, 4 facings × 20 walk frames at 10 fps, facing by the dominant
  axis to the hero.
- **Spawning.** Edge spawn as in `pickEdgeSpawnPoint`: view + 60 px, random edge, clamp to world ± 48, at
  least 220 px from the hero.
- **Crowd.** A line-by-line port of `computeSeparation` with the hold rule off, as shipped:
  - Uniform 30 px grid over the view + 96 px, at most 256 cells per axis, head-inserted linked lists.
  - Neighbour scan: own cell, then sides, then corners; odd indexes scan the outer cells in reverse.
    It stops at 24 candidates or 10 neighbours.
  - Push `1.2 × speed × overlap × 2mB/(mA+mB)` with personal space `(rA+rB) × 0.35`, plus the side-step
    for a faster enemy behind a slower one; total clamped to `1.2 × speed`.
  - `composeEnemyVelocity`: chase plus push; attack range at 38 px with the 46 px exit.
- **Touch.** An enemy that reaches the hero's 38 px attack range dies and respawns at the edge, so the count
  stays constant. The keep-out ring is not ported, since it is never reached.
- **Gems.** Each kill drops the game's green XP gem, baked at runtime like `XpGem.ts` (10 px, three circles
  and a dot; it is procedural in the game, not CraftPix art). Gems fly to the hero at 320 px/s and are
  collected at 18 px, as in the game, so only a handful are alive at a time. Gems use pooled
  SpriteRenderers in both modes.
- **Ground.** The real Sunlit Meadow `ground.webp` (converted to PNG), tiled 1:1 over the field with the
  meadow's ground tint `#e2e8d4`.
- **Drawing method A.** One pooled GameObject + SpriteRenderer per enemy (URP `Sprite-Unlit-Default`
  material). Each frame it sets the position, plus the sprite only when the frame changes.
- **Drawing method B.** No GameObject per enemy. Each frame the crowd is copied into one structured
  `GraphicsBuffer` (16 bytes per enemy: position, size, frame + tint), then drawn with **one**
  `Graphics.RenderPrimitives` call of 6 vertices per instance. The shader
  (`Resources/Shaders/SpikeInstancedSprite.shader`, pass `Universal2D`) builds each quad from
  `SV_VertexID`/`SV_InstanceID` and reads the frame's UV rect from a second buffer.
- **Overlay.** uGUI from code, safe-area aware, scaled by height to 896.
  - Count buttons 100 / 300 / 500 / 800, method buttons A / B.
  - Stats, refreshed every 0.5 s: average fps; 1% low (the average frame time of the slowest 1% of
    frames, as fps); frame time; simulation ms; count; method; Low Power Mode; thermal state; refresh
    rate; start-up time; resolution; kills.
  - The window is the last 600 frames (10 s at 60 fps). It resets on every button press.
- **Native plugin.** `Assets/Plugins/iOS/SpikeDeviceInfo.mm` reads Low Power Mode and thermal state
  (`NSProcessInfo`) and the process start time (`sysctl`). So the overlay shows whether LPM is on, and
  **start-up = seconds from process creation to the first `Update`**.

### Editor scripts (`Assets/Editor`, menu **Spike/…**, and `-executeMethod`)

| Script | What it does |
|---|---|
| `SpikeTexturePostprocessor` | `AssetPostprocessor`. `Art/Raw/` → uncompressed, no mips, full size, editor-only input. `Resources/Generated/` → no mips, bilinear, clamp (repeat for the ground), ASTC 4×4 on iOS. |
| `AtlasBuilder` (`Spike/Build Atlases`) | Reads the raw PNGs, box-filters them on premultiplied alpha, writes `enemy_atlas.png` (1024², 80 cells of 96 px: 480 → 96) and `hero_atlas.png` (1024 × 512, 24 cells of 108 × 144 cropped from 900 px frames), and copies the ground. |
| `ProjectSetup` (`Spike/Apply Project Settings`) | Player settings, URP asset, the sprite material, the one scene and the build scene list. |
| `IosBuilder` (`Spike/Build iOS Xcode Project`) | Exports to `Builds/iOS` and writes `Builds/ios-build-report.txt`. Exits with code 1 in batch mode on failure. |
| `SpikeBatch.SetupAll` (`Spike/Setup All`) | Atlases + settings in one call. |

Art copied into `Assets/Art/Raw` (never shipped: nothing references it):
- The 4 orc walk sheets from `src/assets/enemies/orc/`.
- `Walking_000..023.png` of Medieval Knight (the Warrior's base character) from CraftPix pack 789901 in
  `~/Downloads`.
- `src/assets/stages/sunlitMeadow/ground.webp` as PNG.

### Tests

20 edit-mode NUnit tests (`Assets/Tests/EditMode`), run from the command line:

- **Grid.** Cell counts, the 256 cap, head-first linked lists, out-of-grid items, clearing between frames.
- **Separation.** Equal push between two grunts, nothing beyond personal space, mass share (grunt vs
  brute), coincident split by index, the swarmer side-step, the 1.2 × speed clamp, the 10-neighbour and
  24-candidate caps, no push outside the grid, the attack range and its hysteresis.
- **Crowd.** Spawns outside the view and ≥ 220 px away; the count stays constant over 30 s of simulation;
  facing; gem magnet and collection; the frame-stats maths.

```bash
Unity -batchmode -projectPath ~/Desktop/Projects/survivor-unity-spike -buildTarget iOS -runTests -testPlatform EditMode -testResults results.xml
```

Result: **20/20 passed**, 0.2 s of test time, about 14 s per batch run including editor start-up.

## Measurements (iPhone 13, 60 Hz; the brief said iPhone 11, the phone used is a 13)

Procedure for each cell:
1. Press the count, then the method.
2. Don't touch the screen for 15 s, so the crowd reaches its steady state and the 10 s window fills.
3. Read **FPS avg** and **1% low** from the overlay. Check that the overlay shows the expected Low Power
   state and that thermal is "nominal" or "fair".

Low Power Mode is switched in Control Center. Unplug the phone: LPM switches itself off while charging
above 80%. Launch from the home screen, not from Xcode, because the attached debugger adds overhead.

| Method | Enemies | LPM off: avg fps | LPM off: 1% low | LPM on: avg fps | LPM on: 1% low |
|---|---|---|---|---|---|
| A: SpriteRenderer | 100–500 | not measured ² | | | |
| A: SpriteRenderer | 800 | 60.0 | 57.3 ¹ | 60.0 | 55.6 ¹ |
| B: Instanced | 100–500 | not measured ² | | | |
| B: Instanced | 800 | 60.0 | 59.5 | 60.0 | 56.2 |

¹ Window not full: 1.2 s (LPM off) and 7.2 s (LPM on) instead of 10 s, so these 1% lows rest on fewer frames
and may include the switch to that mode. The averages are unaffected.
² Not measured: the heaviest count already holds the 60 fps cap in both modes, so the lighter counts can only
be the same or better.

Other readings (2026-11-10, iPhone 13, 1170 × 2532, 60 Hz, thermal nominal throughout):

| At 800 | Frame | Sim (crowd + gems) |
|---|---|---|
| A, LPM off | 16.67 ms | 0.73 ms |
| B, LPM off | 16.68 ms | 0.93 ms |
| A, LPM on | 16.68 ms | 0.75 ms |
| B, LPM on | 16.68 ms | 0.94 ms |

Frame time is the 60 Hz vsync interval in every case, so the frame finishes early and waits. These numbers
show the build is under budget, but not by how much; see "Not covered".

### Not covered

- **Headroom.** With the 60 fps cap, A and B look the same. Neither the cost of drawing nor how close each
  method is to the limit was measured. The game's enemy cap is 3,000; the spike stops at 800.
- **Older phones.** The iPhone 13 (A15) is faster than the iPhone 11 (A13) named in the brief. Older phones
  were not tested.
- **Long play.** Each reading is a 10 s window with thermal nominal. Throttling over a 15-minute run was not
  tested.

Editor reference only (MacBook, Play Mode in a 2139 × 1134 Game view; the editor caps at 60): 800 enemies ran
at 60.0 fps average with method B, and the simulation took 0.24–0.33 ms per frame at 800. This shows the
code runs. It says nothing about the phone.

## Build size, build time, start-up

| | Value |
|---|---|
| Unity → Xcode export, first (batch) | 90 s wall, 81.5 s Unity build time |
| Unity → Xcode export, incremental (batch) | 24 s wall, 15.8 s |
| Unity → Xcode export from the open editor via MCP | 2 min 31 s Unity build time |
| Exported Xcode project folder | 1.0 GB (IL2CPP C++ output and libraries) |
| Xcode Release compile, unsigned, first (`xcodebuild … CODE_SIGNING_ALLOWED=NO`) | 300 s |
| Xcode Release compile after a re-export | 43 s |
| Xcode scheme | Run uses `ReleaseForRunning` (optimised) with GPU validation on; launching from the home screen avoids both the debugger and the validation |
| `.app` size (unsigned Release, before App Store thinning) | 127 MB: UnityFramework 110 MB (about 60 MB of code, the rest unstripped symbols), Data 17 MB (7 MB IL2CPP metadata, 4 MB built-in resources; the atlases are under 2 MB) |
| Installed size on the iPhone (Settings → General → iPhone Storage) | *pending* |
| Start-up on the phone (overlay "Start-up …": process start to first frame, launched from the home screen) | 1.13 s and 0.99 s (two launches). The browser game needs 1.1–4.4 s just to start a run (feature 029 profile). |

## AI workflow: what worked and what needed the editor

| Step | How | Time | Notes |
|---|---|---|---|
| Find Unity and the iOS module | Shell: Hub editor folder, `modules.json`, `PlaybackEngines/iOSSupport` | ~1 min | Found no Xcode.app at first, only the Command Line Tools; you installed Xcode during the session. |
| Read the inventory | Shell (grep) + the game's source for the separation rules | ~10 min | The inventory gave every number needed. The exact separation loop was clearer from `crowdSeparation.rules.ts` itself. |
| Create the URP 2D project | `-createProject -cloneFromTemplate <2D URP template .tgz>` | 100 s | No editor needed. The template's URP asset is assigned per quality level, not in Graphics settings. |
| Copy and convert the art | Shell; `sips` can't read WebP, Python PIL could | ~3 min | |
| Write runtime, editor scripts, shader, tests | Text files only | ~45 min of agent time | Compiled on the first batch run with no C# errors. |
| Atlases, settings, scene | `-executeMethod Spike.EditorTools.SpikeBatch.SetupAll` | 96 s first (with the full import), 13 s after | One wrong assumption (URP asset location), found from the log, fixed in one pass. |
| Edit-mode tests | `-runTests -testPlatform EditMode` | 14 s per run | One failing test was the test's fault (one frame of overshoot); fixed. |
| iOS export | `-executeMethod …IosBuilder.Build` | 90 s / 24 s | It caught a Metal shader error the editor compile had not reported (see Problems). |
| Xcode compile check | `xcodebuild` without signing | 300 s | Proves the export links for a device before you sign it. |
| MCP bridge: install | Manifest edit + batch resolve | 140 s | Pinned tag; resolved and compiled cleanly on Unity 6.5. |
| MCP bridge: connect | **Manual:** you opened the project in the editor and clicked Start Server | your time | The new server's tools can't load into a running Claude Code session, so I called its HTTP endpoint (`127.0.0.1:8080/mcp`) with a 60-line Python client. A new session would get the tools directly. |
| MCP: read the console | `read_console` | instant | Worked. |
| MCP: Play Mode | `manage_editor play/stop` | instant | Worked, **but Play Mode only advanced while Unity was the frontmost app**: frame count stayed at 1 for minutes with Unity in the background, even with `runInBackground` on. **Manual:** you brought Unity to the front for 90 s. |
| MCP: screenshot | `manage_camera screenshot` (game view) | instant | Worked: saved PNGs to `Assets/Screenshots/`, which I read back. They showed both drawing methods correct, and one bug (UI scaled by width). |
| MCP: drive the game | `execute_code` (C# in the editor) calling `Bootstrap.SelectCount/SelectDrawer`; `refresh_unity` (recompile, 11 s); `execute_menu_item` (my menu items, including the build) | instant | Worked. A blocking call (the build) returns nothing to the client and drops the bridge's WebSocket for a while; it reconnects on its own. |

Manual editor work needed in total: open the project once, click Start Server, and keep Unity in front
while Play Mode checks run. Nothing was set in the Inspector by hand.

## Problems hit and how they were solved

1. **No Xcode at the start.** Only the Command Line Tools were installed. You installed Xcode 26.6; I used it
   through `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` without changing `xcode-select`.
2. **WebP.** `sips` can't decode the stage WebP files. Converted with Python PIL. Unity can't import WebP
   either, so the port's art build has to output PNG (or let Unity compress from PNG).
3. **URP asset location.** The template assigns the URP asset per quality level and leaves Graphics settings
   empty, so `GraphicsSettings.defaultRenderPipeline` is null. Fixed by loading the asset by path.
4. **Shader error only at build time.** `SRGBToLinear` is not declared through URP 17.5's `Core.hlsl` on Metal.
   The C# compile and edit-mode tests don't compile shaders for the target, so the first export reported
   "Succeeded, errors: 1", and method B would have drawn the error shader. Fixed with an inline sRGB → linear
   function. Lesson: after any shader change, run the iOS export and grep its log for `Shader error`; a
   "Succeeded" result alone isn't enough.
5. **Input System only.** The template sets `activeInputHandler: 1`, so the legacy `UnityEngine.Input` API
   throws. Used `EnhancedTouch` and `Mouse` from the Input System instead.
6. **Play Mode frozen in the background.** Not solved from code. `runInBackground` didn't help. Untested
   option: the editor preference *General → Interaction Mode → No Throttling*. I didn't change your editor
   preferences.
7. **UI scaled by width in the landscape Game view.** Huge buttons. Switched the CanvasScaler to match height.
   This is identical on a 9:19.5 phone.
8. **`.mcp.json` emptied.** I wrote a `.mcp.json` with the server; during the editor setup it was rewritten
   to `{"mcpServers": {}}`, probably by the package's client configuration step. I left it as it is. For a
   new session, re-add `"UnityMCP": {"type": "http", "url": "http://127.0.0.1:8080/mcp"}` or run
   `claude mcp add --transport http UnityMCP http://127.0.0.1:8080/mcp`.
9. **The bridge ships a runtime assembly.** `MCPForUnity.Runtime` (screenshot and compat helpers, no
   networking) has no platform limit, so it goes into the iOS player. Harmless here; in the real project,
   keep the bridge editor-only.
10. **Batch mode vs the open editor.** They can't run on the same project at once. Once the editor was open,
    the same editor scripts ran through MCP (`execute_menu_item`), so nothing was lost. Each phase needs one
    mode or the other.

## Recommendations for the architecture plan

- **Go native.** The spike's main question is answered: Low Power Mode no longer halves the frame rate.
  Unity is a sound engine for the rewrite.
- **Drawing method.**
  - Crowd: **B (instanced, no GameObject per enemy)**. Both methods held 60 fps at 800 on the iPhone 13, so
    at that size the choice isn't about speed. The deciders are the game's 3,000-enemy cap, an unknown
    headroom on slower phones, and that B is already built and tested here. B's cost doesn't depend on a
    GameObject or Transform per enemy, which is the cost that grows with count.
  - Gems and projectiles: the same approach if they come in hundreds.
  - SpriteRenderers for the hero, bosses and one-off sprites.
  - Accept B's costs: per-enemy effects (hit flash, freeze tint, death clip) go into the instance data and
    the shader, and draw order inside the crowd is the buffer order.
  - Before the plan locks this in, consider one more quick spike run: raise the cap to 3,000, add a
    "draw ms" readout, and check on the oldest phone you intend to support.
- **Crowd approach.** Keep the rules as plain C# over arrays (structure of arrays), a 1:1 port of the
  TypeScript rule files, with no Unity types in them so they run in edit-mode tests and match the server's
  copies. On the phone (IL2CPP), crowd + gems cost 0.73–0.94 ms per frame at 800. No ECS/DOTS. At 3,000
  that is roughly 3–3.5 ms if it scales linearly; that's fine for 60 fps, but it's the point to look at
  Burst + Jobs if profiling on an older phone shows the frame going over budget.
- **Render size.** A fixed view height of 896 game px (orthographic) worked on the iPhone 13 (1170 × 2532),
  and the field looks the same as in the browser. Recommend deciding inventory decision #10 this way.
- **Workflow.**
  - Batch mode with editor scripts, edit-mode tests from the CLI and an Xcode compile check is fast and
    reliable, with no editor needed. Make it the default loop for logic and asset setup.
  - Use the MCP bridge for visual checks (screenshots, Play Mode, console), with the editor in front. Run
    the same menu items through it when the editor is open. Pin its version and keep it editor-only.
  - Build everything from code and editor scripts, as here: no hand-set Inspector values.
- **Build size.** Turn on managed stripping, strip symbols for release, and measure the App Store
  (thinned) size before judging the 127 MB. Drop unused template packages (2D animation, PSD importer,
  sprite shape, aseprite, tilemap extras) if the port doesn't need them.

## Running it on the iPhone

Quickest path, used on 2026-11-10 (no need to open the Xcode project): add your Apple ID in Xcode
(Settings → Accounts), connect the phone, turn on Developer Mode on the phone, then:

```bash
xcodebuild -project Builds/iOS/Unity-iPhone.xcodeproj -scheme Unity-iPhone -configuration ReleaseForRunning -destination "platform=iOS,id=<device UDID>" -allowProvisioningUpdates DEVELOPMENT_TEAM=<team id> CODE_SIGN_STYLE=Automatic build
```

```bash
xcrun devicectl device install app --device <device id> <path to SurvivorSpike.app>
```

Signed build: 123 s; install: 6 s; signed `.app` 128 MB. Then trust the developer profile on the phone once
(Settings → General → VPN & Device Management). The steps through Xcode's UI, as an alternative:

1. Open `~/Desktop/Projects/survivor-unity-spike/Builds/iOS/Unity-iPhone.xcodeproj` in Xcode. If the
   spike changed since, re-export first: menu **Spike → Build iOS Xcode Project**, or in batch mode
   `-executeMethod Spike.EditorTools.IosBuilder.Build` with the editor closed.
2. Xcode → Settings → Accounts → **+** → Apple ID, and sign in.
3. Select the **Unity-iPhone** project, then the **Unity-iPhone** target → **Signing & Capabilities**:
   tick *Automatically manage signing* and set Team to *your name (Personal Team)*. If the bundle ID
   `com.shahaf.survivorspike` is taken, change it to anything unique.
4. Connect the iPhone by cable (or try pairing over Wi-Fi: Window → Devices and Simulators), unlock it and
   tap **Trust**. On the phone, turn on Settings → Privacy & Security → **Developer Mode**; it restarts.
5. Choose the iPhone as the run destination and press **⌘R**.
6. The first launch is refused: on the phone, go to Settings → General → **VPN & Device Management**,
   trust your Apple ID, then run again.
7. Measure from the home screen, not from Xcode (Xcode attaches the debugger and turns on GPU
   validation). A Personal Team build stops launching after 7 days; run it from Xcode again to renew it.
