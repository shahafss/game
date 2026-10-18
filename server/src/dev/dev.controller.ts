import { Body, Controller, HttpCode, Inject, Param, Post, UseGuards } from "@nestjs/common"
import { AccessTokenGuard } from "../auth/access-token.guard"
import { CurrentSession, requireAccountId } from "../auth/current-session.decorator"
import type { CurrentSessionInfo } from "../auth/current-session.decorator"
import { DeviceKey } from "../common/device-key.pipe"
import { runIdPipe } from "../runs/run-id.pipe"
// Value imports: ValidationPipe reads the classes from the decorator metadata at runtime.
/* eslint-disable @typescript-eslint/consistent-type-imports */
import { DevClaimDebugItemRequestDto, DevGrantRequestDto } from "./dev.dto"
/* eslint-enable @typescript-eslint/consistent-type-imports */
import { DevService } from "./dev.service"
import type { PlayerStateDto, RunClaimResponse } from "@/types/api"

// The development routes (contracts/player-api.md "Development only"). The controller exists only
// in an app built with dev tools on (`AppModule.forRoot`); anywhere else these routes are 404.
@Controller("dev")
@UseGuards(AccessTokenGuard)
export class DevController {
  constructor(@Inject(DevService) private readonly dev: DevService) {}

  @Post("player/grant")
  @HttpCode(200)
  grant(
    @CurrentSession() session: CurrentSessionInfo | undefined,
    @DeviceKey() deviceKey: string | undefined,
    @Body() body: DevGrantRequestDto
  ): Promise<PlayerStateDto> {
    return this.dev.grant(requireAccountId(session), deviceKey, body)
  }

  @Post("player/reset")
  @HttpCode(200)
  reset(
    @CurrentSession() session: CurrentSessionInfo | undefined,
    @DeviceKey() deviceKey: string | undefined
  ): Promise<PlayerStateDto> {
    return this.dev.reset(requireAccountId(session), deviceKey)
  }

  @Post("runs/:runId/claim-debug-item")
  @HttpCode(200)
  claimDebugItem(
    @CurrentSession() session: CurrentSessionInfo | undefined,
    @Param("runId", runIdPipe) runId: string,
    @Body() body: DevClaimDebugItemRequestDto
  ): Promise<RunClaimResponse> {
    return this.dev.claimDebugItem(requireAccountId(session), runId, body)
  }
}
