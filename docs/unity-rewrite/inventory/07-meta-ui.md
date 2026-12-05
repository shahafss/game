# 07 — Meta UI (lobby screens, character, inventory, Blacksmith, shop, skill tree, account, admin)

## Overview

The meta UI is the Vue 3 TSX lobby around the Phaser run. `App.tsx` mounts the Battlefield (Phaser)
once and never unmounts it; the lobby is a stack of full-screen layers above it: the connection gate,
the 5-tab NavigationShell, the Account screen, the Admin panel, the run-elsewhere banner, two
one-time notices and the session-ended screen. The NavigationShell holds a currency bar, an animated
per-hero background and five tabs: **Home** (hero carousel, stage carousel, Start **[Changed by 042: the tab is called Battle, the tab order is BLACKSMITH | CHARACTER | BATTLE | SKILLS | SHOP, hero cards are upright and swipeable, and the lobby shows one selected-stage card that opens a full-screen stage picker; see the notes at the stage carousel section.]**
Battle, resume and run-active dialogs), **Character** (paper doll with an animated hero canvas, ATK/HP
summary, full stats, inventory), **Shop** (placeholder), **Blacksmith** (shared inventory plus the
Upgrade anvil or the Enhance anvil) and **Skills** (passive skill tree). There is no router and no
persisted UI state: the active tab is a module ref that resets to Home on every run start/end.

Every change goes to the server through `usePlayerActions` (`POST /player/actions`). Equip, unequip
and the three selections (hero, stage, difficulty) are optimistic and rolled back on refusal; upgrade,
dismantle, enhance, reset and skill rank-ups wait for the server. Refusals become fixed player texts
(`playerMessages.ts`) shown per "notice scope". Accounts (guest, email), sessions and the admin panel
are separate full-screen layers driven by the `useAuth` and `useAdmin` singletons.

Where a rule lives in another area this file gives a pointer: run lifecycle → 01-run-loop; hero
stats/levels/art → 02-hero-combat; items, rarities, options, upgrade table, materials → 04-loot-items;
stages, stage looks → 05-stages-visuals; RunResultModal, LevelUp, Pause, Reconnecting overlay →
06-in-run-ui; endpoints, codes and server enforcement → 08-server-contract; `useGameState`,
persistence, tokens, epochs → 09-state-persistence.

### Navigation map

```
App (fixed, inset 0, bg #14100a)
├─ Battlefield layer (z 0) ............ always mounted; visible only while inRun (opacity 200 ms)
├─ ConnectionRequiredScreen (z 46) .... while !inRun && gateShown (auth not ready / no account /
│                                        state not loaded / accounts disabled)
├─ NavigationShell (z 10) ............. while !inRun && !gateShown
│   ├─ HeroEnvironment (z -1) + vignette (z 0)
│   ├─ CurrencyBar (gold G, diamonds D)
│   ├─ active tab view
│   │   ├─ Home ─┬─ AccountButton ──────────────► AccountView
│   │   │        ├─ HeroSelectCarousel (selectHero)
│   │   │        ├─ StageCarousel + StageCard (selectStage / selectDifficulty) **Changed by 042:** these live in StagePickerModal (full-screen); the lobby shows one StageCard. The StageJumpBar is gone (Revision 1).
│   │   │        ├─ START BATTLE ───► startRun ──► run (Battlefield) ─► RunResultModal ─► Home
│   │   │        ├─ ResumeRunModal (z 40) ──► Resume (run) | Surrender & Collect
│   │   │        └─ RunActiveElsewhereDialog (z 40) ──► Cancel | Abandon and start (run)
│   │   ├─ Character ─ PaperDollView ─► SlotPickerModal (z 40, teleported) ─► TransferConfirmModal
│   │   │              InventoryGrid ─► ItemTooltip(s) (z 41) / locked bubble (z 60) /
│   │   │                               MaterialTooltip (z 41) / TransferConfirmModal (z 40)
│   │   ├─ Shop ("Coming in M11") **Changed by 035:** the label is "Coming soon".
│   │   ├─ Blacksmith ─ mode switch Upgrade|Enhance; InventoryGrid; UpgradeAnvil|EnhanceAnvil;
│   │   │               ConfirmDialog (dismantle / reset); result banner (z 40); TransferConfirmModal
│   │   └─ Skills ─ tree canvas; detail panel; fork confirmation (inline)
│   └─ bottom tab bar (z 30): Home ⚔ · Character 👤 · Shop 🛒 · Blacksmith 🔨 · Skills ⭐ **Changed by 042:** the tabs read BLACKSMITH | CHARACTER | BATTLE | SKILLS | SHOP.
├─ AccountView (z 42) ................. while !inRun && accountViewOpen
│   ├─ forms: Add email (upgrade) | Sign in (+ Forgot password) | Create account **Changed by 035:** the Create account form is removed (no-account parts, see oddity 2).
│   ├─ ConfirmDialog: guest-leave warning, delete account
│   └─ "Admin panel" (admins only) ─► closes AccountView, opens AdminView
├─ AdminView (z 42) ................... while !inRun && adminViewOpen
│   └─ find → player → AdminChangeForm (→ AdminConfirmDialog, fixed) → AdminHistoryList
├─ RunElsewhereNotice (banner z 43, confirm z 44) .. while !inRun && !gateShown && runElsewhere
├─ FreshStartNotice (z 45) ............ while !inRun && !gateShown && a legacy save exists
├─ SessionEndedScreen (z 47) .......... over everything, also during a run
├─ GuestReminder (z 45) ............... always mounted; shows after a guest's first victory
└─ in-run overlays (LevelUpModal, PauseOverlay, ReconnectingOverlay, RunResultModal,
   PerformanceOverlay) → 06-in-run-ui
```

Starting a run closes AccountView and AdminView. Ending a run (RunResultModal) and starting one both
reset the active tab to Home (`useRunSession.resetRunState`).

## Behaviours

### App shell and layers

1. The Battlefield layer stays mounted for the app's lifetime; while not in a run it is
   `visibility:hidden; opacity:0; pointer-events:none`, in a run visible, with an `opacity 200ms
   ease-out` transition. — src/App.tsx:101-103, src/App.tsx:170-179
2. The connection gate stands in for the lobby when: accounts are not configured
   (`!available`), auth is not ready, there is no session (`status === "none"`), or the player state
   has not loaded (`!game.isReady`). Once loaded, losing the connection does not bring the gate back
   (actions are refused instead). — src/App.tsx:57-61, src/App.tsx:111-118
3. The session-ended screen shows when accounts are available, auth is ready, there is no session
   and either an ended reason is recorded or a run is paused waiting for its session; it is rendered
   even during a run. — src/App.tsx:65-71, src/App.tsx:133
4. When auth becomes ready with a session, the player state is fetched once (`game.refresh()`).
   — src/App.tsx:75-81
5. Entering a run closes the Account screen and the Admin panel. — src/App.tsx:85-90
6. The NavigationShell layer's `top` is `var(--run-elsewhere-offset, 0px)` so the run-elsewhere
   banner pushes the lobby down. — src/App.tsx:181-187
7. App mounts, in this order: Battlefield, NavigationShell, ConnectionRequiredScreen, AccountView,
   AdminView, RunElsewhereNotice, FreshStartNotice, SessionEndedScreen, GuestReminder, LevelUpModal,
   PauseOverlay, ReconnectingOverlay (run only), RunResultModal, PerformanceOverlay. Stacking is by
   the z-index tokens (see Formulas). — src/App.tsx:93-153
8. On app start the legacy hero key is deleted (fire-and-forget). — src/App.tsx:46

### NavigationShell, currency bar, background

9. Five tabs in fixed order with emoji icons and labels: Home ⚔, Character 👤, Shop 🛒,
   Blacksmith 🔨, Skills ⭐. A tap sets the module-level `activeTab`; the view is re-created on each
   switch (no keep-alive), so per-view local state (inventory tab/sort, Blacksmith mode and
   selection, skill-tree selection) resets. Unknown tab falls back to Home.
   — src/components/meta/NavigationShell.tsx:29-35, :42-61, :89-105
10. Active tab: icon drop-shadow glow `0 0 0.375rem accentSoft`, label gold weight 700, opacity 1, a
    1.5rem × 0.125rem gold→accent bar at the top; inactive tabs opacity 0.55 (hover 0.85), label
    textMuted weight 500. Labels are upper-case 0.625rem. — src/components/meta/NavigationShell.tsx:153-203
11. The active tab defaults to "home" and is reset to "home" by `resetRunState` (called by
    `startRun` and `endRun`). **Changed by 042:** the tab id is `battle` (the tab is called Battle); it is the default and the value `resetRunState` resets to. — src/composables/useRunSession.ts:17, :25-47
12. Layout: currency bar (top, padded by the safe-area inset or by the banner variable), the view
    (flex 1, overflow hidden, no z-index so modals are not trapped), the tab bar
    (`calc(3.75rem + safe-area-bottom)` high, blur 0.625rem, z 30). A full-screen vignette
    (`radial-gradient(ellipse at 50% 48%, transparent 22%, rgba(0,0,0,0.32) 58%, rgba(0,0,0,0.76) 100%)`)
    sits between background and views. — src/components/meta/NavigationShell.tsx:114-151, :205-212
13. CurrencyBar shows two pills, "G" + gold and "D" + diamonds, formatted by `formatNumber` **Changed by 042:** no pills and no letters: the gold and diamond pictures sit before plain counts.
    (see Formulas); values come straight from the server state. It appears in the shell header and
    again inside the Blacksmith header. — src/components/meta/CurrencyBar.tsx:6-29,
    src/components/meta/BlacksmithView.tsx:169
14. HeroEnvironment draws a per-hero radial-gradient background with 25 deterministic particles
    per hero (warrior: orange embers rising; archer: green leaves falling; mage: purple diamonds
    rising), the whole layer pulsing opacity 0.8↔1 over 6 s. — src/components/meta/HeroEnvironment.tsx:66-167,
    :422-439, :463-485
15. When the shown hero changes, the background slides the new hero's layer in from the right
    (or left) over 350 ms with `cubic-bezier(0.4, 0, 0.2, 1)` and a soft leading-edge mask
    (transparent 0% → black 25%), then fades the mask to fully opaque over 0.3 s and swaps the
    front layer 350 ms later. Direction is the shortest way round the 3-hero ring. A change that
    arrives mid-transition commits the running one first. Particles render only on layers with
    z ≥ 1. — src/components/meta/HeroEnvironment.tsx:14-19, :235-334, :350-363, :389, :410
16. Before the player state has loaded, hero changes patch the front layer silently (no slide);
    when it loads, the front layer is corrected to the server's hero without animation.
    — src/components/meta/HeroEnvironment.tsx:228, :338-348, :354-358

### Home

17. On mount Home calls `refreshLobby()` (throttled `GET /player/state`, see useLobbyRefresh).
    — src/components/meta/HomeView.tsx:26-28
18. Home shows (top to bottom) the AccountButton (absolute, top-right), the hero carousel, the stage
    carousel (max width 26rem) in a scrollable column, and a pinned START BATTLE area with the start
    error line and the run notice line. — src/components/meta/HomeView.tsx:71-150
19. START BATTLE follows the stage *viewed* in the carousel (locked or not), not the selected one:
    it is enabled only when the viewed stage is unlocked and no start is in flight. It calls
    `startRun({ stageId: viewed, difficulty: selectedDifficulty })`. — src/components/meta/HomeView.tsx:31-61
20. While a start is in flight the button shows a spinner + "STARTING…" in the same grid cell as
    "⚔ START BATTLE" (the button keeps its size), is disabled and `aria-busy`. A second tap does
    nothing. — src/components/meta/HomeView.tsx:42-48, :113-148
21. A failed start shows its message under the button (warning colour), except the "run-active"
    kind, which opens RunActiveElsewhereDialog instead. — src/components/meta/HomeView.tsx:57, :98-102
22. The run notice (from useRunSync: "results saved", "ended on another device", not-resumable
    reasons…) shows under the button; tapping it clears it. — src/components/meta/HomeView.tsx:103-112,
    src/data/runMessages.ts:5-26
23. ResumeRunModal shows on Home whenever `state.activeRun !== null` and auth is ready.
    — src/components/meta/HomeView.tsx:75
24. RunActiveElsewhereDialog shows while `runActive !== null`; Cancel → `dismissRunActive`
    (ignored while busy); Abandon → `abandonActiveRunAndStart`; a refusal of that retry is shown
    as the start error only if the dialog has closed. — src/components/meta/HomeView.tsx:64-84
25. AccountButton label: "Guest" for a guest, "Signed in" for an unknown-kind session, the
    upper-case first letter of the email for an email account, a cloud-off SVG icon for no session. **Changed by 035:** the cloud-off icon is removed.
    An unverified email account gets a small warning-coloured dot. Tap → `openAccountView()`.
    — src/components/meta/AccountButton.tsx:28-51

### Hero carousel (Home)

26. The carousel shows the three heroes as cards on a strip that holds the hero list three times
    (9 slots, each 1/3 of the viewport wide); the current card is always kept in the middle copy.
    — src/components/meta/HeroSelectCarousel.tsx:15-16, :100-117, :351-366
27. Each card: themed gradient portrait (4.5rem high) with the still HeroPortrait; hero name
    upper-case; "Lv.N" badge; XP bar (ratio from `heroLevelProgress(xp)`) with "MAX" at max level;
    a chip "⚡ <special skill name>"; on the centre card a ✓ badge, a gold pulsing glow (1.8 s) and a
    diagonal shine sweep (2.8 s). Side cards are scale 0.8, opacity 0.55.
    — src/components/meta/HeroSelectCarousel.tsx:88-97, :260-327, :370-390
28. Tapping a side card moves the strip (350 ms) and sends `selectHero` (optimistic). Taps while
    animating are ignored. — src/components/meta/HeroSelectCarousel.tsx:132-145
29. When a transition ends in the first or last copy, the strip jumps silently by ±3 (transitions
    off, reflow, jump, double rAF, transitions on) for the infinite-loop illusion.
    — src/components/meta/HeroSelectCarousel.tsx:205-235
30. A refused selection: if refused locally ("offline"/"not-ready") the strip is moved back to the
    server's hero and the animation lock is cleared when no transition started; a server refusal
    rolls back through the state watch. — src/components/meta/HeroSelectCarousel.tsx:146-158, :187-193
31. While the lobby is view-only (run on another device) the carousel browses locally: the browsed
    hero is shown everywhere (`browseHero`) but nothing is sent and no message shows; when view-only
    ends, the strip returns to the server's hero. — src/components/meta/HeroSelectCarousel.tsx:140-143,
    :197-203, src/composables/useGameState.ts:552-570
32. When the state first loads, the strip jumps (no animation) to the server's hero.
    — src/components/meta/HeroSelectCarousel.tsx:162-181
33. The carousel's PlayerActionNotice (scope "hero") shows under it.
    — src/components/meta/HeroSelectCarousel.tsx:332
