// Shared with server/ (type-only, research R3). No runtime code here.
import type { HeroLoadout } from "@/types/events"
import type { StageId, ItemId } from "@/types/ids"
import type { EquipSlot, Item, ItemOption, Rarity } from "@/types/item"
import type { Difficulty } from "@/types/stages"

export type AccountKind = "guest" | "email"

export interface AccountDto {
  id: string
  kind: AccountKind
  /** null for guests */
  email: string | null
  /** always false for guests */
  emailVerified: boolean
  /** ISO 8601 */
  createdAt: string
  /**
   * True once the account earned or spent anything (research R11). Mirrors
   * `PlayerStateDto.hasProgress`.
   */
  hasProgress: boolean
}

export interface TokenPairResponse {
  accessToken: string
  /** seconds (600); the client computes its own expiry (R10) */
  accessTokenExpiresIn: number
  refreshToken: string
  account: AccountDto
}

/** Upgrade keeps the refresh token; the server only has its hash. */
export interface UpgradeResponse {
  accessToken: string
  accessTokenExpiresIn: number
  account: AccountDto
}

export interface AccountResponse {
  account: AccountDto
}

/** register, login, upgrade */
export interface CredentialsRequest {
  email: string
  password: string
}

/** refresh, logout */
export interface RefreshRequest {
  refreshToken: string
}

export interface PasswordResetRequest {
  email: string
}

export interface DeleteAccountRequest {
  /** required for email accounts */
  password?: string
}

export type ApiErrorCode =
  | "VALIDATION_FAILED"
  | "EMAIL_TAKEN"
  | "INVALID_CREDENTIALS"
  /** access token expired: refresh and retry */
  | "TOKEN_EXPIRED"
  /** unknown, revoked or stolen session: sign out locally */
  | "SESSION_INVALID"
  /** email session hit its idle/absolute limit: sign out locally, explain */
  | "SESSION_EXPIRED"
  | "NOT_GUEST"
  | "RATE_LIMITED"
  | "INTERNAL"
  /** starting a run while the account already has an active one */
  | "RUN_ACTIVE"
  | "RUN_NOT_RESUMABLE"
  | "RUN_NOT_ACTIVE"
  /** the run belongs to another device (X-Device-Key mismatch) */
  | "RUN_OTHER_DEVICE"
  | "CLAIM_REFUSED"
  | "NOT_ENOUGH_GOLD"
  | "NOT_ENOUGH_DIAMONDS"
  | "NOT_ENOUGH_SCROLLS"
  | "NOT_ENOUGH_POINTS"
  /** no Enhancement Stone to spend (feature 011) */
  | "NOT_ENOUGH_STONES"
  /** no Purity Stone to spend (feature 011) */
  | "NOT_ENOUGH_PURITY_STONES"
  /** amulets and rings can't be enhanced */
  | "ITEM_NOT_ENHANCEABLE"
  /** the item already has options: reset it first */
  | "ITEM_ALREADY_ENHANCED"
  /** the item has no options to reset */
  | "ITEM_NOT_ENHANCED"
  | "ITEM_NOT_FOUND"
  /** the item was granted by the account's active run and can't be used until the run is over */
  | "ITEM_IN_RUN"
  | "NODE_LOCKED"
  | "STAGE_LOCKED"
  | "MAX_LEVEL"
  /** well-formed, but names something that does not exist in the game data */
  | "INVALID_ACTION"

/** Why a run cannot be resumed (contracts/player-api.md, `RUN_NOT_RESUMABLE`). */
export type RunNotResumableReason = "ended" | "abandoned" | "expired" | "other_device"

/** The data the three codes that carry any (`details` of `ApiErrorBody`). */
export interface ApiErrorDetailsByCode {
  RUN_ACTIVE: { runId: string; sameDevice: boolean }
  RUN_NOT_RESUMABLE: { reason: RunNotResumableReason }
  RUN_NOT_ACTIVE: { reason?: RunEndReason }
}

export type ApiErrorDetails = ApiErrorDetailsByCode[keyof ApiErrorDetailsByCode]

export interface ApiErrorBody {
  code: ApiErrorCode
  message: string
  fields?: Record<string, string>
  /** Only for `RUN_ACTIVE`, `RUN_NOT_RESUMABLE` and `RUN_NOT_ACTIVE`; see `ApiErrorDetailsByCode`. */
  details?: ApiErrorDetails
}

// ─── Player state (feature 007, data-model.md "Shared types") ────────────────

/** A hero's XP and its level, which the server always derives from the XP. */
export interface HeroProgressionDto {
  xp: number
  level: number
}

export interface ActiveRunRefDto {
  runId: string
  /** The run's device key equals this request's `X-Device-Key`. */
  sameDevice: boolean
  /**
   * The items the active run's claims granted that still exist. They can't be equipped, upgraded
   * or dismantled while the run is active (FR-010a).
   */
  lockedItemIds: ItemId[]
}

/**
 * The player's whole server-owned state. Names are the API's; `applyServerState` maps them onto the
 * client's `state` (for example `selectedStageId` -> `state.selectedStage`).
 */
