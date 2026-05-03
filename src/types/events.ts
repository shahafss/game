import type { SkillCard } from "@/types/skills"
import type { Item } from "@/types/item"
import type { CurrencyDelta } from "@/types/currency"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import type { CharacterStats } from "@/types/character"
import type { MidRunSnapshot } from "@/types/save"

export interface RunRewards {
  currency: CurrencyDelta
  items: Item[]
  xp: number
}

/**
 * Maps every bridge event name to its payload shape.
 * The payload never includes the event name itself — that lives in the key.
 */
export interface BridgeEventMap {
  "run:hp-changed": { hp: number; max: number }
  "run:xp-changed": { xp: number; needed: number; level: number }
  "run:wave-changed": { wave: number; isBossWave: boolean }
  "run:wave-break": { wave: number }
  "run:combat-stats": { fps: number; enemyCount: number; projectileCount: number }
  "run:enemy-killed": { x: number; y: number; xp: number }
  "run:levelup-offer": { cards: SkillCard[] }
  "run:levelup-applied": { cardKey: string }
  "run:paused": Record<string, never>
  "run:resumed": Record<string, never>
  "run:started": Record<string, never>
  "run:ended": {
    survivedWaves: number
    rewards: RunRewards
    victory: boolean
    stageId: StageId | null
  }
  "run:stats-changed": { stats: CharacterStats }
  "run:weapons-changed": {
    weapons: ReadonlyArray<{ weaponId: string; level: number; isMega: boolean }>
  }
  "run:skill-mega": { weaponId: string }
  "run:input-reset": Record<string, never>
  "run:heartbeat": { snapshot: MidRunSnapshot }
  "meta:chest-opened": { rewards: RunRewards }
  "meta:loot-granted": { items: Item[]; gold: number; diamonds: number }
  "meta:item-upgraded": { itemBaseId: string; newLevel: number; success: boolean }
  "meta:item-dismantled": { baseId: string; refunded: CurrencyDelta }
  "cmd:pause": Record<string, never>
  "cmd:resume": Record<string, never>
  "cmd:start-run": { stageId: StageId; difficulty: Difficulty; resumeSnapshot?: MidRunSnapshot }
  "cmd:restart-run": Record<string, never>
  "cmd:return-to-lobby": Record<string, never>
  "cmd:end-run": Record<string, never>
  "cmd:select-levelup-card": { cardKey: string }
  "cmd:apply-joystick": { x: number; y: number }
  "cmd:use-special-skill": Record<string, never>
}

export type BridgeEventKey = keyof BridgeEventMap
export type BridgeEventHandler<K extends BridgeEventKey> = (payload: BridgeEventMap[K]) => void