34. HeroPortrait draws Idle frame 0 of the hero with its own equipped looks (no glow) on a canvas
    sized to CSS size × min(devicePixelRatio, 3); it redraws only when the 5-slot look key or the art
    load state changes, or on resize. While the art loads or after it failed the canvas stays empty
    over the themed background. **[Changed by 042 Revision 3: the picture is centred side to side on the drawn body, weapon excluded, then shifted no further than keeps the whole figure inside the canvas.]** — src/components/meta/HeroPortrait.tsx:20-177

### Stage carousel (Home)

**Changed by 042 (items 35-44, Revision 1):** the lobby (Battle tab) shows one selected-stage card. Tapping it opens a full-screen stage picker (StagePickerModal) with a transform-based carousel, a Select button and close by the X or Escape. There are no jump chips, arrows or dots: only the X and Select. A swipe only changes the viewed stage; Select sends `selectStage` for an unlocked viewed stage (Select is disabled for a locked stage and while a run is active elsewhere). START follows the selected stage. Hard is per stage: it opens only after the stage is won on Normal (server `normalWonStages`, `HARD_LOCKED`), a locked Hard is shown locked and never sent, and a stage not won on Normal starts on Normal. Items 35-40 below describe the carousel as it is now; items 41-44 are the card inside it.

35. Layout: the carousel is a viewport with `touch-action: pan-y` and `user-select: none` holding a
    strip of all 50 slides in a row, moved only by `translate3d(x, 0, 0)` (no native scrolling, no
    scroll-snap). Each slide is 0.8 of the carousel width with a 0.75 rem gap, so the slide step is
    `0.8 × width + 0.75 rem` and stage `i` (0-based) is centred at strip x = `(width − 0.8 × width) / 2 − i × step`.
    The centred slide is full size and opacity 1; the slides beside it are `scale(0.85)`, opacity 0.55
    (transition on both, the base token duration) and peek on both sides. A side slide is shifted
    `translate3d(±7.5 %, 0, 0)` of its own width (half of `1 − 0.85`, in %) with a centred transform
    origin, so its inner edge and the gap stay put and a slide becoming centred does not jump. On mount
    the strip is placed instantly on the stage the picker opened with and reports it as the viewed
    stage (the prop is not read again); a resize ends any drag and re-centres on the slide it was going to.
    — src/components/meta/StageCarousel.tsx, src/components/meta/stageCarouselMotion.ts
36. Drag (one pointer path for touch, pen and mouse; primary pointer only, mouse left button only):
    `pointerdown` captures the pointer (the capture call is wrapped in try/catch because a stale or
    synthetic pointer id throws) and records `(x, time)` samples; `pointermove` moves the strip 1:1
    with the finger inside the carousel. Outside-travel gain (feature 042 Revision 2): the carousel's
    left and right edges are measured on `pointerdown`, and the pointer travel beyond an edge counts
    3 times (`OUTSIDE_DRAG_GAIN = 3`): the pure `scaledDragX(x, left, right)` returns `x` inside,
    `left − 3 × (left − x)` left of it and `right + 3 × (x − right)` right of it; the strip, every
    velocity sample and the release sample use the scaled x (continuous at the edges, so no jump).
    Movement under 8 px of raw pointer travel is a tap and moves nothing. Past the first or last stage the
    strip follows only 0.35 of the extra travel (rubber band). The drag ends on any of: `pointerup`,
    `pointercancel`, `lostpointercapture`, `contextmenu`, window `blur`, or a mouse `pointermove` with
    no button pressed (no release ever reaches the strip in some cases, such as a macOS ctrl+click,
    a second button or focus loss; this is what once left the strip glued to the cursor). A drag that
    does not end on `pointerup` settles on the nearest slide (its last speed is not a throw). A new
    drag stops a running settle or wheel pan where the strip is. — src/components/meta/StageCarousel.tsx
37. Fling on release: the release speed is measured over the last 100 ms of samples (px/ms; 0 when the
    last sample is older than 100 ms). Below 0.3 px/ms the strip settles on the nearest slide. At
    0.3 to 0.8 px/ms a flick moves one stage. Above 0.8 the stages grow linearly with the speed:
    `1 + round((speed − 0.8) / (2.5 − 0.8) × 9)`, capped at 10 stages at 2.5 px/ms and above. The
    count runs from the slide nearest the middle when the drag started, in the release direction
    (finger moving right = earlier stages), and the target is clamped to stage 1 and stage 50 and to
    at most 10 stages from the start slide. With a drag the same way as the flick, the target is never
    fewer slides than the drag already reached (a partly shown slide counts, so the strip never turns
    back against the flick): `max(ceil(draggedSlides), flingSlides)`. With a drag the other way
    (the flick reverses), the stages are counted on from the last slide the drag fully passed:
    `floor(draggedSlides) + flingSlides` with `draggedSlides` negative, so a 0.6-slide drag flicked
    back at 0.5 px/ms lands on the start stage. The speed is the scaled one: a mouse released outside
    the carousel at 0.8 px/ms counts as 2.4 px/ms (about 9 stages), inside it stays one stage. — src/components/meta/stageCarouselMotion.ts
38. Settle animation: a per-frame (requestAnimationFrame) `translate3d` from the current position to
    the target slide with an ease-out cubic (`1 − (1 − t)³`), lasting `min(700, 220 + 45 × slidesMoved)` ms.
    The per-frame offset is written straight to the strip's style; reactive state changes only
    when the centred slide changes. — src/components/meta/StageCarousel.tsx, stageCarouselMotion.ts
39. Wheel (a `ctrl` wheel, a pinch, is ignored): a sideways-dominant wheel (`|deltaX| > |deltaY|`, a
    trackpad) calls `preventDefault` (no browser history swipe) and pans the strip with the delta
    (same rubber band), settling on the nearest slide 120 ms after the last event. A vertical wheel
    adds up its `deltaY`; every 100 px steps one stage (up or left of the sum = earlier), the sum resets after
    120 ms of rest, and `preventDefault` is called only when it stepped. Keys: the picker's document
    `keydown` sends ← / → to the carousel as one stage each (a held key repeats; with Cmd, Alt or
    Ctrl held the keys stay the browser's, Cmd+← is Back); a step is a no-op at the ends, and a step
    moves on from the settle target when a settle is running. Escape (not repeated) closes the picker.
    — src/components/meta/StageCarousel.tsx, src/components/meta/StagePickerModal.tsx
40. Viewed stage: the slide nearest the middle is the centred one (full size, `data-centered="true"`)
    at every moment of a drag, settle or wheel pan, and changes only when a slide midpoint is crossed.
    The viewed stage the picker reports (and Select names) follows the middle during a drag or pan; on
    release, a wheel settle or a key step it is the settle target at once, until the strip rests
    there. Test ids: strip `stage-track`, slide `stage-slide` with `data-card-index`.
    No locked-stage message or request while swiping: a locked stage is only viewed.
    — src/components/meta/StageCarousel.tsx, src/components/meta/StagePickerModal.tsx
41. StageCard (unlocked): ⚔ thumbnail, "Stage N", name, description (2-line clamp), stage length
    pill `mm:ss`, "Best: mm:ss" pill when the stage's best time for the selected difficulty is above 0 (changed by feature 035: it was `bestStageTimeMs > 0`, one account-wide number), an italic "Material drops N%" line
    when the stage's material factor is below 1, and one row per hero "<Name> [✓] XP N%" (✓ when the
    hero has cleared this stage). — src/components/meta/StageCard.tsx:42-111
42. StageCard (locked): 🔒 thumbnail, opacity 0.6, the length pill, the hint "Clear <previous stage
    name>" (empty for stage 1), no XP rows, no material line; the difficulty row is invisible
    (opacity 0, no pointer events) and its buttons disabled. — src/components/meta/StageCard.tsx:36-40,
    :80-94, :114-126, :254-261
43. Difficulty buttons "⚔ Normal" / "💀 Hard" set the global difficulty (`selectDifficulty`,
    optimistic, notice scope "stage"); the active Hard button is red. Difficulty is one value for
    all stages, not per stage. **Changed by 042:** the Hard button is locked on a stage not yet won on Normal: `aria-disabled="true"` with `data-locked`, the 🔒 icon and the hint "Win on Normal first"; the tap is ignored (nothing is sent) and there is no native `disabled`. The shown difficulty falls back to Normal there. — src/components/meta/StageCard.tsx:114-126, src/components/meta/StageCarousel.tsx:112-114
