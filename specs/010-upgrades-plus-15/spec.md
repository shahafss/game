# Feature Specification: Upgrades to +15

**Feature Branch**: `010-upgrades-plus-15`

**Created**: 2026-10-19

**Status**: Approved (Phase A, 2026-10-19); FR-011 hero glow changed after Phase D feedback (2026-10-20, Clarifications)

**Input**: User description: "Upgrades to +15 with failure rules and rare scrolls, from docs/vision.md §4.2"

Context: roadmap step 3 ("Single-player depth", `docs/vision.md` §8) is split into small features. 008 shipped seven gear slots and 009 class set bonuses. Today an item upgrades from +0 to +10 at the Blacksmith's anvil. Each attempt costs diamonds only, the server rolls the result, and from +3 a failure drops the item one level. Vision §4.2 replaces that with a harder ladder to +15. The cost rises from gold to gold plus diamonds, and then also rare scrolls. A level can drop only on a failed attempt for +8 or higher. An item is never destroyed. Exact numbers are vision §10 open question 2 and are decided in this feature.

## Clarifications

### Session 2026-10-19

- Q: Which upgrade ladder should +1 to +15 use? → A: Ladder B ("steep, reachable"), the table in FR-002.
- Q: Where do rare scrolls come from? → A: Two sources, both by chance, never guaranteed (a whole run may give none): late boss chests and dismantling high gear. Rates ("medium"): the wave-20 boss chest has a 30% chance of 1 scroll, the wave-30 boss chest a 60% chance of 1 scroll, and dismantling an item at +8 or higher, or a legendary item, has a 25% chance of 1 scroll (FR-007, FR-013).
- Q: What should the upgrade glow look like in this feature? → A: A per-level glow: none below +6, then each level from +6 to +15 gets its own visibly stronger step (10 steps, shifting colour and rising intensity), designed in this feature (FR-011).
- Q: (Added by the user at the Phase A gate) Should fully upgraded gear give a hero-wide effect? → A: Yes, a hero aura. It counts the hero's 5 class slots (weapon, armor, helmet, gloves and boots; amulet and rings never count) and follows the ladder's top band: the aura appears when all 5 pieces are +11 or higher and grows stronger at each level up to all +15 (5 steps). It shows around the hero in the run and on the Character screen's paper doll (FR-015).

### Session 2026-10-20 (Phase D feedback, scope change)

- Q: Where should the glow show on the hero? (The user upgraded a sword to +13 and expected the sword itself to glow on the hero in the run; only the lobby tile frames glowed.) → A: The equipped **weapon and armor** themselves glow on the hero, each by its own level, using the same 10 steps. Helmet, gloves, boots, amulet and rings don't glow on the hero.
- Q: What should that glow look like? → A: An **outline that follows the item's own shape** (for example the sword's blade), in the step's colour and pulse. It replaces the soft halo behind the armor.
- Q: Should the Character screen's hero picture show it too? → A: **Yes.** The paper doll's hero picture shows the same weapon and armor glow. Item tiles in the lobby keep their glowing frames as they are (FR-011).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Upgrade an item along the new ladder (Priority: P1)

A player picks an item at the anvil. Before each attempt they see the target level, the full cost (gold, plus diamonds from +6, plus rare scrolls from +11) and the success chance. If the attempt succeeds, the item gains one level and its stats rise. If it fails, the materials are lost. For targets up to +7 the level stays the same on a failure. For targets +8 and higher a failure may also drop the item one level, and the player sees that chance before the attempt too. The item is never destroyed.

**Why this priority**: this is the feature. It moves the upgrade ladder to the vision's rules and gives the gold economy a long-term sink.

**Independent Test**: with the development tools, grant gold and diamonds and upgrade an item from +0 to +10. At each level, check that the shown cost and chance match the approved table, that the charge equals the shown cost, and that failed attempts for +1 to +7 never drop a level.

**Acceptance Scenarios**:

1. **Given** an item at +3 and enough gold, **When** the player opens it at the anvil, **Then** they see the target +4, the gold cost, no diamond or scroll cost, and the success chance.
2. **Given** an item at +4, **When** an attempt fails, **Then** the gold is spent and the item stays at +4.
3. **Given** an item at +6, **When** an attempt fails, **Then** the gold and diamonds are spent and the item stays at +6.
4. **Given** an item at +9, **When** an attempt fails, **Then** the materials are spent and the item either stays at +9 or drops to +8, per the shown level-drop chance.
5. **Given** a player who lacks any part of the cost, **When** they view the anvil, **Then** the upgrade action is unavailable and the missing material is named.
6. **Given** any attempt, **When** it resolves, **Then** the result (success, failure, or failure with a level drop) is shown, and the new level and balances match what the server recorded.

