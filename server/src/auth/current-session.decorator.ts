import { createParamDecorator } from "@nestjs/common"
import type { ExecutionContext } from "@nestjs/common"
import type { Request } from "express"
import { apiError } from "../common/api-error"
import type { AccountKind } from "@/types/api"

/** What AccessTokenGuard attaches to the request. `kind` is informational (data-model.md). */
export interface CurrentSessionInfo {
  accountId: string
  sessionId: string
  kind: AccountKind
}

export interface AuthenticatedRequest extends Request {
  currentSession?: CurrentSessionInfo
}

export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): CurrentSessionInfo | undefined =>
    context.switchToHttp().getRequest<AuthenticatedRequest>().currentSession
)

/** The caller's account id. AccessTokenGuard guarantees a session; this only narrows the type. */
export const requireAccountId = (session: CurrentSessionInfo | undefined): string =>
  session ? session.accountId : apiError(401, "SESSION_INVALID", "Missing access token.")
