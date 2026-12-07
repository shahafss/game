# Brief 09: State and persistence

Source: `inventory/09-state-persistence.md`; section names below refer to it.

## Ownership map

| Tier | What |
|---|---|
| **Server owns** | Gold, diamonds, 6 materials, inventory, per-hero equipment, selected hero/stage/difficulty, hero progression, passive trees, unlocked stages, best time, `hasProgress`, active-run reference (`runId`, `sameDevice`, `lockedItemIds`). No progress is saved on the device. |
| **Client copy** | One in-memory copy (`useGameState`), written **only** from server answers. Exception: a loot claim's grant is merged in until the next server state replaces it. |
| **Local, persisted** | Auth record, tokens, pending logouts, device key, active-run record (with the mid-run snapshot). |
| **Local, memory only** | Connection status, in-run / connection-lost / session-ended flags, lobby tab, admin draft, joystick, browsed hero. |
| **Ephemeral run state** | Everything inside a run; owned by the engine, reported out as snapshots and an outcome. |

**The 23 composables by role:**
- **State holder:** `useGameState`. Everything depends on it.
- **Action senders:** `usePlayerActions` plus wrappers adding local pre-checks/previews (`useUpgrade`, `useEnhancement`, `usePassiveSkillTree`, `useStageManager`, `useEquipWithTransfer`). Wrappers → actions → server → state copy.
- **Sync loops:** `useRunSync` (run record, claims, ping, end, resume, abandon), `useGameplaySync` (pushes the loadout to the engine on every state change), `useLobbyRefresh`, `useConnection`, `useHealthProbeLoop`. `useRunSync` depends on state, connection, auth and run session.
- **Session singletons:** `useAuth` (an account change clears the state and refetches), `useRunSession`, `useAdmin`.
- **Derivations/UI helpers:** `useCharacterStats`, `useInventory`, `useEquippedWeapon`, `useHeroArt`, `useJoystick`, `useBridge`, `useDevTools` (DEV).

**Rules worth keeping** (sections "useGameState" and "usePlayerActions"):
- **Version gate:** a state applies only if its `version` is higher than the last applied, so arrival order doesn't matter. An account change resets the gate and bumps an epoch; late answers from an old epoch are dropped everywhere.
- **Lobby writes:** `POST /player/actions { requestId, action }`, idempotent by request id (resent once after a network failure). Equip/unequip are optimistic with rollback. Selections are last-intent-wins per field. Upgrade/dismantle/enhance/reset/rank-up wait for the server and are single-flight.
- **View-only lobby:** while another device has an active run, the lobby is read-only.

## Storage

**Today:** `@capacitor/preferences` (async; on the web it is `localStorage`), with a raw `localStorage` fallback. Values are JSON strings, and an unparseable value reads as null. Because writes are async, run-record writes go through one ordered promise chain. Storage errors are swallowed and never block launch. The auth record is read-modify-write with no lock. Cross-tab token refresh uses a Web Lock, which has no native equivalent and isn't needed.

