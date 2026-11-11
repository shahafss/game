# Brief 11: Settled decisions (features 001–031)

Source: `inventory/11-settled-decisions.md`. Most of its 324 entries are design values the port copies as they are. This brief keeps only what shapes architecture or the order of work.

## Organisation

- **Behaviours**: 324 numbered entries, one `###` section per feature, each with a value, a spec source, a code location and a status.
- **Other sections**: reversals, formulas, data tables, timings, edge cases, 17 oddities.

| Group | Features | Entries | Live |
|---|---|---|---|
| Run loop and skills | 001, 027, 028 | 48 | 47 |
| State, server, auth, admin, run start | 002, 004–007, 024, 029 | 59 | 56 |
| Progression, items, economy | 003, 008–012, 014, 026, 031 | 87 | 75 |
| Stages, enemies, balance | 013, 015, 016 | 65 | 60 |
| Art, visuals, card look | 017–023, 025, 030 | 65 | 63 |

## Architectural rules (live)

**Ownership and server**
- Always online with an automatic guest; a solo run pauses offline (#50, #51).
- The engine never writes progress: one meta-side module (#26). Gear changes only in the lobby; run-granted items are locked on every device (#25, #58).
- One active device per run via a per-install key, never used as identity (#53, #64).
- Only a newer server state version is applied (#56).
- Chest contents are granted at open; the spill is display only (#67, #127).
- One shared rule decides equipping on server and client (#317), as with limits, drops and RNG.
- Drop odds never depend on owned gear (#122). Start is never sent twice (#297). End reports retry in the background (#54, #55).

**Pools and performance**
- Pools grow in fixed chunks up to fixed caps, and the frames between growth steps allocate nothing (#296).
- Enemy cap 3,000 on every device; no enemy is skipped, it waits for room (#116, #160). Separation checks at most 10 neighbours (#158).
- A full pool skips the visual, never the gameplay effect (#161, #184, #213, #266).
- HUD counters update at most 10 times a second; the HUD keeps no timer of its own (#3, #165).
- **Targets:** 60 fps at the cap on the user's phone (#160). Lobby within 0.5 s of Return to Camp; first fight frame within 0.5 s (#300). The loot aura may cost about 10 fps (#245; revisit).
- Hero art budget: 1 MB (#205). CraftPix packs stay out of the repo; only baked output is committed (vision).
- Every run starts on a clean battlefield (#301).

**Hits and clocks**
- Art size equals hit size; the arrow hitbox is the drawn arrow (#210, #292).
- Four clocks are decided: play time, frozen on pause (#2, #6); real time under slow-motion (#270); game time at 0.2× during Blink aim (#267); stage time, stopped in boss fights, pause, level-up and disconnects (#143).

**Data and dev tools**
- Tuning lives in `src/data/*.config.ts` and logic in `*.rules.ts`; the big tables convert directly (Data section).
- Test hooks and grant UI exist in DEV builds only (#12, #13). DEV runs skip anti-cheat caps; kept (00-index #11).
- Admins are a server-environment allowlist. The admin panel is a hidden screen in the production client (#229, #230).

**Security, migrations, minimums**
- Security is server-side and unchanged (#42–#48: rate limits, rotating refresh tokens that tolerate concurrent refreshes). The client refreshes once before ending a session (#61).
- No migrations: pre-031 gear stays as it is (#320), and data may be wiped until beta.
- Phone minimums: 7 slots on 390×844 (#77), 44 px targets (#172, #313), cards 96×200 px at 360 px wide (#309). Reduced motion (#305) is the only accessibility rule on record.

## Platform assumptions to revisit

- **Portrait phone sizes** (#77, #172, #309) are the only layout targets; there is no PC or landscape layout.
- **Tooltips are mouse-only, with none on touch** (#239; tap tooltips were reversed). No answer yet for gamepad or Steam Deck.
- **Input (#141):**
  - Keep the movement-key reset on focus loss.
  - The `contextmenu` suppression: **drop in Unity**.
  - Keyboard and joystick combine, and the joystick works only in a run (00-index #14).
- **Page hide, close and focus triggers** (#38, #46, #63, #65) map to app pause, focus and quit events.
- **Drop in Unity:** the CORS preflight cache (#299), WebP art (#205; restate as a texture budget), the `fps.target` clamp, the two-tabs case (#48), and the one-time notices (#68, #105).
- **Infra 002** covers web and server only; Unity CI is new.

## Product direction

- **Paid gems**: planned. Purchases are verified by the server with App Store, Google Play and Steam.
- **Leaderboards**: per stage, server-started runs only. Plausibility checks for now. A later server replay of seed plus inputs needs a deterministic, input-recording run.
- **Scale**: about 100 players and $60–80 a month; cost doesn't limit the architecture.
- **Co-op and PvP**: planned, server-simulated.
- **Graphics setting and MU-style glow**: backlog. The glow is built in code from the item art; low keeps the outline, the only part that exists today (#87–#89).
- **Enemy types**: 5 shipped; 5 more plus focus targeting are on hold, so the type system stays open.
- **Combat balance and boss 2/3 fights (#188)**: backlog tuning, not architecture.

## Reversals (55)

- **The pattern:** economy systems rebuilt (set bonus, synergies, scrolls, chests), waves replaced by a timer, balance refits, offline replaced by always online, play-test art tweaks.
- **Traps when copying an old spec:**
  - Anything "wave" is dead.
  - Gear is class-locked with no synergies; the sword reaches 90 px, not 140 or 182.
  - Obstacles don't block projectiles (#222).
  - No touch tooltips.
  - Storm arrows start from the orbiting bow.
  - The enemy HP multiplier is 19.45, and 016's HP table is stale (oddity 8).
  - 013's rarity entry stages live on only as enemy-HP tiers (#258).
- **Don't port the dead code:** the hold rule and the widening orbit (oddities 5 and 6). Where a spec and the code disagree, the code wins.

## Constitution principles

| Principle | Verdict |
|---|---|
| I Bridge boundary | **Adapt.** One typed UI↔gameplay seam enforced by asmdef references. Pure rules assemblies with no UnityEngine. `sync-shared` can't cross into C#. |
| II Server-owned state | **As is.** Drop the `SaveFileV1` transition clause; tokens go into per-platform secure storage. |
| III Test-first | **Adapt.** Unity Test Framework (EditMode for rules, PlayMode for seams). The gate is the target builds plus tests; the server gate is unchanged. |
| IV Strict TS and style | **Adapt to C#.** Nullable on, no `dynamic` or `object` payloads, readonly by default, analyzers. The TSX, Emotion and Vue rules drop. |
| V Mobile-first performance | **Adapt.** Zero GC per frame, and the bounded pool growth stays. `translate3d` drops. Widen "portrait and touch first" to PC. |
| VI Simplicity | **As is.** DEV gating moves to Development Build or defines. |
| VII Security | **As is**, plus client token storage. |
| VIII Fair economy | **As is**, with three stores to verify. |
| IX Server MP and portable logic | **As is.** "Portable" means pure C#, but the server is TypeScript. |
| Tech constraints | **Browser-specific, drop** (keep the server line). |
| Workflow and governance | **As is.** |

## Oddity decisions this file feeds

- **#1 DEF** (oddities 1 and 12): DEF must reduce the damage the hero takes, by a formula still to design. Plan one shared mitigation step on every damage path, then re-fit the balance.
- **#9** (oddity 16): kill drops stay class-blind on purpose, so players farm gear for their other heroes.
- **#16 licences** (oddity 9): don't import the `dex_*` weapons or Lior's daggers until cleared. Plan placeholder, swappable art references.
- **#17 tuning** (oddities 2, 14 and 17): port today's slash, boss and bow values in data, then re-check them in Unity play-tests.
- **#2 clocks**: one step for physics and the other systems, and Blink slows bosses too. This shapes the clock set above.
- **Not in the index:** the 007 known issue (oddity 3) needs a fix-or-keep decision. Two fps checks were never measured (oddity 10), so Unity needs its own performance tests.

## Open points for the architect

1. **Same rules in C# and TS.** How equipping, run limits, drop tables, sfc32 and catalog key order stay identical between the C# client and the TS server: generate both from shared data, or port by hand with cross-language golden tests. The answer also decides whether server replay and co-op can reuse C# logic.
2. **Clock model**, including what tweens and scenery follow.
3. **PC layout**: window, landscape and UI scale. The minimum sizes cover phones only. With the view tied to the screen (00-index #10), a widescreen PC sees far more of the field, which matters for leaderboard fairness.
4. **Input per platform**: hover and touch tooltips, gamepad and Steam Deck, rebinding.
5. **Targets beyond the phone**: PC and Android fps, the graphics setting, and download and texture budgets per platform.
6. **Identity**: secure token storage, a device key that survives restarts, and Steam sign-in versus a guest on PC.
7. **Purchases**: IAP on three stores, verified by the server.
8. **App lifecycle**: which events replace page hide and focus, and whether a PC window losing focus pauses the run.
9. **Release builds**: the admin screen ships behind the allowlist; DEV tools are stripped.
10. **Resume scope** (00-index #7): what the snapshot holds beyond the 2,000-enemy limit.
11. **Unity CI** for three targets, and its time budget.
