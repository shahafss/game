# Feature Specification: Basic-attack upgrade cards

**Feature Branch**: `040-basic-attack-cards`

**Created**: 2026-11-22

**Status**: Approved (2026-11-22); revised at the plan review 2026-11-22: arrows ×1.9 (not ×2.0), SC-003 restated, Archer volleys may hit one target with several arrows, bosses are not pushed. Revision 1 (2026-11-23, user play test T017): every Mage bolt follows the staff; Void Storm "Dark void" look; Hunter's Volley "comet + sparkles" look; Warrior Cleave toned down (reach at most ×1.15, push never stronger, push becomes a chance per hit rising 30% → 50%). Revision 1 APPROVED by the user 2026-11-23 (push 30 → 50%; "almost invisible" meant unbeatable, slash art unchanged). See "Revision 1" below. Revision 2 (2026-11-26, user play test T023): the Warrior Mega is renamed "Trinity Slash" with the "Inferno + ember sparks" look (preview L); volley arrows leave in separate lanes; an unlocked Mega is offered 80% of the time. See "Revision 2" below. Revision 3 (2026-11-29, user play check T030): Multishot arrows lock on to the enemies the shot picked and curve onto them, so arrows that leave in the fan still reach a lone enemy such as a boss. See "Revision 3" below. Revision 3 APPROVED by the user 2026-11-29 (curved trail included)

**Input**: User description: "Feature 040: basic-attack upgrade cards. One in-run skill card per hero that upgrades the hero's own basic attack, bringing back (gradually) the hero–weapon synergy removed in feature 031. Agreed design with the user on 2026-11-22: Warrior 'Cleave', Archer 'Multishot', Mage 'Chain Lightning'; level 1 is today's attack and takes no slot; from level 2 it takes an active slot; the Mega needs Haste; weight 15; the Archer shoots 1.6× slower with ×2.0 damage (×1.9 after the plan review); six new painted card icons."

## Context

Feature 031 made weapons class-locked and removed the hero–weapon synergy (Archer bow +1 pierce, Warrior sword +30%
reach, Mage staff +1 lightning bolt). `docs/vision.md` records that "a later in-run skill card is planned to grant
those effects gradually". This feature is that card.

Today, from the player's side:

- Every hero's basic attack stays the same for the whole run. Only stat cards (Might, Haste, Critical Eye, ...) make it
  hit harder or faster; nothing changes its shape.
- A run offers 6 active skills for 6 active slots, so a hero can own every active and never has to choose between them.
- The Archer shoots very often: about 1.75 shots a second at hero level 1 and about 4.2 at level 50, which crowds the
  screen with arrows. It already does the least single-target damage of the three heroes (about 40 per second at
  level 1, against about 60 for the Warrior and about 71 for the Mage).

The user's choices (2026-11-22):

- One card per hero, offered only to that hero. Level 1 is the plain attack the hero already has and takes no slot,
  so the first offer is level 2. From level 2 the card takes one of the 6 active slots. Level 5 is its Mega, reached
  after 4 picks.
- The Mega needs Haste (basic attack speed), the same rule as every other active. Haste stays Wind Boomerang's partner
  too.
- The card is offered like the others, slightly more often (weight 15 against 10).
- Mage: bounces, then a second bolt; Mega "Void Storm" (purple). Archer: more arrows, then pierce; Mega
  "Hunter's Volley" (golden). Warrior: wider swing, a back slash, longer reach; Mega "Whirlwind" (360° spin).
- The Archer shoots 1.6× slower and each arrow hits 1.9× as hard (the user picked ×2.0, then ×1.9 at the plan review:
  ×2.0 made a stage-4 grunt die in 1.99 s, under the 2.0 s floor of the balance test). Its single-target damage per
  second rises about 19%; with stage gear it may pass the Warrior's until the balance feature (accepted by the user).
