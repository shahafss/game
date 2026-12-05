# Brief 07: Meta UI (lobby)

Source: `docs/unity-rewrite/inventory/07-meta-ui.md` ("07"). Only what shapes the architecture.

## Screens

**Tabs** (bottom bar, fixed order; the view is rebuilt on every switch, so local view state resets):

| Tab | Shows | Main actions |
|---|---|---|
| Home | account button, hero carousel, 50-stage carousel in a full-screen picker (no jump chips; see inventory 07 items 35-40), stage card (length, best time, material %, per-hero XP %), START BATTLE + error/notice lines | select hero, stage, difficulty (global Normal/Hard); Start (follows the *viewed* stage) |
| Character | paper doll (7 slots around an animated hero rig with aura), ATK/HP bar, 8-row stats panel with 4 coloured contributions each, inventory grid | equip/unequip via slot picker sheet or tooltip; transfer from another hero (confirm) |
| Shop | placeholder | none |
| Blacksmith | header + own currency bar, Upgrade/Enhance switch, inventory panel + anvil (side by side, stacked when narrow), result banner | upgrade, dismantle (confirm if options), enhance (stone, staged reveal), reset (purity stone, confirm) |
| Skills | fixed 300 × 788 px tree (28 nodes, SVG edges, branch labels), detail panel, points badge | +1 rank (inline fork confirm: final, no reset) |

**Full-screen states:** Connection required (loading / offline / server unreachable / guest rate-limited / accounts disabled; Retry, auto-continue, backoff health probe); Session ended (guest lost vs expired/invalid; Sign in again, Continue as new guest; shows even over a run).

**Dialogs:** Resume run (stats, skills, items; Resume / Surrender & Collect); Run active elsewhere (Cancel / Abandon and start); slot picker (bottom sheet); transfer confirm; item tooltip (single or EQUIPPED + SELECTED side by side with ▲/▼ deltas); material tooltip (modal); generic ConfirmDialog (dismantle, reset, guest-leave warning, delete account with password).

**Notices:** run-elsewhere banner (view-only lobby, pushes it down; Abandon run + confirm); Fresh start and Guest reminder (one time each); per-scope action notices; Blacksmith banner; locked-item bubble; run notice under Start.

**Account** and **Admin** are full-screen layers (below).

## Navigation model