---

### User Story 2 - Push past +10 with rare scrolls (Priority: P2)

A player who has an item at +10 earns rare scrolls and spends them, with gold and diamonds, to try for +11 to +15. Chances are low and failures may drop a level. A +15 item is the long-term goal.

**Why this priority**: it extends the ceiling and adds a new material, but it builds on the ladder in story 1.

**Independent Test**: with the development tools, grant scrolls, gold and diamonds, take an item from +10 to +15, and check the costs, chances, scroll balance and level drops at each step. Check that +15 is the cap.

**Acceptance Scenarios**:

1. **Given** an item at +10 and no rare scrolls, **When** the player views it at the anvil, **Then** the attempt is unavailable and the missing scrolls are named.
2. **Given** an item at +12 and enough materials, **When** an attempt succeeds, **Then** the item becomes +13 and the scrolls, diamonds and gold shown are deducted.
3. **Given** an item at +15, **When** the player views it, **Then** no further upgrade is offered.
4. **Given** a run that clears the wave-20 or wave-30 boss, **When** the run's rewards are granted, **Then** each of those boss chests may add 1 rare scroll at its chance (30% / 60%). A run with no scroll is a normal outcome, and the scroll balance in the lobby shows the new total.
5. **Given** an item at +8 or higher, or a legendary item, **When** the player dismantles it, **Then** the refund may include 1 rare scroll (25% chance), and the result says so.

---

### User Story 3 - Upgraded gear looks the part (Priority: P3)

From +6, an item's glow shows its upgrade level, in the lobby and in the run, and the glow grows with each level up to +15.

**Why this priority**: it is cosmetic. It rewards the effort, but upgrades work without it.

**Independent Test**: grant one item at each level from +5 to +15. Check that +5 has no glow, that each level from +6 up glows a visibly stronger step than the one below, and that the hero's equipped weapon and armor each glow along their own outline at their own step, in a run and on the Character screen's hero picture.

**Acceptance Scenarios**:

1. **Given** an item at +5 or lower, **When** it is shown, **Then** it has no upgrade glow.
2. **Given** items at two adjacent levels from +6 to +15, **When** they are shown side by side, **Then** the higher one has a visibly stronger glow step.
3. **Given** the hero wears armor at +12, **When** a run starts, **Then** the armor shows the +12 glow step.
4. **Given** the hero wields a weapon at +13 and wears armor at +5, **When** a run starts or the Character screen is shown, **Then** the weapon itself glows along its outline in the +13 step and the armor has no glow.
5. **Given** a weapon and armor at different levels from +6, **When** they are shown on the hero, **Then** each glows in its own level's step.

---

### User Story 4 - A fully upgraded hero wears an aura (Priority: P3)

When all five of a hero's class pieces (weapon, armor, helmet, gloves and boots) are at +11 or higher, an aura surrounds the hero. It grows stronger and more intense at each level up to all +15. The lowest of the five pieces decides the step. The aura shows in the run and on the Character screen.

**Why this priority**: it is cosmetic, like the glow. It is the visible reward for the top of the ladder, but upgrades work without it.

**Independent Test**: with the development tools, equip a hero with five class pieces at +11 and step one piece at a time up to all +15. Check after each change that the aura step equals the lowest piece's level, and that the paper doll and a run show the same step. Remove one piece or drop one to +10 and check that the aura disappears.

**Acceptance Scenarios**:

1. **Given** a hero with four class pieces at +15 and one at +10 (or an empty class slot), **When** the hero is shown, **Then** there is no aura.
2. **Given** a hero whose five class pieces are at +11, +13, +15, +15 and +15, **When** the hero is shown, **Then** the aura is at the +11 step.
3. **Given** all five class pieces at +15, **When** the hero is shown in the run and on the paper doll, **Then** both show the strongest aura step.
4. **Given** a hero at the +14 aura step, **When** an upgrade attempt on one of the five pieces drops it to +13, **Then** the aura falls to the +13 step.
5. **Given** the hero's amulet and rings at any level, **When** the aura step is decided, **Then** they have no effect.

