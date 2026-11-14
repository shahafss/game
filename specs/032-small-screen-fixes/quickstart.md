# Quickstart: checking Small screen fixes (feature 032)

## Prerequisites

- Local Postgres running; `server/.env` with `DATABASE_URL` and `DEV_TOOLS=1`.
- Start both dev servers from `.claude/launch.json` (`server`, then `client`) with the built-in browser's
  `preview_start`; open `http://localhost:5173`.
- A dev build shows the Blacksmith's DEV grant buttons (`+ All gear` gives 21 items). Production builds do not; the
  layout targets below hold for both.

## 1. Blacksmith on a phone (FR-001–003, SC-001, SC-002)

1. Emulate **375 × 812**. Make sure the account has at least 20 items (`+ All gear`, then reload).
2. Character tab: measure one inventory tile's width (JS: the first tile's `getBoundingClientRect().width`).
   Expected today: 109 px.
3. Blacksmith tab, Upgrade mode:
   - Exactly one gold/diamond bar on screen (the shell's).
   - Tile width equals step 2's (±1 px); the item grid's tile box (`[data-component="inventory-tiles"]`) shows two
     full rows and part of a third (at scroll 0, the first two rows' tiles lie fully inside the tile box, the
     Blacksmith's tile area, the page wrapper and the window); it scrolls to the last item; the
     Gear / Materials controls stay above it; the Blacksmith's own tile area does not scroll.
   - Tap an item: it goes on the anvil (the item tooltip opens, as today; close it).
   - Scroll the page (`blacksmith-scroll`) to the anvil; the Upgrade button is fully on screen. Upgrade once: the
     result banner appears in the middle of the visible screen. Press Dismantle: the confirmation is centred too
     (cancel it). An equip refusal (for example equip a wrong-class item from its tooltip) shows its notice above
     the inventory.
4. Switch to Enhance; the same item stays selected; reach the Enhance button the same way; enhance once.
5. Repeat 1–4 at **390 × 844** (expected Character tile width 114 px).
6. Landscape **812 × 375**: items and anvil both reachable by scrolling; nothing overlaps.
7. Empty inventory (a fresh test account): the empty-inventory text is visible, the anvil shows its empty state,
   nothing overlaps.
8. Desktop width (≥ 54rem, for example 1280 × 800): inventory and anvil side by side as before; the page does not
   scroll; one currency bar.

Record the measured numbers (tile widths, tile-box height, visible rows) in the task's report. Steps 2–5 are also
automated in `cypress/e2e/blacksmith-phone.cy.ts`; the browser check adds the banner position, landscape, the empty
inventory and the wide layout.

## 2. Run screens (FR-004–008)

Start a run (Home → Start Battle).

- **Cooldown circle:** use the special skill. Right after, the circle is fully dark; the clear part grows clockwise
  from 12 o'clock; the last dark sliver vanishes at 12 o'clock.
- **Mega via a skill chest:** dev controls → jump to the first boss, kill it, open the skill chest with a skill at
  level 4 (or use the unit test as proof if the setup is impractical). The flash plays after the chest screen closes,
  fully visible. Two Megas in one chest: two flashes, one after the other.
- **Restart:** pause → Restart. The button dims, shows the spinner and "Restarting…"; extra taps do nothing. On
  success a new run starts.
- **Surrender:** pause → Surrender → "Surrender this run?". Cancel → pause menu, run unchanged. Escape with the
  question open → pause menu (the run stays paused). Surrender → Surrender → the run ends as today.
- **Resume dialog:** during a run, reload the page. The "Run in progress" dialog shows. Tap Resume Run: both buttons
  dim, the pressed one shows the spinner and "Resuming…".

## 3. Lobby and Blacksmith details (FR-009–014)

- **Frontier chip:** Home, scroll the stage carousel to the frontier → the Frontier chip lights up; scroll away → it
  dims.
- **Scroll odds:** Home, scroll to a locked stage (shown, not selected), go to Character, open an upgrade scroll →
  "On <that locked stage>: …". Back to Home (the carousel returns to the selected stage), then Character → the
  selected stage's odds.
- **Jewelry glow:** Character → tap the amulet slot with a +6 or higher amulet in the inventory → its picker row has
  the same glow as its inventory tile.
- **Max level:** an item at +15 on the upgrade anvil → the header reads "Max level"; the button reads "Max Level" and
  is disabled.
- **Notices:** the anvil buttons are disabled when the player is short of gold or materials, so a refusal needs the
  server to be unreachable: put an affordable item on the upgrade anvil, stop the `server` preview, press Upgrade →
  the network text shows once, as a notice line above the anvil's buttons (no "Cannot Upgrade" pop-up); tap it → it
  goes. Restart the server. "Please wait" (another action still running) is hard to time by hand; the unit tests
  of T016–T017 prove it shows above the buttons and clears when the other request finishes. Select another item, or switch
  to Enhance, or leave the tab → any notice is gone.

## 4. Automated checks

```bash
npm run lint && npm run build && npm test
```

```bash
npm run typecheck:tests && npm run typecheck:cypress
```

E2E (server running with `DEV_TOOLS=1 RATE_LIMIT_PROFILE=test STARTER_WEAPONS=0 NODE_ENV=development`, see
README.md#e2e-tests), at least the specs that surrender from the pause menu:

```bash
npx cypress run --spec "cypress/e2e/blacksmith-phone.cy.ts,cypress/e2e/run-end-flow.cy.ts,cypress/e2e/run-loot.cy.ts,cypress/e2e/accounts.cy.ts,cypress/e2e/enhancement.cy.ts,cypress/e2e/hero-art.cy.ts,cypress/e2e/hero-leveling.cy.ts"
```

## 5. Records

`docs/unity-rewrite/inventory/12-changes-since-inventory.md` has the 032 entry listing 06 #6, #7, #16 and 07 #6,
#8, #10, #13, #16, #17, #19, plus the Blacksmith phone layout, with "Rules pack: unchanged" (SC-006).
