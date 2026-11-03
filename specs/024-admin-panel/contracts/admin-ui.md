# Contract: Admin panel UI (feature 024)

## Entry (FR-003)

- `AccountView` calls `useAdmin().refreshStatus()` on mount when `isOnline()` (the check `AccountView` already has) and a session exists; a failure leaves the entry hidden. On `isAdmin === true` it shows a button **"Admin panel"** (`data-testid="admin-entry"`). For everyone else nothing is shown.
- The button calls `openAdminView()`; `App.tsx` renders `<AdminView />` when `adminViewOpen` and not in a run, above the lobby like `AccountView`. Starting a run closes it.
- `AdminView` opened while `isAdmin` is not `true` shows only **"Admins only."** and a close button. Any `ADMIN_ONLY` answer clears `isAdmin` and shows the same text.

## Layout (390 px wide first, one column, touch targets ≥ 2.75rem)

`data-testid` in brackets.

1. Header: "Admin panel", close button [`admin-close`].
2. **Find**: one text field "Account id or email" [`admin-query`] and "Find" [`admin-find`]. Not found → "No account was found." [`admin-not-found`], nothing else shown.
3. **Player** (after a find) [`admin-player`]: account id (tap to copy), email or "Guest", gold, diamonds, each of the six materials with its name, then the item list [`admin-item-<itemId>`]: name, slot, rarity colour, `+level`, its options (stone and drop options, through the existing `ItemOptionsList`; FR-006), "Worn by <hero>" when worn, an "Admin" tag when `source = admin`.
4. **Change** [`admin-change`]:
   - Currency rows [`admin-currency-<currency>`]: a Grant/Remove switch and an amount field (whole numbers; the max shown as the placeholder).
   - Grant item [`admin-grant`]: slot filter, catalog item picker, rarity, level 0–15, copies 1–10, "Add" → a line in the draft list (removable).
   - Remove items: tapping an item in the player's list toggles it for removal (a worn item shows "will be taken off").
   - Reason [`admin-note`] (required, counter `n/500`).
   - "Review" [`admin-review`] is enabled only when the draft has at least one part, every amount is valid and the reason is 1–500 characters.
5. **Confirm** dialog [`admin-confirm`]: lists every part ("+500 Gold", "−2 Purity Stone", "+1 Rare Sword +7", "Remove Epic Ring +3 (worn by Archer)") and the reason; "Apply" [`admin-apply`] / "Back".
6. **History** [`admin-history`]: newest first; each change shows time, admin id (or "You"), the parts as above and the reason; "Load older" [`admin-history-older`] while `nextBefore` is not null.

## Behaviour

- Client checks mirror the server's limits (`src/data/admin.config.ts`) so most mistakes never leave the device; the server stays the authority.
- Apply keeps the draft's `requestId`. An answer that may have been lost (`offline`, `timeout`, `unreachable` from `src/api/http.ts`, or any 5xx including `INTERNAL`) locks the draft (no field can change) and shows "No answer from the server. Apply again to retry." with "Apply again" (the identical request, same id) and "Discard" (drops the draft and the player view; find the player again, since the first attempt may have applied). Only a 4xx refusal or a success starts a new id for the next draft.
- When the signed-in account changes or signs out, all admin state is cleared (status, view, history, draft) and the panel closes.
- The "Admin panel" button closes the Account screen and opens the panel; closing the panel returns to the lobby.
- Success: the player view is replaced by the answer, the draft is cleared, a notice "Change applied." shows, and the history reloads from the first page. If the target is the admin's own account, the admin's own player state is reloaded too.
- Refusal texts (`src/data/adminMessages.ts`):

| Code | Text |
|---|---|
| `ADMIN_ONLY` | Admins only. |
| `PLAYER_NOT_FOUND` | No account was found. |
| `BALANCE_TOO_LOW` | Can't remove {requested} {currency}: the player has {owned}. Nothing was changed. |
| `BALANCE_TOO_HIGH` | Can't add that much {currency}: the player has {owned} (max {max}). Nothing was changed. |
| `ITEM_NOT_FOUND` | An item to remove is no longer in the player's inventory. Find the player again. |
| `VALIDATION_FAILED` | Check the highlighted fields. (field names from `fields`) |
| `RATE_LIMITED` | Too many changes. Wait a moment. |
| other | Something went wrong. Nothing was changed. |

- Styles: `@emotion/css` objects at the bottom of each file, `rem`, transforms only for the overlay's open animation (`translate3d`).
