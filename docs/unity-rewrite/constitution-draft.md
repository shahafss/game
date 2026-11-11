# Constitution draft for the Unity project

Status: **draft** (2026-11-11), revised after review 1. To be ratified with `/speckit-constitution` in the new
repository (`survivor-unity`) during the bootstrap step. It follows this repo's `.specify/memory/constitution.md`
(version 2.2.0) principle by principle, adapted to C# and Unity and widened from "phone browser" to iPhone, Android
and Steam. Rules that do not depend on the engine are carried over word for word, because agents working in the new
repository will not read this repository's file. Section numbers in brackets point to `architecture.md`.

---

# [Game name] Unity Constitution

## Core Principles

### I. Layered Boundaries (NON-NEGOTIABLE)

- The code is split into assemblies with a fixed reference table [1.3]. A reference that is not in the table MUST NOT be added.
- `Game.Rules`, `Game.Data`, `Game.Sim`, `Game.Contracts` and `Game.Meta` MUST NOT reference any Unity assembly (`noEngineReferences: true`). They do no I/O and read no wall clock except through an injected interface.
- The simulation and the UI talk only through the typed channels in `Game.Contracts`: commands in, events out, `HudState` [7.1]. The UI MUST NOT reference `Game.Sim` or `Game.View`. The simulation MUST NOT call the UI, the network or storage.
- The view reads simulation state through the read-only interface and MUST NOT change it.
- Only `Game.App` wires things together. Platform-specific code lives only in `Game.Platform`, in UI layout classes, and in quality settings [1.5]. Rules and simulation code MUST NOT branch on the platform.
- The boundary test (`Boundary.Tests`) MUST pass; it is part of the verification command.

Rationale: in the browser project the bridge rule held only through reviews. Here the compiler and one test hold it,
and the pure assemblies are what make fast tests, parity with the server, and a later server-run simulation possible.

### II. Server-Owned Player State

- The game requires a connection. The server is the only source of truth for player state: currencies, inventory, gear, upgrades and enhancements, hero levels and XP, skill trees, unlocked stages, and leaderboard scores.
- The client changes player state only by sending actions (for example "upgrade item X", "equip Y", "run finished with this result"). The server validates each action against the current state (ownership, costs, limits) and applies it or refuses it; the response carries the resulting state. The client MUST NOT send player state for the server to store as given (no whole-save upload).
- Random outcomes that change player state (drops, upgrade success, enhancement rolls) MUST be decided on the server.
- The server starts every rewarded run (stage, difficulty, hero, loadout, random seed) and grants its rewards from the reported result, within limits it computes from the stage, the time played and the drop tables. A result outside those limits is refused.
- `Game.Meta` (`PlayerStateStore`) holds the client's copy of player state, filled from server responses, and applies only a newer version. The simulation owns ephemeral run state and reports outcomes through events. The simulation MUST NOT write progress, and only `Game.Meta` talks to the server.
- A run is played with the loadout and `xpFactor` the server returned at start, saved with the run.
- Local storage on the device holds only settings, auth state, the device key, and what is needed to resume a run in progress. It is never trusted by the server and never a source of progress.
- Tokens and the device key go in the platform's secure storage. The device key and the run record MUST NOT be backed up or synced by any platform service (iCloud, Android backup, Steam Cloud).
- Without a connection the game says a connection is required. A solo run in progress pauses until the connection returns; nothing earned offline counts.
- Account credentials and auth state are not game progress: they MUST stay out of player state.

Rationale: paid currency, trading and leaderboards make cheating hurt other players. Only state the server owns and
checks can be trusted, and players' progress is still the product: losing or duplicating it is the worst possible bug.

### III. Test-First and Regression Safety (NON-NEGOTIABLE)

