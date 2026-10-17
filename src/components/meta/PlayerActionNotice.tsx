import { defineComponent } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { usePlayerActions } from "@/composables/usePlayerActions"
import type { NoticeScope } from "@/composables/usePlayerActions"
import { colors, fontSize } from "@/styles/tokens"

/**
 * The player-facing text of the last refused or failed action in a scope (feature 007). Renders
 * nothing without one. A tap dismisses it; the next attempt in the scope clears it too.
 */
export const PlayerActionNotice = defineComponent({
  name: "PlayerActionNotice",
  props: {
    scope: { type: String as PropType<NoticeScope>, required: true },
  },
  setup(props) {
    const actions = usePlayerActions()

    return () => {
      const message = actions.noticeFor(props.scope)
      return message === null ? null : (
        <p
          class={noticeStyle}
          role="alert"
          data-testid={`action-notice-${props.scope}`}
          onClick={() => actions.clearNotice(props.scope)}
        >
          {message}
        </p>
      )
    }
  },
})

const noticeStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.warning,
  textAlign: "center",
  cursor: "pointer",
})
