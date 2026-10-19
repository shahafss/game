import { Module } from "@nestjs/common"
import { AuthModule } from "../auth/auth.module"
import { PlayerCoreModule } from "../player-core/player-core.module"
import { ClaimsService } from "./claims.service"
import { ReviewFlagsService } from "./review-flags.service"
import { RunExpiryService } from "./run-expiry.service"
import { RunsController } from "./runs.controller"
import { RunsService } from "./runs.service"

// The run API: start, ping, resume, abandon, claims and the end report.
// AuthModule supplies AccessTokenGuard; the state, ledger and idempotency services come from
// PlayerCoreModule. PlayerModule imports this module for the lazy expiry, never the other way.
@Module({
  imports: [AuthModule, PlayerCoreModule],
  controllers: [RunsController],
  providers: [RunsService, ClaimsService, ReviewFlagsService, RunExpiryService],
  exports: [RunExpiryService],
})
export class RunsModule {}