- Every behaviour change starts with a test that fails for the right reason: edit-mode tests for rules, the simulation and the meta layer; play-mode tests for seams (view, UI, input, lifecycle); integration tests against a local server for the server contract.
- A task is done only when the verification gate passes: `tools/verify` [10.2]. A task that touches a shader or material MUST also pass `tools/build-check` for every target [10.4]. A task that changes anything in the server repository MUST also pass `npm run verify:server` there.
- Tests MUST NOT be weakened, skipped, or deleted to make a change pass. A test that encodes outdated behaviour is updated in the same task that changes the behaviour, with the reason stated.
- Bug fixes include a regression test that reproduces the bug.
- Every simulation feature extends the save and load round-trip test [4.8].
- A flaky test is reported at once and split off; it is not retried into passing.

Rationale: the project has a history of fixes in one system breaking another.

### IV. Same Rules as the Server

- Data tables are maintained in TypeScript in the server repository and reach Unity only through the rules pack [2.2]. A table MUST NOT be edited or duplicated by hand in C#.
- Rule logic ported to C# MUST have golden vectors generated from the TypeScript code, and `Parity.Tests` MUST pass. A port MUST record the `logicHash` it was made against.
- Numbers follow the port rules [2.3]: `double` in rules, `JsMath.Round`, exact sfc32, ordered arrays where order matters. `System.Math.Round` and iteration over unordered collections are banned in `Game.Rules`.
- Randomness that affects a server-started run's result MUST come from the seed the server provided, through the named streams, in the recorded draw order. Cosmetic randomness MUST use a separate, unseeded source.
- Every intended difference from the browser game, in rules or in presentation, is recorded in `Deltas.md` with its decision and its tests [2.6]. An unrecorded difference is a bug.

Rationale: the server re-derives loot and checks limits from the same rules. A silent difference shows up only as
refused claims.

### V. C# House Style

- Nullable reference types on; warnings are errors in `Game.*` assemblies.
- No `dynamic`, no `object`-typed payloads, no reflection in runtime code (IL2CPP strips it). **One exception:** the Newtonsoft JSON library, used only in `Game.Net` and `Game.Data` with explicit DTO and table classes, a `link.xml`, and a round-trip test of every such class in an IL2CPP player build.
- **Culture:** every parse, every stored or sent format, and the save use the invariant culture. Numbers shown to the player go through the one UI formatter. Culture-less `Parse` and `ToString` on numbers are banned in `Game.*` by an analyzer.
- `readonly` and immutability by default; `struct` for simulation records and for commands and events.
- Meaningful names. No single-letter names except loop indexes over arrays (`i`, `j`).
- English comments only. Four-space indentation, the standard C# brace style, one type per file. The formatter and analyzers decide; their check is part of verification.
- Every event subscription has a matching unsubscription, owned by the same class, and handlers are idempotent.
- No hand-set Inspector values, no prefabs or scenes edited by hand. Assets are produced by editor scripts and text files [1.1].
- UI is UXML and USS with tokens as style variables; no inline style values where a token exists.

Rationale: one consistent style keeps human and agent contributions interchangeable.

### VI. Performance on Every Target

- The simulation and the view allocate nothing per step or per frame during a run. The no-allocation test enforces it for the simulation and for the view's batch fill.
- The HUD allocates nothing on frames without a HUD update, updates at most 10 times a second, and uses cached strings for the timer and counters. Its allocation is measured with the profiler at each milestone check. Incremental garbage collection is on.
- Every entity, projectile and effect comes from a fixed-size pool allocated at boot [4.3]. A full pool skips a picture, never a gameplay effect, except where a spec says otherwise.
- Targets [11.1]: 60 fps at 3,000 enemies on the iPhone 11, Low Power Mode included; the frame budget table [11.2] is the reference for each system. A feature that adds per-step work states its cost against that table.
- The enemy cap is 3,000 on every device and is not a quality option.
- No GameObject per crowd entity. No per-object materials. No engine physics.
- Start-up and run start and stop budgets [11.1] are checked at each milestone.
- Sizes: atlas and texture-memory budgets [9] and download-size targets [11.5] are enforced by the build.

Rationale: the target is a five-year-old phone running thousands of entities at 60 fps without overheating.

### VII. Every Screen on Every Input

