import type { SkillCard } from "@/types/skills"
import type { Item } from "@/types/item"
import type { CurrencyDelta } from "@/types/currency"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import type { CharacterStats } from "@/types/character"

export interface RunRewards {
  currency: CurrencyDelta
  items: Item[]
  xp: number
}

export type BridgeEvent =
  | { type: "run:hp-changed"; hp: number; max: number }
  | { type: "run:xp-changed"; xp: number; needed: number; level: number }
  | { type: "run:wave-changed"; wave: number; isBossWave: boolean }
  | { type: "run:wave-break"; wave: number }
  | {
      type: "run:combat-stats"
      fps: number
      enemyCount: number
      projectileCount: number
    }
  | { type: "run:enemy-killed"; x: number; y: number; xp: number }
  | { type: "run:levelup-offer"; cards: SkillCard[] }
  | { type: "run:levelup-applied"; cardKey: string }
  | { type: "run:paused" }
  | { type: "run:resumed" }
  | { type: "run:started" }
  | {
      type: "run:ended"
      survivedWaves: number
      rewards: RunRewards
      victory: boolean
      stageId: StageId | null
    }
  | { type: "run:stats-changed"; stats: CharacterStats }
  | {
      type: "run:weapons-changed"
      weapons: ReadonlyArray<{ weaponId: string; level: number; isMega: boolean }>
    }
  | { type: "run:skill-mega"; weaponId: string }
  | { type: "meta:chest-opened"; rewards: RunRewards }
  | { type: "meta:loot-granted"; items: Item[]; gold: number; diamonds: number }
  | { type: "meta:item-upgraded"; itemBaseId: string; newLevel: number; success: boolean }
  | { type: "meta:item-dismantled"; baseId: string; refunded: CurrencyDelta }
  | { type: "cmd:pause" }
  | { type: "cmd:resume" }
  | { type: "cmd:start-run"; stageId: StageId; difficulty: Difficulty }
  | { type: "cmd:restart-run" }
  | { type: "cmd:return-to-lobby" }
  | { type: "cmd:end-run" }
  | { type: "cmd:select-levelup-card"; cardKey: string }
  | { type: "cmd:apply-joystick"; x: number; y: number }
  | { type: "cmd:use-special-skill" }

export type BridgeEventType = BridgeEvent["type"]

export type BridgeEventOf<T extends BridgeEventType> = Extract<BridgeEvent, { type: T }>

export type BridgeEventHandler<T extends BridgeEventType> = (event: BridgeEventOf<T>) => void
