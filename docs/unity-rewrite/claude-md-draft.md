# CLAUDE.md draft for the Unity project

Status: **draft** (2026-11-11). This becomes `CLAUDE.md` at the root of the new repository (`survivor-unity`). The
commands name scripts that roadmap features F1 to F4 create; until then they are the intended interface, not working
commands. Everything below the line is the file's content.

---

# CLAUDE.md — [Game name] (Unity) Dev Guide

## Commands

All commands run from the repository root. `UNITY` is the pinned editor (see `ProjectSettings/ProjectVersion.txt`);
the scripts find it through Unity Hub.

Each command exists as a shell script (Mac, Linux) and a PowerShell script (`tools/verify.ps1` on the Windows PC).

- **Verification (must pass before a task is done):** `tools/verify`
  - Compiles, then runs edit-mode tests (rules, simulation, meta, parity, boundary, no-allocation, save round-trip), play-mode tests, and the format and analyzer check.
  - Batch mode and the open editor cannot use the project at the same time. If the editor has the project open, `tools/verify` runs the edit-mode tests through the MCP bridge and then stops: close the editor (or bring it to the front) for the play-mode part. Play Mode does not advance while Unity is in the background.
  - Play-mode tests tagged `NeedsGpu` run on the Mac, not on a headless runner.
  - Timeouts: 5 minutes for `tools/test-edit`, 15 for `tools/verify`, 30 for a build. A command that passes its timeout is a failure to report, not to retry.
- **Edit-mode tests only (fast loop):** `tools/test-edit` (optionally `tools/test-edit <filter>`)
- **Play-mode tests only:** `tools/test-play`
- **Build check (after any shader or material change, and before a milestone check):** `tools/build-check ios|android|windows`
  - Exports the target and fails on any `Shader error` in the log, even when Unity reports success. For iOS it also compiles the Xcode project without signing.
- **Builds:** `tools/build ios|android|windows|macos [--dev]`
  - `--dev` adds `DEV_TOOLS` (dev panel, performance overlay, `dev: true` runs).
  - Windows IL2CPP builds only on Windows (CI or the PC); `tools/build windows --mono` on the Mac is for a quick check and is never shipped.
