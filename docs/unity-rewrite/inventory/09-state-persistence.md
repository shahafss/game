# 09 — State and persistence (useGameState, composables, what lives where, local caches)

## Overview

The server owns every piece of player progress (currencies, materials, inventory, loadouts,
selections, hero XP and passive trees, unlocked stages, best times). The Vue client keeps one
in-memory copy of it (`useGameState`, a module-level `reactive` singleton) that is written only from
server answers: `GET /player/state`, the `state` inside every `POST /player/actions`, run start, end
and abandon answers, and the two dev endpoints. The one exception is `mergeRunGrant`, which adds a
loot claim's grant to the copy until the next server state replaces it. Lobby actions go through
`usePlayerActions` (optimistic for equip/unequip and the three selections, wait-for-server for the
rest). Phaser owns all ephemeral run state; Vue pushes it the hero loadout (`cmd:sync-loadout`,
cached by `PhaserBridge`) and Phaser reports back snapshots (`run:heartbeat`, `run:loot-collected`)
and the outcome (`run:ended`), which `useRunSync` turns into server requests and one local
"active-run record".

Nothing about progress is saved on the device. The device keeps only: the auth record, the token
set, a pending-logout list, a device key, and the active-run record, plus two legacy keys that are
only checked for and deleted. All go through `@capacitor/preferences` with a raw `localStorage`
fallback. There is no sessionStorage, no IndexedDB, no cookie, no service worker and no
Cache API use anywhere in `src/` (grep, 2026-11-10).

Every other composable is either a derived read-only view over `useGameState` (stats, inventory
sorting, stage list, passive tree, upgrade/enhance previews), a module-level UI/session singleton
(`useRunSession`, `useConnection`, `useAuth`, `useAdmin`, `useJoystick`, `useHeroArt`), or a
per-component helper (`useBridge`, `useEquipWithTransfer`, `useInventory`).

### Where each piece of state lives

| State | Owner (source of truth) | Client holder | Written by | Read by |
|---|---|---|---|---|
| Gold, diamonds, 6 material counts | Server (`player_states`) | `useGameState.state.gold/diamonds/materials` | `applyServerState`, `mergeRunGrant` (claims), `clearState` | CurrencyBar, ShopView, Blacksmith previews (`canAfford`), Phaser (not sent) |
| Inventory (items) | Server | `state.inventory` | `applyServerState` (reconciled by id), `mergeRunGrant` | InventoryGrid, PaperDoll, Blacksmith, stats, loadout push |
| Per-hero equipment | Server | `state.heroEquipment` | `applyServerState`, `writeOptimisticEquipment`, `restoreServerEquipment` | PaperDoll, stats, loadout push, `findItemOwner` |
| Selected hero / stage / difficulty | Server | `state.selectedHeroId/selectedStage/selectedDifficulty` | `applyServerState` (unless an intent is pending), `setSelectionIntent`, `finishSelectionIntent` | Carousels, Start run, loadout push |
| Hero progression (xp, level, passivePoints, highestClearedStage) | Server (level and points derived there) | `state.heroProgression` | `applyServerState` | Stats (level bonus), skill tree, hero cards |
| Passive skill trees | Server | `state.skillTree` | `applyServerState` | Stats, `usePassiveSkillTree` |
| Unlocked stages | Server | `state.unlockedStages` | `applyServerState` | `useStageManager`, StageCarousel |
| Best stage times (per stage and difficulty; feature 035, was one `bestStageTimeMs`) | Server | `state.bestStageTimes` | `applyServerState` | Lobby display |
| hasProgress | Server | `state.hasProgress` (+ cached `account.hasProgress`) | `applyServerState` | `useAuth.hasProgress` |
| Active run reference (runId, sameDevice, lockedItemIds) | Server (`runs` + `X-Device-Key`) | `state.activeRunRef` | `applyServerState`, `mergeRunGrant` (pushes locked ids) | `runElsewhere`, `lockedItemIds`, `abandonOtherDeviceRun` |
| Mid-run snapshot (resume offer / pause-menu loot) | Client (Phaser builds it) | `state.activeRun` (memory) + active-run record (storage) | `setActiveRun`/`clearActiveRun` (useRunSync only) | ResumeRunModal, PauseOverlay, HomeView |
| Run record (runId, seed, claims queue, pending end) | Client, until the server confirms | `useRunSync` module `record` + storage key `gem-survivor.active-run.v1` | `useRunSync` only | `useRunSync` only |
| Hero loadout for Phaser | Derived (client) | `PhaserBridge.latestLoadout` | `useGameplaySync` (`cmd:sync-loadout`) | `RunScene.readLoadout()` **Changed by 038:** Since 038 only the idle lobby scene reads it; a run uses the loadout on `cmd:start-run`. |
| All run state (HP, XP, enemies, drops, clock, RNG) | Phaser (`RunScene` and systems) | Phaser objects | Phaser | Snapshot builder; see 01-run-loop |
| Session tokens | Client storage (server holds refresh-token hash) | `gem-survivor.tokens.v1` (read on every request, no memory cache) | `useAuth`, `src/api/http.ts` refresh | `src/api/http.ts` |
| Account cache, guest reminder, ended reason | Client storage | `gem-survivor.auth.v1` + `useAuth` refs | `useAuth` | Account UI, session-ended screen |
| Device key | Client storage | `gem-survivor.device.v1` + `useAuth.cachedDeviceKey` | `loadOrCreateDeviceRecord` | `X-Device-Key` header |
| Connection status | Client memory | `useConnection` refs | every API caller (`reportResult`), browser events | Lobby gating, run pause |
| In-run flag, connection-lost / session-ended pause, lobby tab | Client memory | `useRunSession` refs | `useRunSync`, RunResultModal, NavigationShell | App layers, overlays |
| Admin panel state | Server (admin data) / client memory (draft) | `useAdmin` refs | `useAdmin` | Admin views; see 07-meta-ui |

## Behaviours

### useGameState: the client copy