export interface PlayerStateDto {
  gold: number
  diamonds: number
  /** Rare scrolls, the third upgrade material (feature 010). */
  rareScrolls: number
  /** Enhancement Stones, spent to roll options on an item (feature 011). */
  enhancementStones: number
  /** Purity Stones, spent to reset an item's options (feature 011). */
  purityStones: number
  passivePoints: number
  highestWave: number
  selectedHeroId: string
  selectedStageId: StageId
  selectedDifficulty: Difficulty
  unlockedStages: StageId[]
  /** heroId -> XP and derived level */
  heroProgression: Record<string, HeroProgressionDto>
  /** heroId -> nodeId -> unlocked */
  skillTree: Record<string, Record<string, boolean>>
  inventory: Item[]
  /** heroId -> slot -> itemId */
  heroEquipment: Record<string, Partial<Record<EquipSlot, ItemId>>>
  /** Not `activeRun`: the client keeps its own `state.activeRun` snapshot. */
  activeRunRef: ActiveRunRefDto | null
  hasProgress: boolean
  /**
   * `player_states.version`: +1 for every change the server makes to this state. The client
   * applies a state only when its version is higher than the last one it applied.
   */
  version: number
}

// ─── Player actions ──────────────────────────────────────────────────────────

export type PlayerAction =
  | { type: "equip"; itemId: ItemId; heroId: string }
  | { type: "unequip"; heroId: string; slot: EquipSlot }
  | { type: "selectHero"; heroId: string }
  | { type: "selectStage"; stageId: StageId }
  | { type: "selectDifficulty"; difficulty: Difficulty }
  | { type: "unlockSkillNode"; heroId: string; nodeId: string }
  | { type: "upgradeItem"; itemId: ItemId }
  | { type: "dismantleItem"; itemId: ItemId }
  | { type: "enhanceItem"; itemId: ItemId }
  | { type: "resetItemOptions"; itemId: ItemId }

export type ActionResultDto =
  | { kind: "ok" }
  | {
      kind: "upgrade"
      success: boolean
      previousLevel: number
      newLevel: number
      leveledDown: boolean
      spent: { gold: number; diamonds: number; rareScrolls: number }
    }
  | { kind: "dismantle"; refund: { gold: number; diamonds: number } }
  | { kind: "enhance"; options: ItemOption[] }
  | { kind: "resetOptions" }

/** `POST /player/actions` body. The `requestId` is reused when the same attempt is retried. */
export interface PlayerActionRequest {
  requestId: string
  action: PlayerAction
}

export interface PlayerActionResponse {
  state: PlayerStateDto
  result: ActionResultDto
}

// ─── Runs ────────────────────────────────────────────────────────────────────

export interface StartRunRequest {
  requestId: string
  stageId: StageId
  difficulty: Difficulty
  /** Accepted only while the server's dev module is active (research R13). */
  dev?: boolean
}

export interface StartRunResponse {
  runId: string
  /** 32 hex characters, made by the server. */
  seed: string
  loadout: HeroLoadout
  state: PlayerStateDto
}

/** One piece of collected loot the game asks the server to grant. */
export interface RunClaim {
  kind: "gear" | "elite" | "chest" | "stone" | "purity"
  /** The drop's index within its kind (each kind counts on its own). */
  index: number
  wave: number
}

export interface RunClaimResponse {
  items: Item[]
  gold: number
  diamonds: number
  /** 0 for gear and elite claims and for chests before wave 20 (feature 010). */
  rareScrolls: number
  /** 1 for a stone claim and for a chest whose roll held one (feature 011); otherwise 0. */
  enhancementStones: number
  /** 1 for a purity claim and for a chest whose roll held one (feature 011); otherwise 0. */
  purityStones: number
  /** True when an earlier copy of this claim already made the grant: do not add it again. */
  repeat: boolean
}

export type RunEndOutcome = "victory" | "death" | "surrender"

/** Why a run is over: the reported outcome, or ended by the server (abandoned, expired). */
export type RunEndReason = RunEndOutcome | "abandoned" | "expired"

export interface EndRunRequest {
  requestId: string
  outcome: RunEndOutcome
  survivedWaves: number
  killGold: number
}

export interface RunResultDto {
  outcome: RunEndOutcome
  survivedWaves: number
  heroXp: number
  killGold: number
  passivePointsEarned: number
  levelBefore: number
  levelAfter: number
  newlyUnlockedStageIds: StageId[]
  /** Everything the run's claims granted (server ids). */
  loot: {
    items: Item[]
    gold: number
    diamonds: number
    rareScrolls: number
    /** Summed over the run's claims (feature 011; rows written before it read as 0). */
    enhancementStones: number
    purityStones: number
  }
  /** The reported wave, outcome or gold was cut back to what the server allows. */
  capped: boolean
}

export interface EndRunResponse {
  result: RunResultDto
  state: PlayerStateDto
}

export interface AbandonRunRequest {
  requestId: string
}

export interface AbandonRunResponse {
  state: PlayerStateDto
}

export interface ResumeRunResponse {
  runId: string
  seed: string
}

// ─── Development tools (research R13) ────────────────────────────────────────

/** `POST /dev/player/grant`: gives the caller's own account currencies, XP, items or stages. */
export interface DevGrantRequest {
  gold?: number
  diamonds?: number
  rareScrolls?: number
  enhancementStones?: number
  purityStones?: number
  passivePoints?: number
  heroXp?: Record<string, number>
  items?: { baseId: string; rarity: Rarity; level?: number; options?: ItemOption[] }[]
  unlockStages?: StageId[]
}

/** `POST /dev/runs/:runId/claim-debug-item` */
export interface DevClaimDebugItemRequest {
  baseId: string
  rarity: Rarity
}