---

### Edge Cases

- Existing items keep their current level after the change (at most +10). Only future attempts use the new rules.
- Each failure drops at most one level, and only on attempts for +8 or higher, so a failure never takes an item below +6 (a failed +7 → +8 attempt can leave it at +6).
- Double taps and retries: one request counts as at most one attempt and one charge (the existing idempotent request IDs).
- An item from the account's active run cannot be upgraded (unchanged from 007).
- Dismantling an upgraded item still refunds as it does today, extended to levels above +10. Rare scrolls spent on the item are not refunded; a dismantle at +8 or higher, or of a legendary, may instead roll the 25% scroll chance from FR-007.
- The result shown must be the server's result, never a client-side guess.
- Equipped items can be upgraded. A change in level updates the stats panel, the hero aura and the next run.
- The aura belongs to each hero's own loadout: one hero can have an aura while another does not. It is purely visual and never changes stats.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Items MUST be upgradable from +0 up to +15. +15 is the maximum and no attempt is offered there.
- **FR-002**: Each attempt to reach a level MUST cost the table's amounts. +1 to +5 cost gold only. +6 to +10 cost gold and diamonds. +11 to +15 cost gold, diamonds and rare scrolls. The table, per attempt (answers vision §10 Q2):

  | Target | Success | Gold | Diamonds | Rare scrolls | Level-drop chance on failure |
  |---|---|---|---|---|---|
  | +1 | 100% | 70 | – | – | – |
  | +2 | 100% | 100 | – | – | – |
  | +3 | 100% | 180 | – | – | – |
  | +4 | 90% | 280 | – | – | – |
  | +5 | 80% | 420 | – | – | – |
  | +6 | 70% | 560 | 2 | – | – |
  | +7 | 60% | 700 | 4 | – | – |
  | +8 | 55% | 910 | 6 | – | 15% |
  | +9 | 50% | 1,120 | 8 | – | 20% |
  | +10 | 45% | 1,400 | 11 | – | 25% |
  | +11 | 40% | 1,750 | 14 | 1 | 30% |
  | +12 | 35% | 2,100 | 18 | 1 | 35% |
  | +13 | 30% | 2,450 | 21 | 2 | 40% |
  | +14 | 25% | 2,800 | 28 | 2 | 45% |
  | +15 | 20% | 3,500 | 35 | 3 | 50% |

  The level-drop chance applies only after a failed roll (for example, an item at +9 that fails its +10 attempt has a 25% chance to drop to +8). Expected total from +0, including retries and level drops: about 11,000 gold and 70 diamonds to +10, and about 167,000 gold, 1,460 diamonds and 100 rare scrolls to +15.
- **FR-003**: A failed attempt MUST consume the full cost. For targets +1 to +7, a failure MUST leave the level unchanged. For targets +8 to +15, a failure MUST drop the item one level with the table's level-drop chance, and otherwise leave it unchanged.
- **FR-004**: An upgrade attempt MUST never destroy, remove or unequip the item.
- **FR-005**: Before every attempt, the anvil MUST show the target level, the full cost, the success chance and, where it applies, the level-drop chance on failure.
- **FR-006**: The server MUST decide every roll (success and level drop). It MUST charge the cost, change the item and record each material change in the ledger as one atomic, idempotent action. The client MUST display the server's result.
- **FR-007**: Rare scrolls MUST be a new player-owned, server-held material. It has a balance the player can see in the lobby. It can be earned through gameplay and spent only on upgrades from +11. Every change goes through the ledger. Rare scrolls drop only by chance, never guaranteed:
  - a boss chest at wave 20 has a 30% chance of 1 rare scroll, and a boss chest at wave 30 or later a 60% chance of 1 rare scroll. Boss chests before wave 20 and all other chests give none. A stage-5 run averages about 0.9 scrolls and gives none about 28% of the time;
  - dismantling an item at +8 or higher, or a legendary item at any level, has a 25% chance of 1 rare scroll.

  Scroll drops, like every other reward, are decided and granted by the server.
