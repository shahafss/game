import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"

// Contract test for the CI configuration. The single source for names, commands, triggers and
// time limits is specs/002-ci-merge-gates/contracts/ci-checks.md. Change both together.

// Vitest runs from the repository root (import.meta.url is not a file URL under happy-dom).
const REPO_ROOT = process.cwd()

interface WorkflowStep {
  name?: string
  if?: string
  "continue-on-error"?: unknown
  uses?: string
  run?: string
  env?: Record<string, unknown>
  "working-directory"?: string
  with?: Record<string, unknown>
}

interface MatrixCheck {
  name: string
  command: string
}

interface WorkflowJob {
  name?: string
  "runs-on"?: string
  "timeout-minutes"?: number
  needs?: string[]
  if?: string
  "continue-on-error"?: unknown
  env?: Record<string, unknown>
  services?: Record<
    string,
    { image?: string; env?: Record<string, unknown>; ports?: string[]; options?: string }
  >
  defaults?: { run?: { "working-directory"?: string } }
  strategy?: {
    "fail-fast"?: boolean
    matrix?: { check?: MatrixCheck[]; shard?: number[] }
  }
  steps?: WorkflowStep[]
}

interface Workflow {
  name?: string
  on?: Record<string, unknown>
  permissions?: Record<string, unknown>
  env?: Record<string, unknown>
  concurrency?: { group?: string; "cancel-in-progress"?: boolean }
  jobs?: Record<string, WorkflowJob>
}

