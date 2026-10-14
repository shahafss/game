/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the game server; empty or unset disables the account features. */
  readonly VITE_API_BASE_URL?: string
}
