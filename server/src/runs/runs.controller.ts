import { Body, Controller, HttpCode, Inject, Param, Post, UseGuards } from "@nestjs/common"
import { Throttle } from "@nestjs/throttler"
import { AccessTokenGuard } from "../auth/access-token.guard"
import { CurrentSession, requireAccountId } from "../auth/current-session.decorator"
import type { CurrentSessionInfo } from "../auth/current-session.decorator"
import {
  AccountRateLimit,
  AccountThrottlerGuard,
  PLAYER_API_IP_THROTTLE,
} from "../common/account-throttler.guard"
import { DeviceKey, RequiredDeviceKey } from "../common/device-key.pipe"
// Value imports: ValidationPipe reads the classes from the decorator metadata at runtime.
/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  AbandonRunRequestDto,
  EndRunRequestDto,
  RunClaimDto,
  StartRunRequestDto,
} from "./dto/run.dto"
/* eslint-enable @typescript-eslint/consistent-type-imports */
import { ClaimsService } from "./claims.service"
import { runIdPipe } from "./run-id.pipe"
import { RunsService } from "./runs.service"
import type {
  AbandonRunResponse,
  EndRunResponse,
  ResumeRunResponse,
  RunClaimResponse,
  StartRunResponse,
} from "@/types/api"

// The run API (contracts/player-api.md).
@Controller("runs")
@UseGuards(AccessTokenGuard, AccountThrottlerGuard)
@Throttle(PLAYER_API_IP_THROTTLE)
export class RunsController {
  constructor(
    @Inject(RunsService) private readonly runsService: RunsService,
    @Inject(ClaimsService) private readonly claims: ClaimsService
  ) {}

  @Post()
  @AccountRateLimit("runStart")
  start(
    @CurrentSession() session: CurrentSessionInfo | undefined,
    @RequiredDeviceKey() deviceKey: string,
    @Body() body: StartRunRequestDto
  ): Promise<StartRunResponse> {
    return this.runsService.start(requireAccountId(session), deviceKey, body)
  }

  @Post(":runId/ping")
  @HttpCode(204)
  @AccountRateLimit("runPing")
  ping(
    @CurrentSession() session: CurrentSessionInfo | undefined,
    @RequiredDeviceKey() deviceKey: string,
    @Param("runId", runIdPipe) runId: string
  ): Promise<void> {
    return this.runsService.ping(requireAccountId(session), deviceKey, runId)
  }

  @Post(":runId/resume")
  @HttpCode(200)
  @AccountRateLimit("runResume")
  resume(
    @CurrentSession() session: CurrentSessionInfo | undefined,
    @RequiredDeviceKey() deviceKey: string,
    @Param("runId", runIdPipe) runId: string
  ): Promise<ResumeRunResponse> {
    return this.runsService.resume(requireAccountId(session), deviceKey, runId)
  }

  @Post(":runId/abandon")
  @HttpCode(200)
  @AccountRateLimit("runAbandon")
  abandon(
    @CurrentSession() session: CurrentSessionInfo | undefined,
    @DeviceKey() deviceKey: string | undefined,
    @Param("runId", runIdPipe) runId: string,
    @Body() body: AbandonRunRequestDto
  ): Promise<AbandonRunResponse> {
    return this.runsService.abandon(requireAccountId(session), runId, body, deviceKey)
  }

  @Post(":runId/claims")
  @HttpCode(200)
  @AccountRateLimit("runClaims")
  claim(
    @CurrentSession() session: CurrentSessionInfo | undefined,
    @RequiredDeviceKey() deviceKey: string,
    @Param("runId", runIdPipe) runId: string,
    @Body() body: RunClaimDto
  ): Promise<RunClaimResponse> {
    return this.claims.claim(requireAccountId(session), deviceKey, runId, body)
  }

  @Post(":runId/end")
  @HttpCode(200)
  @AccountRateLimit("runEnd")
  end(
    @CurrentSession() session: CurrentSessionInfo | undefined,
    @RequiredDeviceKey() deviceKey: string,
    @Param("runId", runIdPipe) runId: string,
    @Body() body: EndRunRequestDto
  ): Promise<EndRunResponse> {
    return this.runsService.end(requireAccountId(session), deviceKey, runId, body)
  }
}
