# Contract: basic-attack card rules (feature 040)

Pure modules in `src/data/` (no Phaser, no Vue). Every function below is unit-tested in `tests/unit/data/`.

## Offer rules (`skillOffers.rules.ts`)

`basicCardKey` is the run's card (`basicCardFor(heroId, weaponType)`), or null.

| Rule | Behaviour |
|---|---|
| Hero filter | A `"basic"` definition is offerable only when `definition.cardKey === basicCardKey`. With null, no basic card is ever offered or chest-upgraded. |
| First offer | Not picked → `nextCardFor` gives level 2, title "<title> Lv.2", text `levelDescriptions[1]`. |
| Slot | Level 2 needs a free active slot: owned actives + owned basic cards < `ACTIVE_SLOTS` (6). |
| Owned basic card | Counts as one active slot; a 6th normal active cannot be offered while 5 actives + the basic card are owned. |
| Mega | Level 5 (offer or chest) needs `haste` at level ≥ 1. Title = `megaName`, rarity `"legendary"`, `isMega: true`. |
| Max | Level 5 → never offered. |
| Chest | Only an owned basic card (level 2..4) can be a chest upgrade. |
| Weight | 15, in the same weighted draw (one rng draw per sampled card, pool order = catalog order). |
| Fallbacks | Unchanged: fill only missing places (heal, gold, heal …). |

Existing tests that call `canOffer` / `rollOffer` / `rollChestUpgrades` are updated for the new parameter; offers for
runs with `basicCardKey: null` are identical to today's for the same rng sequence (regression test).

## Targeting (`basicAttackTargeting.rules.ts`)

- **`nearestTargetsInto(out, ox, oy, enemies, bosses, rangeSq, count, exclude?)`** → number written. Clears `out`,
  then keeps the `count` nearest alive targets with distance² ≤ `rangeSq` from enemies and bosses together, nearest
  first, ignoring `exclude` members. Ties keep list order (enemies before bosses). Allocates nothing.
- **`nextChainTarget(fx, fy, enemies, exclude, reachSq)`** → the nearest alive enemy (never a boss) not in `exclude`
  with distance² < `reachSq`, or null. Same result as today's `pickNextChainTarget`.
- **`arrowSideOffset(k, stepRad)`** → for the k-th arrow without its own target (k = 0, 1, 2 …):
  `+1, −1, +2, −2 …` × `stepRad`.
- **`cleaveHits(dx, dy, rangeSq, cosHalfArc, aimX, aimY, backSlash, fullCircle)`** → `false` beyond range; `true`
  when distance < 1 px, or `fullCircle`, or the unit offset · aim ≥ `cosHalfArc`, or (`backSlash` and unit offset ·
  (−aim) ≥ `cosHalfArc`).

## Attack behaviour (Phaser strategies, fed by the rows of `basicAttackCards.config.ts`)

| Hero | Per attack | Guarantees |
|---|---|---|
| Mage | up to `bolts` bolts; bolt 0 at the nearest target in range, bolt k at the nearest un-hit target in range; each bolt up to `hitsPerBolt` hits via `nextChainTarget` within 0.7 × range | one hit set per cast (no target hit twice); a crit roll per hit; `tint` applied to beams and halos; no target in range → no attack (036) |
| Archer | `arrows` arrows; targets = `nearestTargetsInto(count = arrows)` at the attack; arrow i < targets aimed at target i, others at arrow 0's aim + `arrowSideOffset` | pierce = row `piercing`; `tint` on every arrow; queued arrows cancelled on suppression and combat end as today; arrows are separate projectiles, so several may hit one close target (user's choice) |
| Warrior (sword) | one swing; reach = weapon range × `reachScale`; `cleaveHits` per target | each target at most once; enemies pushed back `knockbackPx`, bosses never pushed; front slash, plus a back slash when `backSlash`, or `WHIRLWIND_SLASHES` slashes at 120° steps when `arcDeg` = 360 |
| Fists | unchanged (always row 1) | — |

No attack path allocates per attack: working arrays, sets and kill lists are members; effects come from pools and
are skipped (damage still applies) when a pool is full.

