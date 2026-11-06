# Feature Specification: Admin Panel for Player Currencies and Items

**Feature Branch**: `024-admin-panel` (created from `dev` by the user 2026-11-03, after the starter-weapons change)

**Created**: 2026-11-03

**Status**: Draft

**Input**: User description: "An admin panel where admin users can grant or remove items for a player account, and also grant or remove gold, gems (diamonds) and other currencies (materials such as scrolls and stones)."

Context: the development tools (`/dev/player/grant`, `/dev/player/reset`) already grant currencies and items, but they exist only on development servers and only act on the caller's own account. The admin panel is the production-safe tool: it works on the live server, acts on any player account, and is limited to admins. Constitution VII requires admin actions to be "authenticated as admin-only and recorded with who did them and why"; Constitution VIII requires every currency and item change to be in the append-only ledger.

## Clarifications

### Session 2026-11-03

- Q: How should an account become an admin? → A: An allowlist of admin account ids in the server's environment settings; admins sign in as usual.
- Q: Where should the admin panel live? → A: A hidden screen inside the game app, shown only to admins.
- Q: What happens when a removal is larger than the player's balance? → A: The whole change is refused; nothing is removed down to zero.
- Q: Should the panel also change hero XP, stage unlocks or equipping? → A: No; only items and currencies (FR-019).
- Q: Can the admin choose a granted item's options? → A: No; kind, rarity, level (0–15) and copies only, with no enhancement or drop options (FR-010).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Find a player and see what they own (Priority: P1)

An admin opens the admin panel, looks up a player account, and sees that account's current gold, diamonds, each material count (the four scroll ranks, enhancement stones, purity stones) and its items (name, slot, rarity, level, whether and by which hero it is worn).

**Why this priority**: every grant or removal starts from finding the right account and seeing its current balances; without it the admin acts blind.

**Independent Test**: as an admin, look up a known test account and compare the shown balances and items with what that player sees in the game.

**Acceptance Scenarios**:

1. **Given** an admin is signed in, **When** they look up an existing player account, **Then** the panel shows that account's gold, diamonds, every material count and every item it owns.
2. **Given** an admin is signed in, **When** they look up an account that does not exist, **Then** the panel says no account was found and shows nothing else.
3. **Given** a player who is not an admin, **When** they try to open the panel or call any admin action, **Then** they are refused and see none of another player's data.
4. **Given** a visitor who is not signed in, **When** they try to open the panel or call any admin action, **Then** they are refused.

---

### User Story 2 - Grant or remove gold, diamonds and materials (Priority: P1)

An admin enters an amount of gold, diamonds or any material (scroll of each rank, enhancement stone, purity stone) to add to or take from the player's account, writes why, and applies it. The player's balance changes at once, and the player sees the new balance the next time their game loads its state.

**Why this priority**: correcting balances (refunds after a bug, compensation, test setups on production) is the main reason the panel exists.

**Independent Test**: grant 500 gold and 3 enhancement stones to a test account, then remove 200 gold; check the account shows +300 gold and +3 stones and that the history records both changes with the admin and the reason.

**Acceptance Scenarios**:

1. **Given** a player with 1,000 gold, **When** an admin grants 500 gold with a reason, **Then** the player has 1,500 gold and the change is recorded with the admin's account, the reason and the time.
2. **Given** a player with 1,500 gold, **When** an admin removes 200 gold with a reason, **Then** the player has 1,300 gold and the removal is recorded the same way.
3. **Given** an admin applies one change that adds gold, adds diamonds and removes two materials together, **When** it is applied, **Then** all parts apply together or none do.
4. **Given** a player has 2 purity stones, **When** an admin tries to remove 5, **Then** the whole change is refused, nothing changes (not even other parts of the same change), and the panel says how many the player has.
5. **Given** an admin submits a change without a reason, or with an amount of zero, a negative, a fraction or above the allowed maximum, **When** it is sent, **Then** it is refused and nothing changes.
6. **Given** an admin's request is sent twice (a double tap or a retry after a lost answer), **When** both arrive, **Then** the change applies exactly once.
7. **Given** the player is in a run or on another device while an admin changes their balance, **When** the player's game next loads its state, **Then** it shows the new balance; nothing the player earns in the meantime is lost.