1. The state is one module-level `reactive` object with 15 fields (`gold`, `diamonds`, `materials`, `inventory`, `heroEquipment`, `selectedHeroId`, `heroProgression`, `skillTree`, `bestStageTimes`, `unlockedStages`, `selectedStage`, `selectedDifficulty`, `activeRun`, `activeRunRef`, `hasProgress`). It is shared by every caller; `useGameState()` hands it out wrapped in `readonly()`. Source: src/composables/useGameState.ts:26-48, :98, :570-593.
2. The blank state (before any server answer, and after `clearState`): gold 0, diamonds 0, all six materials 0, empty inventory/equipment/progression/skill tree, hero `"warrior"`, bestStageTimes `{}`, unlockedStages `["stage_1"]`, selected stage `"stage_1"`, difficulty `"normal"`, activeRun null, activeRunRef null, hasProgress false. Source: src/composables/useGameState.ts:73-96, src/types/save.ts:242-243, src/data/heroes.config.ts:25.
3. `isReady` is false until the first `applyServerState` succeeds and goes false again on `clearState`. `loadFailed` is true after a non-background `refresh` failed, until the next non-background refresh starts. Source: src/composables/useGameState.ts:100-102, :343, :364-365, :378-384.
4. `applyServerState(dto)` ignores any state whose `version` is not strictly higher than the last applied one (initial -1, so version 0 applies first). The newest version wins whatever order requests and answers arrive in. Returns whether it applied. Source: src/composables/useGameState.ts:311-313.
5. Applying maps DTO names onto state names (`selectedStageId` → `selectedStage`), sets gold/diamonds/bestStageTimes/hasProgress, writes each of the six materials only if different (missing key = 0), replaces `unlockedStages` only if deep-different, reconciles `heroProgression` and `skillTree` key by key (deleting keys the server no longer has, `structuredClone` of changed entries), reconciles the inventory by item id (unchanged items keep their object identity; changed/new items get a shallow copy plus a copied `baseStats`), stores a clone of the equipment as `serverEquipment` and writes it slot by slot, replaces `activeRunRef` only if deep-different, then sets `isReady = true`. Source: src/composables/useGameState.ts:314-345, :246-302.
6. Deep equality treats a key whose value is `undefined` as absent and compares arrays and objects by their defined keys. Source: src/composables/useGameState.ts:201-215.
7. Equipment writes keep the identity of the `heroEquipment` object and of each hero's slot map: slots missing from the new layout are deleted, changed slots are assigned, a hero absent from state gets a new map only if the new one has at least one slot. A hero that disappears from the server's map keeps an empty `{}` map in state. Source: src/composables/useGameState.ts:286-302.
8. Selections (hero, stage, difficulty) are last-intent-wins: while a selection intent is pending, `applyServerState` records the server's value in `serverSelections` but does not overwrite the shown value. Source: src/composables/useGameState.ts:217-243, :324-331.
9. `clearState()` (account change) bumps `stateEpoch`, resets `lastAppliedVersion` to -1, drops the three selection intents, `Object.assign`s the blank state, resets `serverSelections`/`serverEquipment`, sets `isReady` and `loadFailed` false, clears the browsed hero and calls every registered clear handler (usePlayerActions registers one). Source: src/composables/useGameState.ts:351-368.
10. `refresh({ background })` fetches `GET /player/state`, reports the result to `useConnection`, drops the answer if `stateEpoch` changed meanwhile, otherwise applies it. Only a non-background refresh touches `loadFailed`. Returns false on failure or drop. Source: src/composables/useGameState.ts:375-388, src/api/player.ts:11-12.
11. Subscribers (`subscribe(listener)`) get a `GameStateSnapshot` immediately on subscribe and then after every reactive change of any part of `state` (deep watch), but the watcher only notifies once `isReady` is true. A separate watcher notifies when `isReady` turns true, so a new account whose state equals the blank state still reaches subscribers. The unsubscribe function is idempotent. In DEV each subscribe/unsubscribe is `console.count`ed and the count logged. Source: src/composables/useGameState.ts:166-197, :487-507.
12. `GameStateSnapshot` (built by `toSnapshot`) contains copies of gold, diamonds, materials, inventory (items and `baseStats` copied), `equipped` (the selected hero's slot map, flattened), heroEquipment, selectedHeroId, heroProgression, skillTree, bestStageTimes (feature 035), unlockedStages, selectedStage, selectedDifficulty, plus two derived values: `stats` = `computeCharacterStats` for the selected hero (inventory, equipped, that hero's skill tree, hero base stats, level bonus from its XP) and `effects` = `computeRunEffects(computeItemOptionTotals(inventory, equipped))`. It does not include `activeRun`, `activeRunRef` or `hasProgress`. Source: src/composables/useGameState.ts:50-68, :130-164. Stat formulas: 02-hero-combat; option effects: 04-loot-items.
13. Reads: `findItem(id)`, `findItemOwner(id)` (first hero whose slot map holds the id, else null), `canAfford(delta, materials)` (gold ≥ cost, diamonds ≥ cost, every material ≥ its cost; missing = 0), `catalogBaseIds` (keys of `ITEM_CATALOG`), `currentHeroEquipped` (selected hero's slots or `{}`), `lockedItemIds` (a `Set` of `activeRunRef.lockedItemIds`), `isItemLocked`, `heroProgressOf(heroId)` (defaults xp 0, level 1, passivePoints 0, highestClearedStage 0). Source: src/composables/useGameState.ts:422-439, :509-535.
14. View-only lobby: `runElsewhere` is true while `activeRunRef` is set and `sameDevice` is false. While view-only, the hero carousel can browse heroes locally (`browseHero` → `displayedHeroId`, never sent); `shownHeroId` is that browsed hero, otherwise the selected hero. The browsed hero is cleared synchronously when view-only ends and on `clearState`. Source: src/composables/useGameState.ts:541-568, :366.
15. `mergeRunGrant(items, gold, diamonds, materials)` (useRunSync and useDevTools only): appends each item whose id is not already in the inventory (no copy), adds new item ids to `activeRunRef.lockedItemIds` when a ref exists, and adds gold, diamonds and each material, clamping each total at 0. It does not change `lastAppliedVersion`; the next server state replaces it all. Source: src/composables/useGameState.ts:444-469.
16. `setActiveRun(snapshot)` / `clearActiveRun()` set `state.activeRun` (the resume offer and the pause menu's collected-loot list). Only useRunSync calls them. Source: src/composables/useGameState.ts:472-478.

### usePlayerActions: lobby writes

17. Every lobby change is a `POST /player/actions` with `{ requestId, action }`. Each user attempt gets a fresh UUID v4; after a network failure (`unreachable` or `timeout`) the same request id is sent exactly once more. Every result is reported to `useConnection`. Source: src/composables/usePlayerActions.ts:233-245, src/api/player.ts:18-23.
18. Check order at every entry point: view-only (`run-elsewhere`, notice in the action's scope, nothing sent) → not ready → offline (notice, nothing sent, plus one single-flight `GET /health` probe) → busy (non-select actions only; selections have no busy check). Item actions check the run lock after offline and before busy (`ITEM_IN_RUN` text, nothing sent); equip checks, in order, the item exists (`ITEM_NOT_FOUND`, no notice), the run lock, then the hero's class (`ITEM_WRONG_CLASS` with "Only the <Hero> can wear this." when the class hero is known), all before busy (corrected in verification: the lock/class checks run before the busy check, not after). The not-found checks for upgrade/dismantle/enhance/reset live in the `useUpgrade`/`useEnhancement` wrappers, not here. Source: src/composables/usePlayerActions.ts:168-194, :264-281, :446-529.
19. Non-select actions (equip, unequip, rankUpSkillNode, upgradeItem, dismantleItem, enhanceItem, resetItemOptions) are single-flight across all of them: one in flight at a time; another attempt is refused locally as `busy` with the busy notice in its scope, and that notice is removed when the in-flight request ends (unless replaced). Source: src/composables/usePlayerActions.ts:275-327.
20. Equip and unequip are optimistic: the new layout (from `applyEquip` / `applyUnequip`) is written at once; on failure the server's last equipment is restored. On success the answer's `state` is applied. Upgrade, dismantle, enhance, reset and rank-up wait for the server. Source: src/composables/usePlayerActions.ts:453-491, src/data/equipment.rules.ts:16-47.
21. After a failure: a rollback-able action that failed on the network triggers one `refresh()` (the answer may only have been lost); any `ITEM_IN_RUN` or `RUN_ACTIVE` refusal triggers one `refresh()`. Source: src/composables/usePlayerActions.ts:296-311.
22. Unequipping an empty slot succeeds locally without a request, but only after the view-only check. Source: src/composables/usePlayerActions.ts:473-480.
23. Selections run as one chain per field: only one request per field in flight, the newest intent replaces the queued one, every caller of the chain resolves with the chain's last outcome. Selecting the value already shown (with no chain running) resolves ok without a request. On a final failure the shown value is restored to the server's last value, the notice is set, and a network failure or `RUN_ACTIVE` triggers `refresh()`. A failure followed by a queued newer intent sends that intent instead of rolling back. Source: src/composables/usePlayerActions.ts:361-435.
24. Notice scopes: equip/unequip → `equipment`; selectHero → `hero`; selectStage and selectDifficulty → `stage`; rankUpSkillNode → `skills`; upgrade and dismantle → `upgrade`; enhance and reset → `enhancement`. `isPending(scope)` is true while an action of that scope is in flight. Source: src/composables/usePlayerActions.ts:33-76, :543-549.
25. `settleSelections()` resolves once no selection chain is in flight (used by run start so the run starts on the hero shown). Source: src/composables/usePlayerActions.ts:532-540.
26. App-lifetime registrations: on `clearState` every in-flight tracker is forgotten and every selection waiter resolves `stale`; when the connection goes back to `online` (from anything else) and the state is ready, `refresh()` runs (also during a run); when view-only ends, only notices whose text equals the run-elsewhere text are cleared. Source: src/composables/usePlayerActions.ts:100-110, :199-220.
27. An answer that arrives after an account change (epoch changed) is dropped and the call resolves `stale` (message: the not-ready text). Source: src/composables/usePlayerActions.ts:287-291, :152-161, :377-380.

### Derived composables

28. `useStageManager`: `selectStage` checks view-only first, then refuses a locked stage locally by returning `null` (nothing sent). The frontier stage is the highest unlocked stage by number. `stageBlocks` cuts the 50 stages into blocks of 10, labelled `"1–10"`, `"11–20"`, … (en dash), each flagged `hasUnlocked` when any unlocked stage number falls inside. Source: src/composables/useStageManager.ts:10, :26-59.
29. `useCharacterStats` (shown hero): one cached computation builds stats and a per-stat breakdown with four `computeCharacterStats` calls: (a) no level bonus, no tree, no options; (b) level bonus, no tree, no options; (c) with tree, no options; (d) full. `fromGear = a − base`, `fromLevel = b − a`, `fromPassiveTree = c − b`, `fromOptions = d − c`, `total = d`. `effects` lists the shown hero's non-zero effect-group option totals in option-table order. `useHeroAuraStep` derives the aura step from the shown hero's equipment. Source: src/composables/useCharacterStats.ts:42-147. Formulas: 02-hero-combat, aura: 05-stages-visuals/04-loot-items.
30. `useInventory` (per component): tab `"gear" | "materials"` (default gear), sort `"power" | "level"` (default power). Sorted list: score descending (power or level), then rarity rank descending (legendary 4 … common 0), then `baseId` ascending (`localeCompare`). It does not depend on equipment. `itemsForSlot` filters by slot and sorts by power descending. Material stacks come from `toMaterialStacks(state.materials)`. Source: src/composables/useInventory.ts:12-76.
31. `usePassiveSkillTree`: reads follow the shown hero, the action targets the selected hero. Node state: `available` (can rank up), `maxed`, `forkLocked`, `waiting` (prerequisites or unknown node), `noPoints`. `rankUpNode` checks view-only, then the local rule, and sends nothing if the node cannot be ranked. Source: src/composables/usePassiveSkillTree.ts:38-133. Tree rules: 07-meta-ui.
32. `useUpgrade.previewUpgrade` is local (shared upgrade table): at max level it returns `canAttempt: false`, reason `max-level`, zero costs. Otherwise it lists what is missing in the order gold, diamonds, scrolls, and builds `"Needs <parts joined by ', '>"`, e.g. `"1,200 more gold"`, `"1 more diamond"`/`"N more diamonds"`, `"a <Rank> scroll"` (owned 0 and short 1) or `"N more <Rank> scroll(s)"`; numbers use `toLocaleString("en-US")`. `upgradeItem`/`dismantleItem` check view-only, then item exists, then (upgrade) level < 15, then send. Source: src/composables/useUpgrade.ts:93-255.
33. `useEnhancement.previewEnhance` / `previewReset` are local and check in the server's order: item exists → enhanceable (not jewelry) → has/no options → owns 1 Enhancement Stone / 1 Purity Stone. Source: src/composables/useEnhancement.ts:109-163.
34. `useEquipWithTransfer.requestEquip`: view-only → locked item (sent to `equip`, which refuses with its notice) → wrong class (same) → if another hero wears the item, stores `pendingTransfer { itemId, ownerId }` and returns false (the confirm modal) → otherwise equips. `confirmTransfer` equips on the selected hero. Source: src/composables/useEquipWithTransfer.ts:16-54.
35. `resolveEquippedWeapon(inventory, equipped)`: weapon type from the catalog base (falls back to the item's own `weaponType`, then `"none"`), damage = the weapon's `baseStats.atk` or 0, cooldown and range from `BASIC_ATTACK_CONFIG[weaponType]`. Source: src/composables/useEquippedWeapon.ts:16-34.

### Loadout push to Phaser

36. `installGameplaySync()` (once, from App) subscribes to `useGameState` and emits `cmd:sync-loadout { heroId, stats, inventory, equipped, effects }` immediately and on every notification. Safe to call twice (returns the active disposer). Source: src/composables/useGameplaySync.ts:15-38.  **Changed by 038:** not sent while a run is in progress.
37. `PhaserBridge` caches the last `cmd:sync-loadout` payload before dispatching (so a loadout sent while nobody listens is kept); `RunScene` reads it synchronously at create. Only `clear()` with no argument resets it. Source: src/game/PhaserBridge.ts:38, :59-64, :75-92. See 01-run-loop.  **Changed by 038:** read only by the idle cold boot; a run gets its loadout on `cmd:start-run`.
38. During a run, Vue re-sends the loadout after every heartbeat and loot report (because `state.activeRun` is inside the deep-watched state). `RunScene` applies stats only while waiting for start and not resuming, applies effects only while waiting for start, and calls `player.updateAppearance` every time. Source: src/composables/useGameState.ts:184-191, :472-474, src/game/scenes/RunScene.ts:643-657.

### Persistence layer (usePersistence)

39. `readRaw(key)`: tries `Preferences.get`; if it throws or returns null/undefined, reads the bare `key` from `localStorage` (if available). `writeRaw`: `Preferences.set`; only if that throws, writes the bare key to `localStorage`. `clearRaw`: `Preferences.remove` (errors ignored) and also removes the bare key from `localStorage`. On the web, `@capacitor/preferences` 8.0.1 stores under `localStorage["CapacitorStorage." + key]`. Source: src/composables/usePersistence.ts:23-65, node_modules/@capacitor/preferences/dist/esm/web.js.
40. All stored values are JSON strings. A value that fails `JSON.parse` reads as null. Source: src/composables/usePersistence.ts:126-133.
41. Auth record: loaded through `normalizeAuthRecord` (anything invalid becomes the default; an unknown `welcomeSeen` from feature 006 is dropped on the next write). `updateAuthRecord(change)` re-reads, merges, forces `version: 1` and writes (read-modify-write, no lock). Source: src/composables/usePersistence.ts:78-144.
42. Cached account normalisation: id must be a non-empty string, kind `"guest"` or `"email"`, else the account is null; email non-string → null; `emailVerified` true only if exactly true; `createdAt` non-string → `""`; `hasProgress` non-boolean → true (unknown counts as progress). Source: src/composables/usePersistence.ts:85-97.
43. Token set: valid only with non-empty `accessToken`, `refreshToken`, a parseable `accessTokenExpiresAt`; `accountId` non-empty string or null (older sets). Reached only through the `TokenStore` interface (`load`, `save`, `clear`, `addPendingRevocation`, `takePendingRevocations`). The access-token expiry is computed on the device: receive time + `accessTokenExpiresIn` seconds. Source: src/composables/usePersistence.ts:115-124, :151-164, src/api/tokenSet.ts:6-12, src/types/auth.ts:20-52.
44. Pending revocations: an array of refresh tokens; non-empty strings only. `takePendingRevocations` returns the list and deletes the key. Source: src/composables/usePersistence.ts:146-163.
45. Device record: `{ version: 1, deviceKey: <UUID v4> }`, created once per install on first use; a missing or invalid one is replaced by a new key. Concurrent callers share one creation promise. The key is sent as `X-Device-Key` on `/player`, `/runs` and `/dev` requests only. If storage is unreadable, `useAuth` uses a per-page-load random key instead (kept across re-installs in the same page load). Source: src/composables/usePersistence.ts:169-195, src/composables/useAuth.ts:81-94, src/api/http.ts:84-86, :316-320, src/api/uuid.ts:14-24.
46. Active-run record: loaded with full validation (`normalizeActiveRunRecord`); a stored record that fails validation is deleted and treated as none. Saved on every change through `useRunSync`'s write chain; cleared by writing nothing (`clearRaw`). Source: src/composables/usePersistence.ts:344-391.
47. Legacy keys: `gem-survivor.save.v1` is only checked for presence (never parsed); `FreshStartNotice` shows a one-time notice while it exists and deletes it (and the hero key) on dismiss. `gem-survivor.hero` is deleted at every launch by `App`. Storage errors are swallowed. Source: src/composables/usePersistence.ts:18-21, :397-421, src/components/meta/FreshStartNotice.tsx:19-30, src/App.tsx:46.

### useRunSync: the active-run record and run requests

48. The record lives in module memory (`undefined` until first loaded, then `null` or a record) and is mirrored to storage by `persist()`, which captures the record at call time and appends the write (or clear) to one promise chain, so writes land in call order; write errors are swallowed. Source: src/composables/useRunSync.ts:150-152, :189-199.
49. `loadRecord()` reads storage on first use; a record of another account (when the signed-in account is known) is deleted, `state.activeRun` cleared and the deletion persisted. Source: src/composables/useRunSync.ts:205-214.
50. Run start (`startRun`): refused locally while view-only or not online; then `startRunOnServer`: needs a ready state and a known account, single-flight (`busy`), waits for selection chains to settle, delivers any earlier record (all claims, then its pending end; failure → `connection` with the unreachable text), then `POST /runs { requestId, stageId, difficulty, dev? }` (`dev: true` only in DEV builds). On success: apply the answer's state, write a new record `{ version 1, accountId, runId, seed, materialFactor, status "running", snapshot null, pendingClaims [], confirmedClaimKeys [], pendingEnd null }`, await its persist, clear `state.activeRun`, start the ping timer, wait one Vue tick, take a fresh `game.snapshot()`, set `inRun`, emit `cmd:start-run { stageId, difficulty, seed, materialFactor, equippedWeapon }`. Source: src/composables/useRunSync.ts:822-834, :963-1046.
51. Start refusals: `RUN_ACTIVE` with `sameDevice: false` → `refresh()` and `run-elsewhere` (no dialog); `RUN_ACTIVE` same device → `run-active` outcome and the "a run is already going" choice (`runActive`), whose Abandon abandons that run (`POST /runs/:id/abandon`, applies the returned state, `RUN_NOT_ACTIVE` counts as gone), deletes this device's record of it, and retries the start with the original options. Source: src/composables/useRunSync.ts:836-916, :990-1008.
52. Loot report (`run:loot-collected`, only while the record is running and a live run is set): new claims (keyed `kind:index`, or `kind:index:piece` for chest and mini chest claims since 037, skipping keys already pending or confirmed) are appended to `pendingClaims`, the snapshot replaces the record's snapshot and `state.activeRun`, the record is persisted, and only then are claims sent. DEV debug items are sent once each, outside the record. Source: src/composables/useRunSync.ts:588-608, :438-442.
53. Claims: up to 6 in flight, one per key. A confirmed claim merges its grant into the game state unless the answer says `repeat`, the key was already confirmed, or the account changed meanwhile; the claim moves to `confirmedClaimKeys`. Network failure keeps it pending and starts the connection-lost flow. `INTERNAL` keeps it pending until the 3rd consecutive `INTERNAL` for that key, then drops it with the "partly lost" notice. `RATE_LIMITED` pauses all claim sending for `Retry-After` seconds (default 5). Other retryable codes (`TOKEN_EXPIRED`, `SESSION_INVALID`, `SESSION_EXPIRED`) keep it pending without a timer. `RUN_NOT_ACTIVE`/`RUN_OTHER_DEVICE` on a running record with a live run → "ended elsewhere" (record deleted, back to lobby, notice, refresh). Anything else drops the claim. Source: src/composables/useRunSync.ts:311-416.
54. Heartbeat (`run:heartbeat`, only while running and live): replaces the record's snapshot and `state.activeRun`, persists. Phaser emits one immediately when a run begins, then on a scene-clock timer of 3000 × dev speed ms (the scene clock runs at dev speed, so this is 3000 ms of real time), and also when a level-up offer is built or a skill chest applies its upgrades. Source: src/composables/useRunSync.ts:618-623, src/game/scenes/RunScene.ts:173, :775-776, :931-943, :1105-1112, :2063-2068.
55. Ping: `POST /runs/:id/ping` every 15000 ms from run start/resume, skipped while the player paused, while a ping is in flight, or while connection-lost; the timer stops for good when the run is gone, the record is not running, or the account changed. A network failure starts the connection-lost flow; `RUN_NOT_ACTIVE`/`RUN_OTHER_DEVICE` → "ended elsewhere". Source: src/composables/useRunSync.ts:446-493.
56. Connection lost during a run (`markConnectionLost`, also when `useConnection.status` leaves `online`): sets `connectionLost`, emits `cmd:connection-lost`, and starts a recovery loop: wait 2000, 4000, 8000, 15000, 15000 … ms, probe `GET /health`, then flush all pending claims, and only when still online clear the flag and emit `cmd:connection-restored`. A loop that is no longer needed (run ended, account changed, newer loop) exits; if it is still the current loop it clears the flag and emits restored. Source: src/composables/useRunSync.ts:73, :508-539, :1311-1319.
57. Session ended during a run (401 `SESSION_EXPIRED`/`SESSION_INVALID` with no stored tokens): the run pauses like a lost connection, `sessionEnded` is set, and only signing back in to the same account lifts it (the run then adopts the new state epoch, emits restored and sends pending claims). Signing in to another account takes the account-switch path. Source: src/composables/useRunSync.ts:549-584, src/composables/useAuth.ts:181-199, :274-298.
58. Run end (`run:ended`, only while running and live): builds `pendingEnd { requestId (new UUID), outcome victory|death, stageTimeMs, bossesKilled, killGold }`, sets the record to `status "ending"` and persists before any request (the run can never be offered for resume again), clears `state.activeRun`, publishes `lastRunResult { seq+1, phase "saving", victory, kills, revealDelayMs = deathAnimMs, result null }`, opens a 15000 ms end window, then sends: pump claims, wait up to 3000 ms for them, then `POST /runs/:id/end` with the same `requestId` on every attempt, retrying every 2000 ms while the window is open. Source: src/composables/useRunSync.ts:734-788.
59. End answers: success → apply state, clear `pendingEnd`, delete the record if nothing is pending, `lastRunResult.phase = "saved"` with the server result (or the "results saved" notice if the result screen already gave up); 3 consecutive `INTERNAL` → drop with "partly lost"; session codes → keep for after sign-in; retryable/network → retry; `RUN_NOT_ACTIVE` → drop with a message by the server's end reason (abandoned → ended elsewhere; victory/death/surrender → results saved; otherwise expired) and refresh; `RUN_OTHER_DEVICE` → drop, ended elsewhere; anything else → drop with its message. When the 15 s window closes while still saving, the result becomes `unavailable`, the "results deferred" notice shows and the game returns to the lobby; the record stays and is re-sent later. Source: src/composables/useRunSync.ts:635-728, :782-786.
60. Re-sending: on every `visibilitychange` to visible, on every connection status change to `online`, and at launch, `resendPending()` pumps claims and (if no run is live) makes one end attempt. Source: src/composables/useRunSync.ts:797-802, :1301-1319.
61. Launch: once auth is ready, an account is known and the state is ready (and again whenever any of those change), the stored record is processed: an `ending` record is never offered, only re-sent; a `running` record with a snapshot becomes `state.activeRun` (the resume offer) if no run is live and no offer is set; its claims are pumped either way. Source: src/composables/useRunSync.ts:1240-1254, :1320-1334.
62. Resume ("Continue"): needs a running record with a snapshot; `POST /runs/:id/resume`. `RUN_NOT_RESUMABLE` (with a reason) → flush claims, delete the record, clear the offer, refresh, notice by reason. Other failures → `connection`. Success → adopt the server's seed and material factor into the record if different, start the ping timer, pump claims, set `inRun`, emit `cmd:start-run` with `resumeSnapshot` and `equippedWeapon = snapshot.equippedWeapon ?? resolveEquippedWeapon(current loadout)`. The resume answer carries no player state. Source: src/composables/useRunSync.ts:1049-1101.
63. Resume dialog "Surrender": pump claims, wait up to 3000 ms, set the record to `ending` with `pendingEnd { outcome "surrender", stageTimeMs, bossesKilled, killGold = snapshot.collectedGold }` (0 for each when no snapshot), persist, clear the offer, deliver once; not delivered → "results deferred" notice. No result screen. Source: src/composables/useRunSync.ts:1108-1143.
64. Pause-menu Restart: pump claims, wait up to 3000 ms, abandon the run (`RUN_NOT_ACTIVE` counts as gone; any other failure leaves the run going and returns the failure), delete the record, start a new run with the same stage and difficulty (skipping the lobby's offline guard); if that start fails the game returns to the lobby with the failure as notice. Source: src/composables/useRunSync.ts:962, :1149-1178.
65. Account switch mid-run (`abandonForAccountSwitch`, called by useAuth with the old session, raced against a 5000 ms timeout): stops the live run and recovery, clears the pause flags; if the run was paused for an ended session, just deletes the record and returns to the lobby; otherwise flushes claims, waits for an end attempt already on its way or makes one end attempt for an `ending` record, else abandons the run; finally deletes the record only if it is still the same run. Source: src/composables/useRunSync.ts:1186-1235, src/composables/useAuth.ts:113-134.
66. View-only "Abandon run" (another device's run): single-flight, needs online; abandons `activeRunRef.runId` and applies the returned state; an already-gone run triggers a refresh. Failure text: own text for network and rate-limit failures, otherwise the generic abandon-failed text. Source: src/composables/useRunSync.ts:918-960.
67. `installRunSync()` registers the five bridge handlers (`run:loot-collected`, `run:heartbeat`, `run:ended`, `run:paused`, `run:resumed`), the visibility and connection triggers and the launch watcher; it is idempotent while installed, and its disposer resets all module memory (not the stored record, not `lastRunResult`, not `notice`). Source: src/composables/useRunSync.ts:1258-1344.

### Session, connection and refresh singletons

68. `useConnection.status` is `offline` while the browser says offline, else `server-unreachable` while the last API outcome said so, else `online`. Unreachable = network error, timeout, or HTTP 502/503/504; any other server answer (refusals included) means reachable; `offline` and `disabled` outcomes change nothing. The browser `online` event also clears server-unreachable. `retry()` probes `GET /health`. Source: src/composables/useConnection.ts:14-80.
69. Lobby refresh (`refreshLobby`): skipped while a request is in flight (returns it), during a run, before the first state, while not online, while the page is hidden, and within 2000 ms of the state becoming ready. Within 2000 ms of the last started refresh it schedules one trailing refresh at the gap's end. Otherwise it runs `refresh({ background: true })`; failures are ignored. Triggers: HomeView mount, `visibilitychange` to visible, window `focus`, and a 15000 ms interval. Source: src/composables/useLobbyRefresh.ts:14-102, src/components/meta/HomeView.tsx:25-27.
70. Health probe loop (connection screen only): first wait 3000 ms, then each attempt doubles the wait up to 30000 ms; the grown wait survives stop/start and resets only when status becomes `offline`; one probe in flight at a time; `probeNow` (page visible again) probes at once without resetting the wait; it runs only while the status is `server-unreachable` and the page is visible. Source: src/composables/useHealthProbeLoop.ts:4-97, src/components/meta/ConnectionRequiredScreen.tsx:89-131 (reset at :121).
71. `useRunSession`: `inRun`, `connectionLost`, `sessionEnded`, `activeTab` (`home|character|shop|blacksmith|skills`). `startRun()` and `endRun()` both reset all four (tab back to `home`); `startRun` then sets `inRun`. Source: src/composables/useRunSession.ts:9-67.
72. `useAuth` (module singleton): refs `ready`, `hasSession`, `account`, `guestReminderSeen`, `endedReason`, `busy`, `lastError`, `available` (= `VITE_API_BASE_URL` trimmed non-empty), `accountViewOpen`, `upgradeFormRequested`. `status` = `none` without a session, else the account kind, else `unknown`. `hasProgress` = game state's once ready, else the cached account's, else true. Source: src/composables/useAuth.ts:37-68, src/vite-env.d.ts:3-6.
73. Account change: storing a session for another account (or clearing it, or an ended session) calls `bumpSessionGeneration`, which clears the game state, resets the admin panel, and (when a session exists) fetches the new state. An upgrade of the same account only bumps the generation (late background answers are dropped) and keeps the state. Source: src/composables/useAuth.ts:103-110, :181-212.
74. Launch order inside auth: load the device key, read the auth record, load the token set; tokens missing but an account cached → the account is cleared in storage; then `ready = true`. If the API is configured: flush pending logouts, refresh the account in the background (tokens and online), and create a guest automatically when there are no tokens. Source: src/composables/useAuth.ts:300-325.
75. Stored-session writes are ordered: new session = token set first, then the record; sign-out/delete = record first, then tokens; an ended session (from the API layer) never touches the token store. Source: src/composables/useAuth.ts:175-212, :258-298.
76. `useAdmin` holds the admin panel's state in memory only (nothing persisted); `resetAdmin` runs on every account change; an admin change applied to the admin's own account triggers a background `refresh()` of the game state. Source: src/composables/useAdmin.ts:1-3, :330-360, :456-471. Details: 07-meta-ui.
77. `useHeroArt` loads the lobby atlas image and JSON, `parts.json`, the weapon images and the rig files once per app; one failure sets `failed` with a console warning and is never retried. Nothing is stored; only the browser's HTTP cache applies. Source: src/composables/useHeroArt.ts:30-90.
78. `useJoystick` holds one shared vector (each axis clamped to −1..1) and an `active` flag, and emits `cmd:apply-joystick` on every change; `setActive(false)` and `reset()` zero the vector. Source: src/composables/useJoystick.ts:14-48. `useBridge` wraps `phaserBridge.on` per component and unsubscribes on `onBeforeUnmount`. Source: src/composables/useBridge.ts:9-28.
79. `useDevTools` (DEV only callers): `grant` and `reset` apply the returned player state unless the account changed; `claimDebugItem` merges the grant once (no queue, no retry; failure = console warning). Source: src/composables/useDevTools.ts:16-53.
80. App start (`App` setup) installs, in order: gameplay sync (pushes the blank loadout at once), run sync, connection, auth, lobby refresh; deletes the legacy hero key; then fetches the state when auth is ready and a session exists. The lobby is hidden behind the connection gate until the API is available, auth is ready, an account exists and the state is ready. Source: src/App.tsx:33-81.

## Formulas and constants

| Name | Value | Where |
|---|---|---|
| Initial `lastAppliedVersion` | -1 (state applied only if `dto.version > last`) | src/composables/useGameState.ts:115, :312 |
| `stateEpoch` | starts 0, +1 per `clearState` | src/composables/useGameState.ts:109, :352 |
| Run grant totals | `max(0, current + granted)` per currency/material | src/composables/useGameState.ts:444, :464-468 |
| Default hero / stage / difficulty | `"warrior"` / `"stage_1"` / `"normal"` | src/data/heroes.config.ts:25, src/types/save.ts:242-243 |
| `heroProgressOf` defaults | xp 0, level 1, passivePoints 0, highestClearedStage 0 | src/composables/useGameState.ts:529-535 |
| Lobby refresh min gap | 2000 ms | src/composables/useLobbyRefresh.ts:14 |
| Lobby refresh interval | 15000 ms | src/composables/useLobbyRefresh.ts:17 |
| Unreachable HTTP statuses | 502, 503, 504 | src/composables/useConnection.ts:14 |
| Health probe loop first / max wait | 3000 ms / 30000 ms, doubling after every attempt | src/composables/useHealthProbeLoop.ts:4-5, :62 |
| Max claims in flight | 6 | src/composables/useRunSync.ts:59 |
| Claim wait before end report | 3000 ms | src/composables/useRunSync.ts:61 |
| End report window | 15000 ms | src/composables/useRunSync.ts:63 |
| End retry pause | 2000 ms | src/composables/useRunSync.ts:65 |
| Consecutive INTERNAL before giving up | 3 | src/composables/useRunSync.ts:67 |
| Rate-limit wait without Retry-After | 5 s (× 1000 ms) | src/composables/useRunSync.ts:69, :401-405 |
| Ping interval | 15000 ms | src/composables/useRunSync.ts:71 |
| Run recovery probe waits | 2000, 4000, 8000, 15000 ms (last repeats) | src/composables/useRunSync.ts:73 |
| Claim key | `` `${kind}:${index}` `` | src/composables/useRunSync.ts:185 |
| Account-switch run wrap-up timeout | 5000 ms | src/composables/useAuth.ts:113 |
| Verification re-check throttle | 3000 ms | src/composables/useAuth.ts:235 |
| Heartbeat interval | 3000 ms × dev speed (scene clock; the scene clock runs at dev speed, so 3000 ms real time) | src/game/scenes/RunScene.ts:173, :1105-1112, :1118-1128 |
| Snapshot caps | 2000 regular enemies (nearest first), 500 XP gems (excess XP summed into the last saved gem); elites and bosses always saved | src/data/crowd.config.ts:115, :117, src/game/util/buildHeartbeatSnapshot.ts:176-179, :226-300 |
| Record `materialFactor` valid range | `MATERIAL_FACTOR_FLOOR` 0.1 ≤ f ≤ 1, else read as 1 | src/data/materialDrops.config.ts:102, src/composables/usePersistence.ts:335-341 |
| Snapshot `stageTimeMs` valid range | integer 0 … stage length (900000 ms for every stage; unknown stage → 900000) | src/composables/usePersistence.ts:211-217, src/data/stages.config.ts:12, :53 |
| Boss counts valid range | integer 0 … `BOSS_COUNT` 3; `phase.bossIndex` 1 … 3 | src/composables/usePersistence.ts:220-251, src/data/stages.config.ts:14 |
| RNG stream state | 4 integers, each 0 … 4294967295 | src/data/rng.ts:8, :42-53 |
| Access token expiry | `now + accessTokenExpiresIn × 1000` ms, ISO string (server sends 600 s); http.ts refreshes when < 30000 ms remain | src/api/tokenSet.ts:9, server/src/auth/access-tokens.service.ts:10, src/api/http.ts:88, :341-342 |
| UUID v4 | 16 random bytes; byte 6 = (b & 0x0f) \| 0x40; byte 8 = (b & 0x3f) \| 0x80 | src/api/uuid.ts:5-21 |
| Item power (inventory sort) | `Σ |baseStats value| × (1 + level × 0.1)` | src/composables/useInventory.ts:24-27 |
| Rarity sort rank | legendary 4, epic 3, rare 2, uncommon 1, common 0 | src/composables/useInventory.ts:12-18 |
| Stage block size | 10 stages per jump-bar block | src/composables/useStageManager.ts:10 |
| Joystick axis clamp | −1 … 1 | src/composables/useJoystick.ts:17-21 |
| Server-side run expiry (contract) | 24 h without activity | server/src/runs/run-expiry.service.ts:14 (see 08-server-contract) |

## Data

### Local storage keys

All keys are written through `@capacitor/preferences`. On the web the real `localStorage` key is
`"CapacitorStorage." + key`; the bare key is only written if Preferences throws, but is read as a
fallback whenever Preferences returns nothing, and removed on every clear.

| Key | Shape | Written | Read | Deleted |
|---|---|---|---|---|
| `gem-survivor.auth.v1` | `AuthRecordV1 { version: 1, guestReminderSeen: boolean, account: AccountDto \| null, endedReason: "expired" \| "invalid" \| "guest" \| null }`; `AccountDto { id, kind: "guest"\|"email", email: string\|null, emailVerified: boolean, createdAt: ISO string, hasProgress: boolean }` | useAuth (session stored/cleared/ended, background account refresh, guest reminder dismissed) | useAuth init, `readOtherSession` (**Changed by 035:** removed with the client register path), `continueAsGuest` | never (account set to null instead) |
| `gem-survivor.tokens.v1` | `TokenSetV1 { version: 1, accessToken, accessTokenExpiresAt: ISO string, refreshToken, accountId: string \| null }` (secret) | useAuth `storeSession`, http.ts after a refresh | http.ts on every authed request and refresh; useAuth | sign-out, delete account, ended session (http.ts) |
| `gem-survivor.pending-logout.v1` | `string[]` of refresh tokens whose logout failed on the network | `addPendingRevocation` | `takePendingRevocations` (launch, `online` event) | `takePendingRevocations` |
| `gem-survivor.device.v1` | `DeviceRecordV1 { version: 1, deviceKey: UUID v4 }` | first use per install, or when invalid | auth init (cached in memory) | never |
| `gem-survivor.active-run.v1` | `ActiveRunRecordV1` (below) | every record change in useRunSync | useRunSync on first use | run finished and delivered, dropped, abandoned, other account, invalid on load |
| `gem-survivor.save.v1` | pre-feature-007 save; never parsed | never | presence only (`hasLegacySave`) | Fresh-start notice dismissed |
| `gem-survivor.hero` | pre-feature-007 hero id; never read | never | never | every launch, and again when the fresh-start notice is dismissed |

Not storage but cross-tab state: the Web Lock `gem-survivor-refresh` serialises token refreshes
across tabs (src/api/http.ts:89, :295-296; see 08-server-contract).

### ActiveRunRecordV1 (src/types/save.ts:226-240)

| Field | Type | Validation on load (src/composables/usePersistence.ts:344-377) |
|---|---|---|
| `version` | `1` | must be 1 |
| `accountId` | string | non-empty; another account's record is deleted by useRunSync |
| `runId` | string | non-empty |
| `seed` | string (32 hex chars from the server) | non-empty only |
| `materialFactor` | number, optional | 0.1 … 1, otherwise read as 1 |
| `status` | `"running" \| "ending"` | one of the two |
| `snapshot` | `MidRunSnapshot \| null` | null or valid snapshot (below) |
| `pendingClaims` | `RunClaim[]` (`{ kind: gear\|chest\|miniChest\|stone\|purity\|scroll, index: int ≥ 0, stageTimeMs: int ≥ 0, piece?: int ≥ 0 }`; **changed by 037:** `piece` is required for `chest` and `miniChest` and absent for the others) | every entry valid |
| `confirmedClaimKeys` | `string[]` (`kind:index`; `kind:index:piece` for chest and mini chest claims since 037) | non-empty strings |
| `pendingEnd` | `EndRunRequest \| null` (`{ requestId, outcome: victory\|death\|surrender, stageTimeMs: int ≥ 0, bossesKilled: 0..3, killGold: finite ≥ 0 }`) | null or valid |

### MidRunSnapshot (src/types/save.ts:172-219)

Built by `buildHeartbeatSnapshot` (src/game/util/buildHeartbeatSnapshot.ts:226-362); what each
field means in play: 01-run-loop.

| Field | Type | Required on load |
|---|---|---|
| `stageId` | StageId (string) | non-empty string |
| `difficulty` | Difficulty | non-empty string (value not checked) |
| `elapsedTime` | number, ms | finite |
| `heroPosition` | `{ x, y }` | finite both |
| `currentHp`, `currentXp` | number | finite |
| `currentLevel` | integer | ≥ 0 |
| `collectedGold` | number (run kill gold) | finite |
|  | **Changed by 037 (Revision 2):** `collectedGold` = `runGold` + gold in alive coin piles + gold in the purse at the save, so a save counts coins and purse as collected gold. A resume sets `runGold` to it with an empty purse and no coins; a Surrender from the Resume dialog reports it as `killGold`. |
| `activeUpgrades` | string[] (card keys) | array |
| `stageTimeMs` | integer ms | 0 … stage length |
| `phase` | `{ kind: "playing" }` or `{ kind: "bossFight", bossIndex: 1\|2\|3, arenaX, arenaY }` | valid variant |
| `bossIndex`, `bossesKilled` | integer 0 … 3 | yes |
| `kills`, `firedEventCount`, `spawnedRegular`, `forcedEntryCount` | integer ≥ 0 | yes |
| `enemies` | `EnemySnapshot[]` `{ archetypeId, isElite, x, y, hp, xpValue?, goldValue? }` | every `archetypeId` in `ENEMY_ARCHETYPES` (8 regular + splitterCopy + elite + boss), finite numbers |
| `loot` | `LootSnapshot[]`: `xp {value,x,y}`, `gear {item, x, y, dropKind, dropIndex, stageTimeMs}`, `chest {x, y, chestIndex, stageTimeMs, chestKind: boss\|mini}`, `stone {material: enhancementStone\|purityStone, dropIndex, stageTimeMs, x, y}`, `scroll {dropIndex, stageTimeMs, x, y}`, `spilledMaterial {material, chestIndex, stageTimeMs, x, y}`, `skillChest {x, y}` | array only (entries not checked) |
|  | **Changed by 037:** a new entry `chestPiece {chestKind: boss\|mini, chestIndex, piece, stageTimeMs, x, y}` saves one unpicked chest piece (identity and landing point only; the content is rebuilt on resume with `rollChestByIdentity` + `chestPieces`). Chest pieces are no longer saved as `gear` or `spilledMaterial` entries; those remain for the DEV showcase (`display` drops). The `chest` entry (an unopened chest) is unchanged. |
| `pendingLevelUpChoices` | string[] \| null | null or array |
| `equippedWeapon` | `EquippedWeaponInfo { weaponType, damage, cooldown (ms), range (px) }`, optional | not checked |
| `collectedLoot` | `RunLootSnapshot { items, gold, diamonds, materials?, enhancementStones?, purityStones? }`, optional | not checked |
| `rngState` | `{ spawn, combat, levelup, skills, dropChance }` required + `stoneDrops?, effects?, scrollDrops?` optional, each a 4-word RNG state | required streams valid; optional ones valid when present |
| `nextGearDropIndex`, `nextMiniChestIndex`, `nextChestIndex` | integer ≥ 0 | yes |
| `nextStoneDropIndex`, `nextPurityDropIndex`, `nextScrollDropIndex` | integer ≥ 0, optional (missing = 0) | valid when present |

### PlayerStateDto, the shape the client copy is filled from (src/types/api.ts:180-209)

`{ gold, diamonds, materials: MaterialCounts (non-zero only, missing = 0), bestStageTimes,
selectedHeroId, selectedStageId, selectedDifficulty, unlockedStages: StageId[], heroProgression:
Record<heroId, { xp, level, passivePoints, highestClearedStage (0..50) }>, skillTree: Record<heroId,
Record<nodeId, rank ≥ 1>>, inventory: Item[], heroEquipment: Record<heroId, Partial<Record<EquipSlot,
ItemId>>>, activeRunRef: { runId, sameDevice, lockedItemIds: ItemId[] } | null, hasProgress,
version }`.

`Item` (src/types/item.ts:90-110): `{ id, baseId, slot (weapon|armor|helmet|gloves|boots|amulet|ring),
rarity (common|uncommon|rare|epic|legendary), level 0..15, baseStats: Partial<Record<StatKey,
number>>, investedDiamonds ≥ 0, weaponType?, options?, dropOptions? }`. MaterialId: `scroll_low`,
`scroll_medium`, `scroll_high`, `scroll_highest`, `enhancement_stone`, `purity_stone`
(src/types/material.ts:6-15). Item and option details: 04-loot-items.

### Branded ids (src/types/ids.ts:1-13)

`ItemId`, `RunId`, `SkillCardId`, `StageId` are compile-time brands over `string`; the `to*`
helpers are plain casts with no validation. In Unity they can be plain strings (or distinct wrapper
structs if the same compile-time safety is wanted).

### Build-time configuration (src/vite-env.d.ts:3-6)

`VITE_API_BASE_URL` (optional): the game server's base URL. Empty or unset disables every account
feature (`useAuth.available` false, the connection gate stays up).

## Inputs and outputs

**Bridge events in (Phaser → Vue, handled in this area):**
- `run:loot-collected { claims, items, gold, diamonds, materials?, snapshot, debugItems? }` → useRunSync (record, claims). Only `claims`, `snapshot`, `debugItems` are read.
- `run:heartbeat { snapshot }` → useRunSync (record, `state.activeRun`).
- `run:ended { stageTimeMs, bossesKilled, kills, rewards, victory, stageId, killGold, deathAnimMs }` → useRunSync (end report). `rewards` and `stageId` are not read.
- `run:paused` / `run:resumed` → useRunSync (ping suppression only).

**Bridge commands out (Vue → Phaser):**
- `cmd:sync-loadout { heroId, stats, inventory, equipped, effects }` (useGameplaySync, cached by PhaserBridge).
- `cmd:start-run { stageId, difficulty, seed, materialFactor, resumeSnapshot?, equippedWeapon }` (useRunSync start, resume).
- `cmd:return-to-lobby {}` (useRunSync on ended-elsewhere, unavailable result, failed restart, account switch with ended session).
- `cmd:connection-lost {}` / `cmd:connection-restored {}` (useRunSync).
- `cmd:apply-joystick { x, y }` (useJoystick).

**Server calls made from this area** (contract: 08-server-contract):
- `GET /player/state` (refresh), `POST /player/actions { requestId, action }` → `{ state, result }`.
- `POST /runs` → `{ runId, seed, loadout, state, materialFactor, xpFactor }`; `POST /runs/:id/claims` → `{ items, gold, diamonds, materials, repeat }`; `POST /runs/:id/ping`; `POST /runs/:id/resume` → `{ runId, seed, materialFactor }`; `POST /runs/:id/end` → `{ result, state }`; `POST /runs/:id/abandon { requestId }` → `{ state }`.
- `GET /health` (connection retry and probes).
- DEV: `POST /dev/player/grant`, `POST /dev/player/reset`, `POST /dev/runs/:id/claim-debug-item`.

**Browser events consumed:** `online`/`offline` (useConnection), `online` only (useAuth), `visibilitychange` (useLobbyRefresh, useRunSync, useAuth, ConnectionRequiredScreen), window `focus` (useLobbyRefresh, useAuth).

**Callbacks:** `onStateCleared(handler)` (usePlayerActions registers one for the app's lifetime); `configureApi({ tokenStore, deviceKeyProvider, onSessionEnded })` from useAuth into src/api/http.ts.

**Read-only outputs to the UI:** `useGameState` state and derived values; `usePlayerActions` `pending`, `isPending`, `noticeFor`; `useRunSync` `lastRunResult`, `notice`, `runActive`; `useRunSession` flags; `useConnection.status`; `useAuth` refs.

## Timings and order

1. **Launch.** App setup: gameplay sync subscribes (immediately emits `cmd:sync-loadout` with the blank state's loadout) → run sync installs (launch watcher waits) → connection installs (reads `navigator.onLine`) → auth installs (`configureApi`, starts async init) → lobby refresh installs → legacy hero key deleted (async). Auth init: device key → auth record → token set → `ready`. App then fetches `GET /player/state` (if a session exists); otherwise auth creates a guest, whose `storeSession` clears state and fetches it. When state applies: `isReady` true → loadout push(es) → lobby refresh marks "just loaded" → run sync processes the stored record (resume offer or re-send). The resume offer waits for `auth.ready` too. Source: src/App.tsx:33-81, src/composables/useAuth.ts:300-325, src/composables/useRunSync.ts:1320-1334, src/components/meta/HomeView.tsx:75.
2. **Start run ordering that matters:** selections settled → earlier record delivered → `POST /runs` → state applied → record written and persisted (awaited) → `state.activeRun` cleared → ping timer started → one Vue tick (so the deep watcher has pushed the new loadout to the bridge cache) → `inRun = true` → `cmd:start-run`. Phaser reads the cached loadout synchronously in `create()`, so the loadout must be pushed before `cmd:start-run`. Source: src/composables/useRunSync.ts:971-1041, src/game/PhaserBridge.ts:84-92.
3. **Loot report:** Phaser records the pickup in its ledger first, then builds the snapshot (which already includes it), then emits. Vue writes the record (with the new claims and snapshot) to storage before any claim request leaves. Source: src/game/util/createLootCollectedHandler.ts:18-37, src/composables/useRunSync.ts:603-606.
4. **Run end:** record marked `ending` and persisted → result screen `saving` → claims pumped → up to 3000 ms wait → end report attempts every 2000 ms → 15000 ms after `run:ended` the result becomes `unavailable` and the game returns to the lobby if still unsaved. The result screen itself waits `deathAnimMs` before showing (06-in-run-ui).
5. **Account switch:** old run wrapped up with the old tokens (≤ 5000 ms) → new token set saved → generation bumped: game state cleared (epoch +1, all in-flight answers dropped), admin reset, new state fetched → auth record updated. Source: src/composables/useAuth.ts:181-199.
6. **Version ordering:** any two state-bearing answers (refresh, action, run start/end/abandon, dev) are ordered only by `version`; arrival order does not matter. Source: src/composables/useGameState.ts:311-313.
7. **Notification timing:** subscribers are notified in Vue's pre-flush after a reactive change (one microtask later), never synchronously, except the immediate call inside `subscribe`. Source: src/composables/useGameState.ts:184-197, :496-499.

## Edge cases

1. A late answer after an account change: game state (epoch), player actions (`stale`), claims (old record cleaned, no merge, no notice), end reports (old record closed, nothing applied), pings, abandons and dev calls are all dropped by comparing `stateEpoch`. Source: src/composables/useGameState.ts:109-117, src/composables/useRunSync.ts:316-322, :685-698.
2. A state with an equal or lower version is ignored even if its content differs (e.g. after a server reset the version must still grow). Source: src/composables/useGameState.ts:312.
3. A pending equip/unequip is not protected like selections: a background refresh that lands while the equip is in flight writes the server's older equipment over the optimistic one until the equip's answer arrives. This needs that state's `version` to be higher than the last applied one (another change reached the server first); a state with the same version is ignored (qualified in verification). Source: src/composables/useGameState.ts:337-338, :411-413.
4. A refresh on reconnect also runs during a run (usePlayerActions watcher). Its state can replace a claim grant that `mergeRunGrant` added if the server processed the GET before the claim and the GET's `version` is still higher than the last applied one (`mergeRunGrant` does not move it; for example the GET already holds an earlier claim); the grant reappears with the next state. Source: src/composables/usePlayerActions.ts:199-206, src/composables/useGameState.ts:451-469.
5. A stored record that fails validation (unknown enemy type, missing stage time, damaged RNG state, unknown claim kind…) is deleted on load and nothing is resumed; there is no migration. Source: src/composables/usePersistence.ts:228-237, :294-333, :379-386.
6. Snapshots from before features 011/012 still load: missing optional RNG streams start fresh from the seed, missing drop counters read 0, and `collectedLoot.enhancementStones`/`purityStones` are folded into materials by the ledger. Source: src/composables/usePersistence.ts:276-288, :327-331, src/data/runRandom.ts:21, src/game/systems/RunLootLedger.ts:33-46.
7. A `running` record with `snapshot: null` (app closed between the start answer and the first heartbeat) is never offered for resume; its claims are pumped; it stays until the next start (where `RUN_ACTIVE` same-device opens the abandon dialog) or until the server expires the run and a new start overwrites it. Source: src/composables/useRunSync.ts:1240-1254, :1049-1054.
8. Resuming uses the current lobby loadout (stats, effects, appearance) and only the weapon from the snapshot. Same-device lobby actions are allowed while the run is active (the server refuses only another device, plus run-locked items), so the loadout can differ from the one the run started with. Source: src/composables/useRunSync.ts:1088-1099, server/src/player/actions.service.ts:93-107.
9. Items a running run granted are locked (no equip, upgrade, dismantle, enhance, reset); the client refuses locally and the server answers `ITEM_IN_RUN`, after which the client refreshes. Source: src/composables/usePlayerActions.ts:112-117, :307.
10. Unreadable storage never blocks launch: auth starts from defaults, the device key falls back to a per-page-load key, legacy-key calls swallow errors, record writes swallow errors. Source: src/composables/useAuth.ts:86-94, :313-317, src/composables/usePersistence.ts:397-421, src/composables/useRunSync.ts:189-195.
11. Two tabs: the auth record uses read-modify-write without a lock; token refresh is serialised by a Web Lock; a guest created while another tab already stored a session is deleted and the other session adopted. The active-run record has no cross-tab protection. Source: src/composables/usePersistence.ts:138-144, src/composables/useAuth.ts:397-418.
12. A claim answered `repeat` (an earlier copy already granted it) is confirmed without merging; a claim key already confirmed is never merged twice even if re-sent after a reload. Source: src/composables/useRunSync.ts:324-342, :594-602.
13. `RATE_LIMITED` on a claim pauses all claim sends (one timer); claims keep queueing. Source: src/composables/useRunSync.ts:399-416.
14. Selecting a stage that is not unlocked is refused locally with no notice (`null`). Source: src/composables/useStageManager.ts:26-33.
15. `abandonForAccountSwitch` can finish after the new account started a run; it only deletes the record if the run id is unchanged. Source: src/composables/useRunSync.ts:1226-1233.

## Oddities

1. **The loadout is re-pushed to Phaser on every heartbeat and loot report.** `state.activeRun` (the full MidRunSnapshot with up to 2000 enemies and 500 gems) is inside the deep-watched `state`, so every `setActiveRun` deep-traverses it, rebuilds `toSnapshot()` (one `computeCharacterStats` call plus the item-option totals, and copies of the inventory) and emits `cmd:sync-loadout`; RunScene ignores the stats but calls `updateAppearance` each time. Source: src/composables/useGameState.ts:184-191, src/game/scenes/RunScene.ts:643-657. Decide whether the run snapshot belongs in the observed player state at all.  **Changed by 038:** the lobby stops sending `cmd:sync-loadout` while a run is in progress, so heartbeats and loot reports no longer redraw the hero; the idle lobby scene still gets it. Only the emit and the redraw are gone: the deep watch and the `toSnapshot()` rebuild on every heartbeat remain (`notifyListeners`, `useGameState.ts:165-169`), and the open question about the run snapshot living in the observed player state stays open.
2. **`subscribe` notifies before the state is ready**, contradicting the comment "Nobody is notified before the first state arrives": `installGameplaySync` pushes the blank state's loadout (warrior, no gear) at app start. Source: src/composables/useGameState.ts:180-182, :496-499, src/composables/useGameplaySync.ts:20.
3. **Likely double notification when the state becomes ready** (by reading the code): the deep `state` watcher and the `isReady` watcher both fire in the same flush, so the first state after launch or an account change emits `cmd:sync-loadout` twice with equal payloads (confirmed in verification with a throwaway Vue script: one apply plus `isReady = true` gave two notifications in one flush). Source: src/composables/useGameState.ts:184-197.
4. **Two "Surrender" buttons report different outcomes.** The pause menu's Surrender sends `cmd:end-run` → `run:ended { victory: false }` → reported as `outcome: "death"`; the resume dialog's Surrender reports `outcome: "surrender"`. Source: src/components/game/PauseOverlay.tsx:21-22, :119-129, src/game/scenes/RunScene.ts:978-983, src/composables/useRunSync.ts:762, :1125.
5. **The server's start loadout and `xpFactor` are ignored.** `POST /runs` returns `loadout` and `xpFactor`; the client never reads them and Phaser runs on the client-computed loadout. Source: src/types/api.ts:260-270, src/composables/useRunSync.ts:1011.  **Changed by 038:** the loadout and `xpFactor` are read, used by the run and saved in the active-run record (`loadout`, `xpFactor`); see 08 #5.
6. **Three reconnect probes with three schedules:** the connection screen's loop (3 s doubling to 30 s), the run recovery loop (2/4/8/15 s), and the lobby's single-flight probe on a refused action (once per refusal). Source: src/composables/useHealthProbeLoop.ts:4-5, src/composables/useRunSync.ts:73, src/composables/usePlayerActions.ts:182-194.
7. **Health probe wait grows after a successful probe too** (`nextDelayMs` doubles before checking `answered`), and only an `offline` status resets it, so a server that flaps keeps the long wait. Source: src/composables/useHealthProbeLoop.ts:62, src/components/meta/ConnectionRequiredScreen.tsx:121.
8. **Storage fallback reads the bare key whenever Preferences returns null**, even when Preferences works: a stale bare `localStorage` key (written only if Preferences once threw) shadows nothing but is read forever until a clear. On the web this means each key is effectively looked up under two names. Source: src/composables/usePersistence.ts:31-42.
9. **Circular import** `useGameState` → `useCharacterStats` (for `computeCharacterStats`) → `useGameState`. It works only because both use each other inside functions. Source: src/composables/useGameState.ts:17, src/composables/useCharacterStats.ts:12-18.
10. **Comment/code disagreements:** useCharacterStats says "three calls to computeCharacterStats" but `buildBreakdown` makes four (src/composables/useCharacterStats.ts:97-100 vs :42-57); useEquippedWeapon mentions "items serialised to localStorage" though no item is stored locally except inside a run snapshot (src/composables/useEquippedWeapon.ts:13-14); RunScene and GearDropSystem comments say "the Vue gameplay sync stores it" / "which useGameplaySync applies", but `useRunSync` does that since feature 007 (src/game/scenes/RunScene.ts:916-918, src/game/systems/GearDropSystem.ts:113-116).
11. **Snapshot validation is partial:** `loot` entries, `collectedLoot`, `equippedWeapon` and `difficulty` values are not checked on load, while enemies and RNG states are checked strictly. A damaged loot entry passes validation and reaches RunScene. Source: src/composables/usePersistence.ts:294-333.
12. **`mergeRunGrant` pushes the server's item objects without copying** while `applyServerState` copies items; harmless now, but the two paths differ. Source: src/composables/useGameState.ts:457-459, :267-273.
13. **Empty hero slot maps persist:** a hero dropped from the server's `heroEquipment` keeps an empty `{}` in the client copy. Source: src/composables/useGameState.ts:287-301.
14. **`refreshLobby` never updates `lastLoadedAt` after a background refresh**, only when `isReady` turns true, so the "just loaded" skip applies only to the first load per account. Source: src/composables/useLobbyRefresh.ts:59, :88-90.
15. **Debug output in production code:** `saveHeartbeatSnapshot` logs `[Persistence] Saving heartbeat snapshot at: …` with `console.log` every 3 s in all builds. Source: src/game/scenes/RunScene.ts:937-941.
16. **`useRunSession.resetRunState` resets the lobby tab to `home` on every run start and end**, so the lobby always reopens on Home after a run. Source: src/composables/useRunSession.ts:25-30.

## Files covered

- src/composables/useGameState.ts
- src/composables/usePersistence.ts
- src/composables/useLobbyRefresh.ts
- src/composables/usePlayerActions.ts
- src/composables/useRunSync.ts
- src/composables/useGameplaySync.ts
- src/composables/useConnection.ts
- src/composables/useHealthProbeLoop.ts
- src/composables/useRunSession.ts
- src/composables/useAuth.ts
- src/composables/useAdmin.ts
- src/composables/useBridge.ts
- src/composables/useCharacterStats.ts
- src/composables/useDevTools.ts
- src/composables/useEnhancement.ts
- src/composables/useEquipWithTransfer.ts
- src/composables/useEquippedWeapon.ts
- src/composables/useHeroArt.ts
- src/composables/useInventory.ts
- src/composables/useJoystick.ts
- src/composables/usePassiveSkillTree.ts
- src/composables/useStageManager.ts
- src/composables/useUpgrade.ts
- src/types/save.ts
- src/types/ids.ts
- src/types/auth.ts
- src/vite-env.d.ts
- src/api/tokenSet.ts
- src/api/uuid.ts
- src/data/equipment.rules.ts
- src/game/util/buildHeartbeatSnapshot.ts
- src/components/meta/FreshStartNotice.tsx
