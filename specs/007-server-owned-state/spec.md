# Feature Specification: Server-Owned Player State

**Feature Branch**: `007-server-owned-state`

**Created**: 2026-10-15

**Status**: Draft

**Input**: User description: "Server-owned player state (roadmap step 2 in docs/vision.md; reuses feature number 007, replacing the stopped whole-save sync draft in specs/007-cloud-sync). The game becomes always online and the server owns all player state per constitution v2.0.0 Principle II, VII, VIII, IX."

Context: constitution v2.0.0 (2026-10-15) and `docs/vision.md` sections 6 and 11. Decisions already made by the user (2026-10-14): the game requires a connection, and nothing is playable offline; a solo run pauses while the connection is lost; the beta starts fresh, so progress stored only on devices is not moved into accounts; every currency and item change is recorded; and one account's progress never leaks into another account on a shared device.

## Clarifications

### Session 2026-10-15

- Q: On first launch, create a guest automatically, or keep the welcome screen? → A: Create a guest automatically (Story 4, FR-019, FR-019a, FR-019b).
- Q: A run is active on another device; what happens when a run is started here? → A: The player can abandon the other run (keeping its collected loot) and start the new one; a run continues only on the device that started it (Story 5, FR-014).
- Q: How is a boss chest's loot granted? → A: All at once when the chest opens, keeping the spill animation and then pulling the items to the hero (FR-010).
- Q: Should debug shortcuts work against a development server? → A: Yes. Dev runs on a development server skip the plausibility limits; production never accepts them (FR-026).
- Q: Guest creation limit per network? → A: Keep 10 per hour per IP in production, with a retry message when it's hit (Edge Cases).
- Q: May the game keep a random per-install key to know which install started a run? → A: Yes. It is never used for identity, sign-in or tracking, and every run request is checked against it, so only the starting device can continue a run (FR-014).
- Q: What if the end-of-run report can't reach the server? → A: The results screen shows "Saving your results…" and retries; after a timeout it falls back to the lobby and keeps sending in the background and on the next launch (FR-015a).
- Q: Who measures the phone frame-rate target (SC-007)? → A: The user, on a real mid-range phone; agents measure on desktop.
- Q: A run is abandoned from device B while device A, offline, collected loot. Is A's loot granted later? → A: No. Abandoning is the player's choice; the abandon dialog warns that unsaved loot will be lost (FR-014, FR-015a).
- Q: When does a guest count as having progress? → A: Once it has earned or spent anything; starting a run alone doesn't count (FR-019a).
- Q: When is the old local save deleted on the fresh start? → A: When the notice is dismissed; until then the notice shows again (FR-027).
- Q: Lobby answers can reach the game in a different order than the server handled them. How does the game pick the newest state? → A: The player state carries a version that the server increases on every change; the game applies a state only when its version is newer (FR-007).
- Q: The stage list used to jump to and select the highest unlocked stage on every lobby visit. Keep that? → A: No. The lobby shows the stage the server has selected and changes it only when the player picks one. When a run's end unlocks a stage, the server also selects it, so the player lands on the newly unlocked stage.
- Q: The unused `meta:item-upgraded`/`meta:item-dismantled` bridge events: keep or remove? → A: Remove them (Principle VI).
- Q: Should a dev run's end report be capped at the stage's wave count? → A: Yes. Dev runs skip the time and kill-gold limits, but can't report more waves than the stage has (FR-026).
- Q: Should dev runs write review flags? → A: No; they're debug runs (FR-026).
- Q: An item a run dropped is already in the account while the run is going, so another device's lobby could dismantle it before the run's results show it. What happens? → A: While the run is active, its items can't be equipped, upgraded or dismantled on any device. They show greyed out on both inventory screens, with a message on tap (FR-010a).
- Q: A repeated run end (same `requestId`) after one of the run's items was dismantled: should its result leave that item out? → A: No. A repeat returns the result stored at the end, unchanged (contracts/player-api.md).
- Q: The account changes while the old account's run has ended but its end report hasn't been delivered. What happens? → A: The game first tries to deliver the end report with the old session; it abandons the run only if that fails (FR-015a).
- Q: An end report answered `RUN_NOT_ACTIVE` (the run expired before its report arrived): which text? → A: The "expired" text: "Your last run expired before its results could be saved."
- Q: A claim or end report that the server answers with an internal error every time blocks new runs. What happens? → A: The game gives up on it after 3 consecutive internal errors and shows a message that some results from the last run couldn't be saved (FR-015a).
- Q: The connection is lost after the lobby has loaded. Does the connection-required screen come back? → A: No. The lobby stays, and its actions are refused locally with "Connection required" (FR-018).
- Q: Is Start run refused while offline? → A: Yes. Like other lobby actions, it's refused locally with "Connection required" and sends nothing (FR-018).
- Q: An email session that ends for any reason other than expiry (for example refresh-token reuse) outside a run: new guest automatically, or offer to sign in again? → A: Offer to sign in again ("Sign in again" or "Continue as a new guest"), for every ended email session (FR-019, FR-021).
- Q: The guest reminder's "Add email": open the account screen, or the add-email form directly? → A: The add-email form directly (FR-019b).
- Q: Texts the contract didn't give? → A: The FR-019a warning is "This guest account's progress will be lost once you leave it. Continue?"; the session-ended screen reuses "Your session expired. Sign in again." / "You've been signed out. Sign in again."; the guest reminder reuses the guest notice text with "Add email" / "Not now" (contracts/client-state.md).
- Q: A guest's session ends (theft detection, deletion, an unknown token), in or out of a run: what does the player see? → A: An honest screen, "This guest account can't be restored. Its progress is lost.", with only "Continue as a new guest" (no sign-in option on it; signing in stays on the account screen). Guest recovery is out of scope for now (FR-021).
- Q: An access token that fails the server's check (for example after a signing-secret change) ends the session at once, without trying the still-valid refresh token. Keep it? → A: No. The client refreshes once first, and ends the session only if the refresh also fails. Theft detection on refresh-token reuse stays as it is.
- Q: A late answer to a request sent under one account could be retried with another account's tokens when another tab switches account at the same moment. Fix it now? → A: Yes, properly: the saved token set records its account id, and a request is only refreshed or retried with a set of the same account. Saved sets without the id count as unknown (no retry under a rotated set) and gain it on their next refresh (FR-023).
- Q: Show gold and diamonds at 0? → A: Yes; the currency bar always shows both (T077).
- Q: With no account yet, guest creation failed while offline or the server was down: retry by itself when the connection is back? → A: Yes, like the existing-account refetch (FR-019, T077).
- Q: The server is down while the device is online: how does the connection-required screen notice it's back? → A: Only while that screen shows "Can't reach the game server", it checks `/health` in the background (every few seconds, backing off to about 30 s) and continues by itself when it answers: creates the guest, or reloads the state (T078).
- Q: After the guest-creation limit (429), does coming back online retry by itself? → A: No. The guest-limit screen waits for the player's Retry, on every path (T078).
- Q: Does the background `/health` probe also run after a 500 or 429 (the server answered, so it is reachable)? → A: No. It runs only after a reachability failure (no answer, timeout, 502 to 504); a 500 or 429 waits for the player's Retry. It also pauses while the page is hidden (T079).
- Q: When the page becomes visible again on that screen, does the probe wait its grown pause? → A: No. It checks `/health` right away, then continues its schedule (T080).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A player's progress lives in their account (Priority: P1)