---

### User Story 3 - Grant or remove items (Priority: P1)

An admin picks an item from the game's item catalog (any of the 7 slots and the themed items), chooses its rarity and upgrade level, and grants it to the player with a reason; the item appears in the player's inventory like a dropped item, with its stats rolled the same way. An admin can also pick one of the player's items and remove it, with a reason.

**Why this priority**: restoring a lost item or taking back one granted by a bug is the other half of the feature request.

**Independent Test**: grant a rare +7 sword to a test account, check it appears in the player's inventory with that rarity and level; remove it again and check it is gone and both changes are in the history.

**Acceptance Scenarios**:

1. **Given** an admin is viewing a player, **When** they grant a catalog item with a chosen rarity and a level from 0 to 15 and a reason, **Then** the player owns a new item of that kind, rarity and level, unworn, with base stats rolled the same way as an item that drops in a run, and the creation is recorded with the admin and the reason.
2. **Given** an admin grants several copies of an item at once, **When** it is applied, **Then** the player gets that many items, each recorded, all together or none.
3. **Given** a player owns an item that no hero wears, **When** an admin removes it with a reason, **Then** the item is gone from the player's inventory and the removal is recorded with the item's description, the admin and the reason.
4. **Given** a player owns an item that a hero wears, **When** an admin removes it, **Then** the hero no longer wears it and the item is gone, as one change.
5. **Given** an admin tries to grant an item that is not in the catalog, a rarity that does not exist or a level outside 0 to 15, or to remove an item the player does not own, **When** it is sent, **Then** it is refused and nothing changes.
6. **Given** the item to be removed is in the loadout of the player's run in progress, **When** the admin removes it, **Then** the item is removed from the account; the run in progress keeps the stats it started with and the run's end does not bring the item back.

---

### User Story 4 - See what admins changed (Priority: P2)

An admin opens a player's admin history and sees every admin change made to that account: when, by which admin, what changed (currency amounts, items granted or removed) and the reason written.

**Why this priority**: the record is required by the constitution and lets the admin check or undo past corrections; the changes themselves (US2, US3) already write it, so the view is a smaller, separate slice.

**Independent Test**: make two admin changes to a test account and check the history lists both, newest first, with all their details.

**Acceptance Scenarios**:

1. **Given** admin changes were made to a player, **When** an admin opens that player's admin history, **Then** each change is listed with its time, the admin who made it, every currency and material amount, every item granted or removed, and the reason.
2. **Given** a player's admin history, **When** anyone looks at the ledger, **Then** admin changes are never edited or deleted; a mistake is undone by a new, opposite admin change.

---

### Edge Cases

- Two admins (or two tabs) change the same player at the same time: both changes apply in order, neither is lost, and a removal is checked against the balance at the moment it applies.
- An admin changes a player while that player's own action (an upgrade, a run end) is applied: the two never mix; each sees the other's result.
- An admin looks up their own account: allowed; the same rules and records apply.
- A guest account (no email): it can be found by its account id (not by email) and changed like any other account (FR-006).
- A grant would push a balance above the largest amount the game can store: refused, nothing changes.
- The admin is signed out or loses admin rights while the panel is open: the next action is refused.
- The panel is opened on a phone: it is usable by touch (the admin is currently the only player and plays on a phone).

## Requirements *(mandatory)*

### Functional Requirements

**Access**

- **FR-001**: Only admins can open the panel or use any admin action; every admin action is checked on the server for every request, not only when the panel opens.
- **FR-002**: An account is an admin when its account id is in the list of admin account ids in the server's environment settings. The admin signs in to the game as usual; there is no separate admin sign-in and nothing about admin rights is stored with the account. An empty or missing list means there are no admins and every admin action is refused. Changing the list takes effect when the server restarts.
- **FR-003**: The panel is a hidden screen inside the game's own app, using the admin's normal game sign-in. Its entry is shown only when the server says the signed-in account is an admin; for everyone else no entry is shown, and reaching the screen anyway shows nothing but a refusal (the server check in FR-001 is what protects the data, not hiding the entry).
- **FR-004**: Refusals to non-admins MUST NOT reveal whether a looked-up account exists or any of its data.
- **FR-005**: Admin actions are rate-limited per admin, with limits that normal admin work stays well under.