- Multishot's extra arrows may hit the same target when it stands close, for example a lone boss (accepted by the
  user: a close-range reward for the Archer).
- Six new painted card icons in the style of the current ones.
- Combat balance tuning is the next feature: numbers here are start values, and no hero may become clearly broken.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Mage chains its lightning (Priority: P1)

A Mage player levels up and sees "Chain Lightning Lv.2" among the cards. Picking it makes every staff bolt jump to one
more enemy. Later picks add another bounce, then a second bolt, and with Haste owned the Mega "Void Storm" turns the
attack into three purple bolts that bounce through a crowd.

**Why this priority**: the Mage's chain needs the least new behaviour (the staff can already chain) and proves the
whole card flow: hero-only offer, level 1 without a slot, slot use from level 2, the Mega rule.

**Independent Test**: start a Mage run, pick the card at each offer (dev tools may force offers) and count the enemies
each staff attack hits at levels 1 to 5.

**Acceptance Scenarios**:

1. **Given** a Mage run with the card not taken, **When** a level-up offer is rolled, **Then** "Chain Lightning Lv.2"
   can appear and no Archer or Warrior basic-attack card ever appears.
2. **Given** the card at level 2 and at least 2 enemies near each other in range, **When** the staff attacks, **Then**
   the bolt hits the nearest enemy and bounces to 1 more (2 enemies hit).
3. **Given** the card at level 3, **When** the staff attacks a crowd, **Then** 3 enemies are hit.
4. **Given** the card at level 4 and a crowd, **When** the staff attacks, **Then** a second bolt starts at an enemy the
   first bolt did not hit and also bounces twice (6 enemies hit in all).
5. **Given** the card at level 4 and Haste not owned, **When** offers are rolled, **Then** the card's level 5 is never
   offered; **Given** Haste owned, **Then** "Void Storm" can be offered.
6. **Given** "Void Storm", **When** the staff attacks a crowd, **Then** 3 purple bolts each bounce 3 times (12 enemies
   hit).

---

### User Story 2 - Archer fires volleys, more slowly (Priority: P1)

An Archer shoots fewer, heavier arrows than before. Picking "Multishot" adds arrows aimed at different enemies, then
lets them pierce, and the Mega "Hunter's Volley" fires five golden arrows that each pass through three enemies.

**Why this priority**: the slower bow changes every Archer run, card or no card, and the user asked for it directly.

**Independent Test**: start an Archer run without the card and time the shots; then pick the card at each level and
count the arrows per shot and the enemies each arrow hits.

**Acceptance Scenarios**:

1. **Given** an Archer with no card and no attack-speed bonus beyond its base, **When** it shoots for 10 seconds at a
   target in range, **Then** it fires 1.6× fewer shots than before this feature and each arrow deals 1.9× the damage.
2. **Given** the card at level 2 and 2 or more enemies in range, **When** the bow shoots, **Then** 2 arrows leave, one
   at each of the 2 nearest enemies.
3. **Given** the card at level 2 and only 1 enemy in range, **When** the bow shoots, **Then** one arrow flies at it and
   the second flies 14° to the side of it.
4. **Given** the card at level 3, **When** the bow shoots a crowd, **Then** 3 arrows leave at the 3 nearest enemies.
5. **Given** the card at level 4, **When** an arrow hits an enemy, **Then** it flies on and can hit 1 more enemy.
6. **Given** "Hunter's Volley", **When** the bow shoots, **Then** 5 golden arrows leave and each can hit up to 4 enemies
   (it pierces 3).

---

### User Story 3 - Warrior cleaves wider, behind, then all around (Priority: P1)

A Warrior picks "Cleave": the sword swing gets wider and longer, then a second slash hits behind the hero, and the Mega
"Whirlwind" is a full spin that hits and pushes back everything around the hero.

**Why this priority**: each hero must get its card in the same release, or two of the three heroes gain a card the
third lacks.

