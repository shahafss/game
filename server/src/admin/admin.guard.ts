import { Inject, Injectable } from "@nestjs/common"
import type { CanActivate, ExecutionContext } from "@nestjs/common"
import type { AuthenticatedRequest } from "../auth/current-session.decorator"
import { apiError } from "../common/api-error"
import { CONFIG } from "../config/config"
import type { AppConfig } from "../config/config"

// Lets only the accounts listed in `ADMIN_ACCOUNT_IDS` through (feature 024, research R2). Use it
// after AccessTokenGuard and AccountThrottlerGuard. It only reads the caller's account id, so it
// runs before any body validation or lookup and a non-admin always gets the same answer (FR-004).
@Injectable()
export class AdminGuard implements CanActivate {
  private readonly adminAccountIds: ReadonlySet<string>

  constructor(@Inject(CONFIG) config: AppConfig) {
    this.adminAccountIds = new Set(config.adminAccountIds.map((id) => id.toLowerCase()))
  }

  canActivate(context: ExecutionContext): boolean {
    const accountId = context.switchToHttp().getRequest<AuthenticatedRequest>().currentSession
      ?.accountId
    if (accountId !== undefined && this.adminAccountIds.has(accountId.toLowerCase())) return true
    return apiError(403, "ADMIN_ONLY", "Admins only.")
  }
}