## Effects seams (`AttackStrategy.ts`)

```ts
interface LightningEffects {
  playBeam(x1, y1, x2, y2, anchor?: BeamAnchor, tint?: number): boolean
  playHalo(x, y, tint?: number): boolean
}
```

`SwordSlashEffects.play` is unchanged (the back slash and the Trinity Slash call it several times). The `"arrow"`
projectile look honours `tint` (cleared when omitted).

## Level-up director

| Input / output | Behaviour |
|---|---|
| constructor option `basicCardKey` | passed to the offer and chest rules |
| `basicCardLevel` getter | 1 until picked, then 2..5 |
| pick or chest upgrade of the basic card | +1 level; at 5 emits `run:skill-mega { weaponId: cardKey }` (chest: held until close, as actives) |
| `getActiveUpgradesSnapshot()` | the key once per pick |
| replay | a key ≠ `basicCardKey` is skipped; otherwise +1 level (base 1), capped at 5 |
| `RunBuild` | `basicCardKey`, and the owned card in `actives` at its level |

## Revision 1 (2026-11-23) — replaces the rows above where they differ

| Hero | Change |
|------|--------|
| Mage | the first beam of **every** bolt gets the staff anchor; `look` (`"plain"` / `"void"`) instead of `tint` is passed to beams and halos |
| Archer | `look` (`"plain"` / `"volley"`) instead of `tint`; a volley arrow is fired with `arrowLook: "volley"` and attached to `ctx.volleyTrails` |
| Warrior | reach ≤ ×1.15; push distance always `BASIC_ATTACK_CONFIG.sword.knockback`; a regular enemy is pushed only when its push roll (after its crit roll) is below the row's `pushChance`; bosses never |

Effects seams (Revision 1):

```ts
interface LightningEffects {
  playBeam(x1, y1, x2, y2, anchor?: BeamAnchor, look?: "plain" | "void"): boolean
  playHalo(x, y, look?: "plain" | "void"): boolean
}
interface VolleyTrailEffects {
  attach(projectile: Projectile): boolean   // false when the pools are full (visual skipped)
}
```

## Revision 2 (2026-11-26) — replaces the rows above where they differ

| Area | Change |
|------|--------|
| Offers | with ≥ 1 Mega candidate (non-passive card at level 4, pair owned): draw `r`; if `r < MEGA_OFFER_CHANCE` (0.8) one Mega (weighted) is first and `OFFER_SIZE − 1` cards are sampled from the non-Mega cards; else all cards are sampled from the non-Mega cards (no Mega), except that with no non-Mega card offerable the Mega branch is taken. No Mega candidate: today's roll, no extra draw. Chests unchanged |
| Archer | pure `writeArrowLane` (targeting rules): arrow *k* ≥ 1 has lane units `u = arrowSideOffset(k − 1, 1)`; lane point = base point + `u × 24` px across the first arrow's direction; a targeted arrow aims from its lane point (`firstAngle` when closer than 24 px to its target); an untargeted arrow gets `firstAngle + u × 16°`; fire point adds the 18 px hero offset when not at the bow |
| Warrior | Mega named "Trinity Slash"; every slash gets the row's `look`; row 5 `"inferno"` |

Effects seam (Revision 2):

```ts
interface SwordSlashEffects {
  play(anchor, aimX, aimY, facing, range, arcDeg, look?: "plain" | "inferno"): boolean
}
```

## Revision 3 (2026-11-29) — adds to the rows above

| Area | Change |
|------|--------|
| Archer | shots with ≥ 2 arrows: arrow *k* is locked on target `lockedTargetIndex(k, targetCount)` (its own, else the found targets in turn, nearest first); launch as Revision 2 (`writeArrowLane`); after `ARROW_HOMING_DELAY_MS` of flight the arrow turns toward its target's current position (turn rate rising over the flight, `steerArrow`); the lock ends on the hit on that target (then straight on) or when the target is dead or its `spawnCount` changed (then straight on). Any other enemy touched on the way is hit as today. 1-arrow shots: no lock. The volley trail follows the curved path |