**Independent Test**: start a Warrior run, surround the hero with enemies, pick the card at each level and check which
enemies each swing hits.

**Acceptance Scenarios**:

1. **Given** the card at level 2, **When** the sword swings, **Then** it hits enemies within a 130° arc (was 90°) and
   15% farther than before.
2. **Given** the card at level 3, **When** the sword swings, **Then** a second 130° slash hits enemies behind the hero
   at the same moment, and the fire slash is shown on both sides.
3. **Given** the card at level 4, **When** the sword swings, **Then** both slashes reach 35% farther than the plain
   attack and push enemies back farther.
4. **Given** "Whirlwind", **When** the sword swings, **Then** every enemy and boss within 150% of the plain reach,
   in any direction, is hit once; enemies are pushed back (bosses are hit but never pushed, as today), and fire slashes are shown all around the hero.

---

### User Story 4 - The card fits the existing skill rules (Priority: P2)

The basic-attack card behaves like the other actives in every place the skill system already has: offers, slots, boss
skill chests, fallback cards, the card face, the in-run skill list, the pause screen and resuming a run.

**Why this priority**: the gameplay stories above need these rules, but each rule is small and reuses what exists.

**Independent Test**: unit tests over the offer rules and a resumed run with the card at level 3.

**Acceptance Scenarios**:

1. **Given** 6 active slots already filled by normal actives, **When** an offer is rolled, **Then** the card's level 2
   is not offered (it would need a 7th slot).
2. **Given** the card at level 2 or higher, **When** a boss skill chest opens, **Then** the card can be one of its
   upgrades; **Given** the card not taken (level 1), **Then** the chest never gives it.
3. **Given** a run where nothing else can be offered, **When** a level-up happens, **Then** fallback cards fill the
   offer as today.
4. **Given** the card at level 3, **When** the run is resumed after a reload, **Then** the card is still at level 3 and
   the basic attack keeps its level-3 shape.
5. **Given** a Haste card on offer, **When** its face is shown, **Then** it shows both partners: Wind Boomerang and the
   hero's basic-attack card.
6. **Given** the card owned, **When** the in-run skill list or the pause screen is shown, **Then** the card appears with
   its icon and level, and its Mega icon at level 5.

### Edge Cases

- **Fewer enemies than hits.** A bolt with no new enemy within its bounce reach stops early; the second (or third) Mage
  bolt is not cast when every enemy in range was already hit; extra Archer arrows beyond the number of enemies fly at
  fixed side offsets (14° steps, alternating sides).
- **Bosses.** As today, a boss can be the first target of the staff and the bow, and bolts bounce only between regular
  enemies. Each Mage bolt beyond the first starts at the nearest un-hit enemy or boss. Sword slashes and Whirlwind hit
  bosses in their area.
- **Overlapping areas.** An enemy is hit at most once per swing, even where the front and back slashes or the
  Whirlwind's slashes touch, and at most once per Mage cast. Archer arrows are separate projectiles: a close target
  (or a lone boss) can be hit by several arrows of one volley.
- **Each hit rolls its own crit** (feature 036): every bolt hop, every arrow hit and every enemy in a slash.
- **No weapon.** A hero with no weapon equipped attacks with fists; the card is never offered in such a run, and the
  fists keep their current attack.
- **Arrow Storm.** While the Arrow Storm suppresses the bow, Multishot's arrows are suppressed too; queued arrows are
  cancelled the same way as today. The 1.6× slow-down applies only to the basic attack, not to Arrow Storm.
- **Shieldbearer.** A shield that stops arrows from the front stops a piercing arrow too (pierce never passes a
  shield).
- **Combat ends.** Victory or death cancels queued extra arrows like today's queued shot.
- **Haste lost?** Skills are never removed during a run, so a Mega cannot lose its Haste.

## Requirements *(mandatory)*

### Functional Requirements

**The card and the offer rules**

