# Quickstart: New Player Tutorial, Slice 1

How to check the feature end to end. Shapes are in [data-model.md](data-model.md), rules in
[contracts/server-api.md](contracts/server-api.md) and [contracts/tutorial-ui.md](contracts/tutorial-ui.md).

## Prerequisites

- A local Postgres and the server's `.env` as for any server feature (README, "Server").
- Rebuild and restart the server so the new migration is applied the way the project applies migrations today
  (`server/src/db/migrate.ts`).

## Automated checks

```bash
npm run lint && npm run build && npm test
npm run verify:server
npm run typecheck:tests && npm run typecheck:cypress
```

E2E (server running with `NODE_ENV=development DEV_TOOLS=1 RATE_LIMIT_PROFILE=test STARTER_WEAPONS=0`, see README
"E2E tests"):

```bash
npx cypress run --spec cypress/e2e/tutorial.cy.ts
npm run test:e2e:ci
```

Afterwards check that the dev Postgres is still up (`pg_isready`).

## Manual scenarios

Use a fresh account: sign out to a new guest, or press "Replay tutorial" on the Account screen (shown at every step
in a dev build).

1. **Welcome (Story 1).** Open the lobby. The guide appears, the lobby is dimmed, the first line types out. Tap
   during typing: the whole line shows. Tap again: the next line. Leave a line alone for 10 seconds: nothing moves.
   Press Space: same as a tap.
2. **Tour (Story 2).** Tap on. The gold and diamond counts, the hero carousel, the stage card and the tab bar are
   lit in turn; the guide never covers the lit thing. Tap a hero card, the stage card and a tab while they are lit
   on a normal line: nothing but the dialogue reacts.
3. **Hero pick.** On "Now swipe and choose who fights first" the carousel works and a "Ready!" button shows. Taps on
   the dimmed area do nothing. Pick another hero and press "Ready!".
4. **Forced first battle (Story 3).** At "Press START BATTLE" try the tabs, the account button, the hero cards, the
   stage card and the difficulty buttons: nothing reacts. Press START BATTLE: the run starts with the picked hero,
   and no guide shows in the run.
5. **Closing.** End the run (die, win with the dev tools, or quit from pause). Back in the lobby the guide says two
   lines; after the second tap it is gone and every control works. Reload: no guide.
6. **Skip and replay (Story 4).** Replay from the Account screen. On any line press Skip, then No: nothing changes.
   Skip, then Yes: the guide is gone, everything works. Reload: no guide.
7. **Closing the game (Story 5).** Replay; reload half-way through the tour: it starts at the welcome. Tap to the
   START BATTLE step and reload: the game opens on that step. Start the battle, reload mid-run: the resume offer
   shows and no guide; resume and end the run: the closing lines show. Repeat with Surrender on the resume offer:
   the closing lines show.
8. **Another device.** Reach the START BATTLE step, then open the same account in a second browser profile: it
   opens on the START BATTLE step.
9. **Reduced motion.** Turn on "Reduce motion" (or emulate `prefers-reduced-motion` in dev tools): lines show whole
   at once and the guide stands still.
10. **Phone.** On the iPhone (`npm run dev:phone`): every step's lit thing is fully visible, no line scrolls, the
    text types smoothly, Skip and Ready! are easy to hit (SC-005, SC-008). With VoiceOver on, each line is read once
    as a whole, the first one included (FR-012).
11. **Existing tests.** With `localStorage["gem-survivor.dev.tutorial-off"] = "1"` in a dev build, a fresh account
    shows no guide.

## Swapping the guide's art (SC-009)