- Every screen and every in-run action MUST work with touch, with keyboard and mouse, and with a controller [5, 6.3]. A feature's spec lists all three for each interaction. An exception needs the user's approval and is recorded in the architecture's decisions log.
- Every screen has a portrait and a landscape layout and switches between them while running, respects safe areas, has a defined focus order and a "back" action, and keeps touch targets at least 44 virtual px and text at least 11 (portrait) or 12 (landscape) virtual px.
- Player-facing text comes from the text table.
- Motion respects the reduced-motion setting.

Rationale: the browser game was designed for a portrait phone. The Unity game ships on phones and on Steam, and
"it works on my phone" is no longer enough.

### VIII. Simplicity and Small Systems

- The simplest design that meets the spec. No new package, service, dependency or abstraction without a stated need in the plan.
- No ECS, Burst, Jobs, Addressables or third-party frameworks unless a measurement or a spec requires it and the plan records why.
- Debug and dev-only UI, cheats, test hooks and verbose logging are compiled only with `DEV_TOOLS` and MUST NOT be in a release build (a build check enforces it). Each feature adds the dev commands and overlay readouts for what it builds.
- The MCP bridge is editor-only and MUST NOT be in any player build.
- Dead code, unused events and unused config fields are removed rather than left in place. Dead code from the browser game (listed in the inventory) is not ported.

Rationale: a solo project stays maintainable only if every file earns its place.

### IX. Server and Account Security

- No secrets or real credentials in the repository, in test fixtures, or in agent actions. This includes signing keys and certificates, App Store Connect and Google Play API keys, Steamworks credentials, and upload keystores: they live only in CI secrets or on the user's machines, and agents never create external accounts or handle real keys.
- On the client: tokens and the device key only in secure storage; HTTPS only; logs, analytics events and crash reports MUST NOT contain passwords, tokens or email addresses.
- The server's rules stay as they are in the server repository's constitution: memory-hard password hashing; tokens stored only as hashes; no account enumeration; every state-changing action atomic and safe to retry; every client-facing action rate-limited per account; admin actions authenticated and recorded.

Rationale: player accounts are stored personal data, and server-owned state makes every endpoint a target.

### X. Fair Economy

- Nothing in the game can be cashed out: premium currency, items and other currencies MUST NOT be convertible to real money or to anything outside the game.
- Every currency and item change MUST happen on the server and be recorded in an append-only ledger (account, change, reason, related action, time). Balances must be explainable from it.
- Real-money purchases MUST be credited only after the server verifies the payment with the store or payment provider (Apple, Google, Steam).
- Real money and premium currency MUST NOT buy: combat power that counts in competition (leaderboards, events, PvP); upgrade or enhancement odds or protection; upgrade materials; or diamonds or gold from the game.
- The same limits apply to anything granted for watching an advertisement.
- The odds of every random outcome the player spends currency or materials on (upgrades, enhancements, any random item) MUST be shown before the player commits.
- The game MUST NOT add daily login rewards, energy or stamina systems, or a battle pass. Timed events are allowed.
- Leaderboards and competitive rewards MUST rank only runs that the server started and checked.

Rationale: the game is meant to be fair and not pay-to-win; once players trade and spend real money, one unchecked
path breaks trust in the whole economy.

### XI. Server-Run Multiplayer and Portable Run Logic

- Real-time multiplayer (co-op and PvP) MUST be simulated on the server. No player's device may host a match or decide its outcome.
- New gameplay rules (damage, targeting, scoring, drop and upgrade rules) MUST be written as pure logic in `Game.Rules` or `Game.Sim`, with Unity only drawing and feeding input, so the rules can later run on a server.
- The simulation is not assumed to be bit-identical across devices [8.4]. Anything that would rely on that (a replay check) states how it tolerates differences.

Rationale: co-op and PvP are planned; a device-hosted design would have to be rewritten for PvP.

## Technology and Platform Constraints

