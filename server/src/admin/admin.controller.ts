import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common"
import { Throttle } from "@nestjs/throttler"
import { AccessTokenGuard } from "../auth/access-token.guard"
import { CurrentSession, requireAccountId } from "../auth/current-session.decorator"
import type { CurrentSessionInfo } from "../auth/current-session.decorator"
import {
  AccountRateLimit,
  AccountThrottlerGuard,
  PLAYER_API_IP_THROTTLE,
} from "../common/account-throttler.guard"
import { CONFIG } from "../config/config"
import type { AppConfig } from "../config/config"
// Value import: ValidationPipe reads the class from the decorator metadata at runtime.
/* eslint-disable @typescript-eslint/consistent-type-imports */
import { AdminChangeRequestDto, AdminFindRequestDto } from "./admin.dto"
/* eslint-enable @typescript-eslint/consistent-type-imports */
import { accountIdPipe, historyCursorPipe } from "./account-id.pipe"
import { AdminGuard } from "./admin.guard"
import { AdminService } from "./admin.service"
import type { AdminHistoryResponse, AdminPlayerView, AdminStatusResponse } from "@/types/admin"

// The admin API (feature 024, contracts/admin-api.md). Only the status route is open to every
// signed-in account; it says whether the caller is an admin and nothing about anyone else.
@Controller("admin")
@UseGuards(AccessTokenGuard, AccountThrottlerGuard)
export class AdminStatusController {
  private readonly adminAccountIds: ReadonlySet<string>

  constructor(@Inject(CONFIG) config: AppConfig) {
    this.adminAccountIds = new Set(config.adminAccountIds.map((id) => id.toLowerCase()))
  }

  @Get("status")
  @AccountRateLimit("adminStatus")
  getStatus(@CurrentSession() session: CurrentSessionInfo | undefined): AdminStatusResponse {
    const accountId = requireAccountId(session).toLowerCase()
    return { isAdmin: this.adminAccountIds.has(accountId) }
  }
}

// Every route here is for admins only. The guards run in this order, so a non-admin is rate-limited
// per account too and gets 403 before any validation or lookup (FR-004).
@Controller("admin/players")
@UseGuards(AccessTokenGuard, AccountThrottlerGuard, AdminGuard)
@Throttle(PLAYER_API_IP_THROTTLE)
export class AdminController {
  constructor(@Inject(AdminService) private readonly admin: AdminService) {}

  @Post("find")
  @HttpCode(200)
  @AccountRateLimit("adminFind")
  find(@Body() body: AdminFindRequestDto): Promise<AdminPlayerView> {
    return this.admin.find(body.query)
  }

  @Post(":accountId/changes")
  @HttpCode(200)
  @AccountRateLimit("adminChange")
  applyChange(
    @CurrentSession() session: CurrentSessionInfo | undefined,
    @Param("accountId", accountIdPipe) accountId: string,
    @Body() body: AdminChangeRequestDto
  ): Promise<AdminPlayerView> {
    return this.admin.applyChange(requireAccountId(session), accountId.toLowerCase(), body)
  }

  @Get(":accountId/history")
  @AccountRateLimit("adminHistory")
  history(
    @Param("accountId", accountIdPipe) accountId: string,
    @Query("before", historyCursorPipe) before: number | undefined
  ): Promise<AdminHistoryResponse> {
    return this.admin.history(accountId.toLowerCase(), before)
  }
}