44. (Before 042: the stage carousel showed a PlayerActionNotice between track and dots; the picker's carousel has none.)

### Dialogs on Home

45. ResumeRunModal ("RUN IN PROGRESS"): stats grid Time (`mm:ss` of snapshot stage time), Level,
    Gold, Kills; "Skills Acquired" icons when any; "Items Collected" list (empty text "No items yet —
    keep exploring!"); buttons "▶ Resume Run" (`resumeRun`, server first) and "🏳 Surrender & Collect"
    (`surrenderRun`). A failure shows its message in the modal; a second tap while busy does nothing
    (the buttons are not visually disabled). → run behaviour in 01-run-loop. — src/components/meta/ResumeRunModal.tsx:11-135
46. RunActiveElsewhereDialog: title "Run already in progress", the this-device text, the loot
    warning, an error line, Cancel and "Abandon and start" (both disabled while busy).
    — src/components/meta/RunActiveElsewhereDialog.tsx:11-66, src/data/playerMessages.ts:109-117

### Character screen and paper doll

47. Character (scrolling column, bottom padding `safe-area + 5.625rem`): PaperDollView, the ATK/HP
    summary bar, CharacterStatsPanel, the "equipment" PlayerActionNotice, then "MY EQUIPMENT" with
    the InventoryGrid (empty text "No items yet — slay enemies and open chests to earn loot.").
    Everything reads the *shown* hero (the selected hero, or the browsed one while view-only).
    — src/components/meta/CharacterView.tsx:96-145, :153-161
48. Summary bar: "⚔ ATK" and "❤ HP" totals, `toFixed(0)`. — src/components/meta/CharacterView.tsx:22-43
49. CharacterStatsPanel ("CHARACTER STATS" + hero-name badge in the hero accent colour) lists 8
    rows: Attack, HP, Defense, Speed, Atk Speed, Crit Chance, Crit Dmg, Pickup Radius, each with the
    total and up to four signed contributions: gear (green `#6ea74a`), level ("+N Lv", `#5aa9d6`),
    passive tree ("+N✦", `#d4a548`) and item options ("+N✧", `#7dd3fc`); negative parts use
    `danger`. A "GEAR EFFECTS" list follows when the equipped items' effect options total > 0.
    **Changed by 036:** the Defense row shows the reduction ("−X% damage taken", from `damageTakenReduction`; Warrior −21% on stage 10 and −30% on stage 50, the Mage 0), and the Crit Chance row shows the chance capped at 50% with a "max" marker when the stat is above the cap (the stat itself and its parts stay uncapped).
    — src/components/meta/CharacterStatsPanel.tsx:17-114, :199-211
50. The contributions come from four `computeCharacterStats` passes (no level & no tree & no
    options; + level; + tree; + options) and are differences between consecutive passes.
    → stat formulas in 02-hero-combat. — src/composables/useCharacterStats.ts:42-69, :74-131
51. Paper doll: a 3-column grid (4.875rem | 1fr | 4.875rem). Left column Weapon ⚔, Amulet 🔮,
    Gloves 🧤; right column Armor 🛡, Ring 💍, Boots 👢; centre: Helmet ⛑ slot above the hero frame
    (3:4, min 14rem, max 20rem, hero gradient, accent border) with the hero name banner (2rem) and a
    pedestal glow under it. — src/components/meta/PaperDollView.tsx:40-84, :401-467, :510-649
52. A filled slot shows the equipped ItemTile; an empty slot a dashed 4.5rem tile with the slot
    icon at opacity 0.22; both show the slot name under them. Tapping either opens the slot picker.
    — src/components/meta/PaperDollView.tsx:89-123
53. The hero frame holds the aura layer (aura step 11–15 from the lowest level of the 5 class
    slots, a pulsing radial gradient) behind HeroRigCanvas (the animated hero with weapon/armor glow
    rings). → aura step rule in 04-loot-items. — src/components/meta/PaperDollView.tsx:134-198,
    src/composables/useCharacterStats.ts:138-147
54. HeroRigCanvas runs a requestAnimationFrame loop while the page is visible and the art is ready:
    the Idle clip at 0.75× speed with in-between poses, a blink (IdleBlinking) scheduled 3000–6000 ms
    (real time) after the previous one but started only at an Idle loop boundary, after which Idle
    restarts at frame 0. It stops while the document is hidden, on unmount and when the art failed;
    on resume it continues from the stopped clock. — src/components/meta/HeroRigCanvas.tsx:83-86, :179-261
55. The hero is fitted into the canvas: the rig's idle bounds united with the held weapon's opaque
    corners over all Idle/IdleBlinking frames, scaled to fit inside the canvas minus a fixed margin
    on every side equal to the largest glow outline (0.6rem × px-per-rem). The armor ring (Body,
    Left_Arm, Right_Arm) is drawn just below the first Head/Face/Weapon part; the weapon ring after
    every part. → rig maths (placeSlot/placeWeapon) in 02-hero-combat.
    — src/components/meta/heroCanvasDraw.ts:172-176, :232-308, :469-556
56. Slot picker (bottom sheet, teleported to `<body>`, z 40, max height 70vh, max width 30rem):
    title "Select <Slot>", ✕ close, tap on the dark backdrop closes. It lists the inventory items of
    that slot that the shown hero may wear plus the item worn in the slot even if wrong-class, sorted
    by power descending. Each row: picture, display name, rarity label, "+level" (when > 0),
    "⚡ <power>", and "Equipped ✓" or "Equip →". Non-jewelry rows carry the level glow. Tap: equipped
    row → unequip; other row → equip (with transfer prompt). An "UNEQUIP" button shows when the slot
    is filled. The sheet closes after any choice. — src/components/meta/PaperDollView.tsx:234-343,
    :369-399, :472-486, :653-677
57. Empty picker texts: "No <plural> this hero can wear." when the slot has items in the inventory
    but none for this hero's class; otherwise "No <slot> items in inventory." (slot label lower
    case). — src/components/meta/PaperDollView.tsx:223-231, :271-280, :378-381
58. Equip with transfer: an item worn by another hero opens TransferConfirmModal ("This item is
    currently equipped by <Owner>. Transfer it to <Selected hero>?" — Cancel / Transfer). A locked
    item or a wrong-class item is sent to `equip` directly (which refuses it locally with its notice)
    before any transfer prompt; view-only refuses first. Confirm sends `equip`; the server moves the
    item. Transfer is disabled while an equipment action is pending; backdrop tap cancels.
    — src/composables/useEquipWithTransfer.ts:22-51, src/components/meta/TransferConfirmModal.tsx:17-52
59. Equip / unequip are optimistic: only `heroEquipment[hero][slot]` is rewritten at once, rolled
    back to the server's last equipment on failure, with the notice in scope "equipment".
    — src/composables/usePlayerActions.ts:453-491

### Inventory grid, tiles and tooltips

60. With controls (every caller uses them): tab buttons "Gear" / "Materials" (pills, min height
    2.75rem) and, on the Gear tab, a sort select "By Power" / "By Level". Tab and sort are local to
    each grid instance and start at Gear / By Power. — src/components/meta/InventoryGrid.tsx:41-49,
    :285-318, src/composables/useInventory.ts:33-37
61. Gear sort: score descending (power or level), then rarity rank descending, then `baseId`
    ascending (`localeCompare`). Equipped items are not floated to the top.
    — src/composables/useInventory.ts:46-56
62. Gear grid: `repeat(auto-fill, minmax(5rem, 1fr))`, gap 0.5rem, scroll area max 312 px high.
    Empty text from the caller. — src/components/meta/InventoryGrid.tsx:340-381, :535-558
63. Materials tab: one MaterialTile per stack of at most 5 (full stacks then the remainder, in
    material table order); empty text "No materials yet. Scrolls and stones drop in runs."; a tile
    tap opens MaterialTooltip. — src/components/meta/InventoryGrid.tsx:320-338,
    src/data/materials.rules.ts:15-36
64. ItemTile: square (min 4.5rem), rarity gradient and border, picture at 85% (fades in on load;
    on error swaps once to the fallback picture), "+level" top-right (gold at +15), equipped badge
    ✓ top-left and teal ring `#2DD4BF`, "In Use" bottom badge + 35% dark overlay + 75% grayscale for
    an item worn by another hero (tile opacity 0.72), option pip bottom-left "◆✧N" / "✧N" (◆ when it
    has drop options; N = stone + drop option count), the level glow (from +6) unless worn by another
    hero or locked. — src/components/meta/ItemTile.tsx:65-118, :125-269
65. A locked tile (item granted by a run still going) is greyed (opacity 0.45, grayscale) and a tap
    only shows a bubble with "This item was found in a run that's still going. You can use it when
    the run ends." for 4000 ms (below the tile if it fits, else above); nothing is selected.
    — src/components/meta/InventoryGrid.tsx:35-39, :133-145, :213-219, :385-396, src/components/meta/ItemTile.tsx:229-237
66. Tapping an unlocked tile opens its tooltip (and emits `select`); tapping the same tile again
    closes it. Any mousedown/touchstart outside the grid and the tooltip closes it; any
    mousedown/touchstart closes the locked bubble. Switching tab closes both.
    — src/components/meta/InventoryGrid.tsx:208-259
67. When the tapped item is not equipped and the shown hero wears another item in that slot, two
    tooltips show side by side: "EQUIPPED" (the worn item, no button) and "SELECTED" (with ▲/▼
    deltas against the worn item). — src/components/meta/InventoryGrid.tsx:191-197, :398-424,
    src/components/meta/ItemTooltip.tsx:55-77
68. ItemTooltip (fixed, 240 px wide, max 82vh): rarity tag, "+level" (gold at max), display name,
    theme line ("Plate · Warrior gear" / "Sword · Warrior weapon"), slot + "×multiplier" (level > 0),
    scaled stats (non-zero only), drop options (◆, "Drop options" heading) then stone options (✧),
    "◆ N invested" and "MAX". Footer: "Equip" / "✓ Unequip" button, or in its place the red line
    "Can be equipped by <Hero> only" when the shown hero cannot equip it (not shown for an item the
    hero already wears). — src/components/meta/ItemTooltip.tsx:79-165, src/components/meta/gearThemeLine.ts:12-36,
    src/components/meta/InventoryGrid.tsx:201-205
69. The tooltip's button: equipped → unequip; else → `requestEquip` (transfer prompt applies).
    The tooltip closes after the tap. — src/components/meta/CharacterView.tsx:80-94,
    src/components/meta/InventoryGrid.tsx:230-233
70. While an equipment action is pending the tiles look disabled (opacity 0.55, progress cursor)
    but taps still go through (and get the "please wait" notice). Tabs and sort stay usable.
    — src/components/meta/InventoryGrid.tsx:264-266, :343-348, :454-457
71. MaterialTooltip (modal, teleported, z 41, max width 20rem): picture + name, "×N in this stack
    · M owned", description, uses, sources, and for scrolls the rank odds of the *selected* stage
    ("On <stage>: Low a% · Medium b% · High c% · Highest d%"); only a Close button; tapping the
    backdrop closes. — src/components/meta/MaterialTooltip.tsx:37-117
72. MaterialTile: material picture 2.25rem, "×count" top-right, short name (stones: "Stone",
    "Purity"; scrolls: rank "Low"/"Medium"/"High"/"Highest"), colour from the stone palette or the
    scroll rank's rarity (Low common, Medium rare, High epic, Highest legendary).
    — src/components/meta/MaterialTile.tsx:18-81, src/data/materials.rules.ts:52-68
73. Item pictures (tiles, picker, material tiles/tooltip) fall back once to the "fallback" picture
    on load error; a later successful load clears the flag. — src/components/meta/itemImage.ts:11-21,
    src/components/meta/ItemTile.tsx:31-63

### Blacksmith

74. Header: eyebrow "BLACKSMITH", title "Gear Upgrade" or "Gear Enhancement" (serif, gold→parchment
    gradient text), and its own CurrencyBar. A pill switch "Upgrade" / "Enhance" (default Upgrade);
    switching clears the result banner. — src/components/meta/BlacksmithView.tsx:40, :56-61, :160-198
75. Body: inventory panel ("INVENTORY", "<n> items", InventoryGrid with controls) and the anvil
    side by side (`minmax(0,2fr) minmax(17.5rem,1fr)`), stacked at ≤ 54rem width.
    — src/components/meta/BlacksmithView.tsx:200-255, :370-380
76. Tapping a tile selects it for the anvil and opens its tooltip; a material tap only opens the
    material tooltip. In Enhance mode tiles that can't take a stone (jewelry) are dimmed to 0.4 but
    stay tappable. — src/components/meta/BlacksmithView.tsx:64-75, src/components/meta/InventoryGrid.tsx:370-375, :450-452
77. Equip/unequip from the Blacksmith tooltip also shows a banner: "Equipped" / "<baseId> now in
    <slot> slot.", "Unequipped" / "<baseId> returned to inventory.", and after a transfer
    "Transferred" / "<baseId> moved to <heroId>.". — src/components/meta/BlacksmithView.tsx:88-110, :266-283 **Changed by 035:** banners use item display names, slot names and hero names, not raw ids.
78. Result banner: centred, drop-in animation 320 ms, auto-hides after 2200 ms (a new banner
    restarts the timer); flavours success (green), failure-demoted (red), failure-held (amber),
    error (panel). — src/components/meta/BlacksmithView.tsx:29, :77-85, :259-264, :432-494
79. DEV builds only: debug grant buttons "+ Random Item", "+ All gear", "+ 25 Diamonds",
    "+ 500 Gold", "+ 5 Scrolls" (5 of each scroll rank + 2 stones + 2 purity), "+ 5 Stones",
    "+ 2 Purity" (server `/dev/player/grant`). — src/components/meta/BlacksmithView.tsx:117-154, :217-241
80. UpgradeAnvil: header "ANVIL" + "Success: N%"; the selected item as a full ItemCard on a stone
    plinth tinted by rarity (or "Select an item to upgrade"); "Current +L → Next +L+1" (at max:
    "MAX" and "—"); cost chips Gold, Diamonds (only when > 0) and "<Rank> scroll × N" in the rank
    colour; "You have N"; "Success N%" (green ≥ 90%, amber ≥ 60%, else red); "On failure: N% chance
    of level −1" or "On failure: level kept"; a red "Needs …" line when short. Buttons "Upgrade"
    ("Max Level" at +15) and "Dismantle". — src/components/meta/UpgradeAnvil.tsx:180-306, :543-547
81. Upgrade is enabled only with an item that is not locked and whose preview says it can be
    attempted (enough gold, diamonds and scrolls, not max). Dismantle is enabled for any unlocked
    item. Both show pending while an "upgrade"-scope action is in flight.
    — src/components/meta/UpgradeAnvil.tsx:283-304, src/composables/useUpgrade.ts:130-183
82. Upgrade result banners: success "Upgrade Success!" / "<baseId> ascended to +N." (**Changed by 035:** the item display name); failure with
    level drop "Upgrade Failed" / "Level dropped to +N. Materials lost."; failure held "Upgrade
    Failed" / "Level held at +N. Materials lost."; error "Cannot Upgrade" / message. A success also
    plays a 900 ms glow burst in the new level's flash colour; every attempt plays a 700 ms plinth
    pulse. — src/components/meta/UpgradeAnvil.tsx:96-139, :375-423
83. Dismantle: an item with stone or drop options first asks "Dismantle this item? Its options are
    lost." listing the options (◆ drop, ✧ stone) with Cancel / Dismantle; otherwise it dismantles at
    once. Success banner "Dismantled" / "Refunded <g> gold, <d> diamonds." and the anvil clears its
    item; failure banner "Dismantle Failed". The confirmation closes when another item is selected.
    — src/components/meta/UpgradeAnvil.tsx:141-178, :307-335
84. EnhanceAnvil: "ANVIL"; the item as a compact ItemCard (or "Select an item to enhance"); the
    note "Nothing to enhance: jewelry can't take stones, and enhanced items need a reset first."
    when no inventory item is enhanceable and option-free; the item's options ("No options yet");
    "Enhancement Stones: N" / "Purity Stones: N"; "One stone gives 1 option 65% · 2 options 27% ·
    3 options 8%"; "Chest gear has a 3% chance to come with 1–3 drop options."; the 12 possible
    options with ranges (struck through when the item already has that kind as a drop option);
    notes; Enhance and "Reset (Purity Stone)" buttons with their blocked reasons.
    — src/components/meta/EnhanceAnvil.tsx:29-62, :179-332
85. Enhance is enabled when the item exists, is enhanceable (not amulet/ring), has no stone options
    and the player has ≥ 1 Enhancement Stone; reasons: "You need an Enhancement Stone.", "Jewelry
    can't be enhanced.", "Reset this item first.". The rolled options are revealed one line at a time
    (450 ms fade/slide, each 350 ms after the previous). Errors show in a warning line.
    — src/composables/useEnhancement.ts:109-125, src/components/meta/EnhanceAnvil.tsx:125-139, :269-287, :479-497
86. Reset is enabled when the item is enhanceable, has stone options and the player has ≥ 1 Purity
    Stone; reasons "This item has no stone options" / "You need a Purity Stone." (jewelry reason
    not repeated). It always asks "Reset this item? Its stone options are lost and one Purity Stone
    is used." with the options listed and "Drop options are kept." when there are drop options.
    — src/composables/useEnhancement.ts:150-163, src/components/meta/EnhanceAnvil.tsx:35-39, :151-169, :334-354
87. A result or error of the Enhance anvil is cleared when the selected item changes; an answer
    for an item that is no longer selected is dropped. — src/components/meta/EnhanceAnvil.tsx:83-92, :133, :164
88. DEV builds: the Enhance anvil has "+5 Stones" and "+2 Purity" grant buttons.
    — src/components/meta/EnhanceAnvil.tsx:171-177, :323-332
89. ItemCard (used only by the two anvils): rarity tag, "EQUIPPED" badge, "+level", name, theme
    line, slot + "×multiplier", scaled stats with "(base X)" when levelled (non-compact), options
    (non-compact), "Invested: N", "MAX". With `staticGlow` the level glow is shown at full strength
    without pulsing. — src/components/meta/ItemCard.tsx:104-185, :240-245

### Shop

90. Shop shows the title "Shop", two chips "⚙ <gold> Gold" and "◆ <diamonds> Diamonds" (raw
    numbers) and a placeholder "🛒 Coming in M11 — Buy items, open chests, and find rare treasures
    with your hard-earned Gold and Diamonds." It has no actions. — src/components/meta/ShopView.tsx:11-38 **Changed by 035:** the placeholder says "Coming soon" with a line about cosmetics and inventory space.

### Skill tree

91. Header "Passive Skill Tree", subtitle "This hero gains 1 point per level. Spend it on ranks; a
    fork choice is final.", and a badge "✦ N point(s) / Unspent" (the shown hero's server-derived
    points). — src/components/meta/SkillTreeView.tsx:192-208, src/composables/usePassiveSkillTree.ts:47
92. The tree is a fixed 300 × 788 px canvas (760 + 28 px bottom room) centred in a horizontally
    scrolling area: SVG edges parent→child (gold 2.5 px when the child has a rank; gold 45% 1.5 px
    when the parent is maxed; dim 1.5 px otherwise or when the child is fork-locked), branch labels
    52 px above each branch's first node (alternating 12 px lower in a row; pinned to the left/right
    edge when within 40 px), and 2.75rem circular node buttons with the icon, a 🔒 for fork-locked
    nodes and "rank/max" under them. — src/components/meta/SkillTreeView.tsx:12-20, :150-267, :471-482
93. Node look: maxed (gold border + glow when selected), ranked (has points), available, locked
    (opacity 0.55, grayscale icon); the selected node scales 1.08 (not locked).
    — src/components/meta/SkillTreeView.tsx:48-56, :503-543
94. Tapping a node selects it (tap again deselects) and opens the detail panel: icon, name,
    "<branch> · rank r/max", state badge (Max / Available / Waiting / Locked / No points),
    "Per rank: …" and "Now: …" (or "none"). Without a selection: "Tap a node to inspect it."
    — src/components/meta/SkillTreeView.tsx:130-132, :270-365, :374-380
95. Node state per hero (first failing rule wins): maxed → fork-locked (a sibling of the node or of
    an ancestor has a rank) → waiting (parent not at max rank) → no points → available.
    — src/composables/usePassiveSkillTree.ts:56-71, src/data/passiveSkills.rules.ts:35-74
96. "+1 rank" shows only for an available node (disabled while a "skills" action is pending). The
    first rank of a node that has fork siblings asks inline: "Choosing <branch> locks <other
    branches joined with ' and '> for this hero. There is no reset." with "Choose <branch>" /
    "Cancel"; selecting another node cancels it. — src/components/meta/SkillTreeView.tsx:119-148, :300-342,
    src/composables/usePassiveSkillTree.ts:101-107
97. Rank-up sends `rankUpSkillNode` for the *selected* hero and waits for the server (not
    optimistic); a node known locally to be blocked sends nothing. Hints: "Locked: you chose
    <branch>", "Needs <parent> at max rank (r/max)", "No unspent points. This hero gains 1 point per
    level.", "Max rank". The "skills" notice shows inside the detail panel.
    — src/composables/usePassiveSkillTree.ts:114-120, src/components/meta/SkillTreeView.tsx:343-360

