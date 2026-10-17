// Client-only auth types (feature 006, data-model.md). Pure: imports types only.
import type { AccountDto, ApiErrorCode } from "@/types/api"

export interface AuthRecordV1 {
  version: 1
  /** FR-005a; default false */
  welcomeSeen: boolean
  /** cached for offline display; default null */
  account: AccountDto | null
  /** why the last session ended, shown on the account screen; default null */
  endedReason: "expired" | null
}

export interface TokenSetV1 {
  version: 1
  accessToken: string
  /** ISO 8601, computed on the device: receive time + accessTokenExpiresIn */
  accessTokenExpiresAt: string
  refreshToken: string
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
