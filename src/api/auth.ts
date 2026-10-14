// One typed function per endpoint in contracts/auth-api.md.
import { apiRequest } from "@/api/client"
import type { ApiResult } from "@/api/client"
import type {
  AccountResponse,
  CredentialsRequest,
  DeleteAccountRequest,
  PasswordResetRequest,
  RefreshRequest,
  TokenPairResponse,
  UpgradeResponse,
} from "@/types/api"

/** Cleanup of a session that is not the stored one uses an explicit access token. */
export interface ExplicitTokenOption {
  accessToken?: string
}

const authFor = (options: ExplicitTokenOption) =>
  options.accessToken === undefined ? (true as const) : { accessToken: options.accessToken }

export const createGuest = (): Promise<ApiResult<TokenPairResponse>> =>
  apiRequest<TokenPairResponse>("POST", "/auth/guest")

export const register = (credentials: CredentialsRequest): Promise<ApiResult<TokenPairResponse>> =>
  apiRequest<TokenPairResponse>("POST", "/auth/register", { body: credentials })

export const login = (credentials: CredentialsRequest): Promise<ApiResult<TokenPairResponse>> =>
  apiRequest<TokenPairResponse>("POST", "/auth/login", { body: credentials })

/** Called directly with a given refresh token; never touches the TokenStore. */
export const refresh = (refreshToken: string): Promise<ApiResult<TokenPairResponse>> => {
  const body: RefreshRequest = { refreshToken }
  return apiRequest<TokenPairResponse>("POST", "/auth/refresh", { body })
}

export const upgrade = (credentials: CredentialsRequest): Promise<ApiResult<UpgradeResponse>> =>
  apiRequest<UpgradeResponse>("POST", "/auth/upgrade", { body: credentials, auth: true })

export const fetchMe = (): Promise<ApiResult<AccountResponse>> =>
  apiRequest<AccountResponse>("GET", "/auth/me", { auth: true })

export const logout = (
  refreshToken: string,
  options: ExplicitTokenOption = {}
): Promise<ApiResult<void>> => {
  const body: RefreshRequest = { refreshToken }
  return apiRequest<void>("POST", "/auth/logout", {
    body,
    ...(options.accessToken === undefined ? {} : { auth: authFor(options) }),
  })
}

export const resendVerification = (): Promise<ApiResult<void>> =>
  apiRequest<void>("POST", "/auth/verification/resend", { auth: true })

export const requestPasswordReset = (email: string): Promise<ApiResult<void>> => {
  const body: PasswordResetRequest = { email }
  return apiRequest<void>("POST", "/auth/password-reset/request", { body })
}

export const deleteAccount = (
  request: DeleteAccountRequest = {},
  options: ExplicitTokenOption = {}
): Promise<ApiResult<void>> =>
  apiRequest<void>("POST", "/auth/account/delete", { body: request, auth: authFor(options) })
