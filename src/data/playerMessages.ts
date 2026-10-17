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

const GENERIC_MESSAGE = "Something went wrong. Try again."
const UNREACHABLE_MESSAGE =
  "Can't reach the game server. Check your connection and try again."
const SIGNED_OUT_MESSAGE = "You've been signed out. Sign in again."

const MESSAGES: Partial<Record<ActionErrorKind, string>> = {
  ITEM_IN_RUN:
    "This item was found in a run that's still going. You can use it when the run ends.",
  ITEM_NOT_FOUND: "That item is no longer in your inventory.",
  NOT_ENOUGH_DIAMONDS: "Not enough diamonds.",
  NOT_ENOUGH_POINTS: "Not enough passive points.",
  NODE_LOCKED: "That skill can't be unlocked yet.",
  STAGE_LOCKED: "That stage is still locked.",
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
