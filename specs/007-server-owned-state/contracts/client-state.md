# Contract: Client State, Run Sync and Screens

**Feature**: [../spec.md](../spec.md) | **Research**: R3, R6, R8–R11

## `src/api/` (pure, no Vue)

- **`src/api/player.ts`:**
  - `getPlayerState(): Promise<PlayerStateDto>`
  - `sendAction(requestId, action): Promise<{ state, result }>`
- **`src/api/runs.ts`:**
  - `startRun`, `claimLoot`, `pingRun`, `resumeRun`, `endRun`, `abandonRun`
  - dev-only `devGrant`, `devReset`, `devClaimDebugItem`
- All of them go through 006's `http.ts`, with its refresh interceptor and error mapping. `http.ts` adds the `X-Device-Key` header from a provider set by `configureApi({ deviceKeyProvider })`, so `src/api` still doesn't import `usePersistence`.

## Composables

- **`useGameState`** keeps:
  - `state` (same shape as today, `heroProgression` levels derived, plus `activeRunRef` and `hasProgress`),
  - `subscribe`, `findItem`, `findItemOwner`, the computed equipment and stats,
  - `isReady: Ref<boolean>` (the existing name; `HeroEnvironment.tsx` reads it),
  - `applyServerState(dto)`,
  - `clearState()` (on account change),
  - `refresh()` (`GET /player/state`).

  All local mutation exports are removed (data-model "Removed client types").
