# Data Model: Re-baseline and Bug-Fix Pass

No persisted data changes. `SaveFileV1` and `MidRunSnapshot` (`src/types/save.ts`) keep their
current shape and `SAVE_VERSION = 1`.

## SkillCooldown (new, ephemeral, Phaser-owned)

`src/game/systems/SkillCooldown.ts`, one instance per run, owned by `SpecialSkillSystem`.

| Field / member | Type | Rule |
| --- | --- | --- |
| `cooldownMs` | `number` (readonly) | From `getHeroConfig(heroId).specialSkill.cooldownMs`; 5000 for all heroes today. Must be > 0. |
| `remainingMs` | `number` | 0 = ready. Never negative. |
| `isReady` | `boolean` (getter) | `remainingMs === 0` |
| `tryActivate()` | `() => boolean` | If ready: set `remainingMs = cooldownMs` and return `true`; else return `false` with no state change. |
| `isHeld` | `boolean` (getter) | `true` between `hold()` and `release()` |
| `update(deltaMs)` | `(number) => void` | When not held: `remainingMs = max(0, remainingMs - deltaMs)`. Ignores `deltaMs <= 0`. When held: no change. |
| `hold()` | `() => void` | Freezes the countdown (used while the Mage's Void Blink targeting is open). No effect on `remainingMs`. |
| `release()` | `() => void` | Resumes the countdown. No-op when not held. |
| `reset()` | `() => void` | `remainingMs = 0` and not held |

State transitions: `Ready --tryActivate--> CoolingDown --update until 0--> Ready`;
`CoolingDown --hold--> Held --release--> CoolingDown` (Mage: hold on activation, release when the
blink fires). `tryActivate` while CoolingDown or Held → no transition.
Not persisted: every new, restarted or resumed run constructs a fresh, ready instance (FR-013).

## RestartRunData (new, pure helper I/O)

`src/game/util/buildRestartRunData.ts`

Input:

| Field | Type | Notes |
| --- | --- | --- |
| `stageId` | `StageId \| null` | Current scene stage |
| `difficulty` | `Difficulty` | |
| `waveCount` | `number \| undefined` | |
| `weapon` | `EquippedWeaponInfo \| null` | The run's `currentWeaponInfo` (already the resumed weapon on resumed runs). A bare-handed run is `{ weaponType: "none", … }`, not `null`; `null` means the run received no weapon payload at all. |

Output: `null` when `stageId` is null or `waveCount` is undefined (restart is ignored, as today);
otherwise `{ stageId, difficulty, waveCount, equippedWeapon? }`. `equippedWeapon` is present when
`weapon` is non-null, and a `weaponType: "none"` weapon is passed through unchanged. `resumeSnapshot` is never set, because a restart always starts at wave 1.

## Void Blink auto-target (new, pure helper I/O, FR-020)

`src/game/util/pickAutoBlinkTarget.ts`

Input: `{ view: { left, right, top, bottom }, margin: number, worldClamp: number, hero: { x, y }, minDistance: number, random: () => number }`.

The allowed rectangle is the `view` inset by `margin` on every side, intersected with `[-worldClamp, worldClamp]` on both axes. The hero may be outside it.

Output: `{ x, y }`, always inside the allowed rectangle (or its fallbacks below).
- **Sampling:** up to 16 candidate points uniformly inside the allowed rectangle (each takes two `random()` values). The first one at least `minDistance` from `hero` is returned.
- **No qualifying candidate:** the last (16th) sampled candidate, a random point inside the allowed rectangle that may be closer than `minDistance` (user decision 2026-10-11).
- **Empty allowed rectangle** (view narrower than 2 × margin): use the un-inset view intersected with the clamp. If that is also empty, return `hero` clamped to ±`worldClamp`.
- **Determinism:** the result is deterministic for a given `random` sequence.

Targeting timing (in `SpecialSkillSystem`): the limit is `BLINK_TARGETING_LIMIT_MS = 2000`, accumulated from the raw `update(deltaMs)` deltas. The aura scale is `0.25 + 0.75 * (1 - elapsed / limit)`: 1 at the start, 0.625 at 1000 ms, 0.25 at the limit.

## Stat-boost skill cards (changed values)

`src/data/skills.catalog.ts`. The values are fixed by the spec's FR-016 table. Encoding:

| cardKey | effect | maxLevel |
| --- | --- | --- |
| `sharper_strikes` | `stat-bonus { atk: 3 }` | 3 |
| `swift_feet` | `stat-bonus { moveSpeed: 45 }` | 3 |
| `iron_skin` | `stat-bonus { hp: 25, def: 2 }` | 3 |
| `rapid_fire` | `stat-multiplier { attackSpeed: 0.25 }` (applied as ×1.25) | 1 |
| `critical_eye` | `stat-bonus { critChance: 0.05 }` | 3 |
| `deadly_strikes` | `stat-bonus { critDmg: 0.4 }` | 3 |
| `prismatic_surge` | `stat-bonus { atk: 5, hp: 50 }` | 1 |

Exact text (FR-017). `description` equals `levelDescriptions[0]`, and tests assert exact
string equality:

| cardKey | `levelDescriptions` |
| --- | --- |
| `sharper_strikes` | `"+3 attack."`, `"+3 attack (+6 total)."`, `"+3 attack (+9 total)."` |
| `swift_feet` | `"+45 move speed."`, `"+45 move speed (+90 total)."`, `"+45 move speed (+135 total)."` |
| `iron_skin` | `"+25 max HP, +2 defense."`, `"+25 max HP, +2 defense (+50 max HP, +4 defense total)."`, `"+25 max HP, +2 defense (+75 max HP, +6 defense total)."` |
| `rapid_fire` | `"+25% attack speed."` |
| `critical_eye` | `"+5% crit chance."`, `"+5% crit chance (+10% total)."`, `"+5% crit chance (+15% total)."` |
| `deadly_strikes` | `"+0.4× crit damage."`, `"+0.4× crit damage (+0.8× total)."`, `"+0.4× crit damage (+1.2× total)."` |
| `prismatic_surge` | `"+5 attack, +50 max HP."` |

The weapon cards (`twin_fang`, `arcane_orb`, `shuriken`) are unchanged.
