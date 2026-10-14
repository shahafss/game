import type { INestApplication } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { PostgreSqlContainer } from "@testcontainers/postgresql"
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql"
import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { Pool } from "pg"
import request from "supertest"
import { AppModule } from "../../src/app.module"
import { PASSWORD_HASHER } from "../../src/auth/password"
import type { PasswordHasher } from "../../src/auth/password"
import { CONFIG } from "../../src/config/config"
import type { AppConfig } from "../../src/config/config"
import { DB } from "../../src/db/db.module"
import type { Database } from "../../src/db/db.module"
import { migrationsConfig } from "../../src/db/migrate"
import * as schema from "../../src/db/schema"
import { EMAIL_SENDER, InMemoryEmailSender } from "../../src/email/email-sender"
import { fakeHasher } from "../../test/helpers/fakeHasher"

// Matches the Postgres 17 used in the quickstart. TEST_PG_IMAGE overrides it, for example to use an
// image that is already pulled when the registry is unreachable.
const POSTGRES_IMAGE = process.env.TEST_PG_IMAGE ?? "postgres:17-alpine"
// Size of the test's own pool (migrations and open lock-holding transactions). The application
// has a separate pool from DbModule, so the services run on other connections (research R4).
const TEST_POOL_SIZE = 4

export interface PgApp {
  app: INestApplication
  http: ReturnType<typeof request.agent>
  /** The application's own database handle (its pool has several connections). */
  db: Database
  /** A separate pool for the test itself, for example to hold a row lock in an open transaction. */
  pool: Pool
  close: () => Promise<void>
}

export interface PgAppOptions {
  /** Replaces the password hasher; defaults to the cheap fakeHasher. */
  hasher?: PasswordHasher
}

// One real Postgres container per spec file, with every migration applied by the same migrator
// that main.ts uses. Build the app against it with createPgApp.
export async function startPostgres(): Promise<StartedPostgreSqlContainer> {
  return new PostgreSqlContainer(POSTGRES_IMAGE).start()
}

export async function createPgApp(
  container: StartedPostgreSqlContainer,
  options: PgAppOptions = {}
): Promise<PgApp> {
  const databaseUrl = container.getConnectionUri()
  const pool = new Pool({ connectionString: databaseUrl, max: TEST_POOL_SIZE })
  await migrate(drizzle(pool, { schema }), migrationsConfig)

  const config: AppConfig = {
    nodeEnv: "test",
    port: 3000,
    databaseUrl,
    publicBaseUrl: "http://localhost:3000",
    allowedOrigins: ["http://localhost:5173"],
    jwtAccessSecret: "test-secret-test-secret-test-secret-test-secret-",
    trustProxy: 1,
    email: { mode: "console", resendApiKey: null, from: null },
  }
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CONFIG)
    .useValue(config)
    .overrideProvider(PASSWORD_HASHER)
    .useValue(options.hasher ?? fakeHasher)
    .overrideProvider(EMAIL_SENDER)
    .useValue(new InMemoryEmailSender())
    .compile()

  const app = moduleRef.createNestApplication()
  await app.init()

  return {
    app,
    http: request.agent(app.getHttpServer()),
    db: app.get<Database>(DB),
    pool,
    // Closing the app ends the application's own pool (DbModule.onApplicationShutdown).
    close: async () => {
      await app.close()
      await pool.end()
    },
  }
}