- **`usePlayerActions`**: `equip(itemId, heroId)`, `unequip(heroId, slot)`, `selectHero`, `selectStage`, `selectDifficulty`, `unlockSkillNode(nodeId)`, `upgradeItem(itemId)`, `dismantleItem(itemId)`.
  - Each makes a `requestId` (`randomUuid()` from `src/api/uuid.ts`) per user attempt, sends it, retries once on a network error with the same `requestId`, and then calls `applyServerState`.
  - The equip and select actions apply an optimistic change first and roll back on refusal (R7). Select actions are **last-intent-wins** per field: while one is in flight, newer intents replace each other, and only the newest is sent when it completes. A response is applied, but it never overwrites a selection with a newer pending intent.
  - Watchers that react to hydration (for example `HeroSelectCarousel`'s, around lines 126–135) only read state and never send actions. `StageCarousel` shows `state.selectedStage` and sends `selectStage` only when the player scrolls or taps; it no longer selects the highest unlocked stage on mount (the server selects a newly unlocked stage at run end).
  - **Newest state wins:** `applyServerState` applies a `PlayerStateDto` only when its `version` is higher than the last applied one (from any source: an action answer, `refresh()`, or a run answer), and `clearState()` resets it. Send order is not used to order answers.
  - `pending: Ref<Set<string>>` lets buttons disable themselves.
  - Refusals map to player-facing text in `src/data/playerMessages.ts`.
  - **Run on another device (FR-014b, R17):** while `activeRunRef` is set with `sameDevice: false`, every action is refused locally (nothing sent) with the `RUN_ELSEWHERE` text. A server `409 RUN_ACTIVE` refusal of an action shows the same text and calls `refresh()`.
  - **Items in a running run (FR-010a):** items in `activeRunRef.lockedItemIds` are not sent for equip, upgrade or dismantle (a local refusal with the `ITEM_IN_RUN` text). `InventoryGrid` shows them greyed out on both the Character and Enhancement screens, and a tap shows a tooltip-style message explaining that the item belongs to a run that is still going and becomes usable when it ends. A server `ITEM_IN_RUN` refusal (stale state) shows the same text and calls `refresh()`.
- **`useEnhancement`, `usePassiveSkillTree`, `useStageManager`, `useEquipWithTransfer`** keep their read APIs and call `usePlayerActions` for writes. `previewUpgrade` stays local (it reads the shared brackets), so the odds are shown before confirming (FR-005).
- **`useRunSync`** replaces the writes in `useGameplaySync`:
  - `startRun()`: calls `POST /runs` (with `dev: true` only when `import.meta.env.DEV`). It applies `StartRunResponse.state`, waits one tick (`await nextTick()`, so the loadout watcher pushes `cmd:sync-loadout` first, per `PhaserBridge.getLoadout()`'s rule), then emits `cmd:start-run`.
    - While `activeRunRef` is set with `sameDevice: false`, `startRun()` is refused locally with the `RUN_ELSEWHERE` text (R17). On `RUN_ACTIVE` with `sameDevice: false` (stale state) it calls `refresh()` and shows the same text; the `RunElsewhereNotice` takes over. With `sameDevice: true` but no usable local record, it shows `RunActiveElsewhereDialog` with "A run you started earlier on this device can't be resumed." Abandon calls `abandonRun` and retries with a new `requestId`.
    - Before `POST /runs`: it waits for any pending select intents (so the server's hero is the one shown), and sends any pending claims or end report of an earlier record. If those can't be sent, the start is refused with the connection message.
    - On success it writes `ActiveRunRecordV1`, sets `state.activeRun`, and emits `cmd:start-run` with `{ seed, ... }`.
  - `run:loot-collected`: first appends the claims to `ActiveRunRecordV1.pendingClaims` (persisted at once), then sends `claimLoot` per claim, up to 6 in flight (claims are idempotent, so order doesn't matter).
    - A success moves the claim's key to `confirmedClaimKeys` and merges the response into `state.inventory` and the currencies, **unless** `repeat: true` or the key was already confirmed; items are also de-duplicated by id.
    - A network failure keeps the claim pending and triggers the connection-lost flow (R9).
    - `409 CLAIM_REFUSED` drops the claim, with no retry and no connection-lost.
    - `409 RUN_NOT_ACTIVE` or `RUN_OTHER_DEVICE` while the run is still going: the "ended on another device" teardown below.
    - `429` keeps it pending and retries after `Retry-After`, with no connection-lost.
    - A server error (`INTERNAL`) keeps it pending; after 3 `INTERNAL` answers in a row the claim is dropped with "Some results from your last run couldn't be saved." (spec Clarifications). Any other answer resets the count.
  - `run:heartbeat`: saves the snapshot in `ActiveRunRecordV1` (local only, as today).
  - `run:ended`: synchronously sets the record to `status: "ending"` with `pendingEnd` (a new `requestId`) before sending anything. Then it waits for pending claims (at most 3 seconds, so the victory result stays within 005 FR-010b) and calls `endRun`.
    - **On success:** publishes `lastRunResult` from the server's `RunResultDto` (including `loot`) and deletes the record once no claims are pending.
    - **If the end report can't be sent:** the results screen shows "Saving your results…" and retries. After 15 seconds it falls back to the lobby with "Your last run will be saved when the connection is back." and keeps retrying in the background with the same `requestId`: on reconnect, on visibility return, and at the next launch. When it succeeds, the state is applied with a short "Your last run's results were saved." message. `RUN_NOT_ACTIVE` drops it: with `reason: "abandoned"` showing "This run was ended on another device.", `victory`/`death`/`surrender` showing "Your last run's results were saved.", otherwise (expired, or no reason) "Your last run expired before its results could be saved." (R17)
    - The end report is dropped like a claim after 3 `INTERNAL` answers in a row (the record is deleted, with the same message). A session code (`SESSION_INVALID`, `SESSION_EXPIRED`) stops the retry loop and keeps the record; the sign-in flow takes over and the report is sent again once signed in.
    - `RUN_NOT_ACTIVE` on the end report drops it: `reason: "abandoned"` → "This run was ended on another device."; `victory`/`death`/`surrender` → "Your last run's results were saved."; otherwise (expired, or no reason) → "Your last run expired before its results could be saved." (R17).
    - Pending claims are sent the same way; the server accepts them for 24 hours after the end.
    - A record with `status: "ending"` is never offered for resume.
  - **Account switch mid-run** (sign-in to another account, a new guest): best effort, with the old session before it changes, send the record's pending claims, then `abandonRun`; then the record is deleted. For an `ending` record, the end report is delivered once with the old session instead, and the run is abandoned only if that fails (spec Clarifications). Answers that arrive after the switch are not applied to the new account. After a session ended (a run paused for it), nothing is sent: there is no old session, so the record is dropped and the player returns to the lobby.
  - **Before any record is deleted** (refused resume, account switch, resume-dialog Surrender), its pending claims are sent first (best effort). At launch, a `running` record's pending claims are sent even if the player doesn't resume. The resume dialog's Surrender waits for them before `endRun`.
  - **Debug loot (DEV only):** `run:loot-collected` may carry a `debugItems: { baseId, rarity }[]` list (from `cmd:debug-spawn-loot` with an explicit item). `useRunSync` routes each one to `useDevTools().claimDebugItem(runId, ...)`. Components and Phaser never call `@/api` directly.
  - A claim, ping or end answered `RUN_NOT_ACTIVE` for the run in progress (abandoned from another device): emits `cmd:return-to-lobby` (no grant), deletes the record, and shows "This run was ended on another device."
  - Resume (`ResumeRunModal`): calls `resumeRun` first; on `RUN_NOT_RESUMABLE` it deletes the record and shows the reason. The resume dialog's Surrender calls `endRun({ outcome: "surrender" })`. The pause menu's Surrender stays `cmd:end-run`, and its `run:ended` is reported as `death`.
  - `restartRun()`: the pause menu's Restart calls it instead of emitting `cmd:restart-run` directly. It waits for pending claims (as above), calls `abandonRun`, then `startRun()` again (new seed), and emits `cmd:start-run`. `cmd:restart-run` is removed from `BridgeEventMap` if nothing else uses it.
  - Session ended during a run (401 `SESSION_EXPIRED`/`SESSION_INVALID`): the run pauses as for a lost connection and the sign-in screen shows. If the player signs back in to the same account, the run continues. A different account, or a new guest, drops the local run record and returns to the lobby.
  - A ping every 15 seconds while a run is active and not paused.
- **`useDevTools`** (DEV only): `grant(...)`, `reset()`, `claimDebugItem(runId, item)`, calling the `/dev/*` API and applying the returned state. It's used by `EnhancementView`'s dev buttons and by `useRunSync`.
- **`useLobbyRefresh`** (T048, FR-014c): `refreshLobby()` on Home mount, window `focus` and `visibilitychange`, and every 15 s on a fixed interval, each only while the page is visible, the state has loaded, the device is online and no run is going; one request in flight at a time; a 2-second gap with one trailing refresh; background refreshes never touch `loadFailed`. `installLobbyRefresh()` in `App` adds the listeners and the interval and removes them on unmount.
- **`useConnection`**: `status: Ref<"online" | "offline" | "server-unreachable">`, `retry()`. It's installed once in `App`.
- **`useAuth`** (006) changes:
  - Automatic guest creation (R11).
  - `welcomeSeen` removed.
  - `guestReminderSeen` added.
  - `hasProgress` added to the account.
  - On a session-generation change, it calls `useGameState().clearState()` and then `refresh()`.

## Bridge (`BridgeEventMap` additions)

| Event | Direction | Payload | Meaning |
|---|---|---|---|
| `cmd:start-run` | Vue → Phaser | adds `seed: string`, and `resumeSnapshot` now carries `rngState`, `nextGearDropIndex`, `nextEliteDropIndex`, `nextChestIndex` and the drop and chest identity fields | The run uses the server seed (R3) |
| `cmd:connection-lost` | Vue → Phaser | `{}` | Pause the run. `RunScene` keeps three independent pause reasons (player, level-up and connection) and the scene runs only when none is set. `LevelUpDirector` uses them instead of calling `scene.pause()`/`resume()` directly, so picking a card while connection-paused doesn't resume the run, and a restored connection doesn't close an open level-up offer. While connection-paused, `cmd:resume` from Esc or the pause menu is ignored |
| `cmd:connection-restored` | Vue → Phaser | `{}` | Lift the connection pause; if the player had paused too, stay paused |
| `run:loot-collected` | Phaser → Vue | changed: `{ claims: RunClaim[], items, gold, diamonds, snapshot, debugItems? }` (`debugItems` only in DEV, for debug drops with an explicit item) | Phaser reports **what** was collected (`gear`/`elite` drops by index, chests by index and boss wave) and keeps `items`/`gold`/`diamonds` as its locally rolled display copy for `collectedLoot`. A chest's claim is emitted when it opens. Its spilled items are visual only (`dropKind: "chestSpill"`): they land, then are pulled to the hero automatically, and emit no claim. The server's response is the truth for the inventory |
| `run:ended` | Phaser → Vue | `killGold` and `survivedWaves` kept; `rewards` kept for display only | Vue sends the end report; the results screen shows the server's numbers |

Phaser still never imports `src/api` or composables (Principle I).

## Screens and components (TSX, Emotion object styles)

| Component | Shown when |
|---|---|
| `ConnectionRequiredScreen` | Until the state has loaded once: not online, or still loading (with a loading variant, which offers Retry once a load has failed). After the first load, losing the connection keeps the lobby and refuses its actions (FR-018). While it shows "Can't reach the game server" after a reachability failure (no answer, timeout, 502 to 504), it probes `GET /health` in the background (about 3 s, backing off to about 30 s; paused while the page is hidden or the device is offline; when the page becomes visible again it checks at once, with at most one probe in flight; that check counts as an attempt, so the pause keeps growing) and continues by itself when it answers: creates the guest or reloads the state (T077, T078, T080). After a 500 or 429 it does not probe: the player taps Retry (T079). Wording for offline vs. server unavailable; "This version can't connect to the game server." when no server is configured (006 `disabled`, no Retry); "Couldn't create your account right now. Try again in a few minutes." when automatic guest creation got `429`; Retry |
| `ReconnectingOverlay` | During a run while connection-lost; no unpause button |
| `SessionEndedScreen` | Any email session ended (expired or not), or a session ended during a run: "Sign in again" or "Continue as a new guest". An account of unknown kind (no cached account) counts as an email account. **A guest's ended session** (any code, in or out of a run) shows the guest variant instead: "This guest account can't be restored. Its progress is lost." with only "Continue as a new guest" (no sign-in option; signing in stays on the account screen). During a run, "Continue as a new guest" takes the account-switch path after an ended session (the record is dropped, nothing is sent, back to the lobby). `endedReason` is `"guest"` for it |
| `FreshStartNotice` | Once, when the legacy save key exists (R10) |
| `RunActiveElsewhereDialog` | Starting a run while this device has one it can't resume (`sameDevice: true`, no usable record): Cancel or Abandon it. The text warns that loot from that run which hasn't been saved yet will be lost |
| `RunElsewhereNotice` | While `activeRunRef.sameDevice` is false (R17): a banner above the lobby, which stays browsable but view-only. "A run is in progress on another device" with "Abandon run", confirmed with the unsaved-loot warning |
| `GuestReminder` | Once, after the first victory, for a guest with progress; the account screen shows the same text permanently for such guests. "Add email" opens the account screen with the add-email form already open (`openAccountView({ upgrade: true })`) |
| `WelcomeScreen` | **Removed** |

The account screen's no-account notice ("progress is stored only on this device") is removed, since there's always an account. The guest notice changes to "Your progress is saved to your account. Until you add an email, it can only be used on this device."

**Run on another device (FR-014b, R17), accepted by the user 2026-10-18:**

- Notice title: "Run in progress on another device"
- Notice body: "You can look around, but changes are paused until that run ends."
- Notice button: "Abandon run"
- Confirmation: "Abandon the run on your other device? Abandoning keeps the loot already saved and gives no end-of-run rewards. Loot from that run that hasn't been saved yet will be lost." with "Abandon run" / "Cancel"
- `RUN_ELSEWHERE` refusal (tapping an action, or Start run): "A run is in progress on another device. Changes are paused until it ends."
- A failed abandon shows the existing message for its error (connection, rate limit), otherwise "Couldn't abandon the run. Try again."
- While view-only, the hero and stage carousels move freely and send no selection; when the lobby becomes usable they return to the server's hero and stage. Outside view-only, a locally refused selection (offline, not ready) snaps the carousel back to the server's selection.
- The run's own items stay greyed out; tapping the greyed tile shows the FR-010a bubble (`ITEM_IN_RUN` text). Every enabled control shows the `RUN_ELSEWHERE` text (the view-only check comes first in every action entry point, before any shortcut); the run's own Upgrade, Dismantle and Equip buttons stay disabled, as today.
- Resuming a run that another device abandoned (`RUN_NOT_RESUMABLE { reason: "abandoned" }`) shows "This run was ended on another device."
- An `ending` record whose end report gets `RUN_NOT_ACTIVE` with `reason: "abandoned"` shows "This run was ended on another device."; with `victory`/`death`/`surrender`, "Your last run's results were saved."; otherwise the expired text. The state is refreshed afterwards.
- Equip with transfer is refused at the first tap, before its transfer prompt opens.
- While view-only, the Home hero, the Character screen (hero, gear and stats), the Enhancement screen and the skill tree tab show the hero browsed in the carousel (local only, never sent); runs and actions use the server's hero (R17).
- View-only buttons keep their normal look and refuse on tap with the refusal text (as the offline lobby does, FR-018). The notice shows above every lobby view, `AccountView` included, and not during a run or over the connection gate.

Accepted texts (spec Clarifications):

- FR-019a warning (leaving a guest with progress): "This guest account's progress will be lost once you leave it. Continue?"
- `SessionEndedScreen` guest variant: "This guest account can't be restored. Its progress is lost." with the single button "Continue as a new guest" (spec Clarifications, FR-021).
- `SessionEndedScreen` title: "Your session expired. Sign in again." when the session expired, otherwise "You've been signed out. Sign in again."
- `GuestReminder`: the guest notice text, with the buttons "Add email" and "Not now".
