import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import {
  HEAL_BOSS_QUIET_MS,
  HEAL_SCHEDULE_START_MS,
  HEAL_TOUCH_RADIUS_PX,
  MAX_SCHEDULED_ELIXIRS,
  MAX_WAITING_MEAT,
  MEAT_HEAL_SHARE,
} from "@/data/healing.config"
import type { HealEntry, HealKind } from "@/types/healing"

// Feature 043 (contracts/rules.md "healing.rules.ts"): pure healing rules. No Phaser, Vue or DOM;
// nothing here allocates.

const TOUCH_REACH_PX = HERO_BODY_RADIUS + HEAL_TOUCH_RADIUS_PX

/** True when the schedule is sorted, starts at 2:00, avoids every boss quiet window and stays in the stage. */
export const healScheduleIsValid = (
  schedule: readonly HealEntry[],
  bossTimesMs: readonly number[],
  stageLengthMs: number
): boolean => {
  let elixirCount = 0
  let previousAtMs = -Infinity
  for (const entry of schedule) {
    if (entry.atMs < HEAL_SCHEDULE_START_MS) return false
    if (entry.atMs >= stageLengthMs) return false
    if (entry.atMs < previousAtMs) return false
    previousAtMs = entry.atMs
    for (const bossTime of bossTimesMs) {
      if (entry.atMs >= bossTime - HEAL_BOSS_QUIET_MS && entry.atMs <= bossTime) return false
    }
    if (entry.kind === "elixir") elixirCount++
  }
  return elixirCount <= MAX_SCHEDULED_ELIXIRS
}

/** HP to add for a pickup: meat = max HP times the share, elixir = max HP; never more than the missing HP. */
export const healAmount = (kind: HealKind, maxHp: number, hp: number): number => {
  const missing = Math.max(0, maxHp - hp)
  const wanted = kind === "meat" ? maxHp * MEAT_HEAL_SHARE : maxHp
  return Math.min(wanted, missing)
}

/** The entry at `cursor` when the stage time has reached its atMs, else null. */
export const nextDueEntry = (
  schedule: readonly HealEntry[],
  cursor: number,
  stageTimeMs: number
): HealEntry | null => {
  if (cursor < 0 || cursor >= schedule.length) return null
  const entry = schedule[cursor]
  return stageTimeMs >= entry.atMs ? entry : null
}

/** Cursor after a resume at `stageTimeMs`: the count of entries with atMs <= stageTimeMs. */
export const healCursorAt = (schedule: readonly HealEntry[], stageTimeMs: number): number => {
  let count = 0
  while (count < schedule.length && schedule[count].atMs <= stageTimeMs) count++
  return count
}

/** Cursor after a dev jump to `targetMs`: the count of entries with atMs < targetMs. */
export const healCursorAfterJump = (schedule: readonly HealEntry[], targetMs: number): number => {
  let count = 0
  while (count < schedule.length && schedule[count].atMs < targetMs) count++
  return count
}

/** Whether a due entry drops: an elixir always; a meat only while fewer than the cap wait. */
export const entryDrops = (kind: HealKind, waitingMeat: number): boolean =>
  kind === "elixir" || waitingMeat < MAX_WAITING_MEAT

/** Touch test: the hero centre within the hero body plus the pickup radius of the pickup. */
export const touchesPickup = (
  heroX: number,
  heroY: number,
  pickupX: number,
  pickupY: number
): boolean => {
  const deltaX = heroX - pickupX
  const deltaY = heroY - pickupY
  return deltaX * deltaX + deltaY * deltaY <= TOUCH_REACH_PX * TOUCH_REACH_PX
}
