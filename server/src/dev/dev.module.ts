import { Module } from "@nestjs/common"
import { AuthModule } from "../auth/auth.module"
import { PlayerCoreModule } from "../player-core/player-core.module"
import { DevController } from "./dev.controller"
import { DevService } from "./dev.service"

// The development tools (research R13). Added to the app only by `AppModule.forRoot` when the dev
// tools flag is on, so in production none of these routes exist.
@Module({
  imports: [AuthModule, PlayerCoreModule],
  controllers: [DevController],
  providers: [DevService],
})
export class DevModule {}