- **FR-001**: The game MUST have three basic-attack cards, one per hero: "Cleave" (Warrior), "Multishot" (Archer) and
  "Chain Lightning" (Mage), with Mega names "Whirlwind", "Hunter's Volley" and "Void Storm".
- **FR-002**: A run MUST offer only the playing hero's basic-attack card, and only when the hero holds a weapon.
- **FR-003**: Every run MUST start with the hero's card at level 1: today's plain attack (with FR-016 for the Archer),
  taking no slot and not counted as owned for slots or skill chests. The first offer of the card MUST be level 2.
- **FR-004**: From level 2 the card MUST take one of the 6 active slots; level 2 MUST NOT be offered when all 6 are
  filled.
- **FR-005**: The card MUST have 5 levels; level 5 is its Mega and MUST only be offered when Haste is owned.
- **FR-006**: The card MUST be drawn into offers with weight 15 (other actives 10, Focus 8), using the same weighted
  draw as the other cards.
- **FR-007**: A boss skill chest MUST be able to upgrade the card when it is at level 2 to 4 (and level 4 only with
  Haste owned), as for other owned actives.
- **FR-008**: Fallback cards MUST keep their current rule: they fill an offer or a chest only when too few cards can be
  given.
- **FR-009**: The card's offer face MUST follow the other actives: title "<name> Lv.N", one description per level, Mega
  title and legendary look at level 5, and its partner (Haste) shown. The Haste card face MUST show both its partners.

**Mage — Chain Lightning**

- **FR-010**: Hits per staff attack by level MUST be: Lv.1 1 bolt × 1 hit; Lv.2 1 bolt × 2 hits; Lv.3 1 bolt × 3
  hits; Lv.4 2 bolts × 3 hits; Lv.5 "Void Storm" 3 bolts × 4 hits. Every hit deals the full staff damage.
- **FR-011**: A bounce MUST go from the last enemy hit to the nearest enemy not yet hit by this attack, within today's
  bounce reach (70% of the staff's range). Each extra bolt MUST start at the nearest enemy or boss in range not yet hit
  by this attack.
- **FR-012**: "Void Storm" bolts and halos MUST be drawn purple by recolouring today's lightning (no new effect art).

**Archer — Multishot**

- **FR-013**: Arrows per bow shot and pierce by level MUST be: Lv.1 1 arrow, no pierce; Lv.2 2 arrows; Lv.3 3 arrows;
  Lv.4 3 arrows, each piercing 1 enemy; Lv.5 "Hunter's Volley" 5 arrows, each piercing 3 enemies. Every arrow deals the
  full bow damage.
- **FR-014**: Arrows MUST be aimed one each at the nearest enemies (or bosses) in range, nearest first; arrows left over
  when there are fewer targets MUST fly at offsets of 14° steps from the first arrow, alternating sides.
- **FR-015**: "Hunter's Volley" arrows MUST be drawn golden by recolouring today's arrow (no new art).
- **FR-016**: The Archer's basic attack MUST be 1.6× slower (bow base cooldown 1000 → 1600 ms) and each arrow MUST deal
  1.9× the damage (bow damage multiplier 1.0 → 1.9), with or without the card. Arrow Storm is unchanged.

**Warrior — Cleave**

- **FR-017**: The sword swing by level MUST be: Lv.1 today's 90° arc at today's reach; Lv.2 130° arc, reach ×1.15;
  Lv.3 as Lv.2 plus a second 130° slash behind the hero (opposite the aim); Lv.4 both slashes at reach ×1.35 and a
  stronger push-back (24 → 36 px); Lv.5 "Whirlwind" a full 360° hit at reach ×1.5 with a 48 px push-back.
- **FR-018**: Each enemy or boss MUST be hit at most once per swing, whatever the number of slashes.
- **FR-019**: The back slash and the Whirlwind MUST reuse today's fire slash (turned, mirrored, or several around the
  hero), fitted to the reach and arc; no new effect art.

**Look, persistence and limits**

