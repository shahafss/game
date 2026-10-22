import { Module } from "@nestjs/common"
import { JwtModule } from "@nestjs/jwt"
import { CONFIG } from "../config/config"
import type { AppConfig } from "../config/config"
import { EmailModule } from "../email/email.module"
import { PlayerCoreModule } from "../player-core/player-core.module"
import { AccessTokenGuard } from "./access-token.guard"
import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
  AccessTokensService,
} from "./access-tokens.service"
import { AuthController } from "./auth.controller"
import { AuthService } from "./auth.service"
import { EmailTokensService } from "./email-tokens.service"
import { LoginLimiter } from "./login-limiter"
import { PagesController } from "./pages.controller"
import { PasswordResetService } from "./password-reset.service"
import { PASSWORD_HASHER, createPasswordHasher } from "./password"
import { RevocationList } from "./revocation-list"
import { SessionsService } from "./sessions.service"

@Module({
  imports: [
    EmailModule,
    PlayerCoreModule,
    JwtModule.registerAsync({
      inject: [CONFIG],
      useFactory: (config: AppConfig) => ({
        secret: config.jwtAccessSecret,
        signOptions: {
          algorithm: "HS256",
          issuer: ACCESS_TOKEN_ISSUER,
          audience: ACCESS_TOKEN_AUDIENCE,
        },
        verifyOptions: {
          algorithms: ["HS256"],
          issuer: ACCESS_TOKEN_ISSUER,
          audience: ACCESS_TOKEN_AUDIENCE,
        },
      }),
    }),
  ],
  controllers: [AuthController, PagesController],
  providers: [
    AccessTokensService,
    AccessTokenGuard,
    AuthService,
    EmailTokensService,
    LoginLimiter,
    PasswordResetService,
    { provide: PASSWORD_HASHER, useFactory: createPasswordHasher },
    RevocationList,
    SessionsService,
  ],
  exports: [
    AccessTokensService,
    AccessTokenGuard,
    AuthService,
    EmailTokensService,
    LoginLimiter,
    PASSWORD_HASHER,
    RevocationList,
    SessionsService,
  ],
})
export class AuthModule {}
