import { Module } from "@nestjs/common"
import { AuthModule } from "../auth/auth.module"
import { PlayerCoreModule } from "../player-core/player-core.module"
import { AdminController, AdminStatusController } from "./admin.controller"
import { AdminGuard } from "./admin.guard"
import { AdminService } from "./admin.service"

// The admin panel's API (feature 024). AuthModule supplies AccessTokenGuard; the ledger, state
// and idempotency services come from PlayerCoreModule. Always on: the admin list in the config
// decides who gets in, and an empty list means nobody does.
@Module({
  imports: [AuthModule, PlayerCoreModule],
  controllers: [AdminStatusController, AdminController],
  providers: [AdminGuard, AdminService],
})
export class AdminModule {}