**Finding a player**

- **FR-006**: An admin can find a player account by its account id or by its email (email accounts only), and sees its gold, diamonds, every material count and every item with its name, slot, rarity, level, options and the hero wearing it (if any).

**Currencies and materials**

- **FR-007**: An admin can grant or remove gold, diamonds and each of the six materials (four scroll ranks, enhancement stones, purity stones) on one player account; one change may combine several of them.
- **FR-008**: Amounts are whole numbers greater than zero and at most a set maximum per currency per change; anything else is refused.
- **FR-009**: A removal that is larger than the player's current balance at the moment it applies refuses the whole change; nothing is removed down to zero, and no balance ever goes below zero. The refusal tells the admin the current balance.

**Items**

- **FR-010**: An admin can grant any item in the game's catalog to a player, choosing its rarity (common to legendary) and its level (0 to 15), with a count of copies (at least 1, at most a set maximum per change). Its base stats are rolled on the server the same way as for a dropped item. It has no enhancement options and no drop options, and no hero wears it.
- **FR-011**: An item granted by an admin is marked as coming from an admin grant, so it can be told apart from dropped items.
- **FR-012**: An admin can remove any item the player owns; if a hero wears it, it is taken off in the same change.

**Recording and safety**

- **FR-013**: Every admin change requires a reason written by the admin (1 to 500 characters).
- **FR-014**: Every admin change is recorded in the append-only ledger with its own reason category for admin changes, the acting admin's account, the written reason, the time, and each currency, material and item change; balances stay explainable from the ledger alone.
- **FR-015**: Every admin change is atomic (all of it applies or none of it does) and safe to retry: a repeated request applies once.
- **FR-016**: After an admin change, the player's state version increases, so the player's game knows its copy is out of date and the next state it loads shows the change.
- **FR-017**: An admin can see a player's admin history (US4), newest first.
- **FR-018**: Admin actions never write passwords, tokens or email addresses into the server logs.

**Out of scope**

- **FR-019**: Hero XP and levels, passive points and skill trees, stage unlocks, equipping or unequipping (other than the take-off in FR-012), editing an existing item (its rarity, level or options), banning or freezing accounts, and leaderboards are not part of this feature.

### Key Entities

- **Admin**: an account whose id is in the server's admin list, allowed to use the admin panel; identified by its account id in every change it makes.
- **Player account**: the account an admin acts on; owns gold, diamonds, materials and items.
- **Admin change**: one applied request from an admin to a player: the currency, material and item changes, the admin, the written reason and the time; stored as one or more ledger entries with the admin reason category.
- **Admin-granted item**: an item created by an admin change; same shape as any other item, with its origin marked as an admin grant.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An admin can find a player and grant or remove a currency amount in under 1 minute, on a phone.
- **SC-002**: 100% of admin changes appear in the ledger with the admin, the reason and every amount; the player's balances equal the sum of their ledger entries after any mix of admin and normal changes.
- **SC-003**: 0 admin actions succeed for a non-admin or signed-out caller in tests that try every admin action that way.
- **SC-004**: A request sent twice, or two admin changes sent at the same moment, never duplicate or lose gold, diamonds, materials or items (checked by tests that send repeated and concurrent requests).
- **SC-005**: After an admin change, the player sees the new balance or item the next time their game loads its state, without signing out.

## Assumptions

- The user is currently the only admin and the only player; admin tools are used rarely, by hand.
- Player data may be wiped before the beta, so no migration of existing player rows is needed beyond adding what the feature itself stores.
- The development tools stay as they are (development servers only); the admin panel does not replace them.
- Admin-granted items follow the same rules as other items once granted (they can be upgraded, enhanced, dismantled, worn).
- The per-change maximum for amounts and item copies is set in the plan, large enough for real corrections and small enough to catch typos.
- The starter-weapons change made in another session (item source `starter`) is separate and not part of this feature.
