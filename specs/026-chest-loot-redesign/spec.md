# Feature Specification: Chest and Gear Drop Redesign

**Feature Branch**: none yet (the user creates it; agents do not change git state)

**Created**: 2026-11-04

**Status**: Approved (Phase A gate, 2026-11-04)

**Input**: User description: "Feature 026: chest and gear drop redesign. Rarity bands become stage 'unlocks' (Common+Uncommon on 1–14, +Rare from 15, +Epic from 30, Legendary chase from 41) with every older tier still possible, each older tier half the share of the tier above; the newest tier's share across its band is kill 10→60%, mini chest +15, boss chest +30; boss chests get an early Rare on 10–14 and an early Epic on 25–29 at 2→10%. Upgraded gear (+1..+5, each level half the one below) drops from every source at 30/50/80% (kill/mini/boss). Chests hold 1–3 drops besides gold and diamonds (mini 70/22/8; boss 1/2/3 by boss index); drop 1 is always gear, drops 2–3 are gear or a material (repeats allowed); each chest gear piece rolls its own 3% drop-options chance. Scroll pace per run kept, Enhancement Stones halved (Purity a fifth of stones), mini chests take a bigger share of materials and kills less. Kills keep the 1% gear chance; hard gives 1.5× gear per run (kill factor only, chests identical); replays cut materials only. Shared seeded rules for client and server; no migrations."

Context: feature 025's play-test (2026-11-04) opened a boss chest with only gold, diamonds and a stone, and it felt broken. Today a boss chest holds gear only 25% / 50% / 75% of the time (boss 1 / 2 / 3), always of the stage's newest tier, and a mini-boss chest holds gear only 5% of the time; on stage 1 a boss chest holds nothing but gold and diamonds 63% / 42% / 21% of the time, and a mini-boss chest about 94% of the time. Gear rarity follows feature 013's bands (`specs/013-stages-gear-rarity/spec.md`, FR-008 to FR-011): entry stages uncommon 8, rare 15, epic 30, legendary 41; kills and elites drop only the band's two newest tiers, the newest from 10% to 90% across the band, elites +30 points, chests 100% the newest tier. All gear drops at +0. A first fix in 025 (an equal-chance fallback, T032) was reverted because it shifted the economy a lot; the user then designed this redesign as its own feature.

Baseline (measured 2026-11-04, normal difficulty, at the frontier): boss chest k = 1/2/3 gear 25/50/75%; scroll s1 10–11%, s15 43–49%, s50 68–76%; Enhancement Stone s1 6–7%, s15 26–30%, s50 41–47%; Purity s1 1%, s50 8–9%. Mini chest (10 per run on stage 1 to 14 on stage 50): gear 5%, scroll 0.1–0.7%, stone 0.1–0.4%. Gear per full run: kills 24 (stage 1) to 67 (stage 40+), mini chests 0.5–0.7, boss chests 1.5. Hard gear factor about 0.61 on kills and mini chests. Scroll budget per run: s1 0.48, s5 1.20, s15 2.68, s30 4.31, s50 5.69, boss chests 64% (s1) to 38% (s50) of it. The catalog has 21 bases, 3 per slot.

## Clarifications

### Session 2026-11-04 (design talk before Phase A, one question at a time)

