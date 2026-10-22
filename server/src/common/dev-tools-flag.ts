import { Global, Module } from "@nestjs/common"
import type { DynamicModule } from "@nestjs/common"
import type { AppConfig } from "../config/config"

/**
 * Whether the development tools are on (research R13): dev runs and, from T052, the `/dev/*`
 * module. Tests replace the provider (`overrideProvider(DEV_TOOLS_FLAG)`).
 */
export const DEV_TOOLS_FLAG = Symbol("DEV_TOOLS_FLAG")
export type DevToolsFlag = boolean

/** True only for `NODE_ENV` development or test with `DEV_TOOLS=1`; unset counts as production. */
export const devToolsEnabled = (config: Pick<AppConfig, "nodeEnv" | "devTools">): boolean =>
  config.devTools && (config.nodeEnv === "development" || config.nodeEnv === "test")

@Global()
@Module({})
export class DevToolsFlagModule {
  static register(enabled: DevToolsFlag): DynamicModule {
    return {
      module: DevToolsFlagModule,
      providers: [{ provide: DEV_TOOLS_FLAG, useValue: enabled }],
      exports: [DEV_TOOLS_FLAG],
    }
  }
}
