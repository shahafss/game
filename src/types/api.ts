// Shared with server/ (type-only, research R3). No runtime code here.
import type { AdminCurrency } from "@/types/admin"
import type { HeroLoadout } from "@/types/events"
import type { StageId, ItemId } from "@/types/ids"
import type { EquipSlot, Item, ItemOption, Rarity } from "@/types/item"
import type { MaterialCounts, MaterialId } from "@/types/material"
import type { BestStageTimes, Difficulty } from "@/types/stages"
import type { TutorialEvent, TutorialStep, TutorialTour } from "@/types/tutorial"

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
  /** the item belongs to another hero class (feature 031) */
  | "ITEM_WRONG_CLASS"
  | "NODE_LOCKED"
  /** the passive node is already at its max rank (feature 014) */
  | "NODE_MAXED"
  /** the node, or one above it, sits on a fork side the hero gave up (feature 014) */
  | "NODE_FORK_LOCKED"
  | "STAGE_LOCKED"
  | "HARD_LOCKED"
  | "MAX_LEVEL"
  /** well-formed, but names something that does not exist in the game data */
  | "INVALID_ACTION"
  /** a signed-in account that is not on the admin list called an admin route (feature 024) */
  | "ADMIN_ONLY"
  /** the admin's target account does not exist (feature 024) */
  | "PLAYER_NOT_FOUND"
  /** an admin removal is larger than the player's balance (feature 024) */
  | "BALANCE_TOO_LOW"
  /** an admin grant would take a balance above the largest stored number (feature 024) */
  | "BALANCE_TOO_HIGH"

/** Why a run cannot be resumed (contracts/player-api.md, `RUN_NOT_RESUMABLE`). */
export type RunNotResumableReason = "ended" | "abandoned" | "expired" | "other_device"

/** The data the five codes that carry any (`details` of `ApiErrorBody`). */
export interface ApiErrorDetailsByCode {
  RUN_ACTIVE: { runId: string; sameDevice: boolean }
  RUN_NOT_RESUMABLE: { reason: RunNotResumableReason }
  RUN_NOT_ACTIVE: { reason?: RunEndReason }
  /** feature 024 */
  BALANCE_TOO_LOW: { currency: AdminCurrency; owned: number; requested: number }
  /** feature 024 */
  BALANCE_TOO_HIGH: { currency: AdminCurrency; owned: number; max: number }
}

export type ApiErrorDetails = ApiErrorDetailsByCode[keyof ApiErrorDetailsByCode]

export interface ApiErrorBody {
  code: ApiErrorCode
  message: string
  fields?: Record<string, string>
  /**
   * Only for `RUN_ACTIVE`, `RUN_NOT_RESUMABLE`, `RUN_NOT_ACTIVE`, `BALANCE_TOO_LOW` and
   * `BALANCE_TOO_HIGH`; see `ApiErrorDetailsByCode`.
   */
  details?: ApiErrorDetails
}

// ─── Player state (feature 007, data-model.md "Shared types") ────────────────

/**
 * A hero's XP, its level and its unspent passive points, which the server derives (feature 014):
 * the level from the XP, the points as `(level - 1) - sum of ranks`.
 */
