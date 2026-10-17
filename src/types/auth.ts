// Client-only auth types (feature 006, data-model.md). Pure: imports types only.
import type { AccountDto, ApiErrorCode } from "@/types/api"

export interface AuthRecordV1 {
  version: 1
  /** Feature 007 FR-019b: the one-time guest reminder after the first victory was shown; default false */
  guestReminderSeen: boolean
  /** cached for offline display; default null */
  account: AccountDto | null
  /**
   * why the last session ended (feature 007, FR-019, FR-021): "expired", or "invalid" for any other
   * reason of an email session (or one of unknown kind); "guest" when a guest session ended, which
   * can't be restored. The session-ended screen shows for all three. Null when none ended; default null
   */
  endedReason: EndedReason | null
}

export type EndedReason = "expired" | "invalid" | "guest"

export interface TokenSetV1 {
  version: 1
  accessToken: string
  /** ISO 8601, computed on the device: receive time + accessTokenExpiresIn */
  accessTokenExpiresAt: string
  refreshToken: string
  /**
   * The account these tokens belong to, written together with them (feature 007, FR-023). `null`
   * for a set saved before this field existed; it gains the id on its next refresh. A request is
   * refreshed or retried only with a set of the account it was sent under.
   */
  accountId: string | null
}

/**
 * `gem-survivor.device.v1` (feature 007): made once per install. Sent only as the `X-Device-Key`
 * header to tell this install's runs from another device's; never used for identity.
 */
export interface DeviceRecordV1 {
  version: 1
  deviceKey: string
}

/** FR-032: M17 swaps the implementation for Keychain/Keystore. */
export interface TokenStore {
  load(): Promise<TokenSetV1 | null>
  save(tokens: TokenSetV1): Promise<void>
  clear(): Promise<void>
  /** Offline sign-out (FR-020) */
  addPendingRevocation(refreshToken: string): Promise<void>
  /** Returns and empties the list */
  takePendingRevocations(): Promise<string[]>
}

/** The union of `ApiFailure` kinds that carry no body and every server error code. */
export type AuthErrorKind = "disabled" | "offline" | "timeout" | "unreachable" | ApiErrorCode

/** The user action in flight (`busy`). Background work never sets it. */
export type AuthAction =
  | "guest"
  | "register"
  | "signIn"
  | "upgrade"
  | "resend"
  | "reset"
  | "signOut"
  | "delete"

export type AuthStatus = "none" | "guest" | "email" | "unknown"
