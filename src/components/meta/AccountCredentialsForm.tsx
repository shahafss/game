import { computed, defineComponent, onMounted, onUnmounted, ref } from "vue"
import type { PropType } from "vue"
import { AuthError } from "@/components/meta/AuthError"
import {
  fieldErrorStyle,
  formStyle,
  inputStyle,
  labelStyle,
  linkButtonStyle,
  submitStyle,
} from "@/components/meta/authFormStyles"
import { ForgotPasswordForm } from "@/components/meta/ForgotPasswordForm"
import { emailFieldMessage, passwordFieldMessage } from "@/data/authMessages"
import { validateCredentials } from "@/data/authValidation"
import type { CredentialErrors } from "@/data/authValidation"
import type { AuthErrorKind } from "@/types/auth"

export type CredentialsFormMode = "upgrade" | "signin" | "register"

const SUBMIT_LABELS: Record<CredentialsFormMode, string> = {
  upgrade: "Add email",
  signin: "Sign in",
  register: "Create account",
}

const BUSY_LABELS: Record<CredentialsFormMode, string> = {
  upgrade: "Adding email…",
  signin: "Signing in…",
  register: "Creating account…",
}

const isOnline = (): boolean => typeof navigator === "undefined" || navigator.onLine !== false

/**
 * Email + password form for upgrade, sign-in and registration. It never calls useAuth: the parent
 * owns the action (`onSubmit`) and passes down `busy` and the last action error (`errorKind`).
 * The one exception is the "Forgot password?" sub-form (sign-in mode only), which owns its action.
 */
export const AccountCredentialsForm = defineComponent({
  name: "AccountCredentialsForm",
  props: {
    mode: { type: String as PropType<CredentialsFormMode>, required: true },
    onSubmit: {
      type: Function as PropType<(email: string, password: string) => Promise<boolean>>,
      required: true,
    },
    onSwitchToSignIn: { type: Function as PropType<() => void>, required: true },
    busy: { type: Boolean, default: false },
    errorKind: { type: String as PropType<AuthErrorKind | null>, default: null },
  },
  setup(props) {
    const email = ref("")
    const password = ref("")
    const fieldErrors = ref<CredentialErrors>({})
    const online = ref(isOnline())
    const pending = ref(false)
    const forgotOpen = ref(false)

    const updateOnline = (): void => {
      online.value = isOnline()
    }
    onMounted(() => {
      window.addEventListener("online", updateOnline)
      window.addEventListener("offline", updateOnline)
    })
    onUnmounted(() => {
      window.removeEventListener("online", updateOnline)
      window.removeEventListener("offline", updateOnline)
    })

    // An action error wins; otherwise a form opened offline says so right away (spec US3 AS4).
    const shownError = computed<AuthErrorKind | null>(
      () => props.errorKind ?? (online.value ? null : "offline")
    )
    const isBusy = computed(() => props.busy || pending.value)
    const canSwitchToSignIn = computed(
      () => props.mode !== "signin" && props.errorKind === "EMAIL_TAKEN"
    )

    const handleSubmit = async (): Promise<void> => {
      if (isBusy.value) return
      // FR-013: check locally first; an invalid form sends nothing.
      const errors = validateCredentials(email.value, password.value)
      fieldErrors.value = errors
      if (errors.email || errors.password) return
      pending.value = true
      try {
        await props.onSubmit(email.value, password.value)
      } finally {
        pending.value = false
      }
    }

    return () =>
      forgotOpen.value ? (
        <ForgotPasswordForm
          initialEmail={email.value}
          onBack={() => {
            forgotOpen.value = false
          }}
        />
      ) : (
        <form
          class={formStyle}
          novalidate
          onSubmit={(event: Event) => {
            event.preventDefault()
            void handleSubmit()
          }}
        >
          <AuthError kind={shownError.value} />
          {canSwitchToSignIn.value && (
            <button
              type="button"
              class={linkButtonStyle}
              onClick={props.onSwitchToSignIn}
              data-testid="auth-switch-signin"
            >
              Sign in instead
            </button>
          )}
          <label class={labelStyle}>
            Email
            <input
              class={inputStyle}
              type="email"
              autocomplete="email"
              autocapitalize="none"
              value={email.value}
              onInput={(event: Event) => {
                email.value = (event.target as HTMLInputElement).value
              }}
              data-testid="auth-email"
            />
          </label>
          {fieldErrors.value.email && (
            <p class={fieldErrorStyle} data-testid="auth-field-error-email">
              {emailFieldMessage(fieldErrors.value.email)}
            </p>
          )}
          <label class={labelStyle}>
            Password
            <input
              class={inputStyle}
              type="password"
              autocomplete={props.mode === "signin" ? "current-password" : "new-password"}
              value={password.value}
              onInput={(event: Event) => {
                password.value = (event.target as HTMLInputElement).value
              }}
              data-testid="auth-password"
            />
          </label>
          {fieldErrors.value.password && (
            <p class={fieldErrorStyle} data-testid="auth-field-error-password">
              {passwordFieldMessage(fieldErrors.value.password)}
            </p>
          )}
          {props.mode === "signin" && (
            <button
              type="button"
              class={linkButtonStyle}
              onClick={() => {
                forgotOpen.value = true
              }}
              data-testid="auth-forgot"
            >
              Forgot password?
            </button>
          )}
          <button
            type="submit"
            class={submitStyle}
            disabled={isBusy.value}
            onClick={(event: Event) => {
              // A click on the submit button runs the same path as the form's submit event.
              event.preventDefault()
              void handleSubmit()
            }}
            data-testid="auth-submit"
          >
            {isBusy.value ? BUSY_LABELS[props.mode] : SUBMIT_LABELS[props.mode]}
          </button>
        </form>
      )
  },
})
