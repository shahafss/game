// Starts the server and the Vite dev server so a phone on the same Wi-Fi can play the dev build
// (`npm run dev:phone`). The Mac's address changes now and then, so it is looked up on every start
// and handed to both processes through the environment, which wins over `.env.development`,
// `.env.development.local` and `server/.env`. No env file needs editing.
import console from "node:console"
import { spawn } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { createConnection } from "node:net"
import { networkInterfaces } from "node:os"
import { dirname, join, resolve } from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"
import { parseEnv } from "node:util"

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const SERVER_ENV_FILE = join(ROOT_DIR, "server", ".env")
const SERVER_PORT = 3000
const CLIENT_PORT = 5173
// Wi-Fi first: on a Mac en0 is usually Wi-Fi, en1 the second adapter
const PREFERRED_INTERFACES = ["en0", "en1"]

const findLanAddress = () => {
  const interfaces = networkInterfaces()
  const isLanIpv4 = (entry) => entry.family === "IPv4" && !entry.internal
  for (const name of PREFERRED_INTERFACES) {
    const match = (interfaces[name] ?? []).find(isLanIpv4)
    if (match) return match.address
  }
  for (const entries of Object.values(interfaces)) {
    const match = (entries ?? []).find(isLanIpv4)
    if (match) return match.address
  }
  return null
}

const isPortInUse = (port) =>
  new Promise((resolvePort) => {
    const socket = createConnection({ port, host: "127.0.0.1" })
    socket.once("connect", () => {
      socket.destroy()
      resolvePort(true)
    })
    socket.once("error", () => resolvePort(false))
  })

const fail = (message) => {
  console.error(`dev:phone: ${message}`)
  process.exit(1)
}

const lanAddress = findLanAddress()
if (lanAddress === null) fail("no Wi-Fi or network address found. Is the Mac connected?")
if (!existsSync(SERVER_ENV_FILE)) fail("server/.env is missing (see README.md#server)")

for (const port of [SERVER_PORT, CLIENT_PORT]) {
  if (await isPortInUse(port)) {
    fail(`port ${port} is already in use. Stop the running server / npm run dev first`)
  }
}

const serverEnv = parseEnv(readFileSync(SERVER_ENV_FILE, "utf8"))
const phoneOrigin = `http://${lanAddress}:${CLIENT_PORT}`
const allowedOrigins = [...(serverEnv.ALLOWED_ORIGINS ?? "").split(","), phoneOrigin]
  .map((origin) => origin.trim())
  .filter((origin, index, all) => origin.length > 0 && all.indexOf(origin) === index)
  .join(",")

const children = [
  spawn("npm", ["--prefix", "server", "run", "start:dev"], {
    cwd: ROOT_DIR,
    stdio: "inherit",
    env: { ...process.env, ALLOWED_ORIGINS: allowedOrigins },
  }),
  spawn("npx", ["vite"], {
    cwd: ROOT_DIR,
    stdio: "inherit",
    env: { ...process.env, VITE_API_BASE_URL: `http://${lanAddress}:${SERVER_PORT}` },
  }),
]

// Ctrl+C or one process exiting stops the other, so no server is left running in the background
let stopping = false
const stopAll = (exitCode) => {
  if (stopping) return
  stopping = true
  for (const child of children) {
    if (child.exitCode === null) child.kill("SIGINT")
  }
  process.exitCode = exitCode
}
for (const child of children) child.once("exit", (code) => stopAll(code ?? 0))
process.once("SIGINT", () => stopAll(0))
process.once("SIGTERM", () => stopAll(0))

console.log(`\n  On the iPhone (same Wi-Fi), open: ${phoneOrigin}\n`)