- **FR-020**: Six new card icons (three cards, three Megas) MUST be added in the style of the current card icons, from
  the same CraftPix icon packs; the icon sheet may grow by one row and its byte budget may rise to 128 KB.
- **FR-021**: The in-run skill list, the pause screen and every place that lists owned skills MUST show the card with
  its icon and level like the other actives.
- **FR-022**: A resumed run MUST restore the card's level and the matching attack shape.
- **FR-023**: Each hit of the new attacks MUST roll its own crit (feature 036).
- **FR-024**: The new attack shapes MUST create no new objects per attack in normal play (reused working storage and
  pooled effects), and hit effects (damage numbers, splashes, slashes) MUST stay within their pools; when a pool is full
  the visual is skipped and the damage still applies.
- **FR-025**: The server MUST keep accepting runs as today. Card picks are not checked by the server; the level-up based
  gold ceiling MUST still hold.
- **FR-026**: The `docs/vision.md` record of in-run skills MUST be updated (the card, the slot rule, the Haste rule, the
  slower Archer). The Unity rewrite documents MUST NOT be changed.
- **FR-027**: The existing combat balance check (the grunt time-to-kill rule of `docs/vision.md`) MUST still pass after
  the Archer change.

### Key Entities

- **Basic-attack card**: one per hero; name, Mega name, hero, level 1–5 (level 1 is implicit and free), partner Haste,
  offer weight 15, a description per level, an icon and a Mega icon.
- **Basic-attack shape**: what the card's level changes for each hero: bolts and hits per bolt (Mage); arrows and
  pierce (Archer); slashes, arc, reach and push-back (Warrior); the Mega colour.
- **Haste**: an existing passive; it now unlocks two Megas (Wind Boomerang and the hero's basic-attack card).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In each hero's run, the number of enemies one basic attack can hit in a dense crowd matches FR-010,
  FR-013 and FR-017 at every card level (unit tests and a dev-tools play check).
- **SC-002**: Over 1,000 rolled offers for each hero, only that hero's basic-attack card appears, never above level 2
  before level 2 is owned, and never at level 5 without Haste.
- **SC-003**: An Archer with no card fires 1.6× fewer shots per minute than before, and its damage per second against
  one enemy rises by about 19% (no more than 25%); a level-1 Archer with only its common class weapon stays the lowest
  of the three heroes against one enemy (with stage gear it may pass the Warrior until the balance feature).
- **SC-004**: No hero at the Mega is clearly broken: in the user's play test on stage 1, no hero clears a stage with
  the basic-attack card alone in a way that makes the other actives pointless, and the Mage's and Warrior's
  cards never hit one target twice in one attack (the Archer's volley may, by the user's choice).
- **SC-005**: On the reference phone, a full crowd with "Whirlwind", "Void Storm" or "Hunter's Volley" shows no visible
  frame drop compared with the same crowd without the card.
- **SC-006**: All existing checks pass (lint, build, unit tests, server verification), and the card icon sheet stays
  within its budget.

## Assumptions

- Numbers (arcs, reaches, bounce counts, push-backs, weight 15, the Archer's 1600 ms and ×1.9) are start values; the
  combat balance feature that follows may change them.
- The card's rarity look on its offer face is the same as the other actives (epic), legendary at the Mega.
- The Warrior's reach and arc grow only through the card; the fists (no weapon) never change.
- A boss skill chest never gives the card's level 2 (the card is not owned at level 1), matching "upgrades of owned
  skills only".
- Picking the six icons from the CraftPix packs is done during implementation; the user can swap any icon at the
  play test.
- The player is the sole player: no migration of saved runs; a run saved before this feature may simply resume
  without the card, and with the saved weapon cooldown (1000 ms) but the new ×1.9 damage until the next run.
- Feature 028's run level curve, slot counts and Mega rule stay as they are; only the offer pool gains one card per
  hero.

## Revision 1 (2026-11-23, user play test T017)

**User feedback**: "mage: the second bolt does not follow the staff position like the first bolt does. so when moving
the second bolt looks detached. the mega's purple bolts looks bad. archer: the Hunter's Volley arrows doesnt look
impressive enough, lets try adding more effects and colors. warrior: mega is over powered. even level 4 is already over
powered. because it has such big range and such big knock back, it makes the warrior completely un-touchable and almost
invisible." (Clarified 2026-11-23: "I meant invincible. like un beatable": the Warrior could not be beaten, not that
the hero was hidden; the slash art stays as it is.) The user chose from rendered previews (`previews/void-storm-colours.png` option B "Dark void",
`previews/hunters-volley-looks.png` option C "Gold comet + sparkles") and for the Warrior: "today's shape toned down.
but push should not decrease on mega. also, currently every hit has a push, lets make it 'chance to push' which
increases at every level, capped at 50%".

**Requirements replaced or added** (the originals stay above for history; these win):

- **FR-011a** *(adds to FR-011)*: Every bolt's first beam MUST start at the staff crystal and follow the staff while it
  plays, for every bolt of the cast (before, only the first bolt followed the staff, so later bolts looked detached when
  the Mage moved).
- **FR-012a** *(replaces FR-012)*: "Void Storm" MUST use the "Dark void" look (preview B): today's lightning frames
  recoloured violet while keeping their shading and bright core (dark outline → violet body → pale lilac highlight),
  violet impact halos with a white core, and a soft black-purple shadow along every bolt and under every hit. The
  recolour is derived from today's art (no new downloaded art) and MUST NOT grow the effects atlas download. Levels 1–4
  and Void Blink keep today's cyan look.
- **FR-015a** *(replaces FR-015)*: "Hunter's Volley" arrows MUST use the "Gold comet + sparkles" look (preview C): solid
  gold arrows drawn 1.3× bigger, a soft gold glow around each arrow, a fading gold-to-orange light trail behind it
  (about 90 px) and a few sparkles along the trail. The arrows' hit size stays that of a plain arrow (the look does not
  change damage). Glow, trail and sparkles are drawn from textures generated in the game (no new downloaded art).
