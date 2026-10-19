import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

// Proves the server's TypeScript `lib` has no DOM (research R1, purity enforcement 2): a
// browser global in the shared copy must fail the server typecheck. The test typechecks a
// temporary fixture with a tsconfig that extends the server's own tsconfig, and expects a
// non-zero exit for a fixture that touches `window`. A control fixture without `window` must
// pass, so a failure can only be caused by the missing DOM types.
// Vitest runs from the server directory (package scripts run there).
const SERVER_DIR = process.cwd()
const TSC_BIN = resolve(SERVER_DIR, "node_modules/typescript/bin/tsc")
const TSC_TIMEOUT_MS = 60_000
const TEST_TIMEOUT_MS = 90_000

interface TscResult {
  exitCode: number
  output: string
}

function runTsc(projectPath: string): TscResult {
  try {
    const output = execFileSync(process.execPath, [TSC_BIN, "--noEmit", "-p", projectPath], {
      cwd: SERVER_DIR,
      encoding: "utf8",
      timeout: TSC_TIMEOUT_MS,
    })
    return { exitCode: 0, output }
  } catch (error) {
    const failure = error as { status?: number; stdout?: string; stderr?: string }
    return {
      exitCode: failure.status ?? 1,
      output: `${failure.stdout ?? ""}${failure.stderr ?? ""}`,
    }
  }
}

describe("server typecheck has no DOM types", () => {
  let tempDir = ""

  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "server-domfree-"))
    writeFileSync(
      join(tempDir, "domFixture.ts"),
      "export const viewportWidth: number = window.innerWidth\n"
    )
    writeFileSync(join(tempDir, "cleanFixture.ts"), "export const answer: number = 42\n")
    for (const name of ["dom", "clean"]) {
      writeFileSync(
        join(tempDir, `tsconfig.${name}.json`),
        JSON.stringify({
          extends: join(SERVER_DIR, "tsconfig.json"),
          compilerOptions: { typeRoots: [join(SERVER_DIR, "node_modules/@types")] },
          include: [],
          files: [join(tempDir, `${name}Fixture.ts`)],
        })
      )
    }
  })

  afterAll(() => {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  })

  it(
    "accepts a fixture without browser globals (control)",
    () => {
      const result = runTsc(join(tempDir, "tsconfig.clean.json"))
      expect(result.output).toBe("")
      expect(result.exitCode).toBe(0)
    },
    TEST_TIMEOUT_MS
  )

  it(
    "rejects a fixture that references window",
    () => {
      const result = runTsc(join(tempDir, "tsconfig.dom.json"))
      expect(result.exitCode).not.toBe(0)
      expect(result.output).toContain("Cannot find name 'window'")
    },
    TEST_TIMEOUT_MS
  )
})
