import { Global, Inject, Module } from "@nestjs/common"
import type { OnApplicationShutdown } from "@nestjs/common"
import { drizzle } from "drizzle-orm/node-postgres"
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core"
import { Pool } from "pg"
import { CONFIG } from "../config/config"
import type { AppConfig } from "../config/config"
import * as schema from "./schema"

export const DB = Symbol("DB")
const PG_POOL = Symbol("PG_POOL")

// Compatible with the node-postgres driver (production) and the PGlite driver (tests).
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [CONFIG],
      useFactory: (config: AppConfig): Pool => new Pool({ connectionString: config.databaseUrl }),
    },
    {
      provide: DB,
      inject: [PG_POOL],
      useFactory: (pool: Pool): Database => drizzle(pool, { schema }),
    },
  ],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end()
  }
}
