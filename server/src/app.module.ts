import { Module } from "@nestjs/common"
import type { DynamicModule } from "@nestjs/common"
import { APP_GUARD } from "@nestjs/core"
import { ThrottlerModule } from "@nestjs/throttler"
import { AuthModule } from "./auth/auth.module"
import { AccountLimitsModule } from "./common/account-throttler.guard"
import { ClockModule } from "./common/clock"
import { DevToolsFlagModule, devToolsEnabled } from "./common/dev-tools-flag"
import { ProfileThrottlerGuard } from "./common/profile-throttler.guard"
import type { AppConfig } from "./config/config"
import { ConfigModule } from "./config/config.module"
import { DbModule } from "./db/db.module"
import { DevModule } from "./dev/dev.module"
import { EmailModule } from "./email/email.module"
import { HealthController } from "./health/health.controller"
import { PlayerCoreModule } from "./player-core/player-core.module"
import { PlayerModule } from "./player/player.module"
import { RunsModule } from "./runs/runs.module"

@Module({
  imports: [
    ConfigModule,
    ClockModule,
    AccountLimitsModule,
    DbModule,
    EmailModule,
    AuthModule,
    PlayerCoreModule,
    PlayerModule,
    RunsModule,
    ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 120 }]),
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ProfileThrottlerGuard }],
})
export class AppModule {
  // The module graph depends on the config: the dev tools exist only when `devToolsEnabled`
  // (research R13). main.ts and the test harness each pass the config they run with.
  static forRoot(config: AppConfig): DynamicModule {
    const devTools = devToolsEnabled(config)
    return {
      module: AppModule,
      imports: [DevToolsFlagModule.register(devTools), ...(devTools ? [DevModule] : [])],
    }
  }
}
