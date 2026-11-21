# Data model: Server loadout and true resume (feature 038)

Device-side only. No server table, DTO or migration changes (FR-014). Records written before 038 lack every new field;
each field is optional and its absence means today's behaviour (spec Edge Cases; data may be wiped, no migration).

## 1. Active-run record (`ActiveRunRecordV1`, `src/types/save.ts`)

| Field | Type | New | Rule |
|---|---|---|---|
| `loadout` | `HeroLoadout` | yes, optional | The server's start answer `loadout`, unchanged. Written with the first `setRecord` of `startRun`; carried by every later `setRecord` until the record is deleted (FR-002). Read by `resumeRun` (FR-006, FR-007: never checked against the account's inventory). |
| `xpFactor` | `number` | yes, optional | The start answer's `xpFactor` (1 down to 0.1). Stored only (FR-002). |
| others | — | no | Unchanged. |

Validation (`normalizeActiveRunRecord`): `loadout` passes `isHeroLoadout` (R2) or is dropped; `xpFactor` is a finite
number in (0, 1] or is dropped. Dropping a field never drops the record.

`HeroLoadout` (`src/types/events.ts`, unchanged shape): `heroId`, `stats: CharacterStats`, `inventory: Item[]` (the
hero's equipped items), `equipped: Partial<Record<EquipSlot, ItemId>>`, `effects: RunEffects`.

## 2. Run save (`MidRunSnapshot`, `src/types/save.ts`)

| Field | Type | New | Rule |
|---|---|---|---|
| `specialCooldownMs` | `number` | yes, optional | Remaining special skill cooldown in ms at the save: `remainingMs`, or the full `cooldownMs` while the Mage's Void Blink target is held (FR-008). Restore clamps to `[0, cooldownMs]`; missing or non-finite → ready. |
| `activeCooldowns` | `Partial<Record<ActiveSkillId, number>>` | yes, optional | Per active skill with a cast cooldown (Fireball, Shuriken, Toxic Pool, Twin Fang, Wind Boomerang): play time in ms gathered toward the next cast (`ActiveCooldown` accumulator, R7). Golden Ward has no entry. Restore: ids not held by the run are ignored; non-finite or negative → 0. |
| `enemies[]` | `EnemySnapshot` | extended | See 3. |
| `equippedWeapon` | `EquippedWeaponInfo` | no | Unchanged; resolved from the run loadout. |

Validation: the snapshot guard `isMidRunSnapshot` does not check the new fields (research R2). They are sanitised at
the read: `specialCooldownMs` not a finite number → 0 (ready), then clamped to `[0, cooldownMs]`; `activeCooldowns` not a
plain object → ignored, a value that is not a finite number ≥ 0 → 0, an id the run does not hold → ignored.

## 3. Enemy entry (`EnemySnapshot`)

| Field | Type | New | Rule |
|---|---|---|---|
| `maxHp` | `number` | yes, optional | The enemy's `maxHp` from its spawn. |
| `damage` | `number` | yes, optional | Its spawn `damage`. |
| `moveSpeed` | `number` | yes, optional | Its spawn `moveSpeed`. |
| `hp`, `xpValue`, `goldValue`, … | — | no | Unchanged. |

Written for every non-boss entry (regular, featured, elite, splitter copy). Boss entries stay `{archetypeId: "boss",
isElite, x, y, hp}`: a boss's strength depends only on its index (R8). Restore (`restoredEnemyStats`): when all three are
finite and > 0 they are used as saved; otherwise all three come from `scaleEnemyStats(archetype, snapshot.stageTimeMs,
stage)` (pre-038, or a malformed save; `isEnemySnapshot` does not check them). `hp = min(saved hp, maxHp)`.

## 4. Bridge payload (`cmd:start-run`, `src/types/events.ts`)

| Field | Type | New | Rule |
|---|---|---|---|
| `loadout` | `HeroLoadout` | yes, required | The loadout the run plays with (contracts/run-loadout.md). |

## 5. State transitions of the run's loadout

```text
lobby copy (useGameState) ──Start──▶ server answer.loadout ──▶ record.loadout ──▶ cmd:start-run.loadout ──▶ RunScene (fixed)
                                                                    │
                                     reload ──Continue──────────────┘ (record.loadout, or lobby copy if absent: pre-038)
lobby copy changes during the run: no cmd:sync-loadout while inRun is true; RunScene ignores any it gets while running.
```
