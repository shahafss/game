import { computed, defineComponent, onMounted, onUnmounted, ref } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { AuthError } from "@/components/meta/AuthError"
import {
  fieldErrorStyle,
  formStyle,
  inputStyle,
  labelStyle,
  linkButtonStyle,
  submitStyle,
} from "@/components/meta/authFormStyles"
import { useAuth } from "@/composables/useAuth"
import { emailFieldMessage } from "@/data/authMessages"
import { validateEmail } from "@/data/authValidation"
import { colors, fontSize } from "@/styles/tokens"
import type { AuthErrorKind } from "@/types/auth"

const SENT_TEXT = "If an account exists for that email, we've sent a reset link."

const isOnline = (): boolean => typeof navigator === "undefined" || navigator.onLine !== false

/**
 * Asks for a password-reset email (FR-016). A successful request always ends with the same
 * neutral text, whether or not the email has an account. A failed request (offline, server
 * unreachable, too many requests) shows the mapped error instead.
 */
export const ForgotPasswordForm = defineComponent({
  name: "ForgotPasswordForm",
  props: {
    initialEmail: { type: String, default: "" },
    onBack: { type: Function as PropType<() => void>, required: true },
  },
  setup(props) {
    const { requestPasswordReset, busy, lastError, clearError } = useAuth()
    const email = ref(props.initialEmail)
    const emailInvalid = ref(false)
    const sent = ref(false)
    const submitted = ref(false)
    const online = ref(isOnline())

    const updateOnline = (): void => {
      online.value = isOnline()
    }
    onMounted(() => {
      clearError()
      window.addEventListener("online", updateOnline)
      window.addEventListener("offline", updateOnline)
    })
    onUnmounted(() => {
      window.removeEventListener("online", updateOnline)
      window.removeEventListener("offline", updateOnline)
    })

    const shownError = computed<AuthErrorKind | null>(() =>
      submitted.value ? lastError.value : online.value ? null : "offline"
    )
    const isBusy = computed(() => busy.value === "reset")

    const handleSubmit = async (): Promise<void> => {
      if (isBusy.value) return
      emailInvalid.value = validateEmail(email.value) !== null
      if (emailInvalid.value) return
      submitted.value = true
      sent.value = await requestPasswordReset(email.value)
    }

    const handleBack = (): void => {
      clearError()
      props.onBack()
    }

    return () => (
      <div class={formStyle} data-testid="forgot-form">
        {sent.value ? (
          <p class={sentStyle} data-testid="forgot-sent">
            {SENT_TEXT}
          </p>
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
            {emailInvalid.value && (
              <p class={fieldErrorStyle} data-testid="auth-field-error-email">
                {emailFieldMessage("invalid")}
              </p>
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
              {isBusy.value ? "Sending…" : "Send reset link"}
            </button>
          </form>
        )}
        <button
          type="button"
          class={linkButtonStyle}
          onClick={handleBack}
          data-testid="forgot-back"
        >
          Back to sign in
        </button>
      </div>
    )
  },
})

const sentStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.parchment,
})
