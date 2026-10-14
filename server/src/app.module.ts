import { Module } from "@nestjs/common"
import { APP_GUARD } from "@nestjs/core"
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler"
import { AuthModule } from "./auth/auth.module"
import { ClockModule } from "./common/clock"
import { ConfigModule } from "./config/config.module"
import { DbModule } from "./db/db.module"
import { EmailModule } from "./email/email.module"
import { HealthController } from "./health/health.controller"

@Module({
  imports: [
    ConfigModule,
    ClockModule,
    DbModule,
    EmailModule,
    AuthModule,
    ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 120 }]),
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