### Account screen and auth flows

98. AccountView is a full-screen opaque layer (z 42, pushed down by the run-elsewhere banner) with
    a 26rem column: "ACCOUNT", the status line ("Guest" / "Signed in" / the email / "No account"), **Changed by 035:** "No account" is removed.
    a notice (guest: "Your progress is saved to your account. Until you add an email, it can only be
    used on this device."; unknown: "Signed in (account details load when you're online)"; email:
    "Verified" / "Not verified"), then the actions for the state. — src/components/meta/AccountView.tsx:298-510,
    src/data/authMessages.ts:27-28
99. On open it re-reads the account (`GET /auth/me`, background, never overlapping) and asks the
    server whether the account is an admin (only when online). — src/components/meta/AccountView.tsx:66-81
100. While an email account is unverified, visible, online and accounts are available, the screen
    re-checks every 3000 ms for at most 10 minutes after it opened, and shows "Waiting for
    verification…". Independently, `useAuth` re-checks on window focus / page visible (at most once
    per 3000 ms). — src/components/meta/AccountView.tsx:27-30, :83-128, src/composables/useAuth.ts:233-238, :354-368
101. Actions by state: email unverified → "Resend email" ("Sending…"; success "Verification email
    sent."); guest → "Add email" (opens the upgrade form); no session and accounts available →
    "Continue as guest" ("Creating guest…") and "Create account"; email → "Sign out" ("Signing
    out…"); anything but email (accounts available, sign-in form closed) → "Sign in" or, for a guest
    or unknown session, "Sign in to another account"; guest/email/unknown → "Delete account"
    (disabled for unknown); admin → "Admin panel"; always "Close". **Changed by 035:** "Continue as guest" and "Create account" are removed.
    — src/components/meta/AccountView.tsx:413-509
102. Only one form is open at a time (upgrade / sign-in / register); each has its own "Cancel".
    The upgrade form shows only for a guest; the register form only with no session. "Add email" **Changed by 035:** the register form is removed.
    from the guest reminder opens the screen with the upgrade form open. — src/components/meta/AccountView.tsx:138-195,
    :315-321, :356-412, src/composables/useAuth.ts:689-693
103. Guest-leave warning: when a guest (or unknown session) that has progress (unknown progress
    counts as progress) opens sign-in, a ConfirmDialog asks "This guest account's progress will be
    lost once you leave it. Continue?" with Cancel, "Add an email first" (guest only → opens the
    upgrade form) and Continue (→ sign-in form, warned). Reaching the sign-in form another way (the
    "Sign in instead" link) and submitting raises the same warning at submit time; Continue then
    signs in with the held credentials. — src/components/meta/AccountView.tsx:141-263, :511-519
104. Delete account: ConfirmDialog "Permanently delete your account? Progress on this device
    stays." with a password field for email accounts (Delete disabled while empty); "Deleting…"
    while busy; an error shows inside the dialog ("The password is incorrect." for wrong
    credentials). Success ends the local session and a new guest is created automatically. The dialog
    closes by itself if the session ends meanwhile. **Changed by 035:** the text says all progress is deleted and a new guest follows. — src/components/meta/AccountView.tsx:265-296, :520-550,
    src/composables/useAuth.ts:557-579, src/data/authMessages.ts:40-43
105. The screen-level error line (`AuthError`) shows the last auth error only when no form and no
    delete dialog is open and no form was submitted since the last form open.
    — src/components/meta/AccountView.tsx:147-150, :348-350
106. AccountCredentialsForm (modes upgrade / signin / register): Email + Password inputs, local
    validation first (invalid email → "Enter a valid email address."; password < 8 → "Password must
    be at least 8 characters."; > 128 → "Password must be at most 128 characters."), nothing is sent
    when invalid. Submit labels "Add email" / "Sign in" / "Create account", busy labels "Adding
    email…" / "Signing in…" / "Creating account…". An action error wins; otherwise a form opened
    offline shows the offline text. After EMAIL_TAKEN (not in sign-in mode) a "Sign in instead" link
    switches to the sign-in form. Sign-in mode adds "Forgot password?". **Changed by 035:** the register mode, its "Create account" label and "Creating account…" busy label are removed.
    — src/components/meta/AccountCredentialsForm.tsx:20-185, src/data/authValidation.ts:4-34,
    src/data/authMessages.ts:45-51
107. ForgotPasswordForm: prefilled with the typed email; validates the email; "Send reset link"
    ("Sending…"); on success always "If an account exists for that email, we've sent a reset link.";
    a failure shows the mapped error; "Back to sign in" clears the error and returns to the form.
    — src/components/meta/ForgotPasswordForm.tsx:19-131
108. Auth error texts (raw server text is never shown): offline, timeout/unreachable, disabled,
    INVALID_CREDENTIALS, EMAIL_TAKEN, RATE_LIMITED, SESSION_EXPIRED, VALIDATION_FAILED,
    SESSION_INVALID, anything else "Something went wrong. Try again.". — src/data/authMessages.ts:7-43,
    src/components/meta/AuthError.tsx:10-24
109. Auth user actions are single-flight (`busy` holds the action; a second call returns false
    without a request) and clear `lastError` when they start. — src/composables/useAuth.ts:158-173
110. Every player has an account: with no tokens, a guest is created automatically after auth is
    ready — not while offline (retried on the `online` event), not while an ended reason is shown,
    not while a paused run waits for its session, not after a RATE_LIMITED refusal (waits for
    Retry). — src/composables/useAuth.ts:320-325, :347-352, :429-436
111. Sign-in / register / upgrade / guest store the new session; switching to another account first **Changed by 035:** "register" is removed from the client.
    wraps up the old account's run (abandon, waited at most 5000 ms) and clears the game state, the
    admin state and fetches the new state; signing back in to the account of a paused run resumes
    it. The session the player left is cleaned up in the background (guest deleted, email logged
    out). → token/epoch rules in 09-state-persistence. — src/composables/useAuth.ts:103-134, :181-199,
    :509-533, :581-639
112. Sign out (email only): abandons the run (≤ 5000 ms), clears the session at once, logs out in the
    background (queued if offline), then creates a new guest. — src/composables/useAuth.ts:537-553
113. Upgrade (guest → email): a NOT_GUEST refusal is treated as success when the refreshed account
    is now an email account with the same id (an earlier answer was lost).
    — src/composables/useAuth.ts:438-481
114. A server-side session end (SESSION_EXPIRED / SESSION_INVALID from the HTTP layer) pauses any
    running run, records the ended reason (guest → "guest" forever; expired → "expired"; email or
    unknown → "invalid") and shows SessionEndedScreen. — src/composables/useAuth.ts:263-298
115. SessionEndedScreen (z 47): for a guest, "This guest account can't be restored. Its progress
    is lost." + "Continue as a new guest"; otherwise the expired/invalid text + "Sign in again"
    (opens an in-place sign-in form with "Back") + "Continue as a new guest". Nothing is created
    automatically while it shows. — src/components/meta/SessionEndedScreen.tsx:17-110
116. GuestReminder (z 45): after a run ends in victory, once back in the lobby, for a guest with
    progress that has not seen it: the guest notice text with "Add email" (marks seen, opens the
    account screen with the upgrade form) and "Not now" (marks seen). Never shown again.
    — src/components/meta/GuestReminder.tsx:15-70, src/composables/useAuth.ts:674-683

### Connection gate and notices

117. ConnectionRequiredScreen (z 46, opaque) picks a variant: accounts disabled → "This version
    can't connect to the game server."; auth not ready → "Loading your progress…"; no session:
    RATE_LIMITED → "Couldn't create your account right now. Try again in a few minutes.", offline /
    server-unreachable by connection status, no error yet → loading, other error →
    server-unreachable; with a session: connection status if not online, state load failed →
    server-unreachable, else loading. Offline: "You're offline" / "Gem Survivor needs an internet
    connection. Connect and try again."; unreachable: "Can't reach the game server" / "Check your
    connection and try again in a moment.". — src/components/meta/ConnectionRequiredScreen.tsx:26-41,
    src/data/playerMessages.ts:88-106
118. Retry (hidden for loading and disabled; "Trying…" while running): with no session it creates
    the guest again; otherwise probes `GET /health` then refreshes the state.
    — src/components/meta/ConnectionRequiredScreen.tsx:133-171
119. The gate continues by itself when the connection status turns online (create the guest after a
    failed attempt — not after RATE_LIMITED or with an ended reason — or reload the failed state),
    and probes `/health` in the background while the variant and the status are both
    server-unreachable and the page is visible (3 s first pause, doubling to 30 s; reset when the
    device goes offline; probe at once when the page becomes visible).
    — src/components/meta/ConnectionRequiredScreen.tsx:58-131, src/composables/useHealthProbeLoop.ts:4-96
120. RunElsewhereNotice: while an active run belongs to another device (view-only lobby), a fixed
    top banner (z 43, warning bottom border) says "Run in progress on another device" / "You can
    look around, but changes are paused until that run ends." with "Abandon run". It sets
    `--run-elsewhere-offset` to its measured height (ResizeObserver) and `--run-elsewhere-top-inset`
    to 0px, removed when it hides. — src/components/meta/RunElsewhereNotice.tsx:25-124, :174-189
121. "Abandon run" opens a confirm (z 44): "Abandon the run on your other device?", the loot
    warning, an error line, Cancel and "Abandon run" (both disabled while busy). Failure texts:
    connection/rate-limit texts or "Couldn't abandon the run. Try again.". The confirm and the error
    close when the run ends. → `abandonOtherDeviceRun` in 01-run-loop.
    — src/components/meta/RunElsewhereNotice.tsx:83-105, :125-165, src/composables/useRunSync.ts:928-961
122. FreshStartNotice (z 45): on mount, if a pre-feature-007 local save exists, shows "A fresh
    start" / the fresh-start text / "Got it"; dismissing hides it and deletes the legacy save; if the
    app closes first it shows again next launch. — src/components/meta/FreshStartNotice.tsx:13-62,
    src/data/playerMessages.ts:131-135

### Admin panel

123. AdminView (z 42, full screen, opens with a 200 ms rise-and-fade unless reduced motion):
    header "Admin panel" + Close. A non-admin sees only "Admins only.". An admin sees the find form
    ("Account id or email", Find / "Finding…", disabled while empty, busy or locked), "No account was
    found.", find errors, then the player, the change form and the history.
    — src/components/meta/AdminView.tsx:39-299, :303-318
124. Player block: the account id as a button (tap copies it; "Copied" for 1500 ms; no clipboard →
    nothing), "Change applied." after a success, the email or "Guest", Gold, Diamonds, a Materials
    list (every material with its count) and an Items list (name, "+level", slot, rarity tag, an
    "Admin" tag for admin-granted items, "Worn by <Hero>", options). Tapping an item marks/unmarks it
    for removal ("Marked for removal", plus "Will be taken off" when worn); max 50 marks, only items
    the player owns. — src/components/meta/AdminView.tsx:66-118, :182-275, src/composables/useAdmin.ts:305-315
125. Change form: one row per currency (gold, diamonds, then the 6 materials in table order) with a
    Grant/Remove toggle and an amount field (placeholder "max N"; invalid when not a whole number
    from 1 to the max; empty means not part of the change); "Grant item" picker (Slot, Item of that
    slot, Rarity, Level 0–15, Copies 1–10, "Add", max 10 lines, each line removable); "Remove items"
    list; "Reason" textarea with a "n/500" counter (red when over); "Review".
    — src/components/meta/AdminChangeForm.tsx:110-460, src/data/admin.config.ts:8-31
126. Review is enabled when the draft has at least one part (a valid currency row, a grant line or
    a removal), no invalid currency row, a reason of 1–500 characters after trimming, a viewed
    player, and no send in flight or lock. It opens AdminConfirmDialog ("Apply this change?", each
    part — "+500 Gold" / "−2 Purity Stone" / "+1 Rare Sword +7" / "Remove Epic Ring +3 (worn by
    Archer)" — gains green, removals red, the reason, Back / Apply ("Applying…")).
    — src/composables/useAdmin.ts:105-155, src/components/meta/AdminChangeForm.tsx:57-103, :171-188,
    src/data/adminMessages.ts:86-118
127. Apply sends the draft once with its request id. Success: the returned player replaces the
    view, "Change applied.", the draft resets, history reloads, and if the player is the admin
    themself the admin's own state is refreshed. A refusal keeps the draft with a new request id and
    shows the refusal text in the form (ADMIN_ONLY ends admin rights on screen; PLAYER_NOT_FOUND
    clears the view). A lost answer (offline/timeout/unreachable/5xx) locks the whole draft and shows
    "No answer from the server. Apply again to retry." with "Apply again" (identical request) and
    "Discard" (drops draft and view). — src/composables/useAdmin.ts:317-403,
    src/components/meta/AdminChangeForm.tsx:204-219, :406-435
128. Editing anything clears the last refusal and the applied notice; nothing can be edited while
    a change is sent or locked. A successful find of another player resets the draft and history;
    marks for items the player no longer owns are dropped. — src/composables/useAdmin.ts:257-266, :410-449
129. History: newest first, each entry with local date-time, the admin ("You" for the signed-in
    account, else the id), its parts (same wording as the confirm step; grants of the same item
    merged; "+" parts green), and the reason; "No admin changes yet."; "The history could not be
    loaded." (+ "Try again" when empty); "Load older" ("Loading…") while another page exists.
    — src/components/meta/AdminHistoryList.tsx:21-104, src/composables/useAdmin.ts:211-255,
    src/data/adminMessages.ts:132-163
130. Admin refusal texts: ADMIN_ONLY "Admins only.", PLAYER_NOT_FOUND "No account was found.",
    BALANCE_TOO_LOW "Can't remove <n> <currency>: the player has <owned>. Nothing was changed.",
    BALANCE_TOO_HIGH "Can't add that much <currency>: the player has <owned> (max <max>). Nothing was
    changed.", ITEM_NOT_FOUND "An item to remove is no longer in the player's inventory. Find the
    player again.", VALIDATION_FAILED "Check the highlighted fields. (<field names>)", RATE_LIMITED
    "Too many changes. Wait a moment.", else "Something went wrong. Nothing was changed."; transport
    failures use the player texts. — src/data/adminMessages.ts:172-205
131. The admin flag is never persisted: it is asked of the server on every Account screen open,
    and every account change resets all admin state (and asks again for the new account).
    — src/composables/useAdmin.ts:162-180, :456-471, src/composables/useAuth.ts:103-110

### Action layer shared by all screens

132. Every lobby action checks, in order: view-only (run on another device → refused locally with
    the run-elsewhere text, nothing sent), state not loaded ("Your progress is still loading…"),
    offline ("Connection required. Reconnect and try again." + one single-flight `/health` probe),
    then item checks (found, locked → ITEM_IN_RUN text, wrong class → "Only the <Hero> can wear
    this."). — src/composables/usePlayerActions.ts:112-194, :446-529
133. Only one non-selection action is in flight at a time; another attempt is refused with "Please
    wait for the current action to finish." in its scope, removed when the first one ends.
    — src/composables/usePlayerActions.ts:264-327
134. Selections (hero, stage, difficulty) show at once; one request per field is in flight, the
    newest intent replaces a queued one ("last intent wins"); a selection equal to the current one
    sends nothing; a refusal restores the server value. A run start waits for pending selections.
    — src/composables/usePlayerActions.ts:331-435, :532-540
135. A network failure is retried once with the same request id. After a failure with a rollback
    on a network error, after ITEM_IN_RUN and after RUN_ACTIVE, the state is re-fetched. An account
    change while a request is out drops its answer ("stale"). — src/composables/usePlayerActions.ts:229-251, :287-311
136. Notices: one text per scope ("hero", "stage", "equipment", "upgrade", "enhancement",
    "skills"); a new attempt in the scope clears it, a tap on it clears it, the run-elsewhere text is
    cleared from all scopes when view-only ends, and everything is cleared on account change. Only
    hero, stage, equipment and skills scopes are rendered by a PlayerActionNotice.
    — src/composables/usePlayerActions.ts:78-110, :208-227, src/components/meta/PlayerActionNotice.tsx:12-33
137. When the connection comes back online (after the first load), the state is re-fetched.
    — src/composables/usePlayerActions.ts:199-206
138. Lobby refresh (`GET /player/state`): on Home mount, page visible, window focus and every
    15000 ms; skipped during a run, before the first load, when not online, when hidden or when one
    is in flight; never two starts closer than 2000 ms (a held-back call runs once when the gap
    ends); skipped within 2000 ms of a load that turned `isReady` true (first load or the load after
    an account change). Failures are ignored.
    — src/composables/useLobbyRefresh.ts:14-101
139. Connection status: "offline" from the browser's online/offline events; "server-unreachable"
    after a network error, timeout or HTTP 502/503/504; any other server answer means online; the
    browser coming back online clears "unreachable". — src/composables/useConnection.ts:14-78

### Shared UI pieces

140. ConfirmDialog: a modal that fills its nearest positioned parent (`position: absolute`, dark
    70% backdrop, 26rem panel): message, optional slot content, then full-width buttons in the order
    Cancel, optional extra, Accept (gold). Labels default "Cancel" / "Continue"; each can be
    disabled. It has no backdrop-tap close. Used by the dismantle and reset confirmations and the
    Account screen's guest warning and delete dialog. — src/components/meta/ConfirmDialog.tsx:10-121
141. ItemOptionsList / ItemOptionGroups: drop options first ("DROP OPTIONS" heading, ◆ marks), then
    stone options (✧ marks), one line per option with `formatItemOption`; an empty group renders
    nothing. Used by tooltip, card, stats panel (effects), anvils and admin item rows.
    — src/components/meta/ItemOptionsList.tsx:13-52
142. PlayerActionNotice: renders the scope's last refusal text (warning colour, centred, `role=alert`)
    or nothing; a tap clears it. — src/components/meta/PlayerActionNotice.tsx:12-43
143. AuthError renders `messageFor(kind, context)` or nothing. Auth forms share `authFormStyles`
    (inputs min height 3rem, gold focus border; gold submit button min 3rem; underlined gold link
    buttons min 2.75rem). Admin components share `adminStyles` (touch target 2.75rem, gold primary
    and translucent secondary full-width buttons, panel sections). — src/components/meta/AuthError.tsx:10-31,
    src/components/meta/authFormStyles.ts:6-67, src/components/meta/adminStyles.ts:6-72
144. Shared `Button` (variants/sizes in Formulas) is used only by the Blacksmith, the two anvils and
    their DEV grant rows; every other screen styles its own buttons. — src/components/shared/Button.tsx:8-63
145. Mobile touch: interactive elements in the lobby are at least 2.75rem (44 px) high where they
    are primary targets (tabs 3.75rem, chips, inventory tabs, mode switch, form buttons, node
    buttons); most animations use `transform`/`opacity` with `translateZ(0)`/`translate3d` layers,
    but not all: the hero-card centre glow (1.8 s), the anvil plinth pulse (700 ms) and the anvil
    success burst (900 ms) animate `box-shadow`, and the hero XP fill transitions
    `width`. — src/components/meta/InventoryGrid.tsx:500,
    src/components/meta/BlacksmithView.tsx:357, src/components/meta/SkillTreeView.tsx:13,
    src/components/meta/HeroSelectCarousel.tsx:63-77, :484, src/components/meta/UpgradeAnvil.tsx:375-379,
    :404-410, src/components/meta/StageCarousel.tsx:369

## Formulas and constants

Sizes are in rem with 1rem = 16 px (browser default; nothing changes the root font size). Colours
are exact CSS values.

### Number formatting

| What | Formula / value | Source |
|---|---|---|
| Currency bar | `n ≥ 1,000,000 → (n/1e6).toFixed(1)+"M"`; `n ≥ 10,000 → (n/1e3).toFixed(1)+"K"`; else `n.toLocaleString()` (device locale) | src/components/meta/CurrencyBar.tsx:25-29 |
| Shop chips, admin balances | raw `String(n)`, no separators | src/components/meta/ShopView.tsx:20, :25 |
| Anvil amounts, "Needs …" | `toLocaleString("en-US")` (e.g. 1,750) | src/components/meta/UpgradeAnvil.tsx:38, src/composables/useUpgrade.ts:93 |
| Stage time | `mm:ss`, `floor(ms/1000)`, minutes and seconds zero-padded to 2 | src/data/stageClock.rules.ts:104-109 |
| Percent displays (success, level-drop, material, XP, option count) | `Math.round(x*100)` + "%" | src/components/meta/UpgradeAnvil.tsx:196, :266, :270; src/components/meta/StageCard.tsx:51, :64; src/components/meta/EnhanceAnvil.tsx:55 |
| Scroll rank odds | `p = round(share*1000)/10`; `p ≥ 10 → round(p)+"%"` else `p.toFixed(1)+"%"` | src/components/meta/MaterialTooltip.tsx:26-30 |
| Stats panel | ATK, HP, Speed, Pickup `toFixed(0)`; DEF `String(Number(v.toFixed(1)))`; Atk Speed and Crit Dmg `toFixed(2)+"x"` (**Changed by 035:** percentages, total `125%`, parts `+25%`); Crit Chance `(v*100).toFixed(0)+"%"` | src/components/meta/CharacterStatsPanel.tsx:17-31 |
| Tooltip/card stat value | critChance, critDmg, attackSpeed: `round(v*100)` with sign + "%"; others `round(v*100)/100` with "+" when ≥ 0 | src/components/meta/ItemTooltip.tsx:178-192, src/components/meta/ItemCard.tsx:194-202 |
| Tooltip deltas | shown when `|diff| > 0.001`; ▲ better (`#6dbb40`), ▼ worse (`#d94040`); a stat the compared item lacks counts as "new" (better colour) | src/components/meta/ItemTooltip.tsx:26-27, :65-73 |
| Passive effect text | each value `round(v*1000)/1000`; "+N ATK", "+N HP", "+N DEF", "+N Speed", "+5% Atk Spd" style (**Changed by 035:** percent, was "+N× Atk Spd"), "+(critChance×100)% Crit", "+N× Crit Dmg" (**Changed by 035:** "+10% Crit Dmg"), "+N Pickup", joined by two spaces · two spaces | src/components/meta/SkillTreeView.tsx:24-38 |
| Stat key label | camelCase split on capitals, first letter upper ("moveSpeed" → "Move Speed") | src/components/meta/ItemTooltip.tsx:172-176 |

### Game rules shown in the UI (owned elsewhere, used here)

| Rule | Formula | Source |
|---|---|---|
| Item power (sort, picker "⚡") | `Σ|baseStats[k]| × (1 + level × 0.1)`; picker shows `toFixed(0)` | src/composables/useInventory.ts:24-27 |
| Level multiplier (tooltip/card "×") | `1 + level × 0.1`, shown `toFixed(1)` | src/data/characterStats.rules.ts:15-26 |
| Scaled item stat | `round(base × (1 + level × 0.1) × 100) / 100` | src/data/characterStats.rules.ts:18-26 |
| Rarity sort rank | legendary 4, epic 3, rare 2, uncommon 1, common 0 | src/composables/useInventory.ts:12-18 |
| Material stacks | `floor(owned/5)` stacks of 5, then one of `owned % 5` | src/data/materials.rules.ts:15-36, src/data/materials.config.ts:94 |
| Material factor (stage card) | `max(0.1, 0.75^max(0, highestUnlocked − n − 2))`; label only when < 1 | src/data/materialDrops.rules.ts:343-350 |
| Hero XP share (stage card) | `1` if the hero cleared nothing, else `max(0.1, 0.75^max(0, highestCleared − n − 2))` | src/data/heroes.config.ts:171-180 |
| Hero XP bar | `ratio = (xp − table[level]) / (table[level+1] − table[level])`, 1 at max level | src/data/heroes.config.ts:133-140 |
| Frontier stage | Removed by 042 Revision 1 (it fed the jump chip); was `STAGES[highestUnlockedNumber − 1]` | src/composables/useStageManager.ts |
| Stage blocks | 10 stages per block, label `first–first+9` (en dash), `hasUnlocked` if any unlocked stage in range | src/composables/useStageManager.ts:10, :44-59 |
| Passive points | `max(0, level − 1 − Σranks)` (server-derived, shown as is) | src/data/passiveSkills.rules.ts:28-29 |
| Upgrade "Needs" | parts in order gold, diamonds, scrolls: "N more gold", "N more diamond(s)", "a <Rank> scroll" (owned 0 and 1 short) else "N more <Rank> scroll(s)"; joined ", " after "Needs " | src/composables/useUpgrade.ts:96-101, :151-182 |
| Success colour | ≥ 0.9 success green, ≥ 0.6 warning amber, else danger red | src/components/meta/UpgradeAnvil.tsx:543-547 |
| Enhance option count odds | 1: 0.65, 2: 0.27, 3: 0.08 | src/data/itemOptions.config.ts:104 |
| Drop-option chance note | `round(0.03 × 100)` = 3% | src/components/meta/EnhanceAnvil.tsx:50 |
| Option range line | stat: "<label> +min–max% (max +cap%)"; effect: "<label>: min–max (max cap)" | src/components/meta/EnhanceAnvil.tsx:59-62 |

### Timings

| Constant | Value | Source |
|---|---|---|
| Battlefield fade | 200 ms ease-out (opacity) | src/App.tsx:178 |
| Hero background slide | 350 ms `cubic-bezier(0.4, 0, 0.2, 1)`; mask fade 0.3 s linear; front swap 350 ms after the settle; fallback settle `350 + 80` = 430 ms | src/components/meta/HeroEnvironment.tsx:8, :310-318, :332, :380-383 |
| Background ambient pulse | opacity 0.8 → 1 → 0.8 over 6 s ease-in-out | src/components/meta/HeroEnvironment.tsx:422-439 |
| Hero carousel strip | 350 ms `cubic-bezier(0.25, 0.46, 0.45, 0.94)`; card opacity 350 ms ease; centre glow 1.8 s; shine 2.8 s | src/components/meta/HeroSelectCarousel.tsx:56-77, :254-256, :385-387, :409 |
| Stage scroll settle | 150 ms without scroll events (or `scrollend`) | src/components/meta/StageCarousel.tsx:122 |
| Start spinner | 0.8 s linear per turn | src/components/meta/HomeView.tsx:286 |
| Lobby idle playback | 0.75 × run speed; blink every 3000–6000 ms (uniform, real time) | src/data/heroArt.config.ts:131-134 |
| Locked-item bubble | 4000 ms | src/components/meta/InventoryGrid.tsx:37 |
| Blacksmith banner | shown 2200 ms; drop-in 320 ms `cubic-bezier(0.22, 1, 0.36, 1)` | src/components/meta/BlacksmithView.tsx:29, :432-452 |
| Anvil roll pulse / success burst | 700 ms / 900 ms | src/components/meta/UpgradeAnvil.tsx:40, :421 |
| Enhance reveal | 450 ms each, line i starts at `i × 350` ms | src/components/meta/EnhanceAnvil.tsx:485-492 |
| Verification poll | every 3000 ms, for 600000 ms (10 min) after the Account screen opens | src/components/meta/AccountView.tsx:29-30 |
| Verification re-check on focus | at most once per 3000 ms | src/composables/useAuth.ts:235 |
| Account switch run wrap-up | waits at most 5000 ms | src/composables/useAuth.ts:113 |
| Health probe | first 3000 ms, then ×2 per attempt, max 30000 ms | src/composables/useHealthProbeLoop.ts:4-5, :62 |
| Lobby refresh | interval 15000 ms, min gap 2000 ms | src/composables/useLobbyRefresh.ts:14-17 |
| Admin "Copied" | 1500 ms | src/components/meta/AdminView.tsx:32 |
| Admin panel open | 200 ms (`transition.base`) | src/components/meta/AdminView.tsx:316 |
| Token transitions | fast 120 ms ease-out, base 200 ms ease-out, slow 320 ms ease-out | src/styles/tokens.ts:156-160 |

### Layout constants

| Constant | Value | Source |
|---|---|---|
| Tab bar height | `calc(3.75rem + env(safe-area-inset-bottom))` | src/components/meta/NavigationShell.tsx:145 |
| Currency bar min height | 3.125rem; icon circles 1.375rem | src/components/meta/CurrencyBar.tsx:32, :58-59 |
| Hero carousel | strip 300% wide, 9 slots of `100%/9`; `translateX((1 − index)/9 × 100%)`; side scale 0.8, opacity 0.55; portrait 4.5rem; XP bar 0.185rem; viewport padding 1.5rem 0 | src/components/meta/HeroSelectCarousel.tsx:117, :343-395, :471 |
| Stage card scroll position | `card.offsetLeft − (track.clientWidth − card.offsetWidth)/2`, clamped ≥ 0 | src/components/meta/StageCarousel.tsx:43-44 |
| Stage dot window | 3 dots, first index `max(0, min(i − 1, count − 3))`; active dot 1rem × 0.375rem | src/components/meta/StageCarousel.tsx:14-18, :358-370 |
| Start button | min 12.5rem × 2.75rem | src/components/meta/HomeView.tsx:233-234 |
| Paper doll | columns `4.875rem 1fr 4.875rem`; hero frame 3:4, 14rem–20rem; name banner 2rem; empty slot 4.5rem | src/components/meta/PaperDollView.tsx:129, :512, :586-593, :543-544 |
| Slot picker | max width 30rem, max height 70vh, item icon 2.5rem | src/components/meta/PaperDollView.tsx:662-677, :737-738 |
| Inventory grid | `repeat(auto-fill, minmax(5rem, 1fr))`, scroll max 312 px; tile min 4.5rem | src/components/meta/InventoryGrid.tsx:28, :543-549; src/components/meta/ItemTile.tsx:133-134 |
| Tooltip placement | width 240 px; gap 8 px; height estimate 360 px. `left = rect.right + 8`, flip to `rect.left − totalW − 8` when it would pass `vw − 8`, clamp to `[8, vw − totalW − 8]`; `top = rect.top`, or `vh − 368` when `top + 360 > vh − 8`, min 8; dual total width 488 px, selected tooltip at `left + 248` | src/components/meta/InventoryGrid.tsx:32-33, :51-73; src/components/meta/ItemTooltip.tsx:22 |
| Locked bubble | 220 px wide, est. 64 px high; below the tile (`rect.bottom + 8`) when it fits, else `max(8, rect.top − 72)`; left `max(8, min(rect.left, vw − 228))` | src/components/meta/InventoryGrid.tsx:36-39, :133-145 |
| Blacksmith body | `minmax(0, 2fr) minmax(17.5rem, 1fr)`; single column at ≤ 54rem | src/components/meta/BlacksmithView.tsx:370-380 |
| Skill tree | canvas 300 × (760 + 28) px; node 2.75rem (44 px) centred on `pos`; branch label at `pos.y − 52`, +12 px for every second label within 24 px vertically; label pinned to left/right edge when `x < 40` or `x > 260` | src/components/meta/SkillTreeView.tsx:12-20, :168-181, :238-249; src/data/passiveSkills.config.ts:372 |
| Canvas pixel ratio | `min(devicePixelRatio, 3)`; px per rem = root font px (16 when unreadable) × ratio | src/components/meta/HeroPortrait.tsx:15-16, src/components/meta/HeroRigCanvas.tsx:24-25, :88-104 |
| Hero fit margin | largest `outlineRem` (0.6) × px per rem on every side | src/components/meta/heroCanvasDraw.ts:172-176 |
| Hero fit | `pxPerUnit = max(0, min((W − 2m)/boundsW, (H − 2m)/boundsH))`, origin `W/2 − centreX × pxPerUnit`, `H/2 − centreY × pxPerUnit`; atlas draw scale `pxPerUnit / atlas.meta.scale` | src/components/meta/heroCanvasDraw.ts:294-308, :340 |
| Lobby glow ring opacity | no pulse → 1; else `alphaMin + (1 − alphaMin) × (0.5 − 0.5 cos(2π t / cssPulseSeconds))`; shadow blur `outlineRem × pxPerRem` | src/components/meta/heroCanvasDraw.ts:459-497 |
| Look-table cache | cleared when it reaches 200 entries per parts file | src/components/meta/heroCanvasDraw.ts:113, :153 |

### Background particles (HeroEnvironment)

- 25 particles per hero, seeded per hero id: seed = `id.split("").reduce((a, c) => (a*31 + c.charCodeAt(0)) | 0, 7)`;
  RNG `s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s >>> 0) / 4294967295`.
  — src/components/meta/HeroEnvironment.tsx:35-44
- Per particle, in this RNG order: depth (`< 0.35` near, `< 0.72` mid, else far); left `1 + r×95` %;
  top `r×92` %; size `base + r×range` rem (near 0.22 + 0.3, mid 0.14 + 0.18, far 0.08 + 0.09);
  delay `r×9` s; duration `3 + r×7` s; opacity `0.42 + r×0.52` (drawn but unused). Blur near 0, mid
  0.5 px, far 1.1 px. Keyframe = `index % 3`. Animation `<kf> <duration>s <delay>s ease-in infinite`.
  — src/components/meta/HeroEnvironment.tsx:45-63, :463-485
- Shapes: warrior circle `rgba(255,125,14,1)`; archer leaf (height ×1.6, radius `80% 0 80% 0`,
  rotated 45°) `rgba(68,178,68,1)`; mage diamond (radius 1px, rotated 45°) `rgba(185,115,255,1)`.
  Backgrounds: warrior `radial-gradient(ellipse at 55% 35%, #5a2508 0%, #3d1600 38%, #1e0900 72%, #0d0400 100%)`,
  archer `radial-gradient(ellipse at 42% 25%, #13400f 0%, #0b240a 38%, #050f04 72%, #020802 100%)`,
  mage `radial-gradient(ellipse at 50% 30%, #2c0062 0%, #17003a 38%, #08001a 72%, #030008 100%)`.
  Keyframes (vh and px offsets, scale, rotation) are listed at src/components/meta/HeroEnvironment.tsx:75-134.

### Hero theme colours

| Hero | Accent | Card gradient (160deg) / stage gradient (180deg) | Border idle / active |
|---|---|---|---|
| warrior | `#d4842a` | `#2e1505 0%, #5c2c0e 60%/65%, #7a3d15 100%` | `rgba(160,90,25,0.3)` / `rgba(210,130,40,0.85)` |
| mage | `#a560ff` | `#150830 0%, #321268 60%/65%, #4a1a8c 100%` | `rgba(120,60,210,0.3)` / `rgba(160,90,255,0.85)` |
| archer | `#4ec84e` | `#051e06 0%, #0f4a14 60%/65%, #18671d 100%` | `rgba(50,160,50,0.3)` / `rgba(80,200,80,0.85)` |

Pedestal glow `rgba(accent, 0.65)`. — src/components/meta/HeroSelectCarousel.tsx:27-46,
src/components/meta/PaperDollView.tsx:40-59, src/components/meta/CharacterStatsPanel.tsx:33-37

### Design tokens (src/styles/tokens.ts)

- colors: bg `#14100a`, bgElevated `#26190f`, bgPanel `rgba(36,25,15,0.9)`, border
  `rgba(166,122,66,0.22)`, borderStrong `rgba(166,122,66,0.55)`, text `#ede3cb`, textMuted
  `rgba(237,227,203,0.68)`, textDim `rgba(237,227,203,0.4)`, accent `#d4a548`, accentSoft
  `rgba(212,165,72,0.22)`, danger `#a01b1b`, success `#6aa143`, warning `#e2a148`, gold `#f2c24b`,
  diamond `#6fa2c7`, stone `#6b5e4b`, stoneDark `#3b2f22`, iron `#4c5563`, ironDark `#2a313b`,
  ironDeep `#1c2129`, inkDeep `#0e0b07`, sweepLight `rgba(255,236,170,0.35)`, bronze `#5a3d1c`,
  bronzeRim `#8a6a2e`, parchment `#e8d9b1`, hp `#a01b1b`, xp `#6fa2c7`. — src/styles/tokens.ts:10-40
- rarityPalette fg / bg / glow: common `#b5a992` / `rgba(181,169,146,0.14)` / `0.35`; uncommon
  `#6ea74a` / `rgba(110,167,74,0.14)` / `0.4`; rare `#5b92c4` / `rgba(91,146,196,0.16)` / `0.45`;
  epic `#a876d8` / `rgba(168,118,216,0.16)` / `0.5`; legendary `#e8a23a` / `rgba(232,162,58,0.2)` /
  `0.6` (glow alpha on the same rgb). — src/styles/tokens.ts:42-68
- materialPalette: enhancement_stone `#7dd3fc` (bg 0.14, glow 0.35 alpha); purity_stone `#c4b5fd`
  (same alphas). stoneChipColor (run chips, 06): enhancement `#3d8bff`, purity `#e8eef7`.
  — src/styles/tokens.ts:75-95
- spacing xxs 0.125, xs 0.25, sm 0.5, md 0.75, lg 1, xl 1.5, xxl 2, xxxl 3 rem; radius sm 0.25,
  md 0.5, lg 0.75, xl 1, pill 62.5 rem; fontSize xs 0.75, sm 0.875, md 1, lg 1.125, xl 1.375,
  xxl 1.75, hero 2.25 rem. — src/styles/tokens.ts:97-124
- zIndex: canvas 0, hud 10, joystick 20, overlay 30, modal 40, account 42, runElsewhere 43,
  runElsewhereConfirm 44, startNotice 45, gate 46, sessionEnded 47, toast 50. Hard-coded extras:
  tooltips and MaterialTooltip `modal + 1` = 41, locked bubble 60, Blacksmith banner 40.
  — src/styles/tokens.ts:126-140
- shadow: panel `0 0.625rem 1.875rem rgba(0,0,0,0.55)`, floating `0 0.875rem 2.5rem rgba(0,0,0,0.65)`,
  glow(c) `0 0 1.125rem c`. — src/styles/tokens.ts:150-154
- CSS variables `--run-elsewhere-offset` and `--run-elsewhere-top-inset`. — src/styles/tokens.ts:147-148
- Glow steps (level 6–15; levels above 15 clamp to 15, below 6 none), columns: colour, blurRem,
  spreadRem, cssPulseSeconds, scaleMul, alphaMin, alphaMax, durationMs, outlineStrength min–max,
  outlineRem: 6 `#4488FF` 0.5 0.1 none 1.08 0.4 0.55 1300 1.0–1.5 0.15; 7 `#33AAFF` 0.65 0.13 2.4
  1.1 0.45 0.62 1200 1.3–1.9 0.18; 8 `#22CCEE` 0.8 0.16 2.2 1.13 0.5 0.68 1100 1.6–2.3 0.21;
  9 `#22DD99` 0.95 0.2 2.0 1.16 0.54 0.73 1000 1.9–2.7 0.25; 10 `#AA55FF` 1.1 0.24 1.8 1.19 0.58
  0.78 900 2.2–3.1 0.29; 11 `#CC44FF` 1.3 0.28 1.6 1.22 0.62 0.82 800 2.5–3.5 0.33; 12 `#FF44CC` 1.5
  0.32 1.45 1.26 0.66 0.86 700 2.8–3.9 0.38; 13 `#FF8833` 1.75 0.38 1.3 1.3 0.7 0.89 600 3.1–4.3
  0.44; 14 `#FFCC22` 2.0 0.44 1.15 1.35 0.75 0.93 520 3.5–4.8 0.5; 15 `#FFF2A0` 2.4 0.52 1.0 1.4 0.8
  0.97 450 4.0–5.5 0.6 + outer ring. cssColor = the colour at alpha 0.85. — src/styles/tokens.ts:195-263
- Lobby CSS glow (tiles, cards, picker rows): border `0.125rem solid cssColor !important` and an
  `::after` box-shadow `0 0 {blurRem}rem {spreadRem}rem cssColor` (+ level 15 outer ring
  `0 0 {2×blurRem}rem {spreadRem}rem rgba(255,204,34,0.55)`) at opacity alphaMax; with a pulse the
  overlay animates opacity alphaMin→1→alphaMin and scale 1→`1 + (scaleMul − 1)/4`→1 over
  cssPulseSeconds. — src/styles/tokens.ts:342-383
- Anvil flash colour: below +6 `rgba(232,227,208,0.7)`, else the step's cssColor. — src/styles/tokens.ts:199, :266-267
- Aura steps 11–15 (inner, outer, runScale, runAlpha min–max, runPulseMs, lobbySize %, lobby
  opacity min–max, lobbyPulseSeconds): 11 `#CC44FF` transparent 1.6 0.25–0.4 1600 120 0.3–0.45 2.4;
  12 `#FF44CC` transparent 1.8 0.3–0.48 1400 130 0.35–0.52 2.1; 13 `#FF8833` `#CC44FF` 2.0 0.35–0.56
  1200 140 0.4–0.6 1.8; 14 `#FFCC22` `#FF8833` 2.2 0.42–0.65 1000 150 0.48–0.7 1.5; 15 `#FFF2A0`
  `#FFCC22` 2.5 0.5–0.78 800 165 0.55–0.85 1.2. Lobby aura: `radial-gradient(circle, inner 0%,
  outer 70%)`, size lobbySize % of the frame width, square, pulse opacity min↔max and scale
  0.94↔1. — src/styles/tokens.ts:322-332, src/components/meta/PaperDollView.tsx:169-196
- Shared Button: variants primary (`linear-gradient(135deg, #d4a548, #a17bff)`, text colour, glow
  accentSoft, hover brightness 1.08), secondary (bgElevated, borderStrong border, hover `#181833`),
  danger (danger bg), ghost (transparent, border, textMuted); sizes sm min 2rem, md 2.5rem, lg
  3.25rem; disabled opacity 0.5; pressed scale 0.97; `pending` disables and sets aria-busy.
  — src/components/shared/Button.tsx:8-142
- Global CSS: `touch-action: none`, `user-select: none`, `overscroll-behavior: none` on
  html/body/#app; system font stack; viewport `user-scalable=no, viewport-fit=cover`.
  — src/styles/reset.css:7-24, index.html

### Validation and limits

| Constant | Value | Source |
|---|---|---|
| Password length | 8 to 128 | src/data/authValidation.ts:4-5 |
| Email | trimmed + lower-cased length 3 to 254 and `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` | src/data/authValidation.ts:6-26 |
| Admin max amount per change | gold 1,000,000; diamonds 10,000; each material 1,000 | src/data/admin.config.ts:8-17 |
| Admin grant | copies 1–10 per line, max 10 lines, level 0–15, any rarity | src/data/admin.config.ts:20-22, src/components/meta/AdminChangeForm.tsx:46-50 |
| Admin removals | max 50 per change | src/data/admin.config.ts:24 |
| Admin reason | 1–500 characters after trim | src/data/admin.config.ts:26, src/composables/useAdmin.ts:133-136 |
| Max stored balance (server check) | 2,147,483,647 | src/data/admin.config.ts:28 |
| Admin amount field | `/^\d+$/` after trim, 1 ≤ n ≤ max | src/composables/useAdmin.ts:46, :96-103 |

## Data

The meta UI owns no big data tables; it reads these (convert them where their owning area says):

- `src/data/heroes.config.ts` — `HERO_CONFIGS` (3 heroes: warrior, mage, archer; `id`, `name`,
  `specialSkill.name`, `baseStats`, `levelGrowth`), XP table, `heroLevelProgress`, `heroXpFactor`,
  `DEFAULT_HERO_ID = "warrior"`. → 02-hero-combat.
- `src/data/stages.config.ts` — `STAGES` (50 entries: `id` "stage_1"…"stage_50", `stageNumber`,
  `name`, `description`, `stageLengthMs`), `STAGE_COUNT = 50`, `getStageById`, `stageNumberOf`.
  → 05-stages-visuals.
- `src/data/items.catalog.ts` — item bases (`baseId`, `displayName`, `slot`, `weaponType`, `theme`,
  `baseStats`), `GEAR_THEME_HERO`, `getItemClassHero`, `listItemBases`, `listItemBasesBySlot`.
  `src/data/rarity.config.ts` (`RARITY_CONFIG[r].label`), `src/data/materials.config.ts` (`MATERIALS`,
  6 entries: `id`, `kind` scroll|stone, `rank`, `name`, `description`, `uses`, `sources`;
  `MATERIAL_IDS`; `MATERIAL_STACK_SIZE = 5`), `src/data/itemOptions.config.ts` (`ITEM_OPTIONS`, 12
  entries: `kind`, `group` stat|effect, `min`, `max`, `step`, `cap`, `label`; `formatItemOption`),
  `src/data/upgrade.config.ts` (`UPGRADE_STEPS`, one row per target level 1–15: `targetLevel`,
  `successChance`, `gold`, `diamonds`, `scrolls`, `levelDropChance`). → 04-loot-items.
- `src/data/passiveSkills.config.ts` — `PASSIVE_SKILL_NODES`: 28 nodes `{ id, name, description,
  effectPerRank: StatBlock, maxRank 1–10, parent: id|null, branch: label, tier 0–6, icon (emoji),
  pos: {x, y} px }` — 1 root (4 ranks), 3 branches × 3 nodes × 5 ranks, each branch ending in a
  fork of 2 specialisations × 3 nodes × 10 ranks (every root-to-leaf path 49 ranks); the 3 branches
  are themselves a 3-way fork (all children of the root, so a rank in one locks the other two)
  (added in verification);
  `TREE_CANVAS = { width: 300, height: 760 }`. Rules (`canRankUpNode`, `getForkSiblings`,
  `isForkLocked`, `availablePassivePoints`) in `src/data/passiveSkills.rules.ts`; the stat effect of
  ranks → 02-hero-combat.
- Text tables (port verbatim): `src/data/playerMessages.ts` (action refusal texts by code/kind,
  connection-screen texts, run-active and run-elsewhere texts, fresh-start texts),
  `src/data/authMessages.ts` (auth error texts, guest texts), `src/data/adminMessages.ts`
  (`ADMIN_TEXTS`, 52 keys, plus the part/refusal formatters), `src/data/runMessages.ts` (run
  notices, not-resumable reasons; owned by 01-run-loop).
- `src/data/admin.config.ts` — admin limits (see Formulas), `ADMIN_CURRENCIES` = gold, diamonds, then
  `MATERIAL_IDS` in table order.
- Art: lobby hero atlas (`src/assets/heroes/lobby-atlas.webp` + `.json`, Phaser JSON-hash with
  `meta.scale`), `warrior|archer|mage.rig.json`, `parts.json`, and the 3 weapon PNGs (`dex_sword`,
  `dex_bow`, `dex_staff`, 256 × 256) loaded once by `useHeroArt` (→ 02-hero-combat for the rig
  format); item/material pictures via `itemIconUrl(itemArtKey(baseId, rarity))` /
  `materialArtKey(material)` with a "fallback" key (52 keys; → 04-loot-items).
- Shapes the UI reads from the server state (→ 09-state-persistence): `gold`, `diamonds`,
  `materials` (6 keys), `inventory: Item[]` (`id`, `baseId`, `slot`, `rarity`, `level` 0–15,
  `baseStats`, `options?`, `dropOptions?`, `investedDiamonds`), `heroEquipment[heroId][slot]`,
  `selectedHeroId`, `selectedStage`, `selectedDifficulty` ("normal" | "hard"), `unlockedStages`,
  `heroProgression[heroId] = { xp, level, passivePoints, highestClearedStage }`,
  `skillTree[heroId][nodeId] = rank`, `bestStageTimes` (a map stage → { normal?, hard? }; changed by feature 035, it was `bestStageTimeMs`, one number), `activeRun` (local snapshot),
  `activeRunRef = { runId, sameDevice, lockedItemIds }`, `hasProgress`.
- Admin view shape: `AdminPlayerView = { account: { id, kind, email|null }, gold, diamonds,
  materials (6 keys), items: (Item & { equippedHeroId|null, source })[], version }`; history entries
  `{ requestId, at, adminAccountId, note, currencies: Partial<Record<currency, signed delta>>,
  itemsGranted, itemsRemoved }`, paged by `nextBefore`. — src/types/admin.ts

## Inputs and outputs

**Server calls made from this area** (contract details and enforcement → 08-server-contract):

| Call | From | Notes |
|---|---|---|
| `POST /player/actions` `{ requestId, action }` | usePlayerActions | actions `equip {itemId, heroId}`, `unequip {heroId, slot}`, `selectHero`, `selectStage`, `selectDifficulty`, `rankUpSkillNode {heroId, nodeId}`, `upgradeItem`, `dismantleItem`, `enhanceItem`, `resetItemOptions` (each `{itemId}`); answer `{ state, result }` with result kinds ok / upgrade `{success, previousLevel, newLevel, leveledDown, spent}` / dismantle `{refund {gold, diamonds}}` / enhance `{options}` / resetOptions |
| `GET /player/state` | App (on auth ready), useLobbyRefresh, refreshes after failures | → 09 |
| `GET /health` | Retry buttons, gate health probe, offline action refusal | any answer = reachable |
| `POST /runs`, `/runs/:id/resume`, `/runs/:id/end` (surrender), `/runs/:id/abandon` | Home (Start, Resume, Surrender, Abandon and start), RunElsewhereNotice | via useRunSync → 01-run-loop |
| `POST /auth/guest`, `/auth/register`, `/auth/login`, `/auth/upgrade`, `/auth/logout`, `/auth/refresh`, `GET /auth/me`, `POST /auth/verification/resend`, `/auth/password-reset/request`, `/auth/account/delete` | useAuth | email normalised server-side; **Changed by 035:** the client no longer calls `/auth/register`, the route stays on the server |
| `GET /admin/status`, `POST /admin/players/find {query}`, `POST /admin/players/:id/changes`, `GET /admin/players/:id/history[?before=]` | useAdmin | query in the body, never the URL |
| `POST /dev/player/grant` | DEV-only Blacksmith/Enhance buttons | server dev module only |

**Server-enforced (the client only mirrors it):** ownership, locked run items (ITEM_IN_RUN),
wrong-class equip (ITEM_WRONG_CLASS), run on another device (RUN_ACTIVE), costs (NOT_ENOUGH_GOLD /
DIAMONDS / SCROLLS / STONES / PURITY_STONES / POINTS), MAX_LEVEL, enhance rules
(ITEM_NOT_ENHANCEABLE, ITEM_ALREADY_ENHANCED, ITEM_NOT_ENHANCED), skill rules (NODE_LOCKED,
NODE_MAXED, NODE_FORK_LOCKED), STAGE_LOCKED, RATE_LIMITED, upgrade/enhance rolls, admin limits and
rights. — src/data/playerMessages.ts:28-60, src/data/adminMessages.ts:172-205

**Reads:** `useGameState` (state, `shownHeroId`, `isReady`, `loadFailed`, `runElsewhere`,
`isItemLocked`, `findItem`, `findItemOwner`, `canAfford`), `useRunSession` (`inRun`,
`activeTab`, `sessionEnded`), `useRunSync` (`notice`, `runActive`, `lastRunResult`), `useAuth`,
`useAdmin`, `useConnection`, `useHeroArt`.

**Outputs to the run:** none directly. Start/Resume go through `useRunSync`, which sets
`useRunSession.startRun()` (hides the shell, resets the tab) and emits `cmd:start-run` on the
PhaserBridge after the loadout sync (→ 01-run-loop). The paper doll and selections change
`heroEquipment` / `selectedHeroId`, which `installGameplaySync` pushes to Phaser (→ 01-run-loop).

**Browser inputs:** taps/clicks, Enter/Space on role=button tiles and items, `scroll`/`scrollend`
on the stage track, `transitionend` on the hero strip and background layers, document
`mousedown`/`touchstart` (tooltip close), `visibilitychange`, window `focus`, `online`/`offline`,
`ResizeObserver` (hero carousel portraits, run-elsewhere banner; the Character-screen hero canvas
re-checks its size every frame instead), `navigator.clipboard.writeText` (admin id),
`devicePixelRatio`, `prefers-reduced-motion` (Enhance reveal, admin panel open),
`(hover: none) and (pointer: coarse)` (stage arrows).

**Local persistence touched (→ 09-state-persistence):** the auth record (`account`,
`guestReminderSeen`, `endedReason`), token set and pending revocations, device key, legacy save
presence/deletion (FreshStartNotice), legacy hero key deletion. No UI preference (tab, sort,
filter, Blacksmith mode) is persisted.

## Timings and order

1. **Boot**: App installs gameplay sync, run sync, connection, auth, lobby refresh (in that
   order), then deletes the legacy hero key. Auth initialise: device key → auth record → tokens
   (an account without tokens is cleared) → `ready = true` → flush pending revocations → refresh
   the account in the background (tokens + online) or create a guest (no tokens). On `ready` with a
   session App fetches the state; the gate covers everything until `isReady`.
   — src/App.tsx:33-81, src/composables/useAuth.ts:300-325
2. **Lobby action** (`runAction`): view-only → not ready → offline (+ probe) → busy → mark pending
   and clear the scope notice → optimistic change → send (one retry on network error, same id) →
   drop if the account changed → apply state, or roll back + set notice (+ refresh after network
   failure / ITEM_IN_RUN / RUN_ACTIVE) → clear "please wait" notices and pending.
   — src/composables/usePlayerActions.ts:264-327
3. **Equip**: view-only → locked → wrong class → owned by another hero → transfer prompt →
   `equip` (which re-runs view-only → ready → offline → found → locked → class). The picker sheet
   and tooltip close immediately after the tap, before the answer.
   — src/composables/useEquipWithTransfer.ts:22-39, src/components/meta/PaperDollView.tsx:389-399
4. **Start Battle**: view-only refusal → offline refusal → (state ready, account known, one start at
   a time) → wait for in-flight selections → deliver an earlier run record → `POST /runs` with the
   viewed stage and the selected difficulty → apply state, store the run record → `nextTick` →
   `useRunSession.startRun()` (tab → Home, shell hidden, Account/Admin closed) → `cmd:start-run`.
   → 01-run-loop. — src/composables/useRunSync.ts:822-835, :963-1046
5. **Run end**: RunResultModal (→ 06) ends the run → `endRun` resets the tab to Home → Home mounts
   → `refreshLobby()`; the GuestReminder appears after a victory once `inRun` is false.
6. **Stage selection**: every scroll event → (rAF) viewed card; 150 ms after the last scroll event
   or on `scrollend` → `selectStage` for an unlocked settled card. A jump-bar chip scrolls instantly
   and sets the viewed card at once. — src/components/meta/StageCarousel.tsx:93-184
7. **Hero selection**: tap → strip moves (350 ms) and `selectHero` is sent at once (the background
   slide starts from the optimistic state change) → on transition end, loop jump if needed → a
   refusal snaps back. — src/components/meta/HeroSelectCarousel.tsx:132-235
8. **Background slide**: z-order set (incoming 2, outgoing 1), mask on, incoming at ±100% → next
   tick + reflow → 350 ms slide → `transitionend` (or 430 ms fallback) → double rAF → mask fades
   0.3 s → after 350 ms swap front/back and clear the mask. — src/components/meta/HeroEnvironment.tsx:257-334
9. **Account switch** (sign-in/register/guest into another account): abandon the old account's run **Changed by 035:** "register" is removed from the client.
   (≤ 5000 ms) → save tokens → clear game state, reset admin, fetch the new state → update the auth
   record → session on → resume a paused run of the same account → clean up the left session in
   the background. — src/composables/useAuth.ts:181-199, :581-600
10. **Sign out**: busy → abandon run (≤ 5000 ms) → clear record then tokens → state cleared →
    busy ends → background logout → automatic guest. — src/composables/useAuth.ts:537-553
11. **Session ended by the server**: generation bump (state cleared) → if another tab already
    stored tokens, just refresh → else pause the run, record the reason, drop the session → try an
    automatic guest (skipped while a reason is recorded). — src/composables/useAuth.ts:274-298
12. **Admin apply**: Review → confirm dialog → Apply → (success) view replaced, notice, draft reset,
    history reloaded, own state refreshed → confirm closes; (lost answer) form locked → Apply again
    resends the identical request. — src/composables/useAdmin.ts:330-387
13. **Hero canvas loop**: each animation frame: compute play time (×0.75) → start a due blink at the
    next Idle boundary → end a finished blink and restart Idle → sync canvas size → draw (clear,
    parts below the armor ring, armor ring, remaining parts, weapon ring).
    — src/components/meta/HeroRigCanvas.tsx:179-224, src/components/meta/heroCanvasDraw.ts:531-556

## Edge cases

1. A tap on START while the viewed stage is locked does nothing (button disabled); the stage can
   still be looked at, and a locked stage is never sent as a selection. — src/components/meta/HomeView.tsx:32-34,
   src/composables/useStageManager.ts:26-33
2. Start refused because a run of *another* device exists that the state did not know → state
   refresh, the view-only banner takes over, no dialog. A run of *this* device → the run-active
   dialog. — src/composables/useRunSync.ts:993-1009
3. View-only lobby: every action and Start are refused locally with "A run is in progress on another
   device. Changes are paused until it ends." (shown in the action's scope) before any other check,
   including the unequip of an empty slot; the carousels browse silently; hero-dependent screens
   (stats, paper doll, skill tree) show the browsed hero. — src/composables/usePlayerActions.ts:168-173,
   :473-480, src/composables/useGameState.ts:541-570
4. Answers that arrive after view-only began are ignored by the carousels (no snap-back).
   — src/components/meta/HeroSelectCarousel.tsx:146-147, src/components/meta/StageCarousel.tsx:166-167
5. A hero tap refused on the spot (offline, not ready) clears the carousel's animation lock when no
   transition started; otherwise all later taps would be ignored. — src/components/meta/HeroSelectCarousel.tsx:152-157
6. Locked (in-run) items: greyed tiles, no tooltip, the explanation bubble; the Upgrade anvil's
   buttons disabled (the Enhance anvil does not check the lock: its Enhance/Reset stay enabled and
   the action is refused locally); equip/upgrade/dismantle/enhance/reset refused locally with
   ITEM_IN_RUN text; the lock set is the
   server's `activeRunRef.lockedItemIds` plus new run grants. — src/components/meta/InventoryGrid.tsx:213-219,
   src/components/meta/UpgradeAnvil.tsx:183, src/composables/usePlayerActions.ts:112-117
7. Wrong-class items: hidden from the slot picker (except the one already worn there), the tooltip
   shows "Can be equipped by <Hero> only" instead of Equip, and an equip is refused locally with
   "Only the <Hero> can wear this." (the server's ITEM_WRONG_CLASS is reworded the same).
   — src/components/meta/PaperDollView.tsx:371-381, src/components/meta/InventoryGrid.tsx:201-205,
   src/composables/usePlayerActions.ts:119-135, :459-469
8. A legacy wrong-class item still worn keeps its Unequip button (no lock line for an equipped item).
   — src/components/meta/InventoryGrid.tsx:199-205
9. Selected Blacksmith item that disappears (dismantled, removed by another device): the anvils use
   the live item from state, falling back to the selected copy; a dismantle success clears the
   selection. — src/components/meta/UpgradeAnvil.tsx:78-81, src/components/meta/BlacksmithView.tsx:250-252
10. At +15 the anvil shows "MAX", "—", hides the cost block and the Upgrade button reads "Max Level"
    (disabled). — src/components/meta/UpgradeAnvil.tsx:187, :227-237, :292
11. Diamonds cost chip is hidden when the step costs 0 diamonds. — src/components/meta/UpgradeAnvil.tsx:244-251
12. Dismantle asks for confirmation only for items with options; others go in one tap.
    — src/components/meta/UpgradeAnvil.tsx:152-157
13. The Enhance "nothing to enhance" note is computed over the whole inventory, independent of the
    selected item. — src/components/meta/EnhanceAnvil.tsx:121-123
14. Item images: one fallback attempt; a failing fallback stays (no loop). Hero art: one load per
    app, no retry; on failure the canvases stay empty and the rig loop stops.
    — src/components/meta/itemImage.ts:11-16, src/composables/useHeroArt.ts:77-90
15. The canvas skips drawing when its size is 0 (and the glow ring skips a 0-size offscreen canvas).
    — src/components/meta/HeroRigCanvas.tsx:127, src/components/meta/heroCanvasDraw.ts:478-480
16. Hidden page: the hero canvas loop stops and resumes from the stopped clock; lobby refresh and
    the gate's probe pause; verification polling stops. — src/components/meta/HeroRigCanvas.tsx:226-252,
    src/composables/useLobbyRefresh.ts:57, src/components/meta/AccountView.tsx:84-95
17. Account changes mid-request: player actions, selections, admin calls, dev grants and run
    abandons drop the stale answer; notices and pending flags are cleared.
    — src/composables/usePlayerActions.ts:100-110, src/composables/useAdmin.ts:89-91
18. Guest creation hits the rate limit: the gate shows the guest-limit text with Retry and no
    automatic retry, not even on reconnect. — src/components/meta/ConnectionRequiredScreen.tsx:31, :63,
    src/composables/useAuth.ts:434
19. Another tab stored a session while this tab created a guest: the new guest is deleted and the
    other session is adopted. — src/composables/useAuth.ts:397-418
20. Upgrade answer lost: a later NOT_GUEST refusal counts as success if the account is now email.
    — src/composables/useAuth.ts:452-464
21. Delete account for an email account requires the password; unknown-kind sessions cannot delete
    (button disabled). — src/components/meta/AccountView.tsx:269-296, :485
22. Admin: a lost apply answer locks the draft (no edits, no find) until Apply again or Discard;
    marks are limited to owned items and 50; grant lines to 10; amounts outside 1–max mark the row
    invalid and block Review. — src/composables/useAdmin.ts:286-315, :405-411
23. Admin rights revoked (ADMIN_ONLY on any admin call): the panel immediately shows only
    "Admins only." and drops the viewed player, history and draft. — src/composables/useAdmin.ts:203-209
24. A run notice and a start error can show at the same time under START. — src/components/meta/HomeView.tsx:98-112
25. Tooltips and the slot picker are teleported to `<body>` so they paint above the tab bar
    (a backdrop-filter parent or z-index would trap them). — src/components/meta/InventoryGrid.tsx:383-424,
    src/components/meta/PaperDollView.tsx:470-486
26. Material tooltip for a material missing from the table renders nothing.
    — src/components/meta/MaterialTooltip.tsx:71-72
27. Stage 1's lock hint is empty (no previous stage). — src/components/meta/StageCard.tsx:36-40

## Oddities

1. **"Best" time is one global number.** (Fixed by feature 035: a best time per stage and difficulty.) `bestStageTimeMs` is a single account-wide value (the
   longest stage time over all death and victory runs), but every unlocked StageCard shows it as
   "Best: mm:ss", so all stages show the same best time. — src/components/meta/StageCarousel.tsx:233,
   src/components/meta/StageCard.tsx:95-97, server/src/runs/runs.service.ts:327-329
2. **No-account Account screen is unreachable.** (Fixed by feature 035: those parts and the client register path are removed.) AccountView (z 42) has "No account", "Continue as
   guest", "Create account", the expired text and the "Accounts aren't available" text for
   `status === "none"`, and a comment says this is reachable after sign out/delete. But App shows the
   opaque connection gate (z 46) whenever `status === "none"`, so those controls are always covered
   (and the session-ended screen, z 47, covers ended sessions). Likewise AccountButton's cloud-off
   icon (no session) can never be seen on Home. The register form is therefore unreachable from the
   UI. — src/App.tsx:57-61, :118-121, src/components/meta/AccountView.tsx:434-459,
   src/components/meta/AccountButton.tsx:49
3. **Stat units differ between screens.** (Fixed by feature 035: percentages everywhere.) ItemTooltip/ItemCard show `attackSpeed` and `critDmg` as
   percentages (`+25%`), while CharacterStatsPanel shows the same stats as multipliers (`+0.25x`,
   `1.25x`). — src/components/meta/ItemTooltip.tsx:178-186, src/components/meta/CharacterStatsPanel.tsx:22, :29
4. **Delete-account text is stale.** (Fixed by feature 035.) "Permanently delete your account? Progress on this device
   stays." — progress lives on the server and is deleted with the account; a fresh guest follows.
   — src/components/meta/AccountView.tsx:25
5. **Blacksmith banners use raw ids** (fixed by feature 035): "dex_sword now in weapon slot.", "<baseId> returned to
   inventory.", "<baseId> moved to warrior.", "<baseId> ascended to +N." instead of display names /
   hero names. — src/components/meta/BlacksmithView.tsx:94-107, :274-278, src/components/meta/UpgradeAnvil.tsx:102-106
6. **Two currency bars on the Blacksmith tab** (the shell's and the Blacksmith header's), and the
   Shop shows a third, unformatted, currency display. — src/components/meta/NavigationShell.tsx:81-83,
   src/components/meta/BlacksmithView.tsx:169, src/components/meta/ShopView.tsx:17-28
7. **Shop is a placeholder** (Fixed by feature 035: "Coming soon" with a line matching the vision.) with the stale milestone label "Coming in M11". — src/components/meta/ShopView.tsx:30-36
8. **Notices set but never shown**: the "upgrade" and "enhancement" scopes get refusal and "please
   wait" texts, but no PlayerActionNotice renders them (the anvils show their own banner/error from
   the return value instead), so these texts sit invisibly in the store until cleared.
   — src/composables/usePlayerActions.ts:65-76, :222-227 (no render site for those scopes)
9. **Dead props/state**: InventoryGrid's `items` and `selectedItemId` props are never read (every
   caller passes `showControls`, and the highlight is the grid's own tooltip state); CharacterView's
   `selectedItemId` toggling is therefore dead; ItemCard emits `select`, which no parent handles;
   HeroEnvironment computes a per-particle `opacity` that is never used (its RNG draw must still be
   made, or every later particle's values change). — src/components/meta/InventoryGrid.tsx:80-87, :149,
   src/components/meta/CharacterView.tsx:54, :67-69, src/components/meta/ItemCard.tsx:89-97,
   src/components/meta/HeroEnvironment.tsx:59
10. **Jewelry glow is inconsistent**: the slot picker leaves the level glow off amulet/ring rows,
    but inventory tiles and the paper-doll slot tiles glow for jewelry too. — src/components/meta/PaperDollView.tsx:287-295,
    src/components/meta/ItemTile.tsx:68-69, :82
11. **Leftover palette in the shared Button**: primary gradient ends in purple `#a17bff`; secondary
    hover is navy `#181833` — neither fits the medieval palette. — src/components/shared/Button.tsx:93, :103
12. **Comments that disagree with code**: PaperDollView says the canvas animates "15 fps", but
    HeroRigCanvas redraws every animation frame with interpolated poses; HeroEnvironment calls the
    0.8↔1.0 / 6 s pulse "stress-test values … dial back once confirmed", still shipped.
    — src/components/meta/PaperDollView.tsx:206, src/components/meta/HeroRigCanvas.tsx:16-22,
    src/components/meta/HeroEnvironment.tsx:420-425
13. **Max-level anvil header** reads "Success: 0%" (the max-level preview has `successChance: 0`).
    — src/components/meta/UpgradeAnvil.tsx:196, src/composables/useUpgrade.ts:134-150
14. **Hard-coded hero count**: the hero strip's slot width is `calc(100% / 9)` and HeroEnvironment's
    particle/background tables and every theme table list exactly warrior/mage/archer; a fourth hero
    would break layout or crash (`HERO_ENV[id].background`). — src/components/meta/HeroSelectCarousel.tsx:358-366,
    src/components/meta/HeroEnvironment.tsx:66-70, :145-167, :375
15. **Display vs action hero**: displays use `shownHeroId` (browsed hero while view-only) but
    unequip/equip/transfer/rank-up target `selectedHeroId`. They only agree because view-only
    refuses every action first. — src/components/meta/CharacterView.tsx:63-65, :88,
    src/composables/usePassiveSkillTree.ts:34-37, src/composables/usePlayerActions.ts:498-499
16. **Frontier chip is never highlighted** (always rendered as inactive, even when the viewed stage
    is the frontier). **Moot since 042 Revision 1:** the jump chips and `StageJumpBar.tsx` are removed.
17. **Scroll odds use the selected stage, not the viewed one**: the material tooltip's "On <stage>"
    line follows `state.selectedStage`. — src/components/meta/MaterialTooltip.tsx:58-68
18. **Locale-dependent formatting**: the currency bar uses the device locale below 10,000 (e.g.
    "9,999" or "9.999") and shows "10.0K" at exactly 10,000, while the anvil uses fixed en-US
    separators; the admin history uses `toLocaleString()` for dates. — src/components/meta/CurrencyBar.tsx:25-29,
    src/components/meta/AdminHistoryList.tsx:32
19. **ResumeRunModal buttons are not disabled while busy** (the handlers just ignore a second tap,
    no busy look). — src/components/meta/ResumeRunModal.tsx:20-43, :112-128
20. **GuestReminder trigger is in memory**: the "victory happened" flag is a component ref, so a
    reload between the victory and the return to the lobby skips the one-time reminder.
    — src/components/meta/GuestReminder.tsx:23-27
21. **Lobby refresh "fresh state" guard** only records a load that turns `isReady` true (the first
    load, and the first load after an account change, since `clearState` resets `isReady`), not
    later refreshes, despite the comment that "a state that was just loaded is fresh".
    — src/composables/useLobbyRefresh.ts:58-59, :87-90
22. **Small text quirks to keep or fix deliberately**: "This item has no stone options" has no
    final period; ConfirmDialog's extra button test id is `confirm-upgrade-first` for any extra
    action; Blacksmith upgrade/enhance "INTERNAL" fallbacks call `playerMessageFor("INTERNAL")`,
    which has no entry and yields the generic text. — src/components/meta/EnhanceAnvil.tsx:36,
    src/components/meta/ConfirmDialog.tsx:41, src/composables/useUpgrade.ts:207, src/data/playerMessages.ts:28-62
23. **Duplicate constant**: `STAGES_PER_BLOCK = 10` was defined both in useStageManager and in
    StageJumpBar. **Moot since 042 Revision 1:** both are removed.
24. **DEV-only Blacksmith/Enhance grant buttons** ship in dev builds only (`import.meta.env.DEV`)
    and need the server's dev module; the port must decide whether to keep a debug equivalent.
    — src/components/meta/BlacksmithView.tsx:217-241, src/components/meta/EnhanceAnvil.tsx:323-332

## Files covered

- src/App.tsx
- src/components/meta/AccountButton.tsx
- src/components/meta/AccountCredentialsForm.tsx
- src/components/meta/AccountView.tsx
- src/components/meta/AdminChangeForm.tsx
- src/components/meta/AdminHistoryList.tsx
- src/components/meta/AdminView.tsx
- src/components/meta/AuthError.tsx
- src/components/meta/BlacksmithView.tsx
- src/components/meta/CharacterStatsPanel.tsx
- src/components/meta/CharacterView.tsx
- src/components/meta/ConfirmDialog.tsx
- src/components/meta/ConnectionRequiredScreen.tsx
- src/components/meta/CurrencyBar.tsx
- src/components/meta/EnhanceAnvil.tsx
- src/components/meta/ForgotPasswordForm.tsx
- src/components/meta/FreshStartNotice.tsx
- src/components/meta/GuestReminder.tsx
- src/components/meta/HeroEnvironment.tsx
- src/components/meta/HeroPortrait.tsx
- src/components/meta/HeroRigCanvas.tsx
- src/components/meta/HeroSelectCarousel.tsx
- src/components/meta/HomeView.tsx
- src/components/meta/InventoryGrid.tsx
- src/components/meta/ItemCard.tsx
- src/components/meta/ItemOptionsList.tsx
- src/components/meta/ItemTile.tsx
- src/components/meta/ItemTooltip.tsx
- src/components/meta/MaterialTile.tsx
- src/components/meta/MaterialTooltip.tsx
- src/components/meta/NavigationShell.tsx
- src/components/meta/PaperDollView.tsx
- src/components/meta/PlayerActionNotice.tsx
- src/components/meta/ResumeRunModal.tsx
- src/components/meta/RunActiveElsewhereDialog.tsx
- src/components/meta/RunElsewhereNotice.tsx
- src/components/meta/SessionEndedScreen.tsx
- src/components/meta/ShopView.tsx
- src/components/meta/SkillTreeView.tsx
- src/components/meta/StageCard.tsx
- src/components/meta/StageCarousel.tsx
- src/components/meta/stageCarouselMotion.ts (042 Revision 1; replaces the removed StageJumpBar.tsx)
- src/components/meta/StagePickerModal.tsx
- src/components/meta/TransferConfirmModal.tsx
- src/components/meta/UpgradeAnvil.tsx
- src/components/meta/adminStyles.ts
- src/components/meta/authFormStyles.ts
- src/components/meta/gearThemeLine.ts
- src/components/meta/heroCanvasDraw.ts
- src/components/meta/itemImage.ts
- src/components/shared/Button.tsx
- src/styles/tokens.ts
- src/styles/reset.css
- src/composables/useAdmin.ts
- src/composables/useAuth.ts
- src/composables/useCharacterStats.ts
- src/composables/useConnection.ts
- src/composables/useDevTools.ts
- src/composables/useEnhancement.ts
- src/composables/useEquipWithTransfer.ts
- src/composables/useHealthProbeLoop.ts
- src/composables/useHeroArt.ts
- src/composables/useInventory.ts
- src/composables/useLobbyRefresh.ts
- src/composables/usePassiveSkillTree.ts
- src/composables/usePlayerActions.ts
- src/composables/useRunSession.ts
- src/composables/useStageManager.ts
- src/composables/useUpgrade.ts
- src/data/admin.config.ts
- src/data/adminMessages.ts
- src/data/authMessages.ts
- src/data/authValidation.ts
- src/data/passiveSkills.config.ts
- src/data/passiveSkills.rules.ts
- src/data/playerMessages.ts
- src/api/admin.ts
- src/types/admin.ts
