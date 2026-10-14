import { Global, Module } from "@nestjs/common"

export const CLOCK = Symbol("CLOCK")

/** Every service reads time from here, so tests can move it without fake timers. */
export type Clock = () => Date

@Global()
@Module({
  providers: [{ provide: CLOCK, useValue: (): Date => new Date() }],
  exports: [CLOCK],
})
export class ClockModule {}