A player opens the game, has an account (guest or email), and plays as today: they pick a hero and stage, run, earn gold, diamonds, items, hero XP and passive points, equip gear, upgrade items, unlock skill-tree nodes and stages. Every change is made and kept by the server. When they open the game on another device, or after clearing app data, and sign in to the same account, everything is exactly as they left it.

**Why this priority**: This is the foundation for everything on the roadmap (leaderboards, trading, gems). Without it no later feature can be trusted.

**Independent Test**: On device A, reach a known state (gold, diamonds, two items equipped on two heroes, one item upgraded, a skill node unlocked, stage 2 unlocked). Sign in to the same account on device B and confirm the lobby shows the identical state. Then change something on B and confirm A shows it after returning to the lobby.

**Acceptance Scenarios**:

1. **Given** a signed-in player in the lobby, **When** they equip or unequip an item, select a hero, stage or difficulty, unlock a skill-tree node, or upgrade an item, **Then** the server checks the action against the account's current state and applies it or refuses it, and the lobby shows the server's result.
2. **Given** an action the account can't afford or isn't allowed (not enough gold, diamonds or passive points, an item it doesn't own, a locked node or stage, an item already at max level), **When** it is sent, **Then** the server refuses it, nothing changes, and the player sees a short reason.
3. **Given** an upgrade attempt, **When** it is sent, **Then** the server decides success or failure using the published odds, charges the cost, and the player sees the result; the odds are shown before the player confirms.
4. **Given** the player has an account on two devices, **When** they make a change on one and then open, or return to, the lobby on the other (by switching back to the app or navigating back to the lobby), **Then** the other device shows the change within 5 seconds of the lobby appearing.
5. **Given** the player taps an action twice quickly, or the connection drops after the request was sent, **When** the request is retried, **Then** the action happens at most once (no double upgrade cost, no duplicated item).
6. **Given** any change to the account's currencies or items, **When** it is applied, **Then** it is recorded with the account, the change, the reason (for example run reward, upgrade cost) and the time, so the current balances can be explained from the record.

---

### User Story 2 - Runs are started and rewarded by the server (Priority: P1)

The player starts a run. The server records the run (hero, loadout, stage, difficulty) and gives it the information that decides its chance-based events, including which items it can drop. During the run, collected loot is reported to the server and kept, as it is today. When the run ends (victory, death or surrender), the server grants the hero XP, gold, passive points, stage unlocks and highest-wave record from the result, but only within limits it can justify for that stage, difficulty and time played.

**Why this priority**: Rewards are where cheating would enter. Server-owned state without server-granted rewards would only move the cheating to the run result.

**Independent Test**: Play a normal run to victory and confirm the rewards match what the game shows today. Then send the server a run result claiming far more gold or waves than the stage allows, or loot the run could not drop, and confirm it grants nothing beyond the limits and records the refusal.

**Acceptance Scenarios**:

1. **Given** a player in the lobby with a connection, **When** they start a run, **Then** the server records it as the account's active run, and the run uses the server-provided information for every chance-based event that affects its result (including drops).
2. **Given** a run in progress, **When** the player collects a gear drop or opens a boss chest, **Then** the server checks that the run could drop it and that it wasn't already collected, then grants it; the loot is the player's from that moment, even if the run is later lost or abandoned. A chest's whole contents are granted when it opens; its items still spill onto the ground and are then pulled to the hero, as a visual.
3. **Given** a run ends with victory, death or surrender, **When** the result is reported, **Then** the server grants rewards using the same rules the game uses today (hero XP, kill gold, passive points, next-stage unlock on victory, highest wave), and the results screen shows what the server granted.
4. **Given** a reported result or collected loot that is outside what the stage, difficulty and time played allow (for example more waves than the stage has, more gold than possible, an item the run couldn't drop, a run ending faster than possible), **When** the server checks it, **Then** it grants nothing beyond what is justified, tells the game the result couldn't be verified, and records the refusal for later review.
5. **Given** a run that was started but never ended (app closed and not resumed), **When** 24 hours pass since its last activity, **Then** the server ends it as abandoned: loot already collected stays, no end-of-run rewards are granted.
6. **Given** an account with an active run, **When** a new run is requested, **Then** the rule in Story 5 applies.

---

### User Story 3 - The game needs a connection, and handles losing it gracefully (Priority: P1)

The game requires a connection. Without one, the player sees a clear "connection required" screen with a retry option instead of the lobby. If the connection drops during a solo run, the run pauses with a "reconnecting" message and continues when the connection returns. Short drops in the lobby don't lose anything: an action either happens or clearly doesn't.

**Why this priority**: The always-online decision only works if a drop never loses progress or confuses the player; mobile connections drop often.

**Independent Test**: Launch with no connection and confirm the connection-required screen. Start a run, cut the connection mid-run, confirm the run pauses, restore it and confirm the run continues and its rewards arrive. Cut the connection during an upgrade request and confirm the upgrade either happened once or not at all after reconnecting.

**Acceptance Scenarios**:

1. **Given** no connection at launch, **When** the game starts, **Then** it shows a connection-required screen with retry, and the lobby is not shown with stale or empty data.
2. **Given** a solo run in progress, **When** the connection drops, **Then** the run pauses within 1 second of the game noticing, shows that it is reconnecting, and resumes only when the connection is back; nothing in the run advances while paused.
3. **Given** the connection is lost in the lobby, **When** the player tries an action, **Then** the game says a connection is required, and nothing changes until it is back.
4. **Given** the connection drops after an action was sent, **When** it returns, **Then** the game shows the server's real state (the action applied once, or not at all).
5. **Given** the server is unreachable or down, **When** the player opens the game, **Then** they see the connection-required screen (with a "server unavailable" wording when the device is online but the server isn't reachable).

---

### User Story 4 - Every player has an account (Priority: P2)

Since progress lives on the server, every player needs an account. "Play without account" and the first-launch welcome screen go away: on first launch the game creates a guest account automatically and goes straight to the lobby. A returning player signs in from the account screen; a guest that has never been played is replaced without a warning. Because a guest exists only on one device until it has an email, the game reminds guests to add an email.

**Why this priority**: Required by the always-online design, but it reuses the account flows from feature 006, so it is mostly a change to the first-launch path.

**Independent Test**: On a fresh install with a connection, confirm the game creates a guest and opens the lobby with a brand-new player state, with no welcome screen; sign in to an existing email account from the account screen and confirm its state appears with no warning (the guest was never played); then sign out and confirm a new guest is created.

**Acceptance Scenarios**:

1. **Given** a first launch with a connection, **When** the game starts, **Then** it creates a guest account without asking and shows the lobby with a brand-new player state (as a new player gets today); no welcome screen is shown.
2. **Given** a device with no account (after sign-out, account deletion, or a session that ended), **When** the game would show the lobby, **Then** it creates a new guest the same way; no player state from the previous account remains visible on the device. A session that ended for an email account first offers to sign in again, with "Continue as a new guest" as the alternative.
3. **Given** a guest that has never earned or spent anything beyond the starting state, **When** the player signs in to another account, **Then** no "guest will be lost" warning is shown and the unused guest is deleted on the server.
4. **Given** a guest that has progress, **When** the player signs in to another account, **Then** the feature 006 warning (with "Add email first") is shown and says the guest's progress will be lost.
5. **Given** a guest that has progress, **When** they finish their first victory, and on every visit to the account screen while still a guest, **Then** the game reminds them that progress is tied to this device until they add an email, with a direct way to add one. The reminder after the first victory is shown once and can be dismissed.
6. **Given** a newly created account (guest or email), **When** it is created, **Then** the server creates its starting player state.
7. **Given** an account is deleted, **When** deletion completes, **Then** its player state and its change record are deleted with it.

---

### User Story 5 - One account on more than one device (Priority: P2)

A player uses the same account on a phone and in a browser. Both always show the server's state; there is never a "which save do you want" choice, because there is only one. Only one run can be active per account. A run continues only on the device that started it; starting a run on another device asks the player to abandon the active one first (its collected loot is kept, its end-of-run rewards are not granted).

**Why this priority**: Multi-device play is common for a web + mobile game, and the rule decides whether running two devices at once can multiply rewards.

**Independent Test**: Start a run on device A and collect an item; on device B, start a run, confirm the "run in progress on another device" choice, abandon it, and confirm the item is kept, the new run starts, and device A can no longer continue or report the old run.

**Acceptance Scenarios**:

1. **Given** the same account on two devices, **When** one changes the state, **Then** the other shows the change when its lobby is next shown or refreshed, and an action sent from the other device based on old state is checked against the current state (never applied blindly).
2. **Given** an account with a run active on another device, **When** the player tries to start a run here, **Then** they are told a run is in progress on another device and can cancel or abandon it. The dialog warns that loot from that run which hasn't reached the server yet will be lost. Abandoning keeps the loot already saved, grants no end-of-run rewards, and starts the new run.
3. **Given** a run was abandoned from another device, **When** the device that started it tries to continue, report loot or end it, **Then** the server refuses, and that device shows that the run was ended on another device and returns to the lobby.

---

### User Story 6 - Existing players start fresh (Priority: P3)

Players who played before this update had progress only on their device. The beta starts fresh: that progress is not moved into accounts. The first time the updated game starts on a device that has old progress, the player is told once that the beta started fresh and progress is now kept in their account.

**Why this priority**: Only affects the few current testers, and the decision is already made; it just has to be handled cleanly.

**Independent Test**: Install the previous version, play to get progress, update, and confirm the one-time notice appears, the lobby shows the account's server state (not the old local progress), and the notice never appears again.

**Acceptance Scenarios**:

1. **Given** a device with progress from a version before this feature, **When** the updated game starts, **Then** the player sees a one-time notice that the beta started fresh, and the old local progress is never shown, used or sent to the server.
2. **Given** that notice was dismissed, **When** the game starts again, **Then** it is not shown again, and the old local progress has been removed from the device. If the game closes before the notice is dismissed, it is shown again on the next start.

---

### Edge Cases

- Two actions are sent at nearly the same time from two devices (for example, both spend the last 100 gold): the server applies one and refuses the other; balances never go negative and items are never duplicated.
- The app is closed or crashes right after an action was sent: the next launch shows the server's state, in which the action happened once or not at all.
- A run on one device drops an item while the same account's lobby is open on another device: that lobby shows the item greyed out once its state refreshes; if it's stale and the player tries to equip, upgrade or dismantle the item, the server refuses and the lobby refreshes (FR-010a).
- A run's loot pickup report arrives after the run already ended: it is accepted only if the run could drop it, it was collected before the end, and it wasn't already granted.
- A run result is reported twice (retry after a lost response): the rewards are granted once.
- The session expires or is revoked during a run: the run pauses like a lost connection; once the player signs back in to the same account it can continue; signing in to a different account abandons it.
- The player is in a run when their account is changed on another device (for example an item they have equipped is upgraded there): the run keeps the loadout it started with; the lobby shows the new state afterward.
- The device clock is wrong: no reward, limit or expiry depends on the device clock; the server's clock is used.
- Automatic guest creation is refused because too many accounts were created from the same network in the last hour: the player sees "Couldn't create your account right now. Try again in a few minutes." with Retry.
- The server refuses an action because of rate limits: the player sees "too many requests, try again shortly"; normal play never reaches the limit.
- The game is built without a server configured: there is no lobby to show; the game shows that it can't connect. (Development builds may use a local server.)
- Development cheats (adding currency, unlocking stages) keep working in development builds only, by asking a development-only server function; they never exist in production.

## Requirements *(mandatory)*

### Functional Requirements

**Ownership and actions**

- **FR-001**: The server MUST be the only source of truth for each account's player state: gold, diamonds, passive points, inventory, per-hero equipment, hero XP and levels, skill-tree unlocks, unlocked stages, highest wave, and the selected hero, stage and difficulty.
- **FR-002**: The game MUST change player state only by asking the server to perform an action. The server MUST check each action against the account's current state (ownership, cost, limits, unlock rules) and apply it completely or not at all. The game MUST NOT send player state for the server to store as given.
- **FR-003**: Every action MUST be safe to retry: a repeated request (double tap, retry after a lost response) has the effect of a single request.
- **FR-004**: Actions that touch the same account at the same time MUST NOT lose or duplicate currency or items, and balances MUST never go negative.
- **FR-005**: Chance-based outcomes that change player state (upgrade success, which items a run can drop and their properties) MUST be decided by the server. The odds of every upgrade MUST be shown before the player confirms.
- **FR-006**: The lobby actions available today MUST keep working as server actions with the same rules and costs: equip and unequip (including moving an item from another hero), select hero, stage and difficulty, unlock a skill-tree node with passive points, and upgrade an item.
- **FR-007**: The game MUST show the server's state after every action. Choices that don't spend anything (equip, select) MAY appear at once and MUST revert if the server refuses them; actions that spend currency or involve chance (upgrades, skill nodes) MUST show their result only after the server answers.

**Runs**

- **FR-008**: A run that grants rewards MUST be started by the server, which records the account, hero, loadout, stage, difficulty and start time, and provides the information that decides the run's chance-based events. All randomness that affects the run's result MUST follow it.
- **FR-009**: The set of items a run can drop MUST be decided by the server at the start of the run; a run MUST NOT yield items outside it.
- **FR-010**: Loot collected during a run MUST be granted when collected (as today), after the server checks that the run could drop it and that it wasn't already granted. A boss chest's whole contents MUST be granted when the chest opens; its spilled items are then shown landing and being pulled to the hero, without a separate grant.
- **FR-010a**: While a run is active, the items it granted MUST NOT be equipped, upgraded or dismantled, on any device, so the run's results can still list them. The inventory MUST show them greyed out on both the Character and Enhancement screens; tapping one MUST show a short message explaining that it belongs to a run that is still going. They become usable when the run ends, is abandoned or expires.
- **FR-011**: When a run ends by victory, death or surrender, the server MUST grant the end-of-run rewards using today's rules (hero XP, kill gold, passive points by waves and difficulty, next-stage unlock on victory, condition-based stage unlocks, highest wave), each at most once per run.
- **FR-012**: The server MUST check every run result and loot report against limits it computes from the stage, difficulty and time elapsed on the server. Anything beyond those limits MUST NOT be granted, and the refusal MUST be recorded for review with the account, run and reason.
- **FR-013**: A run with no activity for 24 hours MUST end as abandoned: collected loot stays, no end-of-run rewards are granted.
- **FR-014**: An account MUST have at most one active run, which only the device that started it can continue: loot, progress and end reports for that run from any other device MUST be refused. Starting a run while another is active MUST ask the player to abandon the active run first; an abandoned run keeps its collected loot, grants no end-of-run rewards, and refuses any later report from the device that started it.
- **FR-015**: The ability to resume a run on the device after the app is closed MUST keep working as today, with rewards still granted by the server.
- **FR-015a**: Loot collected and run results reached while the server can't be reached MUST NOT be lost, except for a run the player abandoned from another device in the meantime (FR-014 wins: its unsaved loot is refused). They are kept on the device and sent when the connection returns, or on the next launch. When a run ends and its result can't be sent, the results screen MUST show "Saving your results…" and keep trying. After 15 seconds it MUST fall back to the lobby with "Your last run will be saved when the connection is back.", and keep sending in the background. A run whose end was already reached is never offered for resume. The rewards appear once the server accepts the result. A result the server can no longer accept (the run expired) is dropped with a short message.

**Connection**

- **FR-016**: Without a connection to the server, the game MUST show a connection-required screen with retry instead of the lobby, with different wording for "device offline" and "server unavailable".
- **FR-017**: When the connection is lost during a solo run, the run MUST pause until the connection returns and then continue; nothing in the run advances while paused.
- **FR-018**: When the connection is lost in the lobby, actions MUST be refused locally with a connection-required message, and after reconnecting the game MUST show the server's current state.

**Accounts**

- **FR-019**: Every player MUST have an account to play. "Play without account" and the first-launch welcome screen (feature 006) are removed: on first launch, and whenever the device has no account, the game MUST create a guest account without asking (after an email session ends, it first offers to sign in again). Sign-in and creating an email account stay available on the account screen.
- **FR-019a**: Signing in to another account from a guest that has no progress beyond the starting state MUST NOT show the feature 006 "guest will be lost" warning; the unused guest is deleted on the server. A guest with progress MUST get that warning, which says its progress will be lost.
- **FR-019b**: A guest with progress MUST be reminded that their progress is tied to this device until they add an email: once after their first victory (dismissible) and on the account screen, each with a direct way to add an email. No other reminders or pop-ups.
- **FR-020**: Creating an account (guest or email) MUST create the starting player state of a brand-new player on the server. Upgrading a guest to an email account keeps its existing state unchanged.
- **FR-021**: After sign-out, account deletion or a session ending, the device MUST stop showing the previous account's state at once, then continue as FR-019 says: a new guest is created, except that after an email session ends the player is first offered to sign in again, and after a guest session ends the player is told the guest can't be restored before continuing as a new guest.
- **FR-022**: Deleting an account MUST delete its player state, runs and change record.
- **FR-023**: When the device holds an account's state locally (for fast display), it MUST belong to that account only and MUST never be shown for, or sent on behalf of, another account.

**Record and protection**

- **FR-024**: Every change to an account's currencies or items MUST be recorded with the account, the change, the reason, the related action or run, and the server time. The account's current balances MUST equal the sum of its recorded changes.
- **FR-025**: Every player action MUST be rate-limited per account, with limits that normal play (including fast tapping in the lobby and loot-heavy runs) stays well under.
- **FR-026**: Development-only tools for changing player state MUST exist only in development builds and development servers, and MUST be refused by a production server. On a development server, runs started by a development build MAY skip the plausibility limits of FR-012, so debug shortcuts work.

**Fresh start**

- **FR-027**: Progress stored on devices before this feature MUST NOT be moved into accounts, shown, or sent to the server. The first time the updated game starts on a device that has such progress, it MUST show a notice that the beta started fresh, and remove the old progress from the device when the player dismisses it (the notice shows again until it is dismissed).

**Responsiveness**

- **FR-028**: Lobby actions MUST show their server result within 1 second for 95% of actions on a normal mobile connection (one with a round trip to the server of 300 ms or less); while waiting, the game shows that the action is in progress and blocks repeating it.
- **FR-029**: Reporting loot and run progress MUST NOT lower the run's frame rate or delay input.

### Key Entities *(include if feature involves data)*

- **Player state**: one per account; the currencies, inventory, equipment per hero, hero progression, skill trees, unlocked stages, highest wave and selections. Created with the account, deleted with it.
- **Item**: owned by exactly one account; has its base, slot, rarity, level, stats and invested diamonds. Created only by the server (run drops, starting state, development tools).
- **Account link on the device**: what ties a device to an account is the session saved on the device by feature 006 (no device ID or browser fingerprint is used for identity). Clearing the app's data loses a guest that has no email.
- **Install key**: a random key made once per install, used only to tell which install started a run (FR-014). It is never used for identity, sign-in or tracking.
- **Run**: one session of play started by the server: account, hero, loadout, stage, difficulty, start time, the information deciding its chance events and possible drops, the loot granted so far, its status (active, ended, abandoned) and result.
- **Change record entry**: one change to currencies or items: account, what changed, reason, related action or run, server time. Append-only.
- **Refusal record**: a run result or loot report that failed the server's checks: account, run, reason, time. Reviewed later (moderation tools are a later feature).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Signing in on a second device shows exactly the same player state as the first device in 100% of test cases, with no choice or merge step.
- **SC-002**: In a test of 1,000 randomly repeated, concurrent and retried actions, currency and item totals always match the change record, no balance goes negative, and no item is duplicated or lost.
- **SC-003**: 100% of run results and loot reports in a set of tampered test reports (impossible waves, gold, items or durations) are refused beyond the justified limits and recorded; 100% of results from normal play are granted in full.
- **SC-004**: 95% of lobby actions show their result within 1 second on a normal mobile connection.
- **SC-005**: A connection drop during a run never loses the run or its collected loot: in 20 trials of cutting and restoring the connection mid-run, the run resumes and rewards arrive in every case.
- **SC-006**: Rewards for a normal run (XP, gold, passive points, unlocks, drops) match what the same run gives before this feature, so the game's balance is unchanged.
- **SC-007**: Run frame rate with server reporting on is within 5% of the frame rate without it on a mid-range phone (measured by the user on a real phone; agents measure the same comparison in a desktop browser).
- **SC-008**: On a shared device, 0 test cases show or send one account's state for another account.

## Assumptions

- Builds on feature 006 accounts and sessions; guest upgrade keeps the same account and therefore the same state. A device is tied to an account only by its saved session; the per-install key exists only to recognise the install that started a run. Signing in with Google or Apple (a later feature) will make guests easier to recover.
- Game rules, costs, drop tables, upgrade odds and reward formulas stay as they are today; this feature changes who decides them, not the balance. Rebalancing, new slots, +15 upgrades and gems are later roadmap steps.
- Leaderboards, trading, moderation tools and real-time multiplayer are out of scope (later roadmap steps); this feature records the change history and refusals they will need.
- The device may keep a copy of the current account's state only to display it quickly; it is never trusted.
- Run checks are plausibility limits (maximum waves, gold, XP and drops for the stage, difficulty and elapsed time). Replaying runs on the server is a later step (constitution Principle IX).
- The 24-hour abandon window and the 1-second action target are defaults the plan may tune.
- Expected scale is up to about 100 players in the first year, on the existing single server; the budget is $60–80 per month.
- The previous whole-save sync draft for this feature number is replaced; its two answers (always ask on conflicts; no progress leaking between accounts) are covered here by "one server state, no conflicts" (FR-001) and FR-021/FR-023.