- **FR-017a** *(replaces FR-017)*: The sword swing by level MUST be: Lv.1 today's 90° arc at today's reach; Lv.2 130°
  arc, reach ×1.15; Lv.3 as Lv.2 plus a second 130° slash behind the hero; Lv.4 as Lv.3; Lv.5 "Whirlwind" a full 360°
  hit at reach ×1.15. The reach MUST never exceed ×1.15 and the push distance MUST stay today's 24 px at every level,
  the Mega included.
- **FR-017b** *(new)*: A sword hit MUST push a regular enemy back only by chance, rolled once per enemy hit: 30% at
  Lv.1, 35% at Lv.2, 40% at Lv.3, 45% at Lv.4, 50% at Lv.5 (capped at 50%; user, 2026-11-23). Level 1 is the plain
  sword, so a Warrior without the card now pushes about 3 hits in 10 instead of every hit. Bosses are hit but never pushed, as today. The
  fists keep no push.

**User Story 3 scenarios, revised**:

1. **Given** the card at level 2, **When** the sword swings, **Then** it hits enemies within a 130° arc and 15% farther
   than before.
2. **Given** the card at level 3, **When** the sword swings, **Then** a second 130° slash hits enemies behind the hero at
   the same moment.
3. **Given** the card at level 4, **When** the sword hits enemies, **Then** reach and push distance are as at level 3 and
   about 45% of the hit enemies are pushed back 24 px.
4. **Given** "Whirlwind", **When** the sword swings, **Then** every enemy and boss within 115% of the plain reach, in any
   direction, is hit once; about half of the hit enemies are pushed back 24 px (bosses never).

