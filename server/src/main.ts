import "reflect-metadata"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { NestFactory } from "@nestjs/core"
import { AppModule } from "./app.module"
import { configureApp } from "./configure-app"
import { CONFIG, loadConfig } from "./config/config"
import type { AppConfig } from "./config/config"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import type { NodePgDatabase } from "drizzle-orm/node-postgres"
import { describeError } from "./common/api-error.filter"
import { DB } from "./db/db.module"
import { migrationsConfig } from "./db/migrate"
import type * as schema from "./db/schema"

async function bootstrap(): Promise<void> {
  // Local runs only: on Railway the variables come from the environment.
  const envFile = join(__dirname, "..", ".env")
  if (existsSync(envFile)) process.loadEnvFile(envFile)

  // Fail with a clear message before Nest starts (a Nest startup error would abort the process).
  try {
    loadConfig(process.env)
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Invalid configuration")
    process.exit(1)
  }

  const app = await NestFactory.create(AppModule)
  const config = app.get<AppConfig>(CONFIG)
  await migrate(app.get<NodePgDatabase<typeof schema>>(DB), migrationsConfig)
  configureApp(app)
  app.enableShutdownHooks()
  await app.listen(config.port)
}

// Log only name, code and constraint (Constitution VII), never the driver's message.
bootstrap().catch((error: unknown) => {
  console.error(`Startup failed: ${describeError(error)}`)
  process.exit(1)
})
