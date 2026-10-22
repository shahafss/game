// Pure token-set builder shared by the refresh path (http.ts) and the sign-in actions (useAuth).
import type { TokenPairResponse } from "@/types/api"
import type { TokenSetV1 } from "@/types/auth"

/** The expiry is computed on the device: receive time + accessTokenExpiresIn (research R10). */
export const buildTokenSet = (pair: TokenPairResponse): TokenSetV1 => ({
  version: 1,
  accessToken: pair.accessToken,
  accessTokenExpiresAt: new Date(Date.now() + pair.accessTokenExpiresIn * 1000).toISOString(),
  refreshToken: pair.refreshToken,
  accountId: pair.account.id,
})