**Success criteria, revised**: SC-001 uses FR-017a for the Warrior. SC-004 adds: a Warrior at "Whirlwind" can still be
reached and touched by a dense crowd and can be beaten (it is not untouchable or unbeatable).


## Revision 2 (2026-11-26, user play test T023)

**User feedback**: "the basic attack Mega name is incorrect. whirlwind is not a proper name because it is not a spin
attack. its a triple slash. the Mega attack should look more impressive. lets try changing the slashes color." Archer
Mega: "looks good visually, but when all arrows are fired at the same direction, the spacing between them should be
larger. now it looks like a big blob of light arrows until it splits a little when it gets further away." Megas: "once
a mega skill is unlocked to pick, it should be offered … it took me over 6 more level ups for it to actually be offered
… I dont think it should be 100% … it should be like 80%." The user chose from rendered previews
(`previews/warrior-mega-slash-colours.png`, `previews/warrior-mega-slash-sparks.png`): option **L "Inferno + ember
sparks"**; the name **"Trinity Slash"**; the 80% rule for **every** Mega (skill Megas and the basic-attack Mega).

**Requirements replaced or added** (earlier ones stay above for history; these win):

- **FR-001a** *(adds to FR-001)*: The Warrior's Mega MUST be named "Trinity Slash" (was "Whirlwind") everywhere the
  player sees it (card title, Mega flash, skill lists, pause screen). Its level-5 text: "MEGA Trinity Slash: three
  slashes hit everything around you." The attack is unchanged: three 120° slashes at once around the hero (FR-017a).
- **FR-005a** *(adds to FR-005)*: When at least one Mega can be picked (any active or basic-attack card at level 4 whose
  paired passive is owned), a level-up offer MUST contain one of those Megas 80% of the time; if several can be picked,
  one of them by the usual weights, in the offer's first slot. The other 20% of offers contain no Mega (the Megas are
  left out of that draw), so a ready Mega shows in about 4 of 5 level-ups. When the Megas are the only cards that could be
  offered (everything else is maxed or the slots are full), a Mega is always offered. Boss skill chests keep their current rule. The 80% is a data value.
- **FR-015b** *(adds to FR-015a)*: When the bow fires several arrows, they MUST leave side by side in separate lanes
  (about 24 px apart, across the shot's direction) and arrows with no target of their own spread a little wider (16°
  between neighbours, was 14°), so a volley reads as separate arrows from the moment it leaves the bow, not as one blob.
  Each arrow without a target of its own turns toward its own lane's side, so no such arrow crosses the volley (an arrow aimed at its own enemy flies straight
  at it; clarified 2026-11-29). This applies to
  every shot with 2 or more arrows (levels 2–5). Hits and damage rules are unchanged; because the side arrows now leave
  from their lanes and spread a little wider, fewer of them hit a lone close target such as a boss than before
  (accepted, judged at the play check, T030).
- **FR-019a** *(replaces FR-019 for the Mega)*: "Trinity Slash" MUST use the "Inferno + ember sparks" look (preview L):
  today's slash frames recoloured red-black with a hot white-yellow core (dark red-black → fiery red → pale
  white-yellow, keeping the art's shading), a soft dark-red shadow on the ground inside the ring, and ember sparks (gold
  stars with a soft glow) that appear along each slash during the first half of its sweep and fade before it ends. The recolour is derived from
  today's art at run start (no new downloaded art; the effects atlas does not grow) and the sparks and shadow use
  textures generated in the game. Levels 1–4 keep today's orange fire slash. The slashes' size, angles and timing are
  unchanged.

**User Story 3 scenario 4, revised**: **Given** "Trinity Slash", **When** the sword swings, **Then** three inferno-red
slashes with ember sparks hit every enemy and boss within 115% of the plain reach in any direction, once each; about
half of the hit enemies are pushed back 24 px (bosses never).

