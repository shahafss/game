// The only place where a refused or failed player action becomes player text (feature 007).
// Raw server text is never displayed. Pure: types only, shared with the server build.
import type { ApiErrorCode } from "@/types/api"

/** What an action can fail with: a server code, a transport failure or a local refusal. */
export type ActionErrorKind =
  | ApiErrorCode
  | "disabled"
  | "offline"
  | "timeout"
  | "unreachable"
  /** another action is still in flight */
  | "busy"
  /** the player state hasn't been loaded yet */
  | "not-ready"
  /** the connection is down, so the action is refused locally and nothing is sent */
  | "connection-required"
  /** a run is in progress on another device: the lobby is view-only, so nothing is sent */
  | "run-elsewhere"

export const GENERIC_MESSAGE = "Something went wrong. Try again."
const UNREACHABLE_MESSAGE = "Can't reach the game server. Check your connection and try again."
const SIGNED_OUT_MESSAGE = "You've been signed out. Sign in again."

const RUN_ELSEWHERE_MESSAGE =
  "A run is in progress on another device. Changes are paused until it ends."

const MESSAGES: Partial<Record<ActionErrorKind, string>> = {
  ITEM_IN_RUN: "This item was found in a run that's still going. You can use it when the run ends.",
  ITEM_WRONG_CLASS: "This hero can't wear that item.",
  // A stale lobby's action refused by the server shows the same text as the local refusal.
  RUN_ACTIVE: RUN_ELSEWHERE_MESSAGE,
  "run-elsewhere": RUN_ELSEWHERE_MESSAGE,
  ITEM_NOT_FOUND: "That item is no longer in your inventory.",
  NOT_ENOUGH_GOLD: "Not enough gold.",
  NOT_ENOUGH_DIAMONDS: "Not enough diamonds.",
  NOT_ENOUGH_SCROLLS: "You don't have enough scrolls of the rank this item needs.",
  NOT_ENOUGH_POINTS: "Not enough passive points.",
  ITEM_NOT_ENHANCEABLE: "Jewelry can't be enhanced.",
  ITEM_ALREADY_ENHANCED: "This item already has options. Reset it with a Purity Stone first.",
  ITEM_NOT_ENHANCED: "This item has no options to reset.",
  NOT_ENOUGH_STONES: "You need an Enhancement Stone.",
  NOT_ENOUGH_PURITY_STONES: "You need a Purity Stone.",
  NODE_LOCKED: "That skill isn't open yet. Max out the skill above it first.",
  NODE_MAXED: "That skill is already at max rank.",
  NODE_FORK_LOCKED: "You chose another path for this hero, so that skill is locked.",
  STAGE_LOCKED: "That stage is still locked.",
  HARD_LOCKED: "Win this stage on Normal first.",
  MAX_LEVEL: "This item is already at max level.",
  INVALID_ACTION: "That isn't available right now.",
  RATE_LIMITED: "Too many requests. Wait a moment and try again.",
  SESSION_INVALID: SIGNED_OUT_MESSAGE,
  SESSION_EXPIRED: SIGNED_OUT_MESSAGE,
  offline: "You're offline. Connect to the internet and try again.",
  timeout: UNREACHABLE_MESSAGE,
  unreachable: UNREACHABLE_MESSAGE,
  disabled: "This version can't connect to the game server.",
  busy: "Please wait for the current action to finish.",
  "not-ready": "Your progress is still loading. Try again in a moment.",
  "connection-required": "Connection required. Reconnect and try again.",
}

export const playerMessageFor = (kind: ActionErrorKind): string => MESSAGES[kind] ?? GENERIC_MESSAGE

/** The class-specific wrong-class text, e.g. "Only the Archer can wear this." (feature 031). */
export const wrongClassMessage = (classHeroName: string): string =>
  `Only the ${classHeroName} can wear this.`

/** The overlay shown while a run waits for its connection (feature 007, Story 3). */
export const RECONNECTING_TEXT: ConnectionScreenText = {
  title: "Reconnecting…",
  body: "Your run is paused and continues when the connection is back.",
}

/** Which text the connection-required screen shows (feature 007, FR-016). */
export type ConnectionScreenVariant =
  | "loading"
  | "offline"
  | "server-unreachable"
  | "disabled"
  | "guest-limit"

export interface ConnectionScreenText {
  title: string
  /** Empty when the title says it all. */
  body: string
}

const CONNECTION_SCREEN_TEXTS: Record<ConnectionScreenVariant, ConnectionScreenText> = {
  loading: { title: "Loading your progress…", body: "" },
  offline: {
    title: "You're offline",
    body: "Gem Survivor needs an internet connection. Connect and try again.",
  },
  "server-unreachable": {
    title: "Can't reach the game server",
    body: "Check your connection and try again in a moment.",
  },
  disabled: { title: "This version can't connect to the game server.", body: "" },
  "guest-limit": {
    title: "Couldn't create your account right now. Try again in a few minutes.",
    body: "",
  },
}

export const connectionScreenTextFor = (variant: ConnectionScreenVariant): ConnectionScreenText =>
  CONNECTION_SCREEN_TEXTS[variant]

/** The choice when a run is already going on the account (feature 007, Story 5, FR-014). */
export const RUN_ACTIVE_TEXTS = {
  title: "Run already in progress",
  thisDevice:
    "A run you started earlier on this device can't be resumed. You can abandon it and start a new run.",
  warning:
    "Abandoning keeps the loot already saved and gives no end-of-run rewards. Loot from that run that hasn't been saved yet will be lost.",
  cancelLabel: "Cancel",
  abandonLabel: "Abandon and start",
} as const

/** Texts of the view-only lobby while a run is on another device (FR-014b, R17). */
export const RUN_ELSEWHERE_TEXTS = {
  title: "Run in progress on another device",
  body: "You can look around, but changes are paused until that run ends.",
  abandonLabel: "Abandon run",
  confirmQuestion: "Abandon the run on your other device?",
  confirmAbandonLabel: "Abandon run",
  cancelLabel: "Cancel",
  abandonFailed: "Couldn't abandon the run. Try again.",
} as const

/** The one-time notice for devices that still hold a pre-007 local save (FR-027, Story 6). */
export const FRESH_START_TEXTS = {
  title: "A fresh start",
  body: "The beta has started fresh, so progress saved on this device before this update was not carried over. From now on your progress is kept in your account.",
  dismissLabel: "Got it",
} as const