- **FR-008**: Gems and real money MUST NOT buy upgrade odds, protection from failure or level drop, rare scrolls, or any other upgrade material (Principle VIII).
- **FR-009**: The attempt MUST be unavailable when the player lacks any part of the cost, and the UI MUST name what is missing. The server MUST reject an attempt it cannot pay, with no state change.
- **FR-010**: Item stats MUST keep scaling with level through +15, the same way as today. The stats panel and the in-run stats MUST agree at every level.
- **FR-011**: Items at +5 or lower MUST NOT show an upgrade glow. From +6 to +15, each level MUST have its own glow step (10 steps): the colour shifts and the intensity rises with every level, so that any two adjacent levels can be told apart side by side and +15 is clearly the strongest. The glow appears on item tiles in the lobby (inventory, paper doll slots, anvil) as a glowing frame, and on the hero itself: the equipped weapon and the equipped armor each glow along their own outline, in their own level's step, both in the run and on the Character screen's hero picture (Clarifications 2026-10-20). Helmet, gloves, boots, amulet and rings never glow on the hero. The glow follows equipment and level changes right away. The 10 steps are designed in this feature and shown to the user for approval.
- **FR-012**: Existing items MUST keep their level and invested materials. No item is reset or converted.
- **FR-013**: Dismantling MUST accept items up to +15. The refund keeps today's rules, extended to the new levels. Rare scrolls spent on the item are not refunded. Dismantling an item at +8 or higher, or a legendary item, adds the 25% rare-scroll chance from FR-007, rolled on the server. That chance MUST be shown before the player confirms the dismantle (Principle VIII: odds are shown before the player commits).
- **FR-014**: The development tools MUST be able to grant rare scrolls, the same way they grant gold and diamonds.
- **FR-015**: A hero MUST show an aura when all 5 of the hero's class slots (weapon, armor, helmet, gloves and boots) hold items at +11 or higher. The aura step equals the lowest level among those 5 pieces: 5 steps from +11 to +15, each visibly stronger and more intense than the one below, with +15 the strongest. Amulet and rings never count. An empty class slot or any piece at +10 or lower means no aura. The aura is visual only (no stat effect). It is shown around the hero in the run and on the Character screen's paper doll, follows equipment and level changes right away, and its 5 steps are designed in this feature and shown to the user for approval.

### Key Entities

- **Upgrade table**: one row per target level (+1 to +15) with the success chance, gold cost, diamond cost, rare-scroll cost and level-drop chance on failure. It is a shared rule, used by the game for display and by the server for the roll.
- **Rare scroll**: a stackable upgrade material held per player on the server, with a balance and ledger entries. It is tradeable later (vision §4.8), but not in this feature.
- **Item**: gains a higher level cap (+15). It keeps tracking its invested diamonds for the dismantle refund, as today.
- **Upgrade attempt**: a server action. It has an item, a request ID and a result (success, failure, failure with a level drop), and it charges materials through the ledger.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every level from +1 to +15, the cost and chance shown before an attempt equal the approved table, and the charge equals the shown cost: 15 of 15 levels checked.
- **SC-002**: Over a large simulated sample per level, the observed success and level-drop rates are within 2 percentage points of the table, and the observed scroll drop rates (boss chests, dismantles) are within 2 percentage points of FR-007.
- **SC-003**: No attempt ever destroys an item, drops it more than one level, or drops it on a failed attempt for +1 to +7: 0 cases in tests.
- **SC-004**: Retried or double-sent upgrade requests charge exactly once: 0 double charges in tests.
- **SC-005**: The expected cost of reaching +10 and +15 from +0, measured by simulation, is within 5% of the figures under FR-002 (about 11,000 gold and 70 diamonds to +10; about 167,000 gold, 1,460 diamonds and 100 rare scrolls to +15).
- **SC-006**: Stats in the panel and in the run agree for items at +0, +10 and +15.
- **SC-007**: All 10 glow steps (+6 to +15) are distinct: the user, viewing the 10 levels side by side, can order them from weakest to strongest without labels.
- **SC-008**: For every combination tested, the aura step shown in the run and on the paper doll equals the lowest level among the 5 class pieces (none below +11), and the user can order the 5 aura steps from weakest to strongest without labels.

## Assumptions

- Upgrades stay a single attempt at a time at the existing Blacksmith anvil. There is no batch or auto-upgrade.
- No failure protection exists in this feature, paid or free.
- Stat scaling per level stays as today (+10% of base stats per level), so a +15 item has 2.5× its base stats.
- Rare scrolls are not tradeable in this feature (trading is a later step).
- Enhancement stones (vision §4.3) are a separate later feature.
- The server-owned state, ledger and idempotent actions from features 006–007 are reused.
