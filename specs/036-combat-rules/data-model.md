# Data model: Combat rules (feature 036)

No stored data changes: no save, snapshot, server column or API field is added or removed.

## Constants (`src/data/heroCombat.config.ts`, new)

| Name | Value | Meaning |
|---|---|---|
| `DEFENSE_K` | 100 | Defense at which the hero takes half damage (FR-002) |
| `CRIT_CHANCE_CAP` | 0.5 | Highest chance a hit crits (FR-011) |

## Rules (pure)

| Function | File | Result |
|---|---|---|
| `damageTaken(raw, defense)` | `src/data/heroCombat.rules.ts` (new) | `raw ≤ 0` → 0; else `max(1, round(raw × K / (K + max(0, defense))))` |
| `damageTakenReduction(defense)` | same | `1 − K / (K + max(0, defense))` (0 for Defense ≤ 0) |
| `critRollChance(critChance)` | same | `min(CAP, max(0, critChance))` |
| `carriedXp(xp, required)` | `src/data/runLevel.rules.ts` | `max(0, xp − required)` |
| `isLevelUpDue(xp, required)` | same | `required > 0 && xp ≥ required` |
| `cooldownAfterAttempt(accMs, effectiveMs, attacked)` | `src/data/basicAttack.rules.ts` (new) | attacked → `min(accMs − effectiveMs, effectiveMs)`; else `min(accMs, effectiveMs)` |

Crit damage has no rule: it is used as it is (spec FR-012).

## Run state (Phaser, not stored separately)

**Player** (`src/game/entities/Player.ts`)

| Field | Change |
|---|---|
| `critChance`, `critDmg` | unchanged: the uncapped live stats (permanent + run passives); emitted by `run:stats-changed`; `critDmg` is still what a crit multiplies by |
| `critRollChance` | new: `critRollChance(critChance)`; set in the constructor and in `applyLiveStats` |
| `def` | unchanged; now read by `RunScene.hurtHero` |

**Projectile** (`src/game/entities/Projectile.ts`)

| Field | Change |
|---|---|
| `damage` | for the bow and Storm arrows: damage before the crit roll (`atk × multiplier`, unrounded); the hit rolls the crit and rounds (research R11) |
| `crit` (field and fire option) | removed: the crit is rolled at each hit |

**LevelUpDirector** (`src/game/systems/LevelUpDirector.ts`)

| Field | Change |
|---|---|
| `xp` | may now exceed `xpRequired` while an offer waits or the chest screen is open; after a pick it holds the carried XP. Saved as today in the snapshot's `currentXp` |

State transitions of the level-up flow:

```text
running ──addXp, due, no offer, chest closed──▶ offer open (pause "levelUp", snapshot)
offer open ──addXp (same frame)──▶ offer open (xp grows)
offer open ──pick──▶ xp = carriedXp, level+1 ──due──▶ offer open (pause kept, new snapshot)
                                           └─not due─▶ running (pause cleared)
chest open ──addXp (same frame)──▶ chest open (xp grows)
chest open ──close──▶ due ? offer open (pause "levelUp" set before "skillChest" clears) : running
resume ──first tick──▶ saved offer ? offer open : running (a due level-up then triggers on the next addXp)
run end (death, victory, surrender) ──▶ no further offer
```

**BasicAttackSystem** (`src/game/systems/BasicAttackSystem.ts`)

| Field | Change |
|---|---|
| `cooldownAccMs` | after a ready attempt: `cooldownAfterAttempt(...)`; never above one attack |
| `attackCtx` | new: the `AttackContext` built once in the constructor (was built on every attack) |

**AttackStrategy** (`src/game/systems/attacks/AttackStrategy.ts`): `execute(ctx): boolean` (`true` when the attack was
made).