- Q: How do rarity bands work now? → A: As stage "unlocks". Stages 1–14 unlock Common and Uncommon (Uncommon drops from kills from stage 1), 15–29 add Rare, 30–50 add Epic, and Legendary is a rare chase from stage 41. Unlocking a tier only opens the chance of the new tier; every older tier stays possible on every source. Only unlocked tiers ever drop (no jackpot of a locked tier), except the boss chest's early tier below.
- Q: Early higher tiers? → A: Boss chests only: an early Rare on stages 10–14 and an early Epic on stages 25–29, at 2% of pieces rising to 10% over the 5 stages.
- Q: The newest tier's share? → A: Across its band (first → last stage): regular kill 10% → 60%; mini-boss chest +15 points (25% → 75%); boss chest +30 points (40% → 90%). The rest splits over the older tiers, each older tier half the share of the tier above (stage-50 kill ≈ Epic 60 / Rare 23 / Uncommon 11 / Common 6). The early tier and Legendary are taken first; the rest is split by share and halving.
- Q: Legendary? → A: Today's: boss chest 0.5% → 2% and mini-boss chest 0.05% → 0.2% on stages 41–50; kills never.
- Q: Upgraded drops? → A: On every source, the same on every stage: a gear piece is upgraded with chance 30% (kill), 50% (mini-boss chest), 80% (boss chest, "even more generous"). An upgraded piece is +1 to +5, each level half as likely as the one below (+1 ≈ 52%, +2 ≈ 26%, +3 ≈ 13%, +4 ≈ 6.5%, +5 ≈ 3.2% of upgraded pieces). The user was told this gives about 19 upgraded and 0.6 +5 pieces per run (a self-made +5 costs about 5.4 scrolls ≈ 11 stage-1 runs) and chose to keep it.
- Q: What does a chest hold? → A: Gold and diamonds always, unchanged and not counted as drops. Then 1 to 3 drops: mini-boss chest 1/2/3 at 70/22/8%; boss 1 at 50/35/15%, boss 2 at 30/45/25%, boss 3 at 15/45/40%. Drop 1 is always gear; drops 2 and 3 are each gear or a material (scroll, Enhancement Stone or Purity Stone); repeats are allowed (two scrolls are fine). Each gear piece rolls its own 3% drop-options chance.
- Q: Materials? → A: Frequency order scroll > Enhancement Stone > Purity Stone. The total scroll pace per run stays as today (first Low scroll in about 45 minutes); the Enhancement Stone total is halved (about 0.3× scrolls); Purity stays a fifth of the stones. Mini-boss chests take a bigger share (roughly a mini chest scroll ~1.7% on stage 1 to ~12% on stage 50) and kills give less. The exact per-drop chances are fitted in Phase B; on stage-50 boss chests materials may fill most of drops 2–3.
- Q: Regular kills? → A: Keep the 1% gear chance (gear per run rises about 50–70% in total).
- Q: Hard? → A: Chests are identical on hard; the kill gear factor is recomputed so a full hard run gives 1.5× a full normal run's gear (about 0.61 → about 0.75); materials stay 1.5×.
- Q: Replays below the frontier? → A: Cut materials only (today's below-frontier factor); gear pieces, rarity and upgrade levels are never cut.

### Session 2026-11-04 (clarify)

- Q: Enemy HP and the combat-balance reference hero follow today's rarity stage table (Common 1–7, Uncommon 8–14, Rare 15–29, Epic 30–50); should they keep it although the drop bands change? → A: Yes, keep today's table; this feature changes drops only (FR-019).
- Q: On a replay below the frontier, when a chest's drop 2 or 3 rolls a material and the below-frontier cut removes it, what happens to that slot? → A: It stays empty: the chest has one drop fewer (drop 1 is still gear), so replay gear is exactly the frontier's, never more (FR-010, FR-012).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every chest gives gear (Priority: P1)

A player kills a mini-boss or a boss and opens its chest. Next to the gold and diamonds, the chest always spills at least one gear piece, and sometimes a second and third drop that is gear or a material. Boss chests give more drops than mini-boss chests, and the last boss of a stage gives the most.

**Why this priority**: an empty chest is the reported problem; this story alone fixes it.

**Independent Test**: roll many chests of each kind (mini, boss 1, 2, 3) from seeds on stages 1, 15, 30 and 50 and check that every chest holds at least one gear piece, at most three drops, and that the drop-count shares match the table of FR-006; open a chest in a run and see the spill.

**Acceptance Scenarios**:

1. **Given** any stage and difficulty, **When** a mini-boss or boss chest is opened, **Then** it holds gold, diamonds and 1–3 drops, and its first drop is a gear piece.
2. **Given** many mini-boss chests, **When** their drops are counted, **Then** about 70% hold 1 drop, 22% hold 2 and 8% hold 3.
3. **Given** many chests of boss 1, 2 and 3, **When** their drops are counted, **Then** they hold 1/2/3 drops at about 50/35/15%, 30/45/25% and 15/45/40%.
4. **Given** a chest with 2 or 3 drops, **When** drops 2 and 3 are rolled, **Then** each is a gear piece or one material (scroll, Enhancement Stone or Purity Stone), and two drops of the same kind are allowed.
5. **Given** a chest, **When** it spills, **Then** every gear piece and material lands on the ground as chest spills do today (feature 025) and is granted once with the chest.

---

### User Story 2 - Rarity bands as unlocks, older tiers still drop (Priority: P1)

A player on stage 1 already sees an occasional Uncommon from kills. As the player moves up a band, the newest tier becomes more common, and on every stage every older tier can still drop, each less often than the tier above. Mini-boss chests favour the newest tier more than kills, and boss chests more than mini-boss chests. Late in the Uncommon band a boss chest can hold an early Rare, and late in the Rare band an early Epic. From stage 41 a Legendary is a rare chase from chests.

**Why this priority**: the rarity of what drops is the other half of the redesign; it replaces 013's two-tier bands and "newest tier only" chests.

**Independent Test**: compute the rarity odds of each source on every stage 1–50 (and a stage beyond 50) and check them against FR-002 to FR-004: only unlocked tiers, sums of 1, the halving rule, the source ladder kill < mini < boss, the early-tier and Legendary shares.

**Acceptance Scenarios**:

1. **Given** stage 1, **When** a kill drops gear, **Then** it is Uncommon 10% / Common 90%; a mini-boss chest piece is Uncommon 25% / Common 75%; a boss chest piece is Uncommon 40% / Common 60%.
2. **Given** stage 14, **When** gear drops, **Then** the Uncommon share is 60% (kill), 75% (mini) and 90% (boss) of what the early tier leaves (for the boss chest 0.9 × 90% = 81% of its pieces), and Rare drops only from boss chests (10% of their pieces).
3. **Given** stage 50, **When** a kill drops gear, **Then** it is about Epic 60% / Rare 23% / Uncommon 11% / Common 6%, and never Legendary.
4. **Given** any stage below 15 (Rare) or 30 (Epic), **When** a kill or mini-boss chest drops gear, **Then** that tier never drops; a boss chest drops it only on 10–14 (Rare) or 25–29 (Epic).
5. **Given** stages 41–50, **When** chests drop gear, **Then** Legendary is 0.05% → 0.2% of mini-boss chest pieces and 0.5% → 2% of boss chest pieces, and never from kills; below stage 41 never.

---

### User Story 3 - Upgraded gear drops everywhere (Priority: P2)

A player sometimes finds a piece that is already upgraded (for example Boots +2). It happens on kills, more often in mini-boss chests and most often in boss chests. Low levels are common; a +5 is rare. The piece shows its level wherever items show their level, and it can be upgraded further like any item.

**Why this priority**: it adds value to every drop but is not needed to fix empty chests.

**Independent Test**: roll many pieces per source and check the upgraded shares (30/50/80%) and the level split (+1 to +5 halving); check that a dropped +3 item has the stats, upgrade path and dismantle value of an item at +3.

**Acceptance Scenarios**:

1. **Given** many gear pieces from kills, mini-boss chests and boss chests, **When** their levels are counted, **Then** about 30%, 50% and 80% are upgraded, on every stage and difficulty.
2. **Given** many upgraded pieces, **When** their levels are counted, **Then** +1 to +5 come at about 52 / 26 / 13 / 6.5 / 3.2%, and no piece drops above +5.
3. **Given** a dropped +N piece, **When** the player opens it in the inventory, **Then** it shows +N with the stats of a +N item, and its next upgrade is the +N → +N+1 step with today's costs and odds.

---

### User Story 4 - Materials keep their pace, stones halved (Priority: P2)

A player collects scrolls at the same pace per run as today, now more of them from mini-boss chests and chest drops 2–3 and fewer from kills. Enhancement Stones come half as often as today, and Purity Stones stay a fifth of the stones.

**Why this priority**: keeps the upgrade economy fitted in features 012–015 intact while chests change shape.

**Independent Test**: compute the expected scrolls, Enhancement Stones and Purity Stones of a full normal run on stages 1, 5, 15, 30 and 50 and compare them with today's budget (scrolls equal, stones half, purity a fifth of stones).

**Acceptance Scenarios**:

1. **Given** a full normal run at full factor on any stage 1–50, **When** expected scrolls are computed, **Then** they equal today's scroll budget for that stage.
2. **Given** the same run, **When** expected Enhancement Stones are computed, **Then** they are half of today's, and Purity Stones are a fifth of the new stone total.
3. **Given** a mini-boss chest, **When** its material chance is read, **Then** it is well above today's 0.1–0.7% (about 1.7% scroll on stage 1 to about 12% on stage 50).
4. **Given** a replay below the frontier, **When** drops are rolled, **Then** only materials are reduced by the below-frontier factor; gear count, rarity and upgrade levels are as on the frontier.

---

### User Story 5 - Hard gives 1.5× gear (Priority: P3)

A player on hard opens the same chests as on normal and gets 1.5 times a normal run's gear over a full run, through a lower per-kill gear chance on hard.

**Why this priority**: keeps 013's hard rule after the chests change; small and derived.

**Independent Test**: compute the expected gear pieces of a full normal and hard run on stages 1–50 and check the ratio.

**Acceptance Scenarios**:

1. **Given** any stage, **When** a full hard run's expected gear pieces (kills plus all chests) are compared with a full normal run's, **Then** the ratio is 1.5.
2. **Given** a hard run, **When** a chest is opened, **Then** its drop count, rarity and upgrade odds are the normal ones for that stage.

### Edge Cases

- Every drop is independent chance from the run's seed: a player can open several chests in a row with Common +0 gear, or get two +5 pieces close together; nothing evens this out.
- A boss chest on stages 10–14 can hold an early Rare and on 25–29 an early Epic even though no kill or mini-boss chest drops that tier there.
- On the first stage of a band (15, 30) the new tier starts at 10% of kill pieces, so a player may play a while before the first one; the boss chest gives it 40% of its pieces.
- On stage-50 boss chests, drops 2–3 may be mostly materials, so a stage-50 boss chest can give fewer gear pieces than an earlier stage's.
- A chest whose drops 2–3 are both scrolls grants two scrolls, each with its own rank roll.
- A dropped upgraded item has no invested diamonds: dismantling it gives the gold of its rarity and level (today's level bonus) and no diamonds back.
- Stages beyond 50 (later features) keep the stage-50 shares (Epic band and Legendary held).
- The below-frontier factor never cuts chest gear: a replay's chest still holds its gear drop 1, and drops 2–3 still roll gear or material at the same shares; a material that the cut removes leaves its slot empty (one drop fewer), never turns into gear (FR-010).
- Developer runs: since every chest now holds gear, the test-only "chest always holds gear" switch of 013 (FR-022) is no longer needed.

## Requirements *(mandatory)*

### Functional Requirements

**Rarity bands**

- **FR-001**: Gear rarity MUST depend only on the stage played and the source (regular kill, mini-boss chest, boss chest), never on the player's items, the difficulty or the below-frontier factor.
- **FR-002**: Each stage MUST have a band with a **newest tier** and a set of **unlocked tiers**: stages 1–14 newest Uncommon (unlocked Common, Uncommon); 15–29 newest Rare (adds Rare); 30 and above newest Epic (adds Epic). Legendary is a separate chase from stage 41 (FR-004). No source drops a tier that is not unlocked on the stage, except the boss chest's early tier (FR-003).
- **FR-003**: The newest tier's **share** of a source's pieces MUST rise linearly across the band, from its first stage to its last (1→14, 15→29, 30→50, held from 50 on): regular kill 10% → 60%; mini-boss chest 25% → 75%; boss chest 40% → 90%. **Early tier**: a boss chest on stages 10–14 holds Rare at 2 / 4 / 6 / 8 / 10% of its pieces, and on stages 25–29 Epic at 2 / 4 / 6 / 8 / 10%. The odds of a piece are built in this order: first Legendary (FR-004) and the early tier take their share; the newest tier takes its share of what remains; the rest of that remainder splits over the older unlocked tiers so each older tier gets half the share of the tier above it (with one older tier it gets the whole rest). Example (stage-50 kill): Epic 60%, Rare ≈ 22.9%, Uncommon ≈ 11.4%, Common ≈ 5.7%. The odds MUST sum to 1 on every stage and source, all non-negative.
- **FR-004**: Legendary MUST stay as today: from stage 41 to 50 (linear, held beyond), mini-boss chest 0.05% → 0.2% and boss chest 0.5% → 2% of pieces; regular kills never drop Legendary.
- **FR-005**: On every stage the sources MUST keep the ladder kill < mini-boss chest < boss chest in the newest tier's share (+15 and +30 points over the kill, as shares of what Legendary and the early tier leave, FR-003).

**Chests**

- **FR-006**: Every mini-boss and boss chest MUST hold gold and diamonds (today's amounts; they are not drops) and **1 to 3 drops**, with these drop-count odds on every stage and difficulty:

  | Chest | 1 drop | 2 drops | 3 drops |
  |-------|--------|---------|---------|
  | Mini-boss chest | 70% | 22% | 8% |
  | Boss 1 | 50% | 35% | 15% |
  | Boss 2 | 30% | 45% | 25% |
  | Boss 3 | 15% | 45% | 40% |

- **FR-007**: Drop 1 of a chest MUST always be a gear piece. Drops 2 and 3 MUST each be either a gear piece or one material (a scroll of a rank rolled by today's stage rank odds, an Enhancement Stone or a Purity Stone), rolled independently; any combination, including repeats, is allowed. The chance of a material versus gear and the split between material kinds are set by FR-010 (fitted in the plan), with scroll more likely than Enhancement Stone and Enhancement Stone more likely than Purity Stone.
- **FR-008**: Each gear piece in a mini-boss or boss chest MUST roll its own drop-options chance (today's 3%, feature 014) with today's option rules, so a chest can hold several pieces with options. Regular kill drops still never have drop options.

**Upgraded drops**

- **FR-009**: Every gear piece from every source MUST roll an upgrade level, on every stage and difficulty and regardless of the below-frontier factor: it is upgraded with chance 30% (regular kill), 50% (mini-boss chest) or 80% (boss chest); an upgraded piece is +1 to +5, each level half as likely as the one below (weights 16 / 8 / 4 / 2 / 1: +1 ≈ 51.6%, +2 ≈ 25.8%, +3 ≈ 12.9%, +4 ≈ 6.5%, +5 ≈ 3.2%). A dropped +N item MUST be the same as an item the player upgraded to +N (stats, upgrade path and costs, scroll rank, dismantle gold), except that it has no invested diamonds.

**Materials**

- **FR-010**: The material model MUST be refitted so that, for a full normal run at full factor on every stage 1–50: expected scrolls equal today's scroll budget for that stage (within 2%); expected Enhancement Stones are half of today's stone budget (within 2%); expected Purity Stones are a fifth of the new stone total. Sources share the budget as: mini-boss chests a bigger share than today (target roughly a scroll in about 1.7% of mini-boss chests on stage 1 rising to about 12% on stage 50), chest drops 2–3, and regular kills the rest (less than today). Hard keeps 1.5× the budget per run; the below-frontier factor and the scroll rank odds stay as today and still cut materials from every source, chests included. A chest drop 2 or 3 that rolls a material which the cut removes stays empty (the chest has one drop fewer); it MUST NOT become gear, so a replay's chest gear equals the frontier's for the same stage.

**Gear amounts and difficulty**

- **FR-011**: A regular kill MUST keep the 1% gear chance on normal. Gear on hard: chests are identical to normal (FR-006 to FR-009); the per-kill gear chance on hard is a per-stage factor, derived (not hand-set) so that a full hard run's expected gear pieces (kills plus all chests) are 1.5 times a full normal run's on the same stage.
- **FR-012**: The below-frontier factor MUST stay on materials only. Gear pieces, their rarity and their upgrade levels follow only the stage, source and difficulty.

**Server, seeds and display**

- **FR-013**: Every drop and chest MUST be rolled by the shared rules that the game and the server both use, from the run's seed and the drop's or chest's index, so the game shows exactly what the server grants (Principle II and IX). The order of the draws in each rule is part of the rule and documented with it. Rolls for a given seed may differ from before (accepted: player data may be erased).
- **FR-014**: The server MUST grant a chest's gear pieces (with their rarity, level and options) and its materials in one claim, record every item and material in the ledger as today, and keep its plausibility limits in step with the new rules (the hard kill gear factor, and the per-kill material chances after FR-010). Chest claim limits (chests per boss and mini-boss reached) stay.
- **FR-015**: The test-only switch that forces gear into a developer chest (013 FR-022) MUST be removed, since every chest now holds gear; developer chests keep being refused in normal runs and never reach a real player.
- **FR-016**: The game MUST show a dropped piece's upgrade level wherever it shows the item's level today, and the ground tooltip (feature 025, name only) MUST show the level after the name for an upgraded piece (for example "Boots of X +2").
- **FR-017**: `docs/vision.md` MUST be updated: the gear rarity section of 4.4 (unlocks, shares, halving, early tiers, chests, upgraded drops, hard factor), the material lines of 4.2/4.3 where they name stones or boss chests, and the decision log.
- **FR-018**: No migration: items already owned keep their rarity, level and options; all player data MAY be erased when this ships.
- **FR-019**: Enemy HP (the band HP rule of feature 016) and the combat-balance reference hero MUST keep today's stage table (Common 1–7, Uncommon 8–14, Rare 15–29, Epic 30–50), separate from the new drop bands, so enemy toughness and the 2.5 s reference TTK are unchanged by this feature.

### Key Entities

- **Rarity band (unlock)**: per stage the newest tier and the unlocked tiers; per source the newest tier's share, the boss chest's early tier, and Legendary from stage 41.
- **Gear piece roll**: base, rarity, upgrade level (0 to +5) and, in chests, drop options.
- **Chest roll**: gold, diamonds, drop count (1–3) and the drops: drop 1 a gear piece, drops 2–3 a gear piece or a material.
- **Material budget**: expected scrolls, Enhancement Stones and Purity Stones per full run of a stage, and the share each source (kills, mini-boss chests, boss chests) takes.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a large seeded sample of every chest kind on stages 1, 10, 15, 25, 30, 41 and 50, 100% of chests hold at least one gear piece and at most three drops, and the drop-count shares are within 1 point of FR-006.
- **SC-002**: The rarity odds of every source on every stage 1–60 match FR-002 to FR-005 exactly (to rounding), with no locked tier above 0 outside the boss chest's early tier.
- **SC-003**: In a large seeded sample, upgraded shares per source are within 1 point of 30/50/80% and the +1 to +5 split within 1 point of FR-009.
- **SC-004**: For a full normal run at full factor on stages 1, 5, 10, 15, 20, 30, 40 and 50, expected scrolls are within 2% of today's, Enhancement Stones within 2% of half of today's, and Purity Stones a fifth of the stones.
- **SC-005**: For every stage 1–50, a full hard run's expected gear pieces are 1.5× a full normal run's (within 1%).
- **SC-006**: For the same seed, the game and the server roll identical chests and drops (base, rarity, level, options, materials, gold, diamonds) in 100% of sampled cases.
- **SC-007**: The plan reports, as information (not targets): gear pieces per full run by source, upgraded and +5 pieces per run, newest-tier pieces per hour, and the hours to a full 7-slot set of the newest tier at stages 1, 8, 15, 20, 30, 41 and 50, compared with today's.
- **SC-008**: In a play-test, the user opens mini-boss and boss chests on early and late stages and no chest feels empty.

## Assumptions

- Gold and diamonds of both chests are unchanged and are not one of the 1–3 drops.
- The drop-count odds, rarity odds and upgrade odds do not depend on the difficulty; only the per-kill gear chance does (hard factor).
- A scroll from a chest drop rolls its rank with today's stage rank odds (feature 012), like every other scroll.
- A gear piece's base stays uniform over the 21-base catalog, as today.
- Kill drops keep their current spill, pickup and claim flow; chests keep 025's spill and rest-on-ground flow, now with up to three spilled drops.
- The project's sole player may lose all data; no player-state migration (FR-018).
