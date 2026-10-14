import { createParamDecorator } from "@nestjs/common"
import type { ExecutionContext } from "@nestjs/common"
import type { Request } from "express"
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