- Unity 6 (pinned editor version), URP 2D renderer, IL2CPP release builds, Input System, UI Toolkit, Unity Test Framework.
- Targets: iOS (iPhone 11 and newer), Android (mid-range 2020 and newer, Vulkan with an OpenGL ES fallback), Windows through Steam, Steam Deck through the Windows build. macOS builds for local testing.
- One scene, one `Bootstrap` object, one fixed update order. Lobby and run are states.
- The client requires a connection to the server; there is no offline mode.
- Third-party code: MCP for Unity (editor only, pinned), Newtonsoft JSON, Steamworks.NET (Steam build only). Anything else needs the user's approval.
- The server (NestJS, in the `survivor-game` repository) is unchanged except through its own work items.

## Development Workflow and Quality Gates

- Features follow Spec Kit with the same phases, agents and gates as the browser project: specify → (clarify) → plan → tasks → analyze → plan review → implement → change review → converge, with the user's approval after the spec, after the plan review, and at the end.
- The planner writes specs, plans and tasks; the `implementer` writes code and tests for the task ids it is given; the `plan-reviewer` and `reviewer` review read-only against this constitution.
- Critical review findings block progress. Two failed fix rounds go to the user. Spec ambiguities are escalated, not guessed.
- Each milestone ends with a check against the Phaser game using the inventory and the delta log [10.5].
- Batch mode is the default for builds and tests. The editor with the MCP bridge is used for visual checks, with the editor in front.
- The user commits after testing. Agents do not change git state.

## Governance

- This constitution supersedes `CLAUDE.md` and plan documents where they conflict. `CLAUDE.md` holds commands and day-to-day guidance.
- `docs/vision.md` in the `survivor-game` repository is the product north star: features are scoped from it, and a feature that changes one of its decisions updates it. This constitution wins where they conflict.
- `docs/architecture.md` (the approved copy of the rewrite's architecture plan) is the design reference. A feature that changes one of its decisions updates it and its decisions log.
- Every plan's Constitution Check and every review verify compliance with each principle; deviations are recorded with a justification.
- Amendments use `/speckit-constitution`, include a Sync Impact Report, and bump the version: MAJOR for removed or redefined principles, MINOR for new principles or materially expanded guidance, PATCH for clarifications.

**Version**: 0.2.0 (draft) | **Ratified**: — | **Last Amended**: 2026-11-11

---

## How this maps to the current constitution

| Current principle | Here | Change |
|---|---|---|
| I Bridge-only boundary | I | The one bridge becomes an assembly table and typed channels, enforced by the compiler and a test. |
| II Server-owned player state | II | Carried over word for word, with Vue and Phaser replaced by `Game.Meta` and the simulation. The transition clause about old local saves is dropped (that feature shipped). Added: the server's loadout rule (oddity decision #3), secure storage, no backup or sync. |
| III Test-first | III | Carried over word for word, with Vitest and Cypress replaced by edit-mode, play-mode and integration tests. Added: shader build checks, the save round-trip rule, the flaky-test rule. |
| IV Strict TypeScript and house style | V | Rewritten for C#. The TSX, Emotion and Vue rules are dropped. Added: the culture rule and the one reflection exception. |
| V Mobile-first performance | VI and VII | Zero allocation and fixed pools stay; the chunked-growth exception is dropped (arrays need no building); `translate3d` is dropped; the subscribe-and-clean-up rule moves to V. "Portrait and touch first" becomes "every screen on every input" (VII). |
| VI Simplicity | VIII | Carried over; DEV gating moves to a scripting define; the "`RunScene` orchestrates" line becomes the assembly layout of I. |
| VII Server and account security | IX | The secrets rule is carried over word for word and extended to signing and store keys. Client rules added. The server-side rules are summarised here and stay in force in the server repository. |
| VIII Fair economy | X | Carried over word for word. Added: the three stores by name, and the same limits for ad rewards. |
| IX Server-run multiplayer and portable logic | XI | Carried over; "no Phaser dependency" becomes "pure C# assemblies". Added: no assumption of bit-identical simulation. |
| — | IV | New: the rules must match the TypeScript server. |
| Governance: `docs/vision.md` as north star | Governance | Carried over. |