| Key | Holds | Size | Written / read | Native? |
|---|---|---|---|---|
| `auth.v1` | Cached account, guest-reminder flag, session-ended reason | < 1 KB | On session change and account refresh; read at launch | Yes |
| `tokens.v1` | Access token + expiry, refresh token, accountId | < 2 KB | At sign-in and each refresh; read on **every** authed request | Yes, **secret** |
| `pending-logout.v1` | Refresh tokens whose logout failed | tiny | Taken at launch and on reconnect | Yes, **secret** |
| `device.v1` | UUID v4 device key, once per install | tiny | Never deleted | Yes; **must survive restarts** (a changed key counts as another device and blocks the player's own run) |
| `active-run.v1` | Active-run record + snapshot | Large: up to 2000 enemies + 500 gems + loot (hundreds of KB of JSON) | On every change: start, every heartbeat (~3 s), every pickup report, end | Yes |
| `save.v1`, `hero` | Legacy keys from before feature 007, only deleted | — | — | No |

## Shapes

**Player state** (section "PlayerStateDto"): currencies, materials (non-zero only), best time, the three selections, unlocked stages, per-hero progression and skill trees, inventory items (id, baseId, slot, rarity, level 0..15, baseStats, investedDiamonds, options), per-hero equipment, `activeRunRef`, `hasProgress`, and a monotonic `version`. No client migrations; data may be wiped until beta.

**Active-run record:** `version: 1`, `accountId` (a record from another account is deleted), `runId`, `seed`, `materialFactor`, `status` (`running` | `ending`; `ending` is only re-sent, never offered for resume), `snapshot` (null until the first heartbeat, so it can't be resumed), `pendingClaims`, `confirmedClaimKeys` (so nothing is granted twice after a reload), `pendingEnd` (end report with a fixed `requestId`). Any invalid field deletes the whole record, with **no migration**. Optional fields added later read as defaults.

**Mid-run snapshot** (section "MidRunSnapshot"):
- **Saved:**
  - Run progress: stage, difficulty, times, hero position/HP/XP/level, kill gold, chosen card keys, pending level-up choices, phase (boss fight + arena centre), boss/kill/event/spawn counters.
  - Enemies: type, elite flag, position, HP, XP/gold value. At most 2000 regular enemies (nearest first); elites and bosses are always saved.
  - Ground loot: XP gems (at most 500, extra XP summed into the last), gear, chests, stones, scrolls, spilled materials, skill chests.
  - Every named RNG stream's state, the next drop/chest indices, the equipped weapon and the collected-loot ledger.
- **Not saved:**
  - The special skill cooldown: a resume always gives it ready.
  - In-run skill cooldowns and active effects.
  - Projectiles in flight and pending splitter splits.
  - Enemy transient state: freeze, attack cycle, charge, bomber/shaman timers, shield facing, knockback, first-hit stamps.
  - Enemy spawn-time scaling: restored enemies are re-scaled to the save time.
  - Exact drop positions: restore re-scatters them by ±12 px.
  - Hero stats and effects: taken from the current lobby loadout.
- Loot entries, the collected loot, the weapon and the difficulty value are not validated on load.

## Snapshot location and resume

- **Stored locally only.** The server keeps the run (seed, material factor, claims; it expires after 24 h without activity) but **no snapshot**. It is written on every heartbeat (3 s real time, plus at start, on level-up offers and on skill-chest upgrades) and on every pickup report.
- **Resume:** at launch, once auth and state are ready, a `running` record with a snapshot becomes the offer. Continue → `POST /runs/:id/resume` → `{ runId, seed, materialFactor }` (no player state, no loadout). `RUN_NOT_RESUMABLE` deletes the record. Another device's run shows only through `activeRunRef` (view-only + Abandon). Cross-device resume doesn't exist.
- **Write before send:** claims and snapshot are persisted before claim requests leave; `ending` + `pendingEnd` are persisted before the end request.

## Sync loops and ordering

- Heartbeat (engine → app, 3 s): saves the record locally only.
- Ping `POST /runs/:id/ping` every 15 s (skipped while paused, while one is in flight, or while the connection is lost).
- Claims: up to 6 in flight, one per key; error rules in behaviour 53.
- End report: pump claims, wait ≤ 3 s, then send with a fixed `requestId`, retried every 2 s for 15 s. After that, "results deferred": the record is kept and re-sent at launch, when the app becomes visible, or when it reconnects.
- Run recovery probe: 2/4/8/15… s. Lobby refresh: on mount, visible, focus and every 15 s, never during a run. Connection-screen probe: starts at 3 s and doubles up to 30 s.
- **Run start order:** selections settled → older record delivered → `POST /runs` → state applied → record persisted (awaited) → loadout pushed → start command.
- **Account switch order:** finish the old run with the old tokens (≤ 5 s) → save new tokens → clear state (epoch +1) → fetch. On sign-in, tokens are written before the record; on sign-out, the record before the tokens.

## Events and calls

- **In:** `run:heartbeat`, `run:loot-collected {claims, snapshot}`, `run:ended`, `run:paused`/`resumed`.
- **Out:** `sync-loadout`, `start-run {stage, difficulty, seed, materialFactor, resumeSnapshot?, equippedWeapon}`, `return-to-lobby`, `connection-lost`/`restored`, `apply-joystick`.
- **Server:** `GET /player/state`, `POST /player/actions`, `POST /runs` + `/runs/:id/{claims,ping,resume,end,abandon}`, `GET /health`, DEV `/dev/*`. `X-Device-Key` is sent on `/player`, `/runs` and `/dev`.

## Oddity decisions affecting this area

- **#3 Loadout authority:** play with the server's start `loadout` and `xpFactor` and **store them in the run record**. The resume answer returns no loadout, so the local copy is the only source on resume, unless the server contract changes. Keep the run snapshot out of the observed player state: today it sits inside it and re-pushes the loadout every 3 s (area oddity #1).
- **#4 Surrender:** both buttons report `surrender`; the pause menu must build `pendingEnd` with outcome `surrender`, not death.
- **#7 Resume as it was:** the snapshot must grow, at least by the special skill cooldown. Planning decides which of the "Not saved" items to add. Expect bigger writes: consider a compact format and an explicit snapshot version with a migrate-or-discard rule.
- **#8 Loot records:** what the player owns must match what the game shows, and no drop may be lost when the ground is full. The record and snapshot must carry chest gear recorded at open and overflow drops.
- **#11:** DEV builds keep sending `dev: true`.
- **#15:** per-stage best times need a server change; the player state gains a per-stage map.
- **Cross-area:** the device key survives restarts; the snapshot's RNG states stay bit-compatible with the server's sfc32.

## Open points for the architect

1. **Secrets:** tokens and pending logouts go in the iOS Keychain or Android Keystore, and in an OS credential store or encrypted file on Steam. On iOS the Keychain survives a reinstall and prefs don't: decide whether a reinstall counts as a new device. Decide whether Steam uses Steam auth or the existing guest/email accounts.
2. **One account on a phone and on Steam:** each install has its own device key and run record, and the other device sees view-only + Abandon. Accept that, or move snapshots to the server (cross-device resume, server change).
3. **Snapshot medium:** a file with atomic writes (temp file + rename) rather than PlayerPrefs, written off the main thread. It must survive the app being killed: phones also need a write on pause/background, which PC lacks.
4. **Versioning:** today an invalid record is deleted. Decide the policy for an app update installed mid-run.
5. **Lifecycle triggers:** map the browser's visibility, focus and online events to app pause/resume and window focus, and to native reachability.
6. **Single instance:** Steam allows several processes and the run record has no cross-instance protection. Decide whether to enforce a single instance.
