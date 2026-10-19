import { Body, Controller, Get, HttpCode, Inject, Post, UseGuards } from "@nestjs/common"
import { Throttle } from "@nestjs/throttler"
import { AccessTokenGuard } from "../auth/access-token.guard"
import { CurrentSession, requireAccountId } from "../auth/current-session.decorator"
import type { CurrentSessionInfo } from "../auth/current-session.decorator"
import {
  AccountRateLimit,
  AccountThrottlerGuard,
  PLAYER_API_IP_THROTTLE,
} from "../common/account-throttler.guard"
import { DeviceKey } from "../common/device-key.pipe"
import { PlayerStateService } from "../player-core/player-state.service"
import { RunExpiryService } from "../runs/run-expiry.service"
import { ActionsService } from "./actions.service"
// A value import: ValidationPipe reads the class from the decorator metadata at runtime.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PlayerActionRequestDto } from "./dto/player-action.dto"
import type { PlayerActionResponse, PlayerStateDto } from "@/types/api"

@Controller("player")
@UseGuards(AccessTokenGuard, AccountThrottlerGuard)
@Throttle(PLAYER_API_IP_THROTTLE)
export class PlayerController {
  constructor(
    @Inject(PlayerStateService) private readonly playerState: PlayerStateService,
    @Inject(ActionsService) private readonly actions: ActionsService,
    @Inject(RunExpiryService) private readonly runExpiry: RunExpiryService
  ) {}

  @Get("state")
  @AccountRateLimit("playerState")
  async getState(
    @CurrentSession() session: CurrentSessionInfo | undefined,
    @DeviceKey() deviceKey: string | undefined
  ): Promise<PlayerStateDto> {
    const accountId = requireAccountId(session)
    // A run with no activity for over 24 hours is ended before the state says it is active.
    await this.runExpiry.expireStale(accountId)
    return this.playerState.toDto(accountId, deviceKey)
  }

  @Post("actions")
  @HttpCode(200)
  @AccountRateLimit("playerActions")
  async postAction(
    @CurrentSession() session: CurrentSessionInfo | undefined,
    @DeviceKey() deviceKey: string | undefined,
    @Body() body: PlayerActionRequestDto
  ): Promise<PlayerActionResponse> {
    const accountId = requireAccountId(session)
    // The state in the answer must not show a run that expired as active.
    await this.runExpiry.expireStale(accountId)
    return this.actions.execute(accountId, body.requestId, body.action, deviceKey)
  }
}
