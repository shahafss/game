import { Inject, Injectable } from "@nestjs/common"
import type { CanActivate, ExecutionContext } from "@nestjs/common"
import { apiError } from "../common/api-error"
import { AccessTokensService } from "./access-tokens.service"
import type { AuthenticatedRequest } from "./current-session.decorator"
import { RevocationList } from "./revocation-list"

const BEARER_PATTERN = /^Bearer (\S+)$/

// Stateless: signature, claims and the in-memory revocation list only. No database access.
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    @Inject(AccessTokensService) private readonly accessTokens: AccessTokensService,
    @Inject(RevocationList) private readonly revocations: RevocationList
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>()
    const match = BEARER_PATTERN.exec(request.headers.authorization ?? "")
    if (!match) return apiError(401, "SESSION_INVALID", "Missing access token.")

    const claims = this.accessTokens.verify(match[1])
    // Issued before this process started: the revocation list does not know about earlier
    // revocations, so make the client refresh (the refresh checks the database).
    if (claims.iat < this.revocations.bootTimeSeconds) {
      return apiError(401, "TOKEN_EXPIRED", "The access token has expired.")
    }
    if (this.revocations.isRevoked(claims.sid)) {
      return apiError(401, "SESSION_INVALID", "The session has ended.")
    }

    request.currentSession = {
      accountId: claims.sub,
      sessionId: claims.sid,
      kind: claims.kind,
    }
    return true
  }
}
