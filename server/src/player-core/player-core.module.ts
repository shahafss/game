import { Module } from "@nestjs/common"
import { CONFIG } from "../config/config"
import type { AppConfig } from "../config/config"
import { IdempotencyService } from "../player/idempotency.service"
import { LedgerService } from "./ledger.service"
import { DEFAULT_STARTER_WEAPONS, PlayerStateService, STARTER_WEAPONS } from "./player-state.service"

// The player's server-owned state services. It depends on nothing but the database and the clock
// (both global), so AuthModule (which creates the starting state) and the player and run
// controllers (which use AccessTokenGuard) can both import it without a module cycle (research
// R4).
@Module({
  providers: [
    LedgerService,
    IdempotencyService,
    PlayerStateService,
    // `STARTER_WEAPONS=0` (development and test only) gives new accounts no starter weapons.
    {
      provide: STARTER_WEAPONS,
      useFactory: (config: AppConfig) => (config.starterWeapons ? DEFAULT_STARTER_WEAPONS : {}),
      inject: [CONFIG],
    },
  ],
  exports: [LedgerService, IdempotencyService, PlayerStateService],
})
export class PlayerCoreModule {}