function readRepoFile(relativePath: string): string {
  return readFileSync(join(REPO_ROOT, relativePath), "utf-8")
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function loadWorkflow(): { workflow: Workflow; rawText: string } {
  const rawText = readRepoFile(".github/workflows/ci.yml")
  const parsed: unknown = parse(rawText)
  if (!isRecord(parsed)) throw new Error("ci.yml must contain a YAML mapping")
  return { workflow: parsed as Workflow, rawText }
}

function getJob(workflow: Workflow, jobId: string): WorkflowJob {
  const job = workflow.jobs?.[jobId]
  if (!job) throw new Error(`ci.yml has no job "${jobId}"`)
  return job
}

function getSteps(job: WorkflowJob): WorkflowStep[] {
  return job.steps ?? []
}

function indexOfStep(steps: WorkflowStep[], predicate: (step: WorkflowStep) => boolean): number {
  return steps.findIndex(predicate)
}

function usesAction(action: string): (step: WorkflowStep) => boolean {
  return (step) => step.uses === action
}

function runsCommand(command: string): (step: WorkflowStep) => boolean {
  return (step) => step.run?.trim() === command
}

// Arguments passed through to the script (`npm test -- --shard=1/3`) are not part of its name.
function scriptNameOf(command: string): string {
  return command
    .replace(/ -- .*$/, "")
    .replace(/^npm run /, "")
    .replace(/^npm /, "")
}

describe("CI workflow (US1)", () => {
  it("(a) is named CI and triggers on pull requests into dev and master plus manual runs", () => {
    const { workflow } = loadWorkflow()

    expect(workflow.name).toBe("CI")
    expect(Object.keys(workflow.on ?? {}).sort()).toEqual(["pull_request", "workflow_dispatch"])

    const pullRequest = workflow.on?.pull_request
    if (!isRecord(pullRequest)) throw new Error("pull_request trigger must be a mapping")
    expect(pullRequest.branches).toEqual(["dev", "master"])
    expect(pullRequest).not.toHaveProperty("types")
  })

  it("(b) is read-only, cancels superseded runs and uses no secrets", () => {
    const { workflow, rawText } = loadWorkflow()

    expect(workflow.permissions).toEqual({ contents: "read" })
    expect(workflow.concurrency?.group).toBe(
      "ci-${{ github.event.pull_request.number || github.ref }}"
    )
    expect(workflow.concurrency?.["cancel-in-progress"]).toBe(true)
    expect(rawText).not.toContain("secrets.")
  })

  it("(c) defines the checks job as a matrix of the five static checks", () => {
    const { workflow } = loadWorkflow()
    const checks = getJob(workflow, "checks")

    expect(checks["runs-on"]).toBe("ubuntu-latest")
    expect(checks["timeout-minutes"]).toBe(10)
    expect(checks.name).toBe("${{ matrix.check.name }}")
    expect(checks.strategy?.["fail-fast"]).toBe(false)
    expect(String(checks.env?.CYPRESS_INSTALL_BINARY)).toBe("0")
    expect(checks.strategy?.matrix?.check).toEqual([
      { name: "lint", command: "npm run lint" },
      { name: "build", command: "npm run build" },
      { name: "unit-tests", command: "npm test" },
      { name: "typecheck-tests", command: "npm run typecheck:tests" },
      { name: "typecheck-cypress", command: "npm run typecheck:cypress" },
    ])
  })

  it("(c2) defines the server-checks job as a matrix of the five server checks (feature 006)", () => {
    const { workflow } = loadWorkflow()
    const serverChecks = getJob(workflow, "server-checks")

    expect(serverChecks["runs-on"]).toBe("ubuntu-latest")
    expect(serverChecks["timeout-minutes"]).toBe(10)
    expect(serverChecks.name).toBe("${{ matrix.check.name }}")
    expect(serverChecks.strategy?.["fail-fast"]).toBe(false)
    expect(serverChecks.defaults?.run?.["working-directory"]).toBe("server")
    expect(serverChecks.strategy?.matrix?.check).toEqual([
      { name: "server-lint", command: "npm run lint" },
      { name: "server-build", command: "npm run build" },
      { name: "server-test (1/3)", command: "npm test -- --shard=1/3" },
      { name: "server-test (2/3)", command: "npm test -- --shard=2/3" },
      { name: "server-test (3/3)", command: "npm test -- --shard=3/3" },
      { name: "server-typecheck", command: "npm run typecheck" },
      { name: "server-test-pg", command: "npm run test:pg" },
    ])
  })

  it("(d) defines the e2e job with a Cypress cache, verify step and failure screenshots", () => {
    const { workflow } = loadWorkflow()
    const e2e = getJob(workflow, "e2e")
    const steps = getSteps(e2e)

    expect(e2e["runs-on"]).toBe("ubuntu-latest")
    expect(e2e["timeout-minutes"]).toBe(15)

    const setupNodeIndex = indexOfStep(steps, usesAction("actions/setup-node@v7"))
    const cacheIndex = indexOfStep(steps, usesAction("actions/cache@v6"))
    const installIndex = indexOfStep(steps, runsCommand("npm ci"))
    expect(cacheIndex).toBeGreaterThan(setupNodeIndex)
    expect(cacheIndex).toBeLessThan(installIndex)

    const cacheStep = steps[cacheIndex]
    expect(String(cacheStep.with?.path)).toContain("~/.cache/Cypress")
    expect(String(cacheStep.with?.key)).toContain("runner.os")
    expect(String(cacheStep.with?.key)).toContain("hashFiles('package-lock.json')")

    const verifyIndex = indexOfStep(steps, runsCommand("npx cypress verify"))
    const suiteIndex = indexOfStep(steps, runsCommand("npm run test:e2e:ci"))
    expect(verifyIndex).toBeGreaterThan(-1)
    expect(suiteIndex).toBeGreaterThan(verifyIndex)

    // The upload must come after the suite, or it would never run after a failed suite.
    const uploadIndex = indexOfStep(steps, usesAction("actions/upload-artifact@v7"))
    expect(uploadIndex).toBeGreaterThan(suiteIndex)
    const uploadStep = steps[uploadIndex]
    expect(uploadStep.if).toBe("failure()")
    // One artifact per shard: artifact names must be unique within a run.
    expect(uploadStep.with?.name).toBe("cypress-screenshots-${{ matrix.shard }}")
    expect(uploadStep.with?.path).toBe("cypress/screenshots")
    expect(uploadStep.with?.["retention-days"]).toBe(7)
    expect(uploadStep.with?.["if-no-files-found"]).toBe("ignore")
  })

  it("(d1) splits the e2e suite across parallel shards with cypress-split", () => {
    const { workflow } = loadWorkflow()
    const e2e = getJob(workflow, "e2e")
    const steps = getSteps(e2e)

    expect(e2e.name).toBe("e2e (${{ matrix.shard }}/${{ strategy.job-total }})")
    expect(e2e.strategy?.["fail-fast"]).toBe(false)
    expect(e2e.strategy?.matrix?.shard).toEqual([1, 2, 3, 4])

    const suiteStep = steps[indexOfStep(steps, runsCommand("npm run test:e2e:ci"))]
    expect(String(suiteStep.env?.SPLIT)).toBe("${{ strategy.job-total }}")
    expect(String(suiteStep.env?.SPLIT_INDEX)).toBe("${{ strategy.job-index }}")

    // Without the plugin the SPLIT variables do nothing and every shard runs the whole suite.
    const cypressConfig = readRepoFile("cypress.config.ts")
    expect(cypressConfig).toContain('import cypressSplit from "cypress-split"')
    expect(cypressConfig).toContain("cypressSplit(on, config)")
  })

  it("(d2) runs the e2e suite against a real server on Postgres 17 (feature 007, R14)", () => {
    const { workflow } = loadWorkflow()
    const e2e = getJob(workflow, "e2e")
    const steps = getSteps(e2e)

    expect(e2e.services?.postgres?.image).toBe("postgres:17-alpine")
    expect(e2e.services?.postgres?.ports).toEqual(["5432:5432"])
    expect(e2e.services?.postgres?.options).toContain("--health-cmd")

    const serverInstallIndex = indexOfStep(steps, runsCommand("npm --prefix server ci"))
    const serverBuildIndex = indexOfStep(steps, runsCommand("npm --prefix server run build"))
    const startIndex = indexOfStep(steps, (step) => /node dist\/main\.js/.test(step.run ?? ""))
    const waitIndex = indexOfStep(steps, (step) => /\/health/.test(step.run ?? ""))
    const suiteIndex = indexOfStep(steps, runsCommand("npm run test:e2e:ci"))
    const rootInstallIndex = indexOfStep(steps, runsCommand("npm ci"))

    expect(serverInstallIndex, "server npm ci").toBeGreaterThan(rootInstallIndex)
    expect(serverBuildIndex, "server build after install").toBeGreaterThan(serverInstallIndex)
    expect(startIndex, "server start after build").toBeGreaterThan(serverBuildIndex)
    expect(waitIndex, "health wait after start").toBeGreaterThan(startIndex)
    expect(suiteIndex, "suite after health wait").toBeGreaterThan(waitIndex)

    const startStep = steps[startIndex]
    expect(startStep["working-directory"]).toBe("server")
    expect(startStep.run).toContain("openssl rand -hex 32")
    expect(startStep.run).toMatch(/node dist\/main\.js[^\n]*&\s*$/m)
    const startEnv = startStep.env ?? {}
    expect(String(startEnv.DATABASE_URL)).toContain("@localhost:5432/")
    expect(String(startEnv.ALLOWED_ORIGINS)).toBe("http://localhost:5173")
    expect(String(startEnv.PUBLIC_BASE_URL)).toBe("http://localhost:5173")
    expect(String(startEnv.DEV_TOOLS)).toBe("1")
    expect(String(startEnv.RATE_LIMIT_PROFILE)).toBe("test")
    expect(String(startEnv.NODE_ENV)).toBe("test")
    expect(String(startEnv.PORT)).toBe("3000")

    // The secret is made in the job, never committed.
    expect(startEnv).not.toHaveProperty("JWT_ACCESS_SECRET")
    expect(e2e.env ?? {}).not.toHaveProperty("JWT_ACCESS_SECRET")
    expect(workflow.env ?? {}).not.toHaveProperty("JWT_ACCESS_SECRET")
    expect(startStep.run).toContain('echo "::add-mask::$JWT_ACCESS_SECRET"')
    expect(startStep.run).toMatch(/\$!/)
    expect(startStep.run).toContain("server.pid")

    const cypressVerifyIndex = indexOfStep(steps, runsCommand("npx cypress verify"))
    expect(serverInstallIndex, "server install after cypress verify").toBeGreaterThan(cypressVerifyIndex)

    const waitRun = steps[waitIndex].run ?? ""
    expect(waitRun).toContain("60")
    expect(waitRun).toContain("curl -fsS --max-time 2")
    expect(waitRun).toContain("kill -0")
    expect(waitRun).toContain("server.pid")
    expect(waitRun).toContain("server.log")

    const setupNode = steps.find(usesAction("actions/setup-node@v7"))
    const cachePaths = String(setupNode?.with?.["cache-dependency-path"] ?? "").split(/\s+/)
    expect(cachePaths).toEqual(expect.arrayContaining(["package-lock.json", "server/package-lock.json"]))

    // The server log is printed after a failed suite.
    const logIndex = indexOfStep(
      steps,
      (step) => step.if === "failure()" && /cat /.test(step.run ?? "")
    )
    expect(logIndex, "server log step").toBeGreaterThan(suiteIndex)
  })

  it("(e) checks out, sets up Node from .nvmrc with the npm cache, then installs in every job", () => {
    const { workflow } = loadWorkflow()

    for (const jobId of ["checks", "e2e", "server-checks"]) {
      const steps = getSteps(getJob(workflow, jobId))
      const checkoutIndex = indexOfStep(steps, usesAction("actions/checkout@v7"))
      const setupNodeIndex = indexOfStep(steps, usesAction("actions/setup-node@v7"))
      const installIndex = indexOfStep(steps, runsCommand("npm ci"))

      expect(checkoutIndex, `${jobId}: checkout step`).toBeGreaterThan(-1)
      expect(setupNodeIndex, `${jobId}: setup-node after checkout`).toBeGreaterThan(checkoutIndex)
      expect(installIndex, `${jobId}: npm ci after setup-node`).toBeGreaterThan(setupNodeIndex)

      const setupNode = steps[setupNodeIndex]
      expect(setupNode.with?.["node-version-file"]).toBe(".nvmrc")
      expect(setupNode.with?.cache).toBe("npm")
      if (jobId === "server-checks") {
        expect(setupNode.with?.["cache-dependency-path"]).toBe("server/package-lock.json")
      }
    }

    for (const jobId of ["checks", "server-checks"]) {
      const jobSteps = getSteps(getJob(workflow, jobId))
      expect(jobSteps[jobSteps.length - 1].run?.trim()).toBe("${{ matrix.check.command }}")
    }
  })

  it("(f) runs only commands that exist as scripts in package.json", () => {
    const { workflow } = loadWorkflow()
    const packageJson: unknown = JSON.parse(readRepoFile("package.json"))
    if (!isRecord(packageJson) || !isRecord(packageJson.scripts)) {
      throw new Error("package.json must have a scripts object")
    }
    const scriptNames = Object.keys(packageJson.scripts)

    const matrixCommands = (getJob(workflow, "checks").strategy?.matrix?.check ?? []).map(
      (check) => check.command
    )
    const commands = [...matrixCommands, "npm run test:e2e:ci"]
    expect(matrixCommands.length).toBeGreaterThan(0)

    const e2eCommands = getSteps(getJob(workflow, "e2e")).map((step) => step.run?.trim())
    expect(e2eCommands).toContain("npm run test:e2e:ci")

    for (const command of commands) {
      expect(scriptNames, `script for "${command}"`).toContain(scriptNameOf(command))
    }
  })

  it("(f2) maps every server-checks command to a server script and adds verify:server (feature 006)", () => {
    const { workflow } = loadWorkflow()
    const serverPackageJson: unknown = JSON.parse(readRepoFile("server/package.json"))
    const rootPackageJson: unknown = JSON.parse(readRepoFile("package.json"))
    if (!isRecord(serverPackageJson) || !isRecord(serverPackageJson.scripts)) {
      throw new Error("server/package.json must have a scripts object")
    }
    if (!isRecord(rootPackageJson) || !isRecord(rootPackageJson.scripts)) {
      throw new Error("package.json must have a scripts object")
    }
    const serverScriptNames = Object.keys(serverPackageJson.scripts)

    const serverCommands = (getJob(workflow, "server-checks").strategy?.matrix?.check ?? []).map(
      (check) => check.command
    )
    expect(serverCommands.length).toBeGreaterThan(0)
    for (const command of serverCommands) {
      expect(serverScriptNames, `server script for "${command}"`).toContain(scriptNameOf(command))
    }

    expect(rootPackageJson.scripts["verify:server"]).toBe("npm --prefix server run verify")
  })

  it("(g) pins the Node.js major version in .nvmrc", () => {
    expect(readRepoFile(".nvmrc").trim()).toBe("22")
  })
})

function readReadmeSection(): string {
  const readme = readRepoFile("README.md")
  const headingIndex = readme.indexOf("## Continuous integration")
  if (headingIndex === -1) return ""
  const afterHeading = readme.slice(headingIndex + "## Continuous integration".length)
  const nextHeadingIndex = afterHeading.search(/^## /m)
  return nextHeadingIndex === -1 ? afterHeading : afterHeading.slice(0, nextHeadingIndex)
}

describe("Overall result and documentation (US2)", () => {
  it("(a) defines the ci-ok job that fails unless every check succeeded", () => {
    const { workflow } = loadWorkflow()
    const overall = getJob(workflow, "ci-ok")

    expect(overall["runs-on"]).toBe("ubuntu-latest")
    expect(overall["timeout-minutes"]).toBe(5)
    expect(overall.needs).toEqual(["checks", "e2e", "server-checks"])
    expect(overall.if?.replace(/^\$\{\{\s*|\s*\}\}$/g, "")).toBe("always()")

    const failingStep = getSteps(overall).find((step) => step.run?.trim() === "exit 1")
    expect(failingStep, "ci-ok: step that runs exit 1").toBeDefined()
    const condition = (failingStep?.if ?? "")
      .replace(/^\$\{\{\s*|\s*\}\}$/g, "")
      .replace(/\s+/g, " ")
      .trim()
    expect(condition).toBe(
      "contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled') || contains(needs.*.result, 'skipped')"
    )

    // continue-on-error would make ci-ok green whatever the checks did.
    expect(overall).not.toHaveProperty("continue-on-error")
    for (const step of getSteps(overall)) {
      expect(step).not.toHaveProperty("continue-on-error")
    }
  })

  it("(b) defines exactly the jobs checks, ci-ok, e2e and server-checks", () => {
    const { workflow } = loadWorkflow()

    expect(Object.keys(workflow.jobs ?? {}).sort()).toEqual([
      "checks",
      "ci-ok",
      "e2e",
      "server-checks",
    ])
  })

  it("(c) documents the merge gate in the README", () => {
    const section = readReadmeSection()
    expect(section, "README.md has a '## Continuous integration' section").not.toBe("")

    const checkNames = [
      "lint",
      "build",
      "unit-tests",
      "typecheck-tests",
      "typecheck-cypress",
      "e2e",
      "server-lint",
      "server-build",
      "server-test",
      "server-typecheck",
      "server-test-pg",
      "server-checks",
      "ci-ok",
    ]
    for (const checkName of checkNames) {
      expect(section, `check name \`${checkName}\``).toContain(`\`${checkName}\``)
    }

    const localCommands = [
      "npm run lint",
      "npm run build",
      "npm test",
      "npm run typecheck:tests",
      "npm run typecheck:cypress",
      "npm run test:e2e:ci",
      "npm run verify:server",
    ]
    for (const command of localCommands) {
      expect(section, `local command "${command}"`).toContain(command)
    }

    expect(section).toContain("cypress-screenshots")
    expect(section).toContain("Re-run")
    expect(section).toContain("Require status checks to pass")
  })

  it("(d) points the developer guide at the gate and the two type-check scripts", () => {
    const guide = readRepoFile("CLAUDE.md")

    expect(guide).toContain("npm run typecheck:tests")
    expect(guide).toContain("npm run typecheck:cypress")
    expect(guide).toContain("README.md#continuous-integration")
  })
})

describe("Netlify build configuration (US3)", () => {
  // .nvmrc being 22 is covered by the US1 block (g).
  it("(a) sets the production build command and publish folder", () => {
    const netlifyConfig = readRepoFile("netlify.toml")

    // Both keys must sit in the [build] table, not in a later table.
    const buildHeader = netlifyConfig.match(/^\s*\[build\]\s*$/m)
    expect(buildHeader, "netlify.toml has a [build] table").not.toBeNull()
    const headerEnd = (buildHeader?.index ?? 0) + (buildHeader?.[0].length ?? 0)
    const afterHeader = netlifyConfig.slice(headerEnd)
    const nextHeaderIndex = afterHeader.search(/^\s*\[/m)
    const buildTable = nextHeaderIndex === -1 ? afterHeader : afterHeader.slice(0, nextHeaderIndex)

    expect(buildTable).toMatch(/^\s*command\s*=\s*"npm run build"\s*$/m)
    expect(buildTable).toMatch(/^\s*publish\s*=\s*"dist"\s*$/m)
  })

  it("(b) leaves the Node.js version, redirects and deploy contexts to other places", () => {
    const netlifyConfig = readRepoFile("netlify.toml")

    expect(netlifyConfig).not.toContain("NODE_VERSION")
    expect(netlifyConfig).not.toContain("[[redirects]]")
    expect(netlifyConfig).not.toContain("[context.")
  })
})
