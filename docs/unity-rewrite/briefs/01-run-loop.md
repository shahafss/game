# Brief 01: Run loop

Source: `docs/unity-rewrite/inventory/01-run-loop.md` ("01"). Only what shapes the architecture.

## Systems and ownership

- **Bridge**: a synchronous typed event bus between UI (Vue) and simulation (Phaser), and host of the single engine instance (boots once, never destroyed). `emit` runs every handler inline, in subscription order; handler exceptions reach the emitter. It caches the last loadout push for a run started later. Several ordering rules below rely on synchronous delivery.
- **RunScene**: the one gameplay scene. Builds every gameplay system, runs the fixed frame order, owns the pause-reason set, the dying phase, the victory-collect phase, the run end, the heartbeat timer and the run's loot ledger. Every run (new, restart, resume) is a full scene stop + start with fresh pools and systems. Systems report back through callbacks (loot collected, boss start, victory, kills, damage, heal, snapshot request; list in 01 "Inputs and outputs").
- **Run sync** (UI side): the client half of a server-owned run. Starts, resumes, claims loot, pings, ends, surrenders, restarts, abandons; keeps one persisted local record per device; pauses the run on connection or session loss; publishes the result-screen model. The only code that talks to the server about runs.
- **Loadout push**: sends the hero loadout to the simulation on every state change (role changes with decision #3).
- **Run randomness**: eight named sfc32 streams derived from the server's 32-hex run seed; the server re-derives and checks them. Bit-exact port required (01 F18–F23).
- **Run ledger**: whole-run record of loot granted mid-run; saved in every snapshot, seeds a resumed run.

The server owns player state and the run's existence; the simulation owns ephemeral run state; the UI holds a server-filled copy and the persisted run record.

## Data shapes

- **MidRunSnapshot** (01 D1–D3): scalars (stage, difficulty, hero position/HP/XP/level, kill gold, kills, upgrade keys, integer-ms stage time, phase with boss-arena centre, boss/spawn/event counters, pending level-up offer, weapon, ledger), **rngState** (8 × four u32), six drop/chest counters, **enemies** (≤ 2,000 nearest regular + all elites + bosses: type, x, y, hp), **loot** (≤ 500 XP gems, overflow XP folded into the last; gear with full item, stones, scrolls, spilled materials, closed chests, skill chests). Roughly 100–200 KB as JSON at worst (estimate). Built every 3 s and on every pickup.
- **ActiveRunRecordV1** (01 D4): one per device: account, run id, seed, material factor, status `running|ending`, latest snapshot, pending claims, confirmed claim keys, pending end report.
- **Run API** (01 D5): start (→ runId, seed, loadout, state, materialFactor, xpFactor), claim `{kind, index, stageTimeMs}`, ping, resume (→ seed, materialFactor only), end `{requestId, outcome, stageTimeMs, bossesKilled, killGold}`, abandon. Writes are idempotent by `requestId` or claim key.
- **The snapshot never goes to the server**: only the device holding the record can resume.

## Events across the boundary

About 49 events (01 "PhaserBridge event table").

- **UI → simulation, commands:** start run (carries seed, stage, factor, weapon, optional resume snapshot), return to lobby, surrender, pause/resume, connection lost/restored, level-up pick, close skill chest, joystick vector (continuous), use special, loadout sync; ~12 DEV debug commands used by DEV tools and E2E tests.
- **Simulation → UI, state:** heartbeat snapshot; loot collected (claims, grant, fresh snapshot); run ended (outcome, counters, death delay); throttled HUD feeds (HP and counters ≤ every 100 ms, stage clock per second, combat stats per 500 ms, XP, stats, special cooldown); level-up offer / skill chest / mega; ground tooltip in screen coordinates; run started / skills restored.
- **Simulation → UI, handshakes:** paused, resumed, input reset. Esc and Space are emitted from inside the simulation as commands.

## Ordering and timing rules

- **Frame order** (01 Behaviours 32–37, T1): input → hero move → arena constrain → enemies → bolts → abilities → projectiles → special → effects → basic attack → active skills → XP → drops → chests → tooltip → bosses → arena constrain → stage clock → stage look → hurt timers → HUD emits → death check; then enemies pushed out of obstacles after physics. Dying and victory-collect frames are reduced variants (01 35–36). Today physics/overlap damage runs in fixed 60 Hz steps before the systems; decision #2 replaces that.
- Pauses take effect at the next step; `run:paused` is emitted first.
- **Loot:** ledger first, then snapshot (already counting the pickup), then emit; the UI appends claims and persists the record **before** sending claims.
- **End:** stop the heartbeat **before** `run:ended`; the UI marks the record `ending` and persists **before** any request (a death survives a reload). No tooltip event after `run:ended`.
- **Start:** server start → persist record (awaited) → start pings → deliver latest loadout → start scene. Begin-run emit order is fixed; the first heartbeat precedes `run:started` (01 T4).
- **Heartbeat:** every 3 s of unscaled time while the run clock runs, plus right before each level-up offer and skill-chest opening; none while paused, dying or ended.
- **Server timings** (01 "Run sync timings"): ≤ 6 claims in flight; end report waits ≤ 3 s for claims, retries every 2 s inside a 15 s window; ping every 15 s (skipped only during a player pause); recovery probes 2/4/8 s then every 15 s.
- **Victory:** last boss kill → collect phase (gems give no XP, chests auto-open, drops fly in, leftovers force-credited at 2.5 s) → end.

## Pause model

A reason set `player | levelUp | skillChest | connection`: first added pauses, last removed resumes. Player pause is refused while any reason is set; player resume is refused during `connection`. Every transition resets input. Connection or session loss pauses with a Reconnecting overlay until reconnect or re-sign-in to the same account. Details: 01 Behaviours 54–62, 90–93, E12.

## Saved and synced state

- **Local:** the whole record (snapshot included) is rewritten every 3 s and on every pickup. On launch a `running` record offers Resume; an `ending` record re-sends claims and end report.
- **Server:** claims as picked up (retried until confirmed or refused), ping every 15 s, one end report, abandon on restart or account switch. The server caps the end report and re-derives drop randomness (00-index cross-area rules). Ended-elsewhere, session and account-switch paths: 01 Behaviours 88–94, E13–E16.

## Performance limits

Pools: 3,000 enemies, 6,000 gems, 3,000 projectiles (01 F8). Snapshot caps keep its size bounded, but it needs a nearest-N pick over up to 3,000 enemies plus a full local write every 3 s and on every pickup: keep that off the frame's critical path. Run start/stop must be fast (feature 029 profiling).

## Platform and input assumptions

- **Hidden browser tab** freezes the simulation without a game pause; held keys clear; pings continue; becoming visible re-sends pending work. Window focus drives today's delta clamp.
- **Browser storage** holds the run record; browser online/offline events drive connection status.
- **Input:** touch joystick overlay plus keyboard (movement, Esc = pause, Space = special; map in 06); HUD pause and special buttons. Esc on the pause screen is handled by the UI because the paused engine drops keys.
- View size follows the viewport; no device-pixel-ratio handling. The UI is a DOM layer over the canvas.

## Oddity decisions that touch this area

- **#2 One clock:** no 120-fps delta clamp (no half speed on 60 Hz); physics, overlaps and systems advance on the same step; Void Blink's slowdown ends with the Blink and hits bosses. Needs one simulation-clock design.
- **#3 Server loadout is truth:** play with the `loadout` and `xpFactor` from start, store them in the run record, reuse on resume. The live loadout push loses its in-run role (01 O5, O6, O13).
- **#4:** both Surrenders report the same outcome (`surrender`, confirm in planning). The end must carry a three-way outcome, not a victory flag.
- **#5:** the result screen shows the server's outcome.
- **#6:** enemies return to the pool only after the death clip; restore and pool-full paths must respect it.
- **#7 Resume as it was:** save at least the special skill's cooldown; planning decides on skill cooldowns, enemy transient state, projectiles, enemy re-scaling and drop scatter. Grows the snapshot and its build cost.
- **#8 Never lose owned loot:** chest gear recorded when granted, not on pickup; a kill drop never vanishes when the 60-slot ground pool is full. Changes the ledger/claim/snapshot flow.
- **#10:** full screen resolution; view size tied to screen size.
- **#11:** DEV builds keep `dev: true` and current retry rules.
- **#14:** joystick only in a run; keyboard and joystick combine; run screens close when the run ends for any reason.

## Open points for the architect

1. **Clock** (#2): one step for physics and systems; how Blink slow-motion and DEV speed scale it; which clock drives the heartbeat and victory-collect cap.
2. **Mid-run save** (#7): which transient state to add (special/skill cooldowns, enemy timers and freeze, projectiles, pending splits); a versioned format; rng states and counters stay exact. Remove the 150 ms unpaused window before a re-shown level-up offer (01 O10).
3. **Snapshot cost:** serialisation format, background-thread writes, persist frequency on mobile storage.
4. **Record storage** (file vs PlayerPrefs), atomic writes, written before claim/end requests; device key must survive restarts.
5. **Loot ownership flow** for #8 with claims and the ledger.
6. **Outcome type and result model** for #4/#5.
7. **Lifecycle:** iOS/Android backgrounding and process kill (resume from record) vs Steam focus loss/minimise. Should backgrounding raise a real player pause and stop pings, unlike today?
8. **Connection status on native** (no browser online/offline): reachability API vs failed requests plus probes.
9. **Input:** touch joystick, keyboard, likely gamepad on Steam; Esc/Space while a UI layer has focus.
10. **Scene model:** full reload per run vs resetting persistent systems, given start speed, the two lobby states (01 O14) and fields surviving restarts (01 O12).
11. **Boundary:** synchronous bus or direct calls; DEV/test command hooks for E2E automation.
12. **Shared server code:** sfc32, seed derivation and caps are byte-shared TypeScript today; the C# port needs cross-language golden tests.