export interface HeroProgressionDto {
  xp: number
  level: number
  /** Unspent passive points of this hero; never negative. */
  passivePoints: number
  /** Highest stage this hero has cleared, 0 to 50; 0 = none. */
  highestClearedStage: number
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
  /**
   * Scrolls by rank and the two stones (feature 012): only the non-zero counts, a missing key is
   * 0. The client derives inventory stacks from it (research R2).
   */
  materials: MaterialCounts
  /** Best time per stage and difficulty, `{}` when none (feature 035). */
  bestStageTimes: BestStageTimes
  selectedHeroId: string
  selectedStageId: StageId
  selectedDifficulty: Difficulty
  unlockedStages: StageId[]
  /** Stages won on Normal, only ever added to, `[]` for a new account; feature 042. */
  normalWonStages: StageId[]
  /** heroId -> XP, derived level, derived passive points and highest cleared stage */
  heroProgression: Record<string, HeroProgressionDto>
  /** heroId -> nodeId -> rank (1 to the node's max rank; a missing node is rank 0) */
  skillTree: Record<string, Record<string, number>>
  inventory: Item[]
  /** heroId -> slot -> itemId */
  heroEquipment: Record<string, Partial<Record<EquipSlot, ItemId>>>
  /** Not `activeRun`: the client keeps its own `state.activeRun` snapshot. */
  activeRunRef: ActiveRunRefDto | null
  hasProgress: boolean
  /**
   * How far the new-player tutorial got (feature 044); the client changes it only through the
   * `tutorial` action.
   */
  tutorialStep: TutorialStep
  /**
   * The side tours (Skills, Blacksmith) this account has finished or skipped (feature 044
   * Revision 1); changed only through the `tutorial` action.
   */
  tutorialToursDone: TutorialTour[]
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
  | { type: "rankUpSkillNode"; heroId: string; nodeId: string }
  | { type: "upgradeItem"; itemId: ItemId }
  | { type: "dismantleItem"; itemId: ItemId }
  | { type: "enhanceItem"; itemId: ItemId }
  | { type: "resetItemOptions"; itemId: ItemId }
  | { type: "tutorial"; event: TutorialEvent }

export type ActionResultDto =
  | { kind: "ok" }
  | {
      kind: "upgrade"
      success: boolean
      previousLevel: number
      newLevel: number
      leveledDown: boolean
      spent: { gold: number; diamonds: number; scrolls: number; scrollMaterial: MaterialId }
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
  /** Share of the material drops this run keeps (feature 012, research R17): 1 down to 0.1. */
  materialFactor: number
  /** Share of the run's hero XP the selected hero keeps (feature 014, research R6): 1 down to 0.1. */
  xpFactor: number
}

/** One piece of collected loot the game asks the server to grant. */
export interface RunClaim {
  kind: "gear" | "chest" | "miniChest" | "stone" | "purity" | "scroll"
  /** The drop's index within its kind (each kind counts on its own). */
  index: number
  /**
   * Required for chest and miniChest claims: the piece's position in `chestPieces` (feature 037);
   * absent for other kinds.
   */
  piece?: number
  /** The run's stage time in ms when the drop was created (feature 015). */
  stageTimeMs: number
}

export interface RunClaimResponse {
  items: Item[]
  gold: number
  diamonds: number
  /** Scrolls and stones this claim granted (feature 012); {} for gear and elite claims. */
  materials: MaterialCounts
  /** True when an earlier copy of this claim already made the grant: do not add it again. */
  repeat: boolean
}

export type RunEndOutcome = "victory" | "death" | "surrender"

/** Why a run is over: the reported outcome, or ended by the server (abandoned, expired). */
export type RunEndReason = RunEndOutcome | "abandoned" | "expired"

export interface EndRunRequest {
  requestId: string
  outcome: RunEndOutcome
  /** Stage time reached, in ms (feature 015). */
  stageTimeMs: number
  /** Bosses killed, 0..3. */
  bossesKilled: number
  killGold: number
}

export interface RunResultDto {
  outcome: RunEndOutcome
  /** The stage time the server accepted, in ms (feature 015). */
  stageTimeMs: number
  /** The bosses killed the server accepted. */
  bossesKilled: number
  /** After the replay factor (`xpFactor`). */
  heroXp: number
  /** Share of the run's hero XP the hero kept (feature 014): 1 down to 0.1. */
  xpFactor: number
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
    /** Summed over the run's claims written since feature 012. */
    materials: MaterialCounts
  }
  /** The reported time, bosses, outcome or gold was cut back to what the server allows. */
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
  /** The value stored at the start; never recomputed (feature 012, research R17). */
  materialFactor: number
}

// ─── Development tools (research R13) ────────────────────────────────────────

/** `POST /dev/player/grant`: gives the caller's own account currencies, XP, items or stages. */
export interface DevGrantRequest {
  gold?: number
  diamonds?: number
  /** Each count 0..DEV_MAX_AMOUNT; unknown keys are refused (feature 012). */
  materials?: MaterialCounts
  heroXp?: Record<string, number>
  items?: {
    baseId: string
    rarity: Rarity
    level?: number
    options?: ItemOption[]
    dropOptions?: ItemOption[]
  }[]
  unlockStages?: StageId[]
  /** Stages to record as won on Normal (they are unlocked too); feature 042. */
  winStagesOnNormal?: StageId[]
}

/** `POST /dev/runs/:runId/claim-debug-item` */
export interface DevClaimDebugItemRequest {
  baseId: string
  rarity: Rarity
}