- No router or back stack. One `activeTab`, reset to Home on every run start and end.
- The battlefield is always alive underneath, hidden outside a run. Layers show by flags (`inRun`, gate, account/admin open, run-elsewhere, session ended), not by navigation.
- Layer order, low to high: battlefield → lobby shell (background, views, tab bar) → modals/sheets/tooltips → Account / Admin → run-elsewhere banner and confirm → one-time notices → connection gate → session ended → toasts. Tooltips must paint above the tab bar (07 "Design tokens" zIndex, edge case 25).
- Blocking: the gate replaces the lobby; session ended covers everything, a run included. The resume dialog covers the lobby *and tab bar*, so gear cannot change before Resume (decision #3 relies on it).
- Account opens from the Home button or the guest reminder; Admin only from Account; starting a run closes both. Run end → result screen (06) → Home.

## Shared action layer

- One endpoint `POST /player/actions {requestId, action}` returns `{state, result}`; the whole state replaces the client copy.
- Local pre-checks in order: view-only (run on another device) → state not loaded → offline (+ one `/health` probe) → item checks (exists, locked by a running run, wrong class). Refused with fixed texts; nothing sent.
- **Optimistic:** equip, unequip, hero/stage/difficulty selection; rolled back on refusal. Selections: one in flight per field, newest intent wins, Start waits for them.
- **Wait for server:** upgrade, dismantle, enhance, reset, rank-up, with pending buttons.
- Single-flight: one non-selection action at a time; others get "Please wait…".
- One retry on network error, same request id. Refetch after a network rollback, ITEM_IN_RUN, RUN_ACTIVE, and on reconnect. An account switch drops in-flight answers and clears notices.
- Notices: one text per scope (hero, stage, equipment, upgrade, enhancement, skills), cleared by tap or next attempt.
- Lobby refresh (`GET /player/state`): on Home, focus/foreground, every 15 s; not in a run, offline or hidden; 2 s minimum gap.
- Connection status: offline from the OS, unreachable after network errors/timeouts/502–504. Texts port verbatim (07 "Data").

## Account screens

- Every player always has an account: a guest is auto-created (not offline, not after a rate limit, not while a session-ended reason shows).
- States: guest, email (verified or not), unknown-kind. Actions: Add email (guest upgrade), Sign in (warns when guest progress would be lost), Forgot password, Resend verification, Sign out (email only), Delete account (password for email; a new guest follows), Admin panel, Close. Register exists but is unreachable (oddity 2).
- Switching account or signing out first abandons the old run (≤ 5 s), clears game and admin state, refetches.
- Verification is polled every 3 s for 10 min while the screen is open, plus on focus.
- **Browser assumptions:** email links open **server-hosted HTML pages** (`/auth/verify-email?token=`, `/auth/password-reset?token=` form + POST; `server/src/auth/pages.controller.ts`) that never link back to the game. No deep links needed; focus re-check maps to app resume. Also browser-only today: online/offline and visibility events, multi-tab session adoption (07 edge case 19), clipboard.

## UI techniques required

- Infinite-loop hero carousel (3 heroes, 9-slot strip, silent jump), tap-only.
- Stage carousel: snap scroll with swipe, "settled" detection (150 ms idle), instant jumps, 3-dot window; arrows only without touch.
- Scroll grids: inventory (auto-fill tiles, fixed max height, up to a few hundred items), material stacks; picker and admin lists.
- Scrolled fixed-size skill tree with drawn edges and positioned nodes.
- No drag and drop.
- Tooltips are **tap-to-open**, placed beside the tile with flip/clamp, closed by any outside press. Hover only dims tabs.
- Lobby canvases: still hero portraits with equipped looks, and the animated hero rig (Idle 0.75×, random blinks, level glow rings) fitted to its frame, paused when hidden. Rig maths shared with the run (02).
- Effects: per-hero gradient backgrounds with 25 seeded particles and a masked slide on hero change; pulsing level glows (10 steps), aura gradient, shine sweeps, gradient text, tab-bar blur, vignette, staged reveals, spinners.
- Fonts: system stack plus a serif title; emoji serve as icons (tabs, slots, skill nodes) and need art or an emoji font on every platform.

## Layout assumptions

- Portrait, phone-first; rem sizes with max widths (stage carousel and account column 26rem, picker 30rem). Wide screens centre narrow columns; only the Blacksmith goes two-column (above 54rem). No landscape layout.
- Safe areas on the top currency bar and bottom tab bar; touch targets ≥ 44 px; no zoom, text select or overscroll.
- Fixed pixels: skill tree, tooltip width, inventory scroll height.

## Design tokens

About 30 base colours, 5 rarity colours (fg/bg/glow), 2 material colours, 3 hero themes (accent, gradients, borders), 8 spacing steps, 5 radii, 7 font sizes, z-index set (~12), 3 shadows, 3 transition speeds, 10 glow steps and 5 aura steps (numeric tables), button variants. Full values in 07 "Design tokens". Hero count (3) is hard-coded across theme tables (oddity 14).

## State read and saved

- From the server state: currencies, materials, inventory, per-hero equipment, selections, unlocked stages, per-hero progression, skill ranks, best time, active run ref (locked item ids), has-progress.
- Local only: auth record (account, reminder seen, ended reason), tokens, device key. No UI preferences persisted.
- Client-derived: stats with contributions, upgrade preview, skill node states, per-stage material and XP factors.

## Shop

Placeholder only: shows gold and diamonds, no actions, nothing for sale. Currencies today: gold and diamonds (both earned in play). Paid gems are planned but nothing exists.

## Admin panel

In the game client, opened from Account; admin flag asked of the server each time, never stored. Find a player by id or email; view balances and items; build a change (currencies within limits, item grants, item removals, required reason) → confirm → idempotent apply with a "lost answer" lock and resend; paged history. DEV-only grant buttons also sit in the Blacksmith (oddity 24).

## Oddity decisions affecting this area

- **#15 (fix):** per-stage best time on each card (needs a server change: one best time per account today); make the no-account screen and register flow reachable or remove them; one unit for attack speed/crit damage everywhere; replace stale texts ("Coming in M11", delete-account warning, raw ids in banners).
- **#14 (fix):** joystick only during a run; lobby input never feeds it.
- **#3:** the run uses the server's start loadout, not the lobby's; the resume dialog keeps blocking the lobby, tabs included.
- **#4:** the resume dialog's Surrender reports `surrender`, like the pause menu.
- **#10:** full-resolution sharpness applies to lobby canvases (capped at 3× today).

## Open points for the architect

- UI toolkit: snap carousels with swipe, nested scrolls, tooltips above everything, an animated rig inside UI, glow/gradient/mask effects, a scrolled tree.
- Where the action layer, refresh loop and connection status live, and how they talk to the simulation (synchronous bus today).
- PC (Steam): hover vs tap tooltips, keyboard/gamepad navigation (none today beyond Enter/Space), mouse wheel on carousels, landscape/wide layouts (portrait only today).
- Phones: Android back button (no back stack today); app suspend/resume replaces visibility/focus.
- Multi-tab session adoption has no native equivalent: drop or replace.
- Admin panel and DEV grants in Unity, or a separate web tool.
- Minor oddities to fix or keep (07 "Oddities" 6, 8, 16–18).
- Shop structure for paid gems (store APIs differ per platform).
