# Contract: combat rules and the stats panel (feature 036)

No bridge event, API endpoint or save field changes. This file fixes the pure rule signatures, the strategy return
value and the stats panel's visible output.

## Pure rules

```ts
// src/data/heroCombat.config.ts
export const DEFENSE_K = 100
export const CRIT_CHANCE_CAP = 0.5

// src/data/heroCombat.rules.ts
export const damageTaken: (raw: number, defense: number) => number
export const damageTakenReduction: (defense: number) => number
export const critRollChance: (critChance: number) => number

// src/data/runLevel.rules.ts (added)
export const carriedXp: (xp: number, required: number) => number
export const isLevelUpDue: (xp: number, required: number) => boolean

// src/data/basicAttack.rules.ts
export const cooldownAfterAttempt: (accMs: number, effectiveMs: number, attacked: boolean) => number
```

All are pure (no `vue`, `phaser`, DOM, `@/api`, no npm imports) and allocation-free.

Reference values (tests use them):

| Call | Result |
|---|---|
| `damageTaken(37, 27)` | 29 |
| `damageTaken(37, 0)` | 37 |
| `damageTaken(2204, 43)` | 1541 |
| `damageTaken(6, 17)` / `damageTaken(6, 43)` | 5 / 4 |
| `damageTaken(1, 192)` | 1 |
| `damageTaken(0, 50)` | 0 |
| `damageTaken(37, -5)` | 37 |
| `damageTakenReduction(27)` | 0.2126 (shown −21%) |
| `critRollChance(0.4)` / `(0.5)` / `(0.67)` / `(1.04)` | 0.4 / 0.5 / 0.5 / 0.5 |
| `carriedXp(35, 30)` / `(29, 30)` | 5 / 0 |
| `isLevelUpDue(30, 30)` / `(29, 30)` | true / false |
| `cooldownAfterAttempt(1200, 1000, true)` | 200 |
| `cooldownAfterAttempt(5000, 1000, false)` | 1000 |
| `cooldownAfterAttempt(5000, 1000, true)` | 1000 |

## Run behaviour

- `RunScene.hurtHero(amount)`: `taken = damageTaken(amount, player.def)`; `player.takeDamage(taken)`; DEV readout
  records `taken`. No other call of `player.takeDamage` for enemy damage exists.
- Each crit roll: `random() < player.critRollChance`; damage uses `player.critDmg` when it crits, as today.
- One roll per target hit (FR-025): sword and fists inside the hit loops; staff once per bolt; bow and Arrow Storm
  arrows in `RunScene.onProjectileHitEnemy` / `onProjectileHitBoss` from the combat stream (the special skills' area
  hits stay on the skills stream), with
  `skillHitDamage(projectile.damage, 1, isCrit, player.critDmg)`. The bow attack and the Storm's arrow fire make no
  random draw. A shield-blocked arrow makes no roll. Projectiles have no `crit` field or fire option.
- `AttackStrategy.execute(ctx): boolean`: bow and staff return `false` with no target in range (no random draw, no
  animation, no shot); `true` after an attack. Sword and fists always `true`.

## Character stats panel (`src/components/meta/CharacterStatsPanel.tsx`)

| Row | Shows | Test ids |
|---|---|---|
| Defense, Defense > 0 | total as today, then `−21% damage taken` | `stat-total-def` (unchanged), `stat-def-reduction` (new) |
| Defense 0 | as today, no reduction text | — |
| Crit Chance ≤ 50% | as today | `stat-total-critChance` |
| Crit Chance > 50% | total `50%` and a `max` marker; parts are the raw sources | `stat-total-critChance`, `stat-crit-max` (new) |
| Crit Dmg | as today (296% stays 296%) | `stat-total-critDmg` |

The values come from a `computed` in the panel, not the render function (constitution V). `useCharacterStats().stats`
(sent to start a run) stays uncapped.