*(Superseded by Revision 1: `guide.webp` is deleted and the creature is a sprite strip; see "Swapping or tuning the
guide's art" at the end.)*

Overwrite `src/assets/guide/guide.webp` with the bought picture (square, transparent background, at most 150 KB)
and record its source and licence in `src/assets/guide/SOURCES.md`. Nothing else changes.

---

# Revision 1 (2026-12-06)

## Prerequisites and automated checks

- Restart the server after pulling the tasks' changes so migration `0015` (`tutorial_tours_done`) is applied.
- The automated checks above are unchanged; `cypress/e2e/tutorial.cy.ts` gains the Revision 1 tests. Run it alone
  first (`npx cypress run --spec cypress/e2e/tutorial.cy.ts`, at most 5 repeats when hunting a flake), then the full
  run, then `pg_isready`.

## Manual scenarios (desktop 1280 x 800 and phone 390 x 844)

Do every scenario twice: in the desktop browser sized to 1280 x 800 (dev tools' device toolbar, "Responsive"), and at
390 x 844 (dev tools' iPhone 12 Pro preset, then on the iPhone with `npm run dev:phone`). Start each from "Replay
tutorial" (Account screen), which also makes the Skills and Blacksmith tours due again.

12. **Placement (FR-048, SC-011).** On every line the guide's left edge sits on the screen's left margin, never
    centred. Welcome lines: at 1280 x 800 the guide sits under the gold and diamond counts, left of the stage card,
    and covers neither the stage card nor START BATTLE; at 390 x 844 it sits under the counts; on a small phone
    (375 x 667) it may move up over the counts, but never onto the stage card. The E2E run checks 1280 x 800 for the
    Battle tab tour, the Skills tour and the Blacksmith tour; check the Character tour at 1280 x 800 here. Lit lines: the guide
    sits under the lit thing, or above it when there is no room, or (wide screen) to its left; it never covers it.
13. **Skip (FR-047, SC-014).** Skip is a separate button in the bottom right corner, just above the tab bar, easy to
    hit; it is never inside the bubble, and neither the bubble nor the lit thing ever covers it. On the START BATTLE line it stays in the bottom right on a wide screen and sits just
    above START on a phone, so it never covers START. Skip, then No: nothing changes. Two taps (Skip, Yes) end the tutorial.
14. **Look (FR-049 to FR-052).** The bubble is opaque parchment with dark text and a gold edge, with a tail on its
    left pointing at the creature, which is level with the tail and flaps its wings in a loop, facing the bubble. The
    lit thing's outline has rounded corners (no square corner of light outside it) and a gold glow that pulses about
    every 1.5 s. With reduced motion on: lines show whole, the creature shows one still frame, the glow is steady.
15. **Character tour (US6).** Play the first battle and come back. "Welcome back", then a line asks for the
    Character tab: only the Character tab works, and there is no "tap to continue" mark; a tap elsewhere does
    nothing. Tap the tab: the Character screen opens and the guide moves on by itself: gear slots, ATK and HP, the
    stats, the inventory (equip), the gear slots again (unequip), then a line that lights nothing. Every control is
    blocked during it. After the last tap the guide is gone and everything works. Replay, play the battle, and reload
    on any Character line: the closing starts again at "Welcome back" on the Battle tab.
16. **Skills tour (US7, SC-013).** With the first tutorial finished, come back from a battle that gave a level (or
    reload while the selected hero holds an unspent point; a point on another hero does not bring it, D6). The guide says
    there is a skill point to spend and asks for the Skills tab, then lights the points (the badge shows at least 1),
    then the tree three times (only the top of the tree on a phone and at 1280 x 800: the tree is too tall to show
    together with the guide and Skip, FR-048), then a line that lights nothing. Reload: it does not come back.
    Replay the tutorial, finish it, gain a point again: it comes back once.
17. **Blacksmith tour (US8, SC-013).** With the first tutorial finished and the Skills tour done (or no unspent
    point), get a material (a scroll from a chest, or a DEV stone button in the Blacksmith), then reload or play a
    battle. The guide asks for the Blacksmith tab, then lights the Upgrade / Enhance switch, the inventory, the anvil
    twice, the switch again, then a line that lights nothing. Check the lines read true: scroll rank by rarity, fails
    from +4, a level can be lost from +8, diamonds from +6, 1 to 3 options per stone, Purity Stone wipes them.
18. **Both due (FR-061).** Replay, finish the first tutorial with a point unspent on the selected hero and a material owned, then come
    back to the lobby: only the Skills tour runs. Next lobby appearance (reload or after a battle): the Blacksmith
    tour runs.
19. **Already on the tab (FR-062).** Not checked by hand: the lobby always appears on the Battle tab (launch, a reload
    and a run's end select it, and the Account button that could change the account lives on the Battle tab), so a
    side tour cannot start while its own tab is open in normal play. The unit tests of T027 (the tab-line watcher) and
    T028 (a visit picked while the Skills tab is active opens on `skills-1`) cover it.
20. **Skip a side tour (FR-063).** In the Skills or Blacksmith tour press Skip, then Yes: only that tour ends; the
    other one still comes when due. Reload: the skipped tour does not come back.
21. **Interrupted tour (FR-064).** Reload in the middle of a side tour: it starts again from its first line on the
    next lobby appearance. Go offline (dev tools, "Offline"), finish a tour, come back online: it stays done.
22. **Fit on a phone (SC-012).** At 390 x 844, on every Character, Skills and Blacksmith line: the lit thing is fully
    visible (for the tree: its lit top part), not covered by the guide, the bubble or Skip, and no line needs
    scrolling.
23. **DEV switch (FR-067).** With `localStorage["gem-survivor.dev.tutorial-off"] = "1"`, a selected hero with points and a
    material bring no tour.

## Swapping or tuning the guide's art (replaces "Swapping the guide's art")

- The creature is `src/assets/guide/guide-sprite.webp`: the frames side by side, each the same size, as
  `GUIDE_SPRITE` in `src/data/tutorial.config.ts` describes (`frames`, `frameWidth`, `frameHeight`, `loopMs`).
- To change speed, edit `loopMs`. To use other frames (another pack animation), rebuild the strip with the command in
  `src/assets/guide/SOURCES.md` (point `GUIDE_PACK_DIR` at the pack folder outside the repository), update
  `GUIDE_SPRITE` if the count or size changed, and update `SOURCES.md`. The images in `src/assets/guide/` must stay at
  most 150 KB together (a unit test checks it).