- **Install on a device:** `tools/install ios|android`
- **Regenerate project assets (settings, materials, the scene, atlases):** `tools/setup` (runs the editor's `SetupAll` in batch mode)
- **Pull the rules pack from the server repository:** `tools/pull-rules-pack <commit>`
- **Pull an art drop:** `tools/pull-art-drop <folder>`
- **iOS on a device:** `tools/build ios` exports the Xcode project; `tools/install ios` signs and installs it. Both use Xcode through `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` (do not change `xcode-select`), with the team id and device id from the environment (`IOS_TEAM_ID`, `IOS_DEVICE_ID`), never from the repository. Measure from the home screen, not from Xcode.
- **Server:** lives in the `survivor-game` repository, checked out beside this one (`../survivor-game`). Server tasks follow that repo's `CLAUDE.md` and must pass `npm run verify:server` there.
- **Integration tests** (`tools/test-integration`) need that server running locally on a Postgres with `DEV_TOOLS=1`, `RATE_LIMIT_PROFILE=test`, `STARTER_WEAPONS=0` and `NODE_ENV=development` (see that repo's README, "E2E tests").
- **MCP bridge:** if the tools are missing in a new session, re-add the server: `claude mcp add --transport http UnityMCP http://127.0.0.1:8080/mcp` (the package's setup step can empty `.mcp.json`), open the editor and click Start Server.
- **Formatter and analyzers:** the tools chosen in feature F1 (the format check, the banned-API rules for `Math.Round` and culture-less number parsing and formatting). They run inside `tools/verify`; do not run a different formatter.
- **CI:** pull requests run verification, an Android build and the shader check; the main branch and a nightly job build all three targets. Merge only when CI is green.

Rules for running commands:

- Every Unity batch command has a timeout. Never start a command that does not exit.
- Never set values in the Inspector, and never edit a scene, prefab or asset by hand. Change the editor script or the text file that produces it, then run `tools/setup`.

## Spec Kit

- Features are built with GitHub Spec Kit (`.specify/`, skills `/speckit-*`). The constitution at `.specify/memory/constitution.md` overrides this file where they conflict.
- Feature artifacts live in `specs/<NNN-feature>/`; the current feature is recorded in `.specify/feature.json`.
- The design reference is `docs/architecture.md` (the approved copy of the rewrite's architecture plan) and the order of work is `docs/roadmap.md`.
- What the Phaser game does is described by the inventory in the sibling repository: `../survivor-game/docs/unity-rewrite/inventory/` (start at `00-index.md`; `12-changes-since-inventory.md` lists what changed since). Its source is under `../survivor-game/src` and `../survivor-game/server`. Read it; never edit it from a task in this repository.
- The product north star is `../survivor-game/docs/vision.md`.
- Every intended difference from the browser game goes in `Deltas.md` at the repository root.

## Project Structure

- `Assets/Game/Rules` — pure C#. Rules and tables that must match the server. Data comes from `Assets/Data/RulesPack`; never edit a table here.
- `Assets/Game/Data` — pure C#. Reads the rules pack's JSON into the `Rules` tables.
- `Assets/Game/Sim` — pure C#. The run: state arrays and the systems that step them at a fixed 60 Hz.
- `Assets/Game/Contracts` — pure C#. Commands, events, `HudState`, service interfaces.
- `Assets/Game/Meta` — pure C#. Accounts, the player-state copy, lobby actions, run sync.
- `Assets/Game/Net`, `Platform` — Unity. HTTP and JSON; secure storage, lifecycle, stores, Steam.
- `Assets/Game/View` — Unity. Draws the run from simulation state. Never changes it.
- `Assets/Game/UI` — Unity. UI Toolkit screens and the HUD (UXML, USS, presenters).
- `Assets/Game/App` — Unity. `Bootstrap`, wiring, the run host (the frame loop).
- `Assets/Game/Dev` — dev panel and performance overlay, compiled only with `DEV_TOOLS`.
- `Assets/Editor` — setup, builders, the atlas builder, importers, checks.
- `Assets/Tests/EditMode`, `Assets/Tests/PlayMode`.

## Core Rules

1. **Assembly boundaries.** Follow the reference table in the constitution (principle I). Pure assemblies use no Unity types. The UI never references the simulation or the view; they talk through `Game.Contracts`.
2. **State ownership.** The server owns player state; `Game.Meta` holds a copy filled from server answers; the simulation owns only the run.
3. **Same rules as the server.** Port logic with golden vectors; take data from the rules pack; use `JsMath.Round`, never `Math.Round`, in rules; use the invariant culture for every parse and stored format. Record every intended difference from the browser game in `Deltas.md`.
4. **One clock.** Everything in a run advances in `Sim.Step`. No `Update` methods, coroutines, tweens or timers that change gameplay state.
5. **No allocation in a run.** Fixed pools, arrays allocated at boot, structs for records. No LINQ, closures, boxing or string building in simulation or view code that runs per step or per frame. The HUD updates at most 10 times a second with cached strings.6. **Every input, both layouts.** Each screen and action works with touch, keyboard and mouse, and a controller, in portrait and in landscape.
7. **Text and tokens.** Player-facing strings come from the text table; colours, sizes and spacing come from USS variables.
8. **The save follows the state.** A task that adds simulation state adds it to that system's save section, bumps the section's version with a migration, and extends the round-trip test.
9. **No secrets.** Signing keys, store API keys and team ids come from the environment or CI secrets, never from the repository; agents do not handle real keys.

## Code Style

- C# with nullable enabled and warnings as errors. Four-space indentation. English comments only.
- No `dynamic`, no reflection in runtime code, no `object` payloads.
- `readonly` by default. Meaningful names: `projectile`, not `p`; `enemyIndex`, not `e`. Loop indexes over arrays may be `i` and `j`.
- One type per file; the file is named after the type.

## Working with the editor

- Default loop: batch mode. Edit text, run `tools/test-edit`, then `tools/verify`.
- Visual checks: open the editor, start the MCP bridge, keep Unity in front while Play Mode runs (it does not advance in the background), take screenshots through the bridge and read them.
- The bridge and batch mode cannot both use the project. Close the editor before batch commands, or let `tools/verify` route through the bridge.
- After a blocking call through the bridge (a build), expect the connection to drop and reconnect.
