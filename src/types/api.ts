// Shared with server/ (type-only, research R3). No runtime code here.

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

export interface ApiErrorBody {
  code: ApiErrorCode
  message: string
  fields?: Record<string, string>
}