**User Story 2, added scenario**: **Given** Hunter's Volley and two enemies in range, **When** the bow fires, **Then** the 5
arrows leave side by side in separate lanes and no arrow without a target of its own crosses the volley near the hero
(an arrow aimed at its own enemy flies straight at that enemy, as FR-015b and research R21 define; clarified 2026-11-29
at the T027 review).

**User Story 4, added scenario**: **Given** a card at level 4 with its paired passive owned, **When** the hero levels up,
**Then** about 4 in 5 offers show its Mega in the first slot until it is picked.

**Success criteria, revised**: SC-002 adds: over 1,000 rolled offers with a Mega available, 80% ± 3% contain a Mega.
SC-005 covers "Trinity Slash" in place of "Whirlwind" (the embers and shadow included).

## Revision 3 (2026-11-29, user play check T030)

**User feedback**: "each arrow flies to a different enemy, but if there is only one enemy (like boss), the fly in a fan
shape. they should be locked on that one enemy and all arrows should hit it. so the way it should work is that they
will fire out as a fan, but then redirect to the enemy." The user's sketch: five arrows leave the hero spread out like a
fan, fly out side by side, then curve in and meet at the one enemy. (A "straight row" idea earlier the same day was
dropped by the user.)

**Requirements added** (earlier ones stay above for history; these win):

- **FR-015c** *(adds to FR-014 and FR-015b)*: In every bow shot with 2 or more arrows (Multishot levels 2–5, Hunter's
  Volley included), every arrow MUST be locked on one of the enemies or bosses the shot picked. An arrow with an enemy
  of its own is locked on it. When the shot found fewer enemies than it has arrows, the arrows left over are locked on
  the found enemies in turn, nearest first (one enemy: every arrow is locked on it; two enemies and 5 arrows: the
  nearest gets 3 arrows, the other 2). The arrows still leave as today (side by side in their lanes, the arrows without
  an enemy of their own fanning out to their lane's side, FR-015b), fly out briefly, then curve onto their enemy and
  follow it if it moves, so that against a lone enemy or boss within the bow's range every arrow reaches it.
- **FR-015d**: A locked arrow keeps the normal hit rules: it can hit any enemy it touches on the way (using its pierce as
  today, or ending there without pierce); after it hits the enemy it is locked on, it flies straight on (and can pierce
  further as today). If its enemy dies (or is gone) before the arrow reaches it, the arrow stops curving and flies
  straight on in its current direction. A 1-arrow shot (no card or Multishot level 1) is unchanged: it flies straight.
  How quickly the arrows turn and how long they fly out before turning are data values.

**Accepted effects** (the user's choice: "all arrows should hit it"): against a lone boss every arrow of the shot hits,
so Multishot and Hunter's Volley deal several times more damage to a lone boss than in Revision 2 (Hunter's Volley:
5 arrows instead of about 1–2); against a crowd little changes. Combat balance tuning is the next feature. Judged at the
play check (T033).

**User Story 2, added scenarios**: (a) **Given** Hunter's Volley and one boss in range, **When** the bow fires, **Then**
the 5 golden arrows leave in a fan, curve in, and all 5 hit the boss. (b) **Given** Multishot level 2 and one enemy in
range, **Then** both arrows hit it. (c) **Given** a volley and two enemies in range, **Then** every arrow flies to one
of the two (the nearest gets the extra arrows) and none flies off at nothing. (d) **Given** a locked arrow whose enemy
dies before the arrow arrives, **Then** the arrow flies straight on and can still hit other enemies.

**Superseded**: Revision 2's accepted effect "fewer side arrows hit a lone boss" and the Edge Case that extra
arrows "fly at fixed side offsets" no longer describe the end of the flight (they still describe how arrows leave).
FR-015b's and the Revision 2 scenario's "no such arrow crosses the volley" now covers only the launch (until the arrows
start to curve): a left-over arrow then curves to the enemy it is locked on, which can take it across the volley.
FR-015a's "fading light trail behind it" follows the arrow's curved path (research R23).
