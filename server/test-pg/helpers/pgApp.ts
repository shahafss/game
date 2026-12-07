import { randomUUID } from "node:crypto"
import type { INestApplication } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { PostgreSqlContainer } from "@testcontainers/postgresql"
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql"
import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { Pool } from "pg"
import request from "supertest"
import { AppModule } from "../../src/app.module"
import { AccessTokensService } from "../../src/auth/access-tokens.service"
import { PASSWORD_HASHER } from "../../src/auth/password"
import type { PasswordHasher } from "../../src/auth/password"
import { SessionsService } from "../../src/auth/sessions.service"
import { ACCOUNT_LIMITS } from "../../src/common/account-throttler.guard"
import type { AccountLimits } from "../../src/common/account-throttler.guard"
import { configureApp } from "../../src/configure-app"
import { CONFIG } from "../../src/config/config"
import type { AppConfig } from "../../src/config/config"
import { DB } from "../../src/db/db.module"
import type { Database } from "../../src/db/db.module"
import { migrationsConfig } from "../../src/db/migrate"
import * as schema from "../../src/db/schema"
import { EMAIL_SENDER, InMemoryEmailSender } from "../../src/email/email-sender"
import {
  DEFAULT_STARTER_WEAPONS,
  PlayerStateService,
  STARTER_WEAPONS,
} from "../../src/player-core/player-state.service"
import { fakeHasher } from "../../test/helpers/fakeHasher"
import type { AccountKind } from "@/types/api"

// Matches the Postgres 17 used in the quickstart. TEST_PG_IMAGE overrides it, for example to use an
// image that is already pulled when the registry is unreachable.
const POSTGRES_IMAGE = process.env.TEST_PG_IMAGE ?? "postgres:17-alpine"
// Size of the test's own pool (migrations and open lock-holding transactions). The application
// has a separate pool from DbModule, so the services run on other connections (research R4).
const TEST_POOL_SIZE = 4

/** A caller signed in with a real access token (see `PgApp.createSession`). */
export interface PgSession {
  accountId: string
  sessionId: string
  accessToken: string
  refreshToken: string
}

export interface PgApp {
  app: INestApplication
  http: ReturnType<typeof request.agent>
  /** The application's own database handle (its pool has several connections). */
  db: Database
  /** A separate pool for the test itself, for example to hold a row lock in an open transaction. */
  pool: Pool
  /**
   * Inserts an account with its starting player state and a session through the services and
   * returns a signed-in caller (the same as `createTestApp().createSession`).
   */
  createSession: (kind: AccountKind, options?: { id?: string }) => Promise<PgSession>
  close: () => Promise<void>
}

export interface PgAppOptions {
  /** Replaces the password hasher; defaults to the cheap fakeHasher. */
  hasher?: PasswordHasher
  /**
   * Replaces the per-account request limits (an `AccountLimits` provider). For a spec that sends
   * thousands of requests from one account; the production limits are never weakened.
   */
  accountLimits?: AccountLimits
  /** Merged over the test config (for example `adminAccountIds`). */
  config?: Partial<AppConfig>
  /**
   * New accounts get the real starter weapons. Off by default, so most specs start from an empty
   * inventory (the same as `createTestApp`).
   */
  starterWeapons?: boolean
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
  // pool.end() resolves before its sockets have closed, so stopping the container right after
  // close() can still reach an ending client ("terminating connection due to administrator
  // command"). The pool re-emits that as "error"; without a listener it is an uncaught exception.
  pool.on("error", () => {})
  await migrate(drizzle(pool, { schema }), migrationsConfig)

  const config: AppConfig = {
    nodeEnv: "test",
    port: 3000,
    databaseUrl,
    publicBaseUrl: "http://localhost:3000",
    allowedOrigins: ["http://localhost:5173"],
    jwtAccessSecret: "test-secret-test-secret-test-secret-test-secret-",
    trustProxy: 1,
    rateLimitProfile: "default",
    devTools: false,
    adminAccountIds: [],
    // Not read here: the STARTER_WEAPONS provider is overridden by the `starterWeapons` option.
    starterWeapons: true,
    email: { mode: "console", resendApiKey: null, from: null },
    ...options.config,
  }
  const builder = Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
    .overrideProvider(CONFIG)
    .useValue(config)
    .overrideProvider(PASSWORD_HASHER)
    .useValue(options.hasher ?? fakeHasher)
    .overrideProvider(EMAIL_SENDER)
    .useValue(new InMemoryEmailSender())
    .overrideProvider(STARTER_WEAPONS)
    .useValue(options.starterWeapons ? DEFAULT_STARTER_WEAPONS : {})
  if (options.accountLimits)
    builder.overrideProvider(ACCOUNT_LIMITS).useValue(options.accountLimits)
  const moduleRef = await builder.compile()

  const app = moduleRef.createNestApplication()
  // The same validation pipe, error filter and CORS rules as main.ts.
  configureApp(app)
  await app.init()
  // Specs send several requests at once, each adding a listener to the shared server.
  app.getHttpServer().setMaxListeners(0)

  const db = app.get<Database>(DB)
  const sessionsService = app.get(SessionsService)
  const accessTokens = app.get(AccessTokensService)
  const playerState = app.get(PlayerStateService)
  let accountCounter = 0
  const createSession = async (
    kind: AccountKind,
    sessionOptions: { id?: string } = {}
  ): Promise<PgSession> => {
    accountCounter += 1
    const idColumn = sessionOptions.id ? { id: sessionOptions.id } : {}
    const [account] = await db
      .insert(schema.accounts)
      .values(
        kind === "guest"
          ? { ...idColumn, kind, createdAt: new Date() }
          : {
              ...idColumn,
              kind,
              email: `pg-player-${randomUUID()}-${accountCounter}@mail.com`,
              passwordHash: await fakeHasher.hash("password1"),
              createdAt: new Date(),
            }
      )
      .returning({ id: schema.accounts.id })
    await db.transaction((tx) => playerState.createInitial(tx, account.id))
    const { sessionId, refreshToken } = await sessionsService.create(account.id, kind)
    const { token } = accessTokens.issue({ accountId: account.id, sessionId, kind })
    return { accountId: account.id, sessionId, accessToken: token, refreshToken }
  }

  return {
    app,
    http: request.agent(app.getHttpServer()),
    db,
    pool,
    createSession,
    // Closing the app ends the application's own pool (DbModule.onApplicationShutdown).
    close: async () => {
      await app.close()
      await pool.end()
    },
  }
}
