import { Module } from "@nestjs/common"
import { AuthModule } from "../auth/auth.module"
import { PlayerCoreModule } from "../player-core/player-core.module"
import { RunsModule } from "../runs/runs.module"
import { ActionsService } from "./actions.service"
import { PlayerController } from "./player.controller"
import { ROLL_SOURCE, secureRollSource } from "./roll-source"

// The player's lobby API: `GET /player/state` and `POST /player/actions`. AuthModule supplies
// AccessTokenGuard; the state, ledger and idempotency services come from PlayerCoreModule.
@Module({
  imports: [AuthModule, PlayerCoreModule, RunsModule],
  controllers: [PlayerController],
  providers: [ActionsService, { provide: ROLL_SOURCE, useValue: secureRollSource }],
})
export class PlayerModule {}
