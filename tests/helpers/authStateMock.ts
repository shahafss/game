import { ref } from "vue"
import { vi } from "vitest"
import type { AccountDto } from "@/types/api"
import type { AuthAction, AuthErrorKind, AuthStatus } from "@/types/auth"

/**
 * Writable stand-in for the `useAuth` singleton, shared by component specs. A spec installs it
 * with `vi.mock("@/composables/useAuth", async () => (await import("../../helpers/authStateMock")).authModuleMock())`
 * and drives the state through `authMock`.
 */
export const authMock = {
  ready: ref(true),
  status: ref<AuthStatus>("none"),
  account: ref<AccountDto | null>(null),
  hasProgress: ref(true),
  guestReminderSeen: ref(false),
  endedReason: ref<"expired" | "invalid" | "guest" | null>(null),
  busy: ref<AuthAction | null>(null),
  lastError: ref<AuthErrorKind | null>(null),
  available: ref(true),
  accountViewOpen: ref(false),
  upgradeFormRequested: ref(false),
  continueAsGuest: vi.fn(async () => true),
  refreshAccount: vi.fn(async () => true),
  upgrade: vi.fn(async (_email: string, _password: string) => true),
  signIn: vi.fn(async (_email: string, _password: string) => true),
  register: vi.fn(async (_email: string, _password: string) => true),
  requestPasswordReset: vi.fn(async (_email: string) => true),
  resendVerification: vi.fn(async () => true),
  signOut: vi.fn(async () => true),
  deleteAccount: vi.fn(async (_password?: string) => true),
  dismissGuestReminder: vi.fn(async () => {
    authMock.guestReminderSeen.value = true
    return true
  }),
  clearError: vi.fn(() => {
    authMock.lastError.value = null
  }),
  openAccountView: vi.fn((options?: { upgrade?: boolean }) => {
    authMock.upgradeFormRequested.value = options?.upgrade === true
    authMock.accountViewOpen.value = true
  }),
  closeAccountView: vi.fn(() => {
    authMock.upgradeFormRequested.value = false
    authMock.accountViewOpen.value = false
  }),
}

export const resetAuthMock = (): void => {
  authMock.ready.value = true
  authMock.status.value = "none"
  authMock.account.value = null
  authMock.hasProgress.value = true
  authMock.guestReminderSeen.value = false
  authMock.endedReason.value = null
  authMock.available.value = true
  authMock.accountViewOpen.value = false
  authMock.upgradeFormRequested.value = false
  authMock.busy.value = null
  authMock.lastError.value = null
  authMock.continueAsGuest.mockReset()
  authMock.continueAsGuest.mockResolvedValue(true)
  authMock.refreshAccount.mockClear()
  authMock.upgrade.mockReset()
  authMock.upgrade.mockResolvedValue(true)
  authMock.signIn.mockReset()
  authMock.signIn.mockResolvedValue(true)
  authMock.register.mockReset()
  authMock.register.mockResolvedValue(true)
  authMock.requestPasswordReset.mockReset()
  authMock.requestPasswordReset.mockResolvedValue(true)
  authMock.resendVerification.mockReset()
  authMock.resendVerification.mockResolvedValue(true)
  authMock.signOut.mockReset()
  authMock.signOut.mockResolvedValue(true)
  authMock.deleteAccount.mockReset()
  authMock.deleteAccount.mockResolvedValue(true)
  authMock.dismissGuestReminder.mockClear()
  authMock.clearError.mockClear()
  authMock.openAccountView.mockClear()
  authMock.closeAccountView.mockClear()
}

export const authModuleMock = () => ({
  installAuth: () => () => undefined,
  useAuth: () => authMock,
})
