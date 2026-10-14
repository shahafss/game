import { Controller, Get, Req } from "@nestjs/common"
import type { Request } from "express"

@Controller("health")
export class HealthController {
  @Get()
  check(): { status: "ok" } {
    return { status: "ok" }
  }

  // Used once after a deploy to check TRUST_PROXY: it only echoes the caller's own address.
  @Get("ip")
  clientIp(@Req() request: Request): { ip: string | undefined } {
    return { ip: request.ip }
  }
}
