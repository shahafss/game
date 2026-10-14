import { defineComponent } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { messageFor } from "@/data/authMessages"
import type { AuthMessageContext } from "@/data/authMessages"
import { colors, fontSize } from "@/styles/tokens"
import type { AuthErrorKind } from "@/types/auth"

/** The player-facing text of the last failed account action (FR-025); renders nothing without one. */
export const AuthError = defineComponent({
  name: "AuthError",
  props: {
    kind: { type: String as PropType<AuthErrorKind | null>, default: null },
    context: { type: String as PropType<AuthMessageContext>, default: undefined },
  },
  setup(props) {
    return () =>
      props.kind === null ? null : (
        <p class={errorStyle} role="alert" data-testid="auth-error">
          {messageFor(props.kind, props.context)}
        </p>
      )
  },
})

const errorStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.warning,
})
